import assert from 'node:assert/strict';
import {join} from 'node:path';
import {Centre} from './centre.mjs';
import {availableReadings,targets} from './devices.ts';
import {journals} from '../src/journals.tsx';
export async function testLocal(dir){
  // Fake devices and a fake receiver. Deliberately lose the first acknowledgement.
  let current=new Date('2026-01-12T06:00:00Z'),time=()=>new Date(current),observed=[];
  const file=join(dir,'offline.sqlite');
  const data={id:'s1',name:'Кухня',source:'F01',field:'fridge1',minutes:15,paused:false};
  const source={point:'ryb',source:'F01',value:8.4,unit:'C',measuredAt:current.toISOString()};
  const readSensors=async links=>{
    observed=links;
    return [{...source,source:'unknown'},source];
  };
  let b=new Centre(file,{now:time,readSensors});
  const admin=b.auth('admin','test-password',true);
  const write=(cmd,me=admin)=>b.write(me,{site:'ryb',...cmd,version:b.load().version});
  const view=(me=admin)=>b.view(me).lib.sites[0];
  const sensor=(d=data)=>write({type:'sensor',sensor:d});
  const summary=()=>view().sync;
  const reader=b.users(admin,{profile:{username:'viewer',fullName:'Читатель',role:'user',password:'test-password',
    assignedSites:['ryb'],assignedJournals:[2],canEdit:false,responsiblePersons:[]}}).users.at(-1);
  for(const t of targets){
    assert.ok(journals.find(j=>j.id===t.journal)?.blocks.find(block=>block.id===t.block)?.fields.some(f=>f.key===t.field&&f.kind==='decimal'));
  }
  assert.equal(summary().pending,0);assert.equal(summary().mode,'local');
  assert.throws(()=>write({type:'sensor',sensor:data},reader));
  assert.throws(()=>sensor({...data,field:'notes'}));
  assert.throws(()=>sensor({...data,minutes:0}));
  sensor({...data,source:''});
  assert.throws(()=>b.ingestReading(source));sensor();
  assert.throws(()=>sensor({...data,id:'s2',field:'fridge2'}));
  assert.throws(()=>sensor({...data,id:'s2',source:'F02'}));
  assert.equal(view(reader).sensors.length,0);assert.equal(view(reader).sync,undefined);
  const cached={user:admin.id,version:b.load().version};
  assert.equal(b.view(reader,cached).unchanged,false);
  await b.collect();
  const update=b.view(admin,cached);
  assert.equal(update.unchanged,true);
  assert.ok(!Object.hasOwn(update.lib,'entries'));
  assert.ok(!Object.hasOwn(update.lib,'templates'));
  assert.equal(update.lib.sites[0].sensors[0].latest.value,8.4);
  assert.equal(update.lib.sites[0].sync.pending,1);
  assert.ok(!Object.hasOwn(b.view(reader,{...cached,user:reader.id}).lib.sites[0],'name'));
  assert.equal(b.view(admin,{...cached,version:cached.version-1}).unchanged,false);
  assert.deepEqual(observed,[{point:'ryb',source:'F01'}]);assert.ok(b.collectionError);
  const signed=view().sensors[0].latest;
  assert.equal(signed.value,8.4);assert.equal(summary().reading,1);
  assert.equal(b.view(admin).lib.sites[1].sync.pending,0);
  assert.equal(b.load().lib.entries.length,0);
  assert.deepEqual(b.ingestReading(source),{id:signed.id,duplicate:true});
  assert.equal(summary().pending,1);
  for(const extra of [{value:8.1},{unit:'F'},{point:'sve'},{value:NaN},{value:null},{value:'4'},{value:-300},
    {measuredAt:'not-a-date'},{measuredAt:'2026-03-12T12:02:00Z'},{measuredAt:'2026-01-10T12:00:00Z'}]){
    assert.throws(()=>b.ingestReading({...source,...extra}));
  }
  const sources=d=>availableReadings(view().sensors,1,'main',d,'Europe/Moscow',current);
  assert.equal(sources('2026-01-12').fridge1.id,signed.id);
  assert.deepEqual(sources('2026-01-11'),{});
  write({type:'shift',start:true});assert.equal(summary().shift,1);
  const entry={id:'e1',point:'ryb',journal:1,block:'main',values:{date:'2026-01-12',fridge1:'8,4',fridge2:'3',freezer:'-19',saladette:'5'},sourceIds:{fridge1:signed.id}};
  const save=(data)=>write({type:'entry',data});
  assert.throws(()=>save({...entry,sourceIds:{fridge1:'unknown'}}));
  assert.throws(()=>save({...entry,values:{...entry.values,fridge1:'4.2'}}));
  assert.throws(()=>save({...entry,point:'sve'}));
  save(entry);
  assert.equal(b.load().lib.entries[0].sources.fridge1.id,signed.id);
  assert.equal(summary().entry,1);
  current=new Date('2026-01-12T06:15:00Z');assert.ok(sources('2026-01-12').fridge1);
  current=new Date('2026-01-12T06:15:01Z');assert.deepEqual(sources('2026-01-12'),{});
  assert.throws(()=>save({...entry,id:'stale'}));
  save({...entry,values:{...entry.values,fridge1:'4.5'},previous:1});
  assert.ok(!b.load().lib.entries[0].sources);
  assert.equal(b.load().lib.entries[0].history[0].previousSources.fridge1.id,signed.id);
  const changed=b.load().lib.entries[0];
  save({...changed,previous:2,archived:true});save({...changed,previous:3,archived:false});
  assert.equal(summary().entry,4);
  const before=summary().pending;
  b.db.exec("CREATE TRIGGER reject_test BEFORE UPDATE ON store BEGIN SELECT RAISE(FAIL,'simulated storage error'); END");
  assert.throws(()=>save({...changed,previous:4}));
  b.db.exec('DROP TRIGGER reject_test');
  assert.equal(summary().pending,before);assert.equal(b.load().lib.entries[0].history.length,4);
  const newer=b.ingestReading({...source,value:3,measuredAt:current.toISOString()});
  const second=b.ingestReading({...source,value:4,measuredAt:'2026-01-12T06:13:00Z'});
  assert.equal(view().sensors[0].latest.id,newer.id);
  assert.equal(summary().reading,3);
  const selected={...entry,id:'selected',sourceIds:{fridge1:second.id},values:{...entry.values,fridge1:'4'}};
  const checked=b.local.entrySources(b.load().lib.sites[0],1,'main',selected.values,selected.sourceIds,undefined);
  assert.equal(checked.fridge1.id,second.id);
  sensor({...data,paused:true});assert.throws(()=>b.ingestReading(source));sensor();
  assert.throws(()=>save(selected));
  assert.equal(view().sensors[0].latest,undefined);
  sensor({...data,source:'F02'});assert.throws(()=>b.ingestReading(source));
  assert.equal(view().sensors[0].latest,undefined);
  const queueLength=summary().pending,device=b.local.device;
  const posted=[],stored=new Set();
  await b.local.drain();assert.equal(summary().pending,queueLength);
  b.stop();
  let phase=0;
  async function pushChange(e){
    posted.push(e);
    assert.ok(!JSON.stringify(e).includes('test-password'));
    if(phase===0){stored.add(e.id);phase++;throw Error('offline');}
    if(phase===1){phase++;return {id:'wrong-id',status:'accepted'};}
    if(phase===2&&e.kind==='entry'&&e.revision===2)return {id:e.id,status:'conflict'};
    const status=stored.has(e.id)?'duplicate':'accepted';stored.add(e.id);
    return {id:e.id,status};
  }
  b=new Centre(file,{now:time,pushChange});
  assert.equal(summary().pending,queueLength);assert.equal(b.local.device,device);
  await Promise.all([b.local.drain(),b.local.drain()]);
  assert.equal(posted.length,1);assert.equal(summary().pending,queueLength);assert.equal(summary().mode,'retry');
  await b.local.drain();assert.equal(posted.length,1);
  current=new Date(current.getTime()+31000);await b.local.drain();
  assert.equal(posted.length,2);assert.equal(summary().pending,queueLength);
  current=new Date(current.getTime()+31000);await b.local.drain();
  assert.equal(posted[0].id,posted[1].id);assert.equal(posted[1].id,posted[2].id);
  assert.equal(summary().pending,3);assert.equal(summary().conflicts,1);assert.equal(summary().reading,0);
  assert.equal(summary().entry,3);assert.ok(summary().lastSync);
  assert.deepEqual(posted.filter(e=>e.kind==='entry').map(e=>[e.base,e.revision]),[[0,1],[1,2]]);
  assert.equal(b.load().lib.entries[0].values.fridge1,'4.5');
  b.stop();
  const clean=new Centre(join(dir,'online.sqlite'),{now:time,pushChange:async(e)=>({id:e.id,status:'accepted'})});
  const manager=clean.auth('admin','test-password',true);clean.write(manager,{type:'shift',site:'ryb',start:true});
  current=new Date(current.getTime()+86400000);
  await clean.tick();assert.equal(clean.local.summary('ryb').shift,2);
  await clean.local.drain();assert.equal(clean.local.summary('ryb').pending,0);
  clean.stop();
  console.log('OK: sensor bindings, scope, duplicate/old/invalid data, provenance, atomic queue, restart, retry, conflict, exact receipt');
}
