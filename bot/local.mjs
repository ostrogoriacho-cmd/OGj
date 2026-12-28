import {randomUUID} from 'node:crypto';
import {destination,receipt,usableSample,matchesReading} from './devices.ts';
import {defaultSchedule} from './plan.ts';

// No destination is configured by default. A future adapter gets exactly one versioned event at a time.
export class LocalStore {
  constructor(db,clock,pushChange){
    this.db=db;this.clock=clock;this.push=pushChange;this.sending=false;this.nextTry=0;this.closed=false;
    db.exec(`
      CREATE TABLE IF NOT EXISTS local_device(singleton INTEGER PRIMARY KEY,uuid TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS local_heads(point TEXT,kind TEXT,entity TEXT,revision INTEGER NOT NULL,
        PRIMARY KEY(point,kind,entity));
      CREATE TABLE IF NOT EXISTS local_outbox(
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL,point TEXT NOT NULL,kind TEXT NOT NULL,
        entity TEXT NOT NULL,revision INTEGER NOT NULL,at TEXT NOT NULL,payload TEXT NOT NULL,conflict INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS outbox_subject ON local_outbox(point,kind,entity,seq);
      CREATE TABLE IF NOT EXISTS local_receipts(point TEXT PRIMARY KEY,at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sensor_samples(
        id TEXT PRIMARY KEY, point TEXT NOT NULL, name TEXT NOT NULL, source TEXT NOT NULL,
        binding TEXT NOT NULL, generation TEXT NOT NULL, field TEXT NOT NULL,
        measuredAt TEXT NOT NULL,receivedAt TEXT NOT NULL,value REAL NOT NULL,unit TEXT NOT NULL,
        UNIQUE(point,source,measuredAt));
      CREATE INDEX IF NOT EXISTS samples_latest ON sensor_samples(point,binding,generation,measuredAt DESC);`);
    db.prepare('INSERT OR IGNORE INTO local_device VALUES(1,?)').run(randomUUID());
    this.device=db.prepare('SELECT uuid FROM local_device WHERE singleton=1').get().uuid;
  }
  transaction(fn){
    this.db.exec('BEGIN IMMEDIATE');
    try{const result=fn();this.db.exec('COMMIT');return result;}
    catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  add(point,kind,entity,payload,existingRevision=0){
    const revision=kind==='reading'?1:this.db.prepare(`INSERT INTO local_heads VALUES(?,?,?,?)
      ON CONFLICT(point,kind,entity) DO UPDATE SET revision=revision+1 RETURNING revision`)
      .get(point,kind,entity,existingRevision+1).revision;
    const id=randomUUID();
    this.db.prepare('INSERT INTO local_outbox(id,point,kind,entity,revision,at,payload) VALUES(?,?,?,?,?,?,?)')
      .run(id,point,kind,entity,revision,this.clock().toISOString(),JSON.stringify(payload));
    return id;
  }
  entry(entry,authorId){
    const {id,point,journal,block,values,archived,history,sources,task}=entry;
    const {time,author,verb}=history[0];
    this.add(point,'entry',id,{journal,block,values,archived,sources,task,change:{time,authorId,author,verb}},history.length-1);
  }
  shift(site){
    this.add(site.id,'shift',site.id,{shift:site.shift});
  }
  summary(point){
    const data={pending:0,conflicts:0,entry:0,shift:0,reading:0};
    for(const row of this.db.prepare('SELECT kind,count(*) n,sum(conflict) flags FROM local_outbox WHERE point=? GROUP BY kind').all(point)){
      data[row.kind]=row.n;data.pending+=row.n;data.conflicts+=row.flags;
    }
    const lastSync=this.db.prepare('SELECT at FROM local_receipts WHERE point=?').get(point)?.at;
    const mode=!this.push?'local':this.nextTry>this.clock().getTime()?'retry':data.pending?'waiting':'ready';
    return {...data,lastSync,mode};
  }
  async drain(){
    if(!this.push||this.closed||this.sending||this.nextTry>this.clock().getTime())return;
    this.sending=true;
    try{
      for(let i=0;i<32&&!this.closed;i++){
        const row=this.db.prepare(`SELECT * FROM local_outbox AS item WHERE item.conflict=0 AND NOT EXISTS
          (SELECT 1 FROM local_outbox AS earlier WHERE earlier.point=item.point AND earlier.kind=item.kind AND
            earlier.entity=item.entity AND earlier.seq<item.seq) ORDER BY item.seq LIMIT 1`).get();
        if(!row)return;
        const {id,point,kind,entity,revision,at}=row;
        const event={schema:1,device:this.device,id,point,kind,entity,revision,base:revision-1,at,data:JSON.parse(row.payload)};
        const result=receipt(id,await this.push(event,{signal:AbortSignal.timeout(15000)}));
        if(this.closed)return;
        if(result==='retry')throw Error('Missing receipt');
        if(result==='conflict'){
          this.db.prepare('UPDATE local_outbox SET conflict=1 WHERE id=?').run(id);
          continue;
        }
        this.transaction(()=>{
          this.db.prepare('DELETE FROM local_outbox WHERE id=?').run(id);
          this.db.prepare('INSERT OR REPLACE INTO local_receipts VALUES(?,?)').run(point,this.clock().toISOString());
        });
        this.nextTry=0;
      }
    }catch{this.nextTry=this.clock().getTime()+30000;}
    finally{this.sending=false;}
  }
  latest(site){
    const query=this.db.prepare(`SELECT id,binding,generation,name,value,unit,measuredAt,receivedAt FROM sensor_samples
      WHERE point=? AND binding=? AND generation=? ORDER BY measuredAt DESC LIMIT 1`);
    return (site.sensors||[]).map(sensor=>({...sensor,latest:query.get(site.id,sensor.id,sensor.generation||'')}));
  }
  history(point,binding){
    return this.db.prepare(`SELECT id,binding,generation,name,source,field,value,unit,measuredAt,receivedAt FROM sensor_samples
      WHERE point=? AND binding=? ORDER BY measuredAt DESC LIMIT 30`).all(point,binding);
  }
  ingest(site,input){
    const {point,source,measuredAt,value,unit}=input;
    const sensor=site?.sensors?.find(s=>s.source&&s.source===source);
    const target=sensor&&destination(sensor.field);
    if(!site||site.id!==point||!target||!site.enabled.includes(target.journal)||sensor.paused)throw Error('Датчик не привязан или отключён.');
    if(unit!=='C'||typeof value!=='number'||!Number.isFinite(value)||value< -273.15||!/^[-]?\d+(?:\.\d+)?$/.test(String(value)))throw Error('Требуется число в градусах Цельсия.');
    const now=this.clock(),at=Date.parse(measuredAt);
    if(typeof measuredAt!=='string'||!Number.isFinite(at)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(measuredAt)||
       at>now.getTime()||at<Date.parse(sensor.since)||new Date(at).toISOString().slice(0,19)!==measuredAt.slice(0,19))throw Error('Проверьте время измерения.');
    const captured=new Date(at).toISOString();
    return this.transaction(()=>{
      const previous=this.db.prepare('SELECT id,value FROM sensor_samples WHERE point=? AND source=? AND measuredAt=?').get(point,source,captured);
      if(previous){
        if(previous.value!==value)throw Error('С тем же временем получено другое значение.');
        return {id:previous.id,duplicate:true};
      }
      const id=randomUUID(),receivedAt=now.toISOString();
      this.db.prepare('INSERT INTO sensor_samples(id,point,name,source,binding,generation,field,measuredAt,receivedAt,value,unit) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(id,point,sensor.name,source,sensor.id,sensor.generation,sensor.field,captured,receivedAt,value,unit);
      this.add(point,'reading',id,{binding:sensor.id,source,name:sensor.name,field:sensor.field,journal:target.journal,
        block:target.block,measuredAt:captured,receivedAt,value,unit});
      return {id,duplicate:false};
    });
  }
  entrySources(site,journal,block,values,ids,old){
    const previous=old?.sources||{},verified={};
    for(const [field,reading] of Object.entries(previous)){
      if(old.values.date===values.date&&matchesReading(reading,values[field]))verified[field]=reading;
    }
    if(!ids||old)return verified;
    const zone=site.schedule?.zone||defaultSchedule.zone;
    const query=this.db.prepare(`SELECT id,binding,generation,name,value,unit,measuredAt,receivedAt FROM sensor_samples
      WHERE point=? AND field=? AND id=?`);
    for(const [field,id] of Object.entries(ids)){
      const sensor=site.sensors?.find(s=>s.field===field);
      const sample=typeof id==='string'&&query.get(site.id,field,id);
      if(!sensor||!sample||!usableSample(sensor,sample,journal,block,values.date,zone,this.clock())||!matchesReading(sample,values[field])){
        const err=Error('Показание изменилось или устарело. Обновите его либо введите замер вручную.');
        err.status=409;throw err;
      }
      verified[field]=sample;
    }
    return verified;
  }
}
