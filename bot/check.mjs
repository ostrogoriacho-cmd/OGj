// Local acceptance tests. No external accounts, sockets or real recipients.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Centre} from './centre.mjs';
import {plan,carryShift,changeShift,validateSchedule,resolveTask,slotsOnDate} from './plan.ts';
import {connect} from './providers.mjs';
import {questions} from './conversation.ts';
import {journals} from '../src/journals.tsx';
import {testReminders} from './reminders-check.mjs';
import {testReadingFolder} from './reading-folder-check.mjs';
import {testChannels} from './channel-check.mjs';
import {checkCustom} from './custom-check.mjs';
import {testLocal} from './local-check.mjs';
const rule=(at='09:00')=>({journal:1,block:'main',days:[1,2,3,4,5,6,7],mode:'at',at,offset:0});
const scheme={open:'09:00',close:'22:00',zone:'Europe/Moscow',rules:[rule()]};
const site={id:'ryb',name:'Рыбное',enabled:[1,2],schedule:scheme};
const person={id:'a',fullName:'Анна',canEdit:true,role:'user',assignedSites:['ryb']};
const time=(day,hour)=>new Date('2026-12-'+day+'T'+hour+'+03:00');
function checkPlan(){
  assert.equal(validateSchedule(scheme,[1]),'');
  assert.match(validateSchedule({...scheme,rules:[rule(),rule()]},[1]),/уже/);
  assert.match(validateSchedule({...scheme,rules:[rule('22:00')]},[1]),/рабочее/);
  const started=changeShift(site,person,time(20,'08:35'));
  const early=carryShift(started,[person],time(21,'08:59'));
  assert.equal(early,started);
  assert.equal(carryShift(site,[person],time(21,'09:00')),site);
  const auto=carryShift(started,[person],time(21,'09:00'));
  assert.equal(auto.shift.day,'2026-12-21');assert.equal(auto.shift.user,'a');assert.ok(auto.shift.auto);
  assert.equal(carryShift(auto,[person],time(21,'10:00')),auto);
  assert.equal(carryShift(started,[],time(21,'09:00')),started);
  assert.equal(carryShift(started,[{...person,canEdit:false}],time(21,'09:00')),started);
  assert.equal(carryShift(started,[{...person,assignedSites:['sve']}],time(21,'09:00')),started);
  const earlyNew=changeShift(started,{...person,id:'b'},time(21,'08:55'));
  assert.equal(carryShift(earlyNew,[person],time(21,'09:00')),earlyNew);
  assert.equal(plan(earlyNew,[],time(21,'09:00')).onDuty.user,'b');
  const late=changeShift(auto,{...person,id:'b'},time(21,'09:05'));
  assert.equal(late.shiftHistory[0].auto,true);assert.equal(late.shiftHistory[0].ended,late.shift.started);
  assert.equal(plan(late,[],time(21,'22:00')).onDuty,undefined);
  const night={...site,schedule:{...scheme,open:'18:00',close:'02:00',rules:[{...rule('01:00'),days:[1]}]}};
  assert.equal(validateSchedule(night.schedule,[1]),'');
  const monday=changeShift(night,person,time(21,'18:00'));
  const evening=plan(monday,[],time(22,'01:01'));
  assert.equal(evening.day,'2026-12-21');assert.equal(evening.pending[0].date,'2026-12-22');
  assert.equal(evening.onDuty.user,'a');assert.ok(!plan(monday,[],time(22,'02:00')).active);
  const twice={...site,schedule:{...scheme,rules:[rule(),{...rule(),mode:'beforeClose',offset:30}]}};
  const item={id:'k',point:'ryb',journal:1,block:'main',values:{date:'2026-12-21'}};
  const missing=(items)=>plan(twice,items,time(21,'21:31')).pending.map(p=>p.time);
  assert.deepEqual(missing([item]),['09:00','21:30']);
  assert.deepEqual(missing([{...item,values:{...item.values,planned:'21:30'}}]),['09:00']);
  assert.deepEqual(missing([{...item,archived:true},{...item,point:'sve'},{...item,journal:2}]),['09:00','21:30']);
  assert.deepEqual(missing([item,{...item,id:'y',values:{...item.values,planned:'09:00'}}]),['21:30']);
  console.log('OK: opening, takeover, revoked access, dates, overnight, multiple slots');
}
function checkTasks(){
  const date='2026-12-28',now=time(28,'17:05');
  const twice={...site,schedule:{...scheme,rules:[rule(),rule('17:00')]}};
  const [am,pm]=slotsOnDate(twice,[],date);
  const item={id:'saved',point:'ryb',journal:1,block:'main',values:{date,time:'17:05'}};
  const legacy={...item,values:{...item.values,planned:'17:00'}};
  const assigned={...legacy,task:pm.key};
  const pending=(...items)=>plan(twice,items,now).pending.map(t=>t.time);
  assert.deepEqual(pending(item),['09:00','17:00']);
  assert.deepEqual(pending(legacy),['09:00']);
  assert.deepEqual(pending(assigned),['09:00']);
  assert.deepEqual(pending({...assigned,task:null}),['09:00','17:00']);
  assert.deepEqual(pending({...assigned,archived:true}),['09:00','17:00']);
  assert.deepEqual(pending({...assigned,values:{...assigned.values,time:'08:15'}}),['09:00']);
  assert.equal(plan(twice,[{...legacy,id:'old'},assigned],now).slots[1].filled,assigned.id);
  const secondOld={...legacy,id:'other'};
  for(const first of [assigned,legacy]){
    const changed={...first,values:{...first.values,notes:'Проверено'}};
    assert.deepEqual(resolveTask(twice,[first,secondOld],changed),{task:first.task,error:''});
    assert.ok(resolveTask(twice,[first,secondOld],{...secondOld,task:pm.key}).error);
    assert.ok(resolveTask(twice,[{...first,archived:true},secondOld],changed).error);
  }
  for(const wrong of [
    {task:am.key},{task:'stale'},{task:''},{task:[]},{point:'sve'},{journal:2},{block:'bake'},
    {values:{...legacy.values,date:'2026-12-27'}},{values:item.values}
  ]){
    const invalid={...assigned,...wrong};
    assert.deepEqual(pending(invalid),['09:00','17:00']);
    assert.ok(resolveTask(twice,[],invalid).error);
  }
  assert.deepEqual(resolveTask(twice,[],legacy),{task:null,error:''});
  assert.deepEqual(resolveTask(twice,[legacy],legacy),{task:undefined,error:''});
  assert.deepEqual(resolveTask(twice,[assigned],legacy),{task:pm.key,error:''});
  assert.deepEqual(resolveTask(twice,[assigned],{...assigned,task:null}),{task:null,error:''});
  const replacement={...assigned,id:'second'};
  for(const row of [legacy,assigned])assert.ok(resolveTask(twice,[row],replacement).error);
  const archived={...assigned,archived:true};
  assert.equal(resolveTask(twice,[archived],replacement).error,'');
  assert.ok(resolveTask(twice,[archived,replacement],assigned).error);
  assert.equal(resolveTask(twice,[archived,replacement],{...assigned,task:null}).error,'');
  assert.ok(resolveTask(site,[],assigned).error);
  assert.deepEqual(resolveTask(site,[assigned],assigned),{task:pm.key,error:''});
  assert.deepEqual(slotsOnDate(twice,[],''),[]);
  assert.deepEqual(slotsOnDate(twice,[],'2026-02-31'),[]);

  const night={...site,schedule:{...scheme,open:'18:00',close:'02:00',rules:[rule('19:00'),rule('01:00')]}};
  const [early,late]=slotsOnDate(night,[],date);
  assert.equal(early.key,'ryb/2026-12-27/1/main/1500');
  assert.equal(late.key,'ryb/2026-12-28/1/main/1140');
  const overnight={...item,values:{date,time:'01:05'}};
  const planned={...overnight,values:{...overnight.values,planned:'01:00'}};
  const exact={...planned,task:early.key};
  for(const row of [overnight,planned,exact]){
    const filled=hour=>plan(night,[row],time(28,hour)).slots.filter(t=>t.filled).map(t=>t.key);
    assert.deepEqual(filled('01:10'),row===overnight?[]:[early.key]);
    assert.deepEqual(filled('19:15'),[]);
  }
  assert.equal(resolveTask(night,[],exact).error,'');
  const changed={...site,schedule:{...scheme,open:'00:00',rules:[rule('01:00')]}};
  assert.equal(slotsOnDate(changed,[exact],date)[0].filled,undefined);
  assert.ok(resolveTask(changed,[],exact).error);
  const sunOnly={...night,schedule:{...night.schedule,rules:[{...rule(),mode:'beforeClose',offset:60,days:[7]}]}};
  assert.deepEqual(slotsOnDate(sunOnly,[],date).map(t=>t.key),[early.key]);
  assert.deepEqual(slotsOnDate(sunOnly,[],'2026-12-29'),[]);

  const forms={...site,enabled:[7,12,1001],schedule:{...scheme,rules:[
    {...rule(),journal:7},{...rule(),journal:12,block:'bake'},{...rule(),journal:1001}
  ]}};
  assert.equal(validateSchedule(forms.schedule,forms.enabled),'');
  assert.ok(validateSchedule({...scheme,rules:[{...rule(),journal:1001,block:'bake'}]},forms.enabled));
  for(const t of slotsOnDate(forms,[],date)){
    const record={...item,journal:t.journal,block:t.block,task:t.key,values:{date,planned:t.time}};
    assert.equal(resolveTask(forms,[],record).error,'');
    assert.deepEqual(slotsOnDate(forms,[record],date).filter(s=>s.filled).map(s=>s.key),[t.key]);
    if(t.block==='bake')assert.ok(resolveTask(forms,[],{...record,block:'dough'}).error);
  }
  console.log('OK: exact assignments, event time, legacy rows, overnight dates, changed rules, forms without time');
}
function checkTaskWrites(){
  const now=time(28,'17:05'),date='2026-12-28';
  const bot=new Centre(':memory:',{now:()=>now});
  try{
    const admin=bot.auth('task-admin','test-password',true);
    const write=data=>bot.write(admin,{type:'entry',data});
    const get=id=>bot.load().lib.entries.find(e=>e.id===id);
    const state=()=>{const {lib}=bot.load();return plan(lib.sites[0],lib.entries,now);};
    bot.write(admin,{type:'settings',site:'ryb',version:bot.load().version,
      schedule:{...scheme,rules:[rule(),rule('17:00')]}});
    const key=state().slots[1].key;
    const item={id:'event',journal:1,point:'ryb',block:'main',
      values:{date,time:'17:05',fridge1:'3',fridge2:'2',freezer:'-18',saladette:'5'}};
    write(item);
    assert.equal(get(item.id).task,null);
    assert.equal(state().pending.length,2);
    const linked={...item,id:'linked',task:key,values:{...item.values,planned:'17:00'}};
    assert.throws(()=>write({...linked,task:'invalid'}));
    assert.throws(()=>write({...linked,slot:key})); // No active shift for this reminder.
    write(linked);
    assert.deepEqual(state().pending.map(t=>t.time),['09:00']);
    const duplicate={...linked,id:'replacement'};
    assert.throws(()=>write(duplicate));
    write({...linked,previous:1,task:undefined,values:{...linked.values,notes:'Правка'}});
    assert.equal(get(linked.id).task,key);
    write({...linked,previous:2,archived:true});
    assert.equal(state().pending.length,2);
    write(duplicate);
    assert.throws(()=>write({...linked,previous:3,archived:false}));
    write({...linked,previous:3,archived:false,task:null});
    assert.equal(get(linked.id).task,null);
    assert.equal(get(linked.id).values.planned,'17:00');
    assert.equal(state().slots[1].filled,duplicate.id);
    console.log('OK: server assignment checks, concurrent writes, edit, archive and restore');
  }finally{bot.stop();}
}
async function checkDeliveries(folder){
  let current=time(20,'08:55'),mid=0,fail=false;
  const deliveries=[];
  const opts={now:()=>current,base:'http://127.0.0.1:17832',connector:async c=>({
    botId:c,account:'demo-'+c,send:async(to,text,links=[])=>{
      if(fail)throw Error('fake disconnect');
      deliveries.push({to,text,links,c});
    }
  })};
  const file=join(folder,'test.sqlite');
  let bot=new Centre(file,opts);
  const admin=bot.auth('admin','test-password',true);
  assert.throws(()=>bot.auth('aa','test-password',true));
  const add=(name,canEdit=true)=>bot.users(admin,{profile:{username:name,password:'test-password',fullName:name,
    assignedSites:['ryb'],assignedJournals:[1,2],canEdit,role:'user',responsiblePersons:[]}}).users.at(-1);
  const a=add('Анна'),b=add('Иван'),viewer=add('Читатель',false);
  const write=(u,obj)=>bot.write(u,{version:bot.load().version,site:'ryb',...obj});
  const shift=(u,start=true)=>write(u,{type:'shift',start});
  const route=(u,c)=>write(u,{type:'route',uid:u.id,channel:c});
  const setTime=async(day,hour)=>{current=time(day,hour);await bot.tick();};
  const currentShift=()=>bot.load().lib.sites[0].shift;
  const received=(c,uid,text,id=String(++mid))=>bot.receive(c,bot.clients.get(c),{uid,text,id});
  const bind=async(u,c,id)=>{
    const req=await bot.pair(u,c);
    await received(c,id,req.code);
    assert.ok(bot.view(u).bound[u.id].includes(c));route(u,c);
  };
  const last=()=>deliveries.at(-1);
  const reminders=()=>deliveries.filter(x=>x.text.includes('пока нет записи'));
  write(admin,{type:'settings',schedule:scheme});
  assert.throws(()=>write(a,{type:'settings',schedule:scheme}));
  assert.throws(()=>write(a,{type:'route',channel:'web',uid:b.id}));
  assert.throws(()=>shift(viewer));assert.throws(()=>write(a,{type:'shift',start:true,site:'sve'}));
  assert.equal(bot.view(a).lib.sites.length,1);
  assert.ok(!JSON.stringify(bot.view(admin)).includes('test-password'));
  assert.ok(!JSON.stringify(bot.view(admin)).includes('"hash"'));
  for(const c of ['tg','max','mail'])await bot.configure(admin,c,{});
  await bind(a,'tg','123');await bind(b,'max','987');
  await received('tg','456','/today');assert.ok(!last().text.includes('Рыбное'));
  shift(a);assert.throws(()=>shift(b));await bot.tick();assert.equal(reminders().length,0);
  await setTime(20,'09:00');await bot.tick();
  assert.equal(reminders().length,1);assert.equal(last().to,'123');assert.equal(last().links.length,0);
  await setTime(20,'09:29:59');assert.equal(reminders().length,1);
  bot.stop();bot=new Centre(file,opts);
  for(const c of ['tg','max','mail'])await bot.configure(admin,c,{});
  await bot.tick();assert.equal(reminders().length,1);
  await setTime(20,'09:30');assert.equal(reminders().length,2);assert.match(last().text,/ещё раз/);
  await setTime(20,'21:30');assert.equal(reminders().length,2);
  shift(a,false);await bot.tick();assert.ok(currentShift().ended);
  await setTime(21,'08:59');assert.equal(currentShift().day,'2026-12-20');
  await setTime(21,'09:00');assert.ok(currentShift().auto);assert.equal(last().to,'123');
  const ref=last().text.match(/\/fill_\w+/)[0];
  await received('tg','123',ref);assert.match(last().text,/1 из 9/);
  await setTime(21,'09:10');shift(b);assert.equal(currentShift().user,b.id);
  await received('tg','123','10:00');assert.match(last().text,/закрыта|устарел/);
  await setTime(21,'09:30');assert.equal(reminders().length,4);assert.equal(last().to,'987');assert.match(last().text,/ещё раз/);
  const cmd=last().text.match(/\/fill_\w+/)[0];
  await received('max','987',cmd);await received('max','987','/skip');
  await received('max','987','тест');assert.match(last().text,/число/);
  for(const answer of ['3,5','2','−18','5','/skip','/skip','/skip'])await received('max','987',answer);
  assert.match(last().text,/Подпись — Иван/);
  assert.ok(last().text.includes('/save'));assert.equal(bot.load().lib.entries.length,0);
  await received('max','987','/save','save1');await received('max','987','/save','save1');
  assert.equal(bot.load().lib.entries.length,1);
  const e=bot.load().lib.entries[0];assert.equal(e.history[0].author,'Иван');
  assert.equal(e.task,plan(bot.load().lib.sites[0],[],current).slots[0].key);
  assert.equal(e.values.planned,'09:00');assert.equal(e.values.signature,'Иван');assert.equal(e.values.time,'');
  assert.equal(bot.view(b).lib.entries[0].history[0].time,'');
  assert.equal(bot.view(admin).lib.sites[0].shiftHistory[0].auto,true);
  await setTime(22,'08:55');shift(a);await setTime(22,'09:00');assert.ok(!currentShift().auto);assert.equal(last().to,'123');
  const slot=plan(bot.load().lib.sites[0],[],current).pending[0];
  const entry={id:'form1',slot:slot.key,point:'ryb',journal:1,block:'main',values:{...e.values,date:'2026-12-22'}};
  write(a,{type:'entry',data:entry});assert.throws(()=>write(a,{type:'entry',data:{...entry,id:'form2'}}));
  assert.equal(bot.load().lib.entries[0].task,slot.key);
  await setTime(22,'09:30');assert.equal(reminders().length,5);
  await bot.pair(a,'mail','test@example.invalid');const pin=last().text.match(/\d{6}/)[0];
  assert.throws(()=>bot.confirm(a,'bad'));bot.confirm(a,pin);route(a,'mail');
  await setTime(23,'09:00');assert.equal(last().to,'test@example.invalid');assert.equal(last().links.length,2);
  assert.ok(last().links[0].url.includes('/#form=ryb'));assert.ok(last().links[1].url.includes('/#chat=ryb'));
  bot.unlink(a,'mail');assert.equal(bot.load().lib.routes[a.id],'web');
  await setTime(23,'09:30');assert.equal(reminders().length,6);
  route(a,'tg');fail=true;
  await setTime(24,'09:00');assert.ok(bot.view(admin).providers.tg.error);fail=false;
  await setTime(24,'09:01');assert.equal(reminders().length,7);
  bot.users(admin,{remove:true,id:a.id});await setTime(25,'09:01');
  assert.equal(reminders().length,7);assert.equal(currentShift().day,'2026-12-24');
  bot.stop();
  console.log('OK: delivery to the active manager, +30 minutes, restart, chat, form, channels, mail, failures');
}
async function checkAll(){
  const bot=new Centre(':memory:',{now:()=>time(21,'10:00')});
  const admin=bot.auth('admin','test-password',true);
  let count=0;
  for(const j of journals)for(const b of j.blocks){
    const values={date:'2026-12-21',planned:'09:00'};
    for(const f of questions(b.fields))values[f.key]=f.options?.[0]??({time:'09:05','datetime-local':'2026-12-21T09:05',decimal:'2'})[f.kind]??'пример';
    bot.write(admin,{type:'entry',data:{id:'demo'+(++count),point:'ryb',journal:j.id,block:b.id,values}});
  }
  assert.equal(bot.load().lib.entries.length,17);bot.stop();
  console.log('OK: all 16 journal definitions, 17 sections');
}
async function checkNetwork(){
  let current=time(20,'08:55');
  const bot=new Centre(':memory:',{now:()=>current});
  const admin=bot.auth('admin','test-password',true);
  const command=(u,obj)=>bot.write(u,{version:bot.load().version,...obj});
  for(let i=3;i<=12;i++)command(admin,{type:'site',data:{name:'Проверка '+i,id:'location'+i,enabled:[1,2]}});
  const managers=[];
  for(const p of bot.load().lib.sites){
    const u=bot.users(admin,{profile:{username:'test_'+p.id,password:'test-password',fullName:'Тест '+p.name,
      assignedSites:[p.id],assignedJournals:[1,2],canEdit:true,role:'user',responsiblePersons:[]}}).users.at(-1);
    managers.push(u);
    command(admin,{type:'settings',site:p.id,schedule:scheme});
    command(u,{type:'shift',start:true,site:p.id});
  }
  current=time(21,'09:00');await bot.tick();
  const points=bot.load().lib.sites;
  assert.equal(points.length,12);
  for(const [i,p] of points.entries()){
    assert.ok(p.shift.auto&&p.shift.user===managers[i].id);
    const available=bot.view(managers[i]).lib.sites;
    assert.equal(available.length,1);assert.equal(available[0].id,p.id);
  }
  bot.stop();console.log('OK: twelve independent sites with different managers');
}
async function checkAdapters(){
  const previous=global.fetch;
  try{
    const received=[];
    global.fetch=async (url,opts)=>{
      received.push({url,opts});const q=new URL(url);
      if(q.host==='api.telegram.org'){
        const result=q.pathname.endsWith('getMe')?{is_bot:true,id:22,username:'sample_bot'}:q.pathname.endsWith('getUpdates')?
        [{update_id:50,message:{chat:{id:5,type:'private'},from:{id:5},text:'x'}},{update_id:51,message:{chat:{id:6,type:'group'},from:{id:6},text:'y'}}]:{};
        return Response.json({ok:true,result});
      }
      assert.equal(q.host,'platform-api2.max.ru');assert.equal(opts.headers.Authorization,'sample');
      if(q.pathname==='/me')return Response.json({user_id:23});
      if(q.pathname==='/updates')return Response.json({marker:900,updates:['dialog','chat'].map(chat_type=>({
        update_type:'message_created',message:{recipient:{chat_type},sender:{user_id:555},body:{text:'z',mid:'abc'}}}))});
      return Response.json({});
    };
    const tg=await connect('tg',{secret:'123:'+('x'.repeat(22))});
    assert.deepEqual(await tg.poll(42),{list:[{uid:'5',text:'x',id:'50'}],cursor:52});
    await tg.send('5','hello');assert.equal(JSON.parse(received.at(-1).opts.body).chat_id,'5');
    const max=await connect('max',{secret:'sample'});
    assert.deepEqual(await max.poll(40),{list:[{uid:'555',text:'z',id:'abc'}],cursor:900});
    await max.send('555','hello');assert.ok(received.at(-1).url.includes('/messages?user_id=555'));
    let letter;
    const mail=await connect('mail',{email:'test@example.invalid',provider:'yandex',secret:'sample'},{
      createTransport:args=>{
        assert.ok(args.secure&&args.disableFileAccess&&args.disableUrlAccess);
        assert.equal(args.host,'smtp.yandex.ru');assert.equal(args.port,465);
        return {verify:async()=>true,sendMail:async opts=>{letter=opts;return {accepted:[opts.to]}}};
      }});
    await mail.send('manager@example.invalid','Проверка',[{label:'Форма',url:'http://127.0.0.1:17832/#form=preview'}]);
    assert.equal(letter.to,'manager@example.invalid');assert.ok(letter.text.includes('#form=preview'));
    console.log('OK: Telegram and MAX mock API, only private dialogs, SMTP mock transport');
  }finally{global.fetch=previous;}
}
async function main(){
  const dir=mkdtempSync(join(tmpdir(),'og-bot-tests-'));
  try{checkPlan();checkTasks();checkTaskWrites();await checkDeliveries(dir);await checkAll();await checkNetwork();await checkAdapters();await testLocal(dir);checkCustom();await testReminders(dir);await testChannels(dir);await testReadingFolder(dir);}
  finally{rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
