import assert from 'node:assert/strict';
import {join} from 'node:path';
import {Centre} from './centre.mjs';

export async function testReminders(dir){
  const file=join(dir,'notifications.sqlite');
  let hour='09:00',day=20,offline=false;
  const mail=[];
  const now=()=>new Date('2026-12-'+day+'T'+hour+':00+03:00');
  const chat={account:'test',botId:'testbot',send:async(to,text)=>{
    if(offline)throw Error('offline');
    if(text.includes('пока нет записи'))mail.push({day,hour,to,again:text.includes('ещё раз')});
  }};
  const setup={now,connector:async()=>chat};
  let c=new Centre(file,setup);
  const admin=c.auth('admin','test-password',true);
  const manager=name=>c.users(admin,{profile:{username:name,password:'test-password',fullName:name,
    assignedSites:['ryb'],assignedJournals:[1,2],canEdit:true,role:'user',responsiblePersons:[]}}).users.at(-1);
  const anna=manager('Анна'),ivan=manager('Иван');
  const write=(u,data)=>c.write(u,{site:'ryb',version:c.load().version,...data});
  const start=u=>write(u,{type:'shift',start:true});
  const rule={journal:1,block:'main',days:[1,2,3,4,5,6,7],mode:'at',at:'09:00',offset:0};
  const get=()=>c.load().lib.sites[0];
  const claim=(user,id='ryb/2026-12-'+day+'/1/main/540')=>c.claimNotices(user,[id,id]).claims;
  const revoke=(user,change)=>c.users(admin,{id:user.id,profile:{...user,...change,password:''}});
  const empty=u=>assert.deepEqual(claim(u),[]);
  try{
    write(admin,{type:'settings',schedule:{open:'09:00',close:'22:00',zone:'Europe/Moscow',rules:[rule]}});
    await c.configure(admin,'tg',{});
    for(const manager of [anna,ivan]){
      const {code}=await c.pair(manager,'tg');
      await c.receive('tg',chat,{id:manager.id,uid:manager.username,text:code});
      write(manager,{type:'route',uid:manager.id,channel:'tg'});
    }
    start(anna);
    day=21;await c.tick();
    const first=claim(anna);
    assert.equal(first.length,1);assert.equal(first[0].again,false);
    empty(anna);empty(ivan);empty(admin);
    c.stop();c=new Centre(file,setup);
    await c.configure(admin,'tg',{});
    hour='09:10';start(ivan);empty(ivan);empty(anna);await c.tick();
    hour='09:29';empty(ivan);await c.tick();assert.equal(mail.length,1);
    hour='09:30';await c.tick();
    assert.equal(claim(ivan)[0].again,true);empty(anna);empty(ivan);
    hour='15:00';await c.tick();empty(ivan);
    assert.deepEqual(mail,[{day,hour:'09:00',to:'Анна',again:false},{day,hour:'09:30',to:'Иван',again:true}]);
    day=22;hour='09:00';offline=true;await c.tick();
    hour='09:12';offline=false;await c.tick();
    hour='09:30';await c.tick();
    hour='09:42';await c.tick();
    assert.deepEqual(mail.slice(2).map(m=>m.hour),['09:12','09:30']);
    day=23;hour='10:15';await c.tick();
    assert.equal(mail[4].again,false);
    assert.equal(claim(ivan)[0].again,false);
    hour='10:45';await c.tick();empty(ivan);assert.equal(mail.length,5);
    // Previous recipient only opened the website. Do not send stage one externally to a replacement.
    day=24;hour='09:00';assert.equal(claim(ivan).length,1);hour='09:10';start(anna);
    await c.tick();assert.equal(mail.length,5);empty(anna);
    hour='09:30';await c.tick();assert.equal(mail.length,6);assert.equal(mail[5].to,anna.username);
    assert.equal(claim(anna)[0].stage,2);
    // Access changes affect open manual shifts atomically. A stale browser cannot keep posting.
    revoke(anna,{canEdit:false});assert.ok(get().shift.released);assert.ok(get().shift.ended);
    assert.throws(()=>start(anna));empty(anna);start(ivan);empty(ivan);
    revoke(ivan,{assignedSites:['sve']});assert.ok(get().shift.released);assert.throws(()=>start(ivan));
    revoke(anna,{canEdit:true});start(anna);
    assert.equal(get().shiftHistory[0].user,ivan.id);assert.ok(get().shiftHistory[0].released);
    c.users(admin,{remove:true,id:anna.id});assert.ok(get().shift.released);assert.throws(()=>start(anna));
    day=25;hour='09:00';await c.tick();assert.ok(get().shift.ended);assert.equal(mail.length,6);
    revoke(ivan,{assignedSites:['ryb']});start(ivan);await c.tick();assert.equal(mail[6].to,ivan.username);
    empty(admin);assert.equal(claim(ivan).length,1);empty(ivan);
    const delivered=c.db.prepare('SELECT count(*) n FROM web_deliveries').get().n;
    assert.equal(delivered,6);
    revoke(ivan,{assignedSites:[]});
    assert.ok(get().shift.released);assert.deepEqual(c.view(ivan).lib.sites,[]);
    revoke(ivan,{assignedJournals:[]});
    assert.deepEqual(c.view(ivan).lib.sites,[]);assert.throws(()=>start(ivan));
    revoke(ivan,{assignedSites:['ryb']});assert.ok(get().shift.ended);start(ivan);
    assert.equal(get().shift.user,ivan.id);empty(ivan);
    console.log('OK: site and external reminders, two owners, restart, downtime, late delivery, revocation and release');
  }finally{c.stop();}
}
