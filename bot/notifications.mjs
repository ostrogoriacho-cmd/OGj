// The website and the selected external channel can each show the same stage
// to one person. Reassigning the shift cannot create another stage.
export class Notifications{
  constructor(db,clock){
    this.db=db;this.clock=clock;this.inFlight=new Map();
    db.exec(`CREATE TABLE IF NOT EXISTS web_deliveries(
      tid TEXT,stage INTEGER,at INTEGER,person TEXT,PRIMARY KEY(tid,stage));
    CREATE TABLE IF NOT EXISTS delivery_owners(
      tid TEXT,stage INTEGER,person TEXT,at INTEGER,PRIMARY KEY(tid,stage));`);
    this.prune=()=>{
      for(const sql of ['DELETE FROM web_deliveries WHERE at<?','DELETE FROM delivery_owners WHERE at<?','DELETE FROM deliveries WHERE at<?'])
        db.prepare(sql).run(clock().getTime()-45*86400000);
    };
    this.prune();
    this.nextPrune=clock().getTime()+86400000;
    this.web=db.prepare('SELECT stage FROM web_deliveries WHERE tid=? ORDER BY stage DESC LIMIT 1');
    this.external=db.prepare('SELECT stage FROM deliveries WHERE tid=? ORDER BY stage DESC LIMIT 1');
    this.owner=db.prepare('SELECT person FROM delivery_owners WHERE tid=? AND stage=?');
    this.first=db.prepare('SELECT 1 FROM web_deliveries WHERE tid=? AND stage=1 UNION ALL SELECT 1 FROM deliveries WHERE tid=? AND stage=1 LIMIT 1');
    this.remember=db.prepare('INSERT OR IGNORE INTO delivery_owners VALUES(?,?,?,?)');
    this.addWeb=db.prepare('INSERT OR IGNORE INTO web_deliveries VALUES(?,?,?,?)');
    this.addExternal=db.prepare('INSERT OR IGNORE INTO deliveries VALUES(?,?,?,?)');
  }
  due(tid,stage,person,web=false){
    if(!stage)return null;
    const owner=this.owner.get(tid,stage)?.person||this.inFlight.get(tid+'#'+stage);
    if(owner&&owner!==person)return null;
    const delivered=this.external.get(tid)?.stage||0;
    const displayed=this.web.get(tid)?.stage||0;
    if((web?displayed:delivered)>=stage||Math.max(delivered,displayed)>stage)return null;
    return {stage,again:stage===2&&!!this.first.get(tid,tid)};
  }
  mark(tid,stage,person,channel){
    const stamp=this.clock().getTime();
    if(stamp>=this.nextPrune){this.prune();this.nextPrune=stamp+86400000;}
    this.remember.run(tid,stage,person,stamp);
    return (channel==='web'?this.addWeb:this.addExternal).run(tid,stage,stamp,channel==='web'?person:channel).changes>0;
  }
}
