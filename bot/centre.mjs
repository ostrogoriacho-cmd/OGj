import {DatabaseSync} from 'node:sqlite';
import {randomBytes,randomInt,randomUUID,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {journals,ids,idsFor,journalsFor} from '../src/journals.tsx';
import {plan,validateSchedule,changeShift,resolveTask} from './plan.ts';
import {reconcileShift,canManageShift,reminderStage} from './duty.ts';
import {Notifications} from './notifications.mjs';
import {ChannelManager} from './channel-manager.mjs';
import {validateCustomJournals} from './custom.ts';
import {channels,inputError,normalizeAnswer,questions,displayValue,reminder,managerField,equipmentLimit} from './conversation.ts';
import {connect} from './providers.mjs';
import {LocalStore} from './local.mjs';
import {ReadingFolder} from './reading-folder.mjs';
import {destination,normalizeSensor,sensorError} from './devices.ts';

export const random=()=>randomBytes(24).toString('base64url');
export function check(ok,msg='Действие недоступно.',status=400){
  if(!ok){const error=new Error(msg);error.status=status;throw error;}
}
const userAllowed=(u,s)=>u&&(u.role==='admin'||u.assignedJournals.length>0&&u.assignedSites.includes(s.id));
const canUse=(u,s,j)=>userAllowed(u,s)&&s.enabled.includes(j)&&(u.role==='admin'||u.assignedJournals.includes(j));
const canWrite=u=>u?.role==='admin'||u?.canEdit;
function digest(password){
  const salt=random();
  return {salt,hash:scryptSync(password,salt,64).toString('base64')};
}
function clean(u){
  const {hash,salt,...info}=u;
  return {...info,password:''};
}
const empty=()=>({version:0,users:[],lib:{sites:[['ryb','Рыбное'],['sve','Свердловск']].map(([id,name])=>({id,name,enabled:ids,lead:'',address:''})),templates:{},entries:[],routes:{}},bindings:{}});
const formById=(site,id)=>journalsFor(site).find(j=>j.id===id);
const blockById=(site,id,key)=>formById(site,id)?.blocks.find(b=>b.id===key);
const title=(t,site)=>[formById(site,t.journal)?.title,blockById(site,t.journal,t.block)?.name].filter(Boolean).join(' · ');
const schema=(site,id)=>JSON.stringify(site.customJournals?.find(j=>j.id===id));
function actor(s,who){
  const fresh=s.users.find(u=>u.id===who?.id);
  check(fresh,'Доступ к программе отозван. Войдите ещё раз.',401);
  return fresh;
}
const enabledRoute=(s,u)=>s.lib.routes?.[u.id]||'web';
const dateLabel=d=>d.split('-').reverse().join('.');
const safeId=s=>typeof s==='string' && /^[a-zA-Z0-9_-]{1,60}$/.test(s)&&!(s in Object.prototype);
const short=(v,n=100)=>typeof v==='string'&&v.trim().length>0&&v.length<=n&&!/[\r\n]/.test(v);
function key(day,slot){return [day,slot.key].join('|');}
function code(tid){return createHash('sha256').update(tid).digest('hex').slice(0,8);}
export class Centre{
  constructor(file,options={}){
    this.now=options.now||(()=>new Date());
    this.connect=options.connector||connect;
    this.base=options.base||'';
    this.db=new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS store(id INTEGER PRIMARY KEY,body TEXT);
      CREATE TABLE IF NOT EXISTS deliveries(tid TEXT,stage INTEGER,at INTEGER,channel TEXT,PRIMARY KEY(tid,stage));
      CREATE TABLE IF NOT EXISTS cursors(provider TEXT PRIMARY KEY,seen TEXT);
      CREATE TABLE IF NOT EXISTS inbox(provider TEXT,mid TEXT,at INTEGER,PRIMARY KEY(provider,mid));`);
    this.db.prepare('INSERT OR IGNORE INTO store (id,body) VALUES(1,?)').run(JSON.stringify(empty()));
    this.db.prepare('DELETE FROM inbox WHERE at<?').run(Date.now()-7*86400000);
    this.notifications=new Notifications(this.db,this.now);
    this.local=new LocalStore(this.db,this.now,options.pushChange);
    this.folder=new ReadingFolder(options.dataDir,this.local,()=>this.load().lib.sites);
    this.readSensors=options.readSensors;
    this.collecting=false;
    this.clients=new Map();this.pairs=new Map();this.dialogs=new Map();this.issues=new Map();this.retries=new Map();
    this.busy=false;this.running=false;
    this.channels=new ChannelManager(this,options.vault);
  }
  load(){return JSON.parse(this.db.prepare('SELECT body FROM store WHERE id=1').get().body);}
  commit(s,track={}){
    this.local.transaction(()=>{
      if(track.entry)this.local.entry(track.entry,track.author);
      for(const point of track.shifts||[])this.local.shift(point);
      s.version++;
      this.db.prepare('UPDATE store SET body=? WHERE id=1').run(JSON.stringify(s));
    });
  }
  ingestReading(sample){
    const point=this.load().lib.sites.find(p=>p.id===sample?.point);
    return this.local.ingest(point,sample);
  }
  async collect(){
    if(!this.readSensors||this.collecting||this.local.closed)return;
    this.collecting=true;
    try{
      const bindings=this.load().lib.sites.flatMap(site=>(site.sensors||[])
        .filter(s=>!s.paused&&s.source&&site.enabled.includes(destination(s.field)?.journal))
        .map(s=>({point:site.id,source:s.source})));
      if(!bindings.length)return;
      const batch=await this.readSensors(bindings,{signal:AbortSignal.timeout(15000)});
      if(this.local.closed)return;
      if(!Array.isArray(batch))throw Error('batch');
      let failed=false;
      for(const sample of batch){
        try{this.ingestReading(sample);}catch{failed=true;}
      }
      this.collectionError=failed?'Часть показаний не принята. Проверьте номер датчика, время и единицы измерения.':'';
    }catch{this.collectionError='Не удалось получить показания. Проверьте связь с оборудованием.';}
    finally{this.collecting=false;}
  }
  auth(username,password,setup){
    const s=this.load();
    check(short(username,60)&&short(password,250),'Введите логин и пароль.');
    if(setup){
      check(!s.users.length,'Администратор уже создан.');
      check(password.length>=10,'Придумайте пароль от 10 символов.');
      const u={id:randomUUID(),username:username.trim(),fullName:'Администратор',role:'admin',canEdit:true,
        assignedSites:s.lib.sites.map(p=>p.id),assignedJournals:ids,address:'',responsiblePersons:[],...digest(password)};
      s.users.push(u);this.commit(s);return u;
    }
    const u=s.users.find(v=>v.username===username.trim());
    const test=scryptSync(password,u?.salt||random(),64);
    check(u&&timingSafeEqual(test,Buffer.from(u.hash,'base64')),'Проверьте логин и пароль.',401);return u;
  }
  profiles(s,me){
    return {user:clean(me),users:me.role==='admin'?s.users.map(clean):[clean(me)]};
  }
  users(me,cmd){
    const s=this.load();check(actor(s,me).role==='admin');
    const old=s.users.find(u=>u.id===cmd.id);
    if(cmd.id)check(old,'Пользователь не найден.');
    if(cmd.remove){
      check(old&&old.id!==me.id&&old.role!=='admin');
      s.users=s.users.filter(u=>u.id!==old.id);delete s.bindings[old.id];delete s.lib.routes[old.id];
    }else{
      const data=cmd.profile;
      check(short(data.username,60)&&short(data.fullName),'Укажите имя и логин.');
      check(!s.users.some(u=>u.id!==old?.id&&u.username===data.username.trim()),'Этот логин уже занят.');
      check(['admin','user'].includes(data.role)&&(old?.id!==me.id||data.role==='admin'));
      check(Array.isArray(data.assignedSites)&&data.assignedSites.every(p=>s.lib.sites.some(x=>x.id===p)));
      check(Array.isArray(data.assignedJournals)&&data.assignedJournals.every(j=>s.lib.sites.some(p=>idsFor(p).includes(j))));
      check(old&&!data.password || (short(data.password,250)&&data.password.length>=10),'Пароль должен содержать не менее 10 символов.');
      const u={id:old?.id||randomUUID(),fullName:data.fullName.trim(),username:data.username.trim(),role:data.role,
        assignedSites:data.assignedSites,assignedJournals:data.assignedJournals,canEdit:data.canEdit===true,
        address:String(data.address||'').slice(0,200),responsiblePersons:data.responsiblePersons.filter(x=>short(x)),
        ...(data.password?digest(data.password):{hash:old.hash,salt:old.salt})};
      s.users=[...s.users.filter(o=>o.id!==u.id),u];
    }
    const shifts=this.refreshShifts(s);
    this.commit(s,{shifts});
    if(old){
      for(const ch of ['tg','max','mail']){
        const id=ch+'/'+old.id;
        this.dialogs.delete(id);
        this.pairs.delete(old.id+'/'+ch);
      }
    }
    return this.profiles(s,s.users.find(u=>u.id===me.id));
  }
  refreshShifts(s){
    const shifts=[],now=this.now();
    s.lib.sites=s.lib.sites.map(p=>{
      const next=reconcileShift(p,s.users,now);
      if(next!==p)shifts.push(next);
      return next;
    });
    return shifts;
  }
  advance(s=this.load()){
    const shifts=this.refreshShifts(s);
    if(shifts.length)this.commit(s,{shifts});
    return s;
  }
  view(me,since,authenticatedState){
    const s=this.advance(authenticatedState);
    me=actor(s,me);
    const unchanged=since?.user===me.id&&since.version===s.version;
    const admin=me.role==='admin',visible=s.lib.sites.filter(p=>userAllowed(me,p));
    // Readings, connection status and queue receipts can change between library writes.
    // A client with the current version already has the forms and entries for this account.
    const sites=visible.map(p=>({...(unchanged?{id:p.id}:{...p,...(!admin?{shiftHistory:undefined}:{}),
      enabled:p.enabled.filter(j=>canUse(me,p,j)),customJournals:p.customJournals?.filter(j=>admin||canUse(me,p,j.id)),
      ...(p.schedule?{schedule:{...p.schedule,rules:p.schedule.rules.filter(r=>admin||canUse(me,p,r.journal))}}:{})}),
      sensors:this.local.latest(p).filter(sensor=>admin||canUse(me,p,destination(sensor.field)?.journal))
        .map(sensor=>admin?sensor:{id:sensor.id,name:sensor.name,field:sensor.field,minutes:sensor.minutes,paused:sensor.paused,
          generation:sensor.generation,source:'',hasSource:!!sensor.source,latest:sensor.latest}),
      sync:admin?this.local.summary(p.id):undefined,collector:!!this.readSensors||p.folderEnabled===true,
      folder:admin?this.folder.status(p):undefined,folderEnabled:undefined,
      sensorError:admin?this.collectionError||'':undefined}));
    const templates=unchanged?undefined:Object.fromEntries(Object.entries(s.lib.templates).filter(([k])=>sites.some(p=>p.enabled.some(j=>k===p.id+':'+j))));
    const entries=unchanged?undefined:s.lib.entries.filter(e=>sites.some(p=>p.id===e.point&&p.enabled.includes(e.journal))&&(admin||!e.archived))
      .map(e=>admin?e:{...e,history:e.history.map(()=>({time:'',author:'',verb:''}))});
    const bound={};
    for(const u of (admin?s.users:[me]))bound[u.id]=Object.keys(s.bindings[u.id]||{}).filter(c=>this.linked(s,u,c));
    const providers={};
    for(const c of ['tg','max','mail']){
      providers[c]=this.channels.status(c,admin);
    }
    return {unchanged,lib:unchanged?{sites}:{sites,entries,templates,routes:admin?s.lib.routes:{[me.id]:enabledRoute(s,me)}},
      version:s.version,bound,providers,now:this.now().toISOString(),...this.profiles(s,me)};
  }
  saveEntry(s,me,payload){
    const {id,point,journal,block,values,archived}=payload,site=s.lib.sites.find(p=>p.id===point);
    check(site&&canWrite(me)&&canUse(me,site,journal)&&safeId(id));
    const b=blockById(site,journal,block);check(b&&values);
    const old=s.lib.entries.find(e=>e.id===id);
    const archiveAction=old&&!!archived!==!!old.archived;
    const template=schema(site,journal);
    if(template&&!archiveAction)check(template===payload.schema,'Бланк изменился. Откройте его заново.',409);
    if(payload.slot){
      const current=plan(site,s.lib.entries,this.now());
      const slot=current.slots.find(t=>!t.filled&&t.key===payload.slot);
      check((payload.task===undefined||payload.task===payload.slot)&&!old&&slot&&slot.journal===journal&&slot.block===block&&slot.date===values.date&&slot.time===values.planned&&current.onDuty?.user===me.id,
        'Задание уже закрыто или смена завершена.',409);
    }
    check(!old||old.journal===journal&&old.point===point&&old.block===block);
    check(!old||old.history.length===payload.previous,'Запись уже изменена. Откройте её заново.',409);
    if(archived||old?.archived)check(old&&(archived||me.role==='admin'));
    const record=archiveAction?{...old.values}:{};
    if(!archiveAction)for(const f of [...b.fields,{key:'planned',kind:'time',label:'Время по графику'}]){
      const raw=values[f.key]??'';check(typeof raw==='string');
      const issue=inputError(f,raw);check(!issue,f.label+' — '+issue);
      if(f.key!=='planned'||raw)record[f.key]=raw.trim();
    }
    const {task,error}=resolveTask(site,s.lib.entries,{id,point,journal,block,values:record,archived,task:payload.slot??payload.task});
    check(!error,error,409);
    const verb=archived?'Запись в архиве':old?.archived?'Запись восстановлена':old?'Запись изменена':'Запись добавлена';
    const change={time:this.now().toISOString(),author:me.fullName,verb,previous:old?.values,previousSources:old?.sources,previousTask:old?.task};
    const sources=this.local.entrySources(site,journal,block,record,payload.sourceIds,old);
    const updated={id,point,journal,block,values:record,task,archived:!!archived,history:[change,...(old?.history||[])],
      ...(Object.keys(sources).length?{sources}:{})};
    s.lib.entries=[updated,...s.lib.entries.filter(e=>e.id!==id)];
    return updated;
  }
  write(me,cmd){
    const s=this.load(),lib=s.lib;
    me=actor(s,me);
    const site=lib.sites.find(p=>p.id===cmd.site);
    const admin=me.role==='admin',track={};
    if(cmd.type==='entry'){
      track.entry=this.saveEntry(s,me,cmd.data);track.author=me.id;
    }else if(cmd.type==='shift'){
      check(site&&canManageShift(site,me));
      const p=plan(site,lib.entries,this.now());
      if(cmd.start){
        check(p.active||p.minute<p.begin,'Точка уже закрыта. Проверьте расписание.');
        const running=site.shift?.day===p.day&&!site.shift?.ended;
        check(!running||site.shift.auto||!s.users.some(u=>u.id===site.shift.user&&canManageShift(site,u)),'Смена уже открыта. Обновите список.');
        Object.assign(site,changeShift(site,me,this.now()));
      }else{
        check(site.shift?.day===p.day&&!site.shift.ended&&(site.shift.user===me.id||admin),'Смена недоступна.');
        site.shift.ended=this.now().toISOString();
      }
      track.shifts=[site];
    }else{
      check(admin||(cmd.type==='route'&&cmd.uid===me.id&&canWrite(me)),'Только для администратора.',403);
      check(s.version===cmd.version,'Данные обновились. Проверьте изменения и повторите сохранение.',409);
      if(cmd.type==='route'){
        check(s.users.some(u=>u.id===cmd.uid)&&Object.hasOwn(channels,cmd.channel));
        lib.routes[cmd.uid]=cmd.channel;
      }else if(cmd.type==='readingFolder'){
        check(site&&typeof cmd.enabled==='boolean');
        const issue=this.folder.configure(site,cmd.enabled);check(!issue,issue);
      }else if(cmd.type==='sensor'){
        check(site&&cmd.sensor&&safeId(cmd.sensor.id));
        const sensors=site.sensors||[],old=sensors.find(d=>d.id===cmd.sensor.id);
        const rest=sensors.filter(d=>d.id!==cmd.sensor.id);
        if(cmd.remove){
          check(old,'Привязка уже удалена.');
          site.sensors=rest;
        }else{
          const issue=sensorError(cmd.sensor,sensors,site.enabled);check(!issue,issue);
          const device=normalizeSensor(cmd.sensor);
          const same=old&&old.source===device.source&&old.field===device.field&&old.paused===device.paused;
          site.sensors=[...rest,{...device,generation:same?old.generation:randomUUID(),since:same?old.since:this.now().toISOString()}];
        }
      }else if(cmd.type==='settings'){
        check(site);
        const err=validateSchedule(cmd.schedule,idsFor(site));check(!err,err);
        site.schedule=cmd.schedule;
      }else if(cmd.type==='custom'){
        check(site&&Array.isArray(cmd.enabled));
        const reserved=lib.sites.filter(p=>p.id!==site.id).flatMap(p=>p.customJournals?.map(j=>j.id)||[]);
        const previous=site.customJournals||[];
        const forms=cmd.form?previous.some(j=>j.id===cmd.form.id)?
          previous.map(j=>j.id===cmd.form.id?cmd.form:j):[cmd.form,...previous]:cmd.customJournals??previous;
        const err=validateCustomJournals(forms,previous,reserved,journals.map(j=>j.title));
        check(!err,err);
        site.customJournals=forms;
        const valid=idsFor(site);
        check(cmd.enabled.every(j=>valid.includes(j))&&ids.every(id=>site.enabled.includes(id)===cmd.enabled.includes(id)));
        site.enabled=[...new Set(cmd.enabled)];
        track.shifts=this.refreshShifts(s);
      }else if(cmd.type==='site'){
        const d=cmd.data;
        const existing=lib.sites.find(p=>p.id===d.id);
        const available=existing?idsFor(existing):ids;
        check(safeId(d.id)&&short(d.name,80)&&Array.isArray(d.enabled)&&d.enabled.every(j=>available.includes(j)));
        const current={id:d.id,name:d.name,lead:String(d.lead||'').slice(0,100),address:String(d.address||'').slice(0,240),enabled:d.enabled};
        if(existing)Object.assign(existing,current);
        else lib.sites.push(current);
        track.shifts=this.refreshShifts(s);
      }else if(cmd.type==='print'){
        check(site&&site.enabled.includes(cmd.journal)&&typeof cmd.cfg.title==='string'&&['landscape','portrait'].includes(cmd.cfg.orientation));
        check(!cmd.cfg.logo||/^data:image\/(png|jpeg|webp);base64,/.test(cmd.cfg.logo));
        lib.templates[site.id+':'+cmd.journal]=cmd.cfg;
      }else check(false);
    }
    this.commit(s,track);return this.view(me);
  }
  linked(s,u,c){
    const link=s.bindings[u.id]?.[c];
    const client=this.clients.get(c);
    return link&&client&&link.bot===(client.botId||client.account)?link.uid:null;
  }
  async configure(user,c,config){
    check(actor(this.load(),user).role==='admin'&&['tg','max','mail'].includes(c));
    await this.channels.configure(c,config);
  }
  async pair(user,c,email){
    const client=this.clients.get(c);
    check(client,'Канал ещё не подключён.');
    const mail=c==='mail',key=user.id+'/'+c;
    if(mail)check(/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)&&email.length<=200,'Проверьте адрес почты.');
    const last=this.pairs.get(key);
    check(!mail||!last||last.expires<=Date.now()+540000,'Новый код можно запросить через минуту.');
    const code=mail?String(randomInt(100000,1000000)):randomBytes(8).toString('hex');
    const req={user:user.id,code,c,client,email,tries:0,expires:Date.now()+600000};
    this.pairs.set(key,req);
    if(mail){
      try{await client.send(email,'Код подтверждения для «ОстроГорячо» — '+code+'. Срок действия 10 минут.');}
      catch{this.pairs.delete(key);check(false,'Не удалось передать письмо. Проверьте настройки почты.');}
    }
    return {code:mail?'':code,account:client.account};
  }
  complete(req,uid){
    const s=this.load(),c=req.c;
    check(s.users.some(u=>u.id===req.user)&&req.client===this.clients.get(c)&&req.expires>Date.now());
    check(!s.users.some(u=>u.id!==req.user&&this.linked(s,u,c)===uid),'Этот адрес уже связан с другим пользователем.');
    s.bindings[req.user]??={};
    s.bindings[req.user][c]={uid,bot:req.client.botId||req.client.account};
    this.dialogs.delete(c+'/'+req.user);
    this.pairs.delete(req.user+'/'+c);
    this.commit(s);
  }
  confirm(user,code){
    const req=this.pairs.get(user.id+'/mail');
    check(req&&req.expires>Date.now()&&++req.tries<=5&&code===req.code,'Код неверный или устарел.');
    this.complete(req,req.email.toLowerCase());
  }
  unlink(user,c){
    check(['tg','max','mail'].includes(c));
    const s=this.load();if(s.bindings[user.id])delete s.bindings[user.id][c];
    this.dialogs.delete(c+'/'+user.id);
    this.pairs.delete(user.id+'/'+c);
    if(s.lib.routes[user.id]===c)s.lib.routes[user.id]='web';
    this.commit(s);
  }
  tasks(s,c){
    const result=[];
    for(const site of s.lib.sites){
      const p=plan(site,s.lib.entries,this.now());
      const u=p.onDuty&&s.users.find(u=>u.id===p.onDuty.user);
      if(!canManageShift(site,u)||enabledRoute(s,u)!==c)continue;
      const to=this.linked(s,u,c);
      if(!to)continue;
      for(const slot of p.pending){
        if(!canUse(u,site,slot.journal))continue;
        result.push({site,slot,u,to,tid:key(p.day,slot),shift:p.onDuty.started,stage:reminderStage(p.minute-slot.due)});
      }
    }
    return result;
  }
  claimNotices(me,items){
    check(Array.isArray(items)&&items.length<=256);
    const requested=new Set(items.filter(k=>typeof k==='string'&&k.length<160));
    const s=this.advance();
    me=actor(s,me);
    const claims=[],retry=new Set(requested);
    this.local.transaction(()=>{
      for(const site of s.lib.sites){
        if(!canManageShift(site,me))continue;
        const today=plan(site,s.lib.entries,this.now());
        if(today.onDuty?.user!==me.id)continue;
        for(const slot of today.pending){
          if(!requested.has(slot.key)||!canUse(me,site,slot.journal))continue;
          const tid=key(today.day,slot),stage=reminderStage(today.minute-slot.due);
          const delivery=this.notifications.due(tid,stage,me.id,true);
          if(!delivery&&this.notifications.inFlight.has(tid+'#'+stage))continue;
          retry.delete(slot.key);
          if(delivery&&this.notifications.mark(tid,stage,me.id,'web'))
            claims.push({key:slot.key,shift:today.onDuty.started,...delivery});
        }
      }
    });
    return {claims,retry:[...retry]};
  }
  async tick(){
    if(this.busy||this.local.closed)return;
    this.busy=true;
    try{
      const current=this.now().getTime();
      for(const [id,until] of this.retries)if(until<=current)this.retries.delete(id);
      const s=this.advance();
      for(const [c,client] of this.clients){
        const sentTo=new Set();
        for(const candidate of this.tasks(s,c)){
          const {tid,to}=candidate;
          if(sentTo.has(to)||this.clients.get(c)!==client)continue;
          const now=this.now().getTime();
          const attempt=tid+'#'+candidate.stage+'#'+candidate.u.id+'#'+c;
          if((this.retries.get(attempt)||0)>now)continue;
          if(!this.notifications.due(tid,candidate.stage,candidate.u.id))continue;
          const fresh=this.tasks(this.load(),c).find(t=>t.tid===tid&&t.to===to&&t.u.id===candidate.u.id);
          if(!fresh)continue;
          const {site,slot,stage,u}=fresh;
          const delivery=this.notifications.due(tid,stage,u.id);
          if(!delivery)continue;
          const hash=encodeURIComponent(slot.key);
          const links=this.base&&(c==='mail'||this.base.startsWith('https://'))?[{label:'Открыть форму',url:this.base+'/#form='+hash},{label:'Заполнить с ботом',url:this.base+'/#chat='+hash}]:[];
          const ref=code(tid);
          const message=reminder(site.name,title(slot,site),slot.time,delivery.again)+
            (c==='mail'?'':'\n\nЧтобы заполнить здесь, отправьте команду\n/fill_'+ref)+
            (!this.base.startsWith('https://')?'\nНа компьютере с программой откройте «Бот» → «Моя смена». Локальные ссылки работают только на этом компьютере.':'');
          sentTo.add(to);
          const ticket=tid+'#'+stage;
          this.notifications.inFlight.set(ticket,u.id);
          try{
            await client.send(to,message,links);
            if(this.local.closed)return;
            this.local.transaction(()=>this.notifications.mark(tid,stage,u.id,c));
            this.retries.delete(attempt);this.issues.delete(c);
          }catch{
            if(this.clients.get(c)!==client)continue;
            this.issues.set(c,'Не удалось доставить напоминание. Повторим попытку.');
            this.retries.set(attempt,now+60000);
          }finally{this.notifications.inFlight.delete(ticket);}
        }
      }
    }finally{this.busy=false;}
  }
  async receive(c,client,m){
    if(client!==this.clients.get(c)||!m.uid||!m.text)return;
    const source=c+'/'+client.botId;
    if(!this.db.prepare('INSERT OR IGNORE INTO inbox VALUES(?,?,?)').run(source,String(m.id),Date.now()).changes)return;
    const answer=async t=>{
      while(t.length>3750){
        const n=t.lastIndexOf('\n',3750);
        const length=n>0?n:3750;
        await client.send(m.uid,t.slice(0,length));
        t=t.slice(length).trimStart();
      }
      if(t)await client.send(m.uid,t);
    };
    const raw=m.text.trim().replace(/^\/fill_([a-f0-9]{8})$/i,'/fill $1'),pair=raw.match(/^(?:\/start\s+|\/link\s+)?([0-9a-f]{16})$/i);
    if(pair){
      const req=[...this.pairs.values()].find(x=>x.c===c&&x.client===client&&x.code===pair[1].toLowerCase()&&x.expires>Date.now());
      if(!req)return answer('Код недействителен. Запросите новый код на сайте.');
      try{this.complete(req,m.uid);}catch{return answer('Не удалось привязать аккаунт. Проверьте его на сайте.');}
      return answer('Личный чат подключён. Команда /today покажет незаполненные журналы вашей смены.');
    }
    const s=this.advance(),u=s.users.find(v=>this.linked(s,v,c)===m.uid);
    if(!u)return answer('Войдите на сайт и выберите «Бот» → «Каналы» → «Мой канал». Пришлите сюда одноразовый код.');
    if(enabledRoute(s,u)!==c)return answer('Для вас выбран другой канал. Измените его в разделе «Бот».');
    const list=this.tasks(s,c).filter(t=>t.u.id===u.id);
    const id=c+'/'+u.id;
    if(raw==='/cancel'){this.dialogs.delete(id);return answer('Черновик отменён.');}
    let draft=this.dialogs.get(id);
    if(raw.startsWith('/fill ')){
      const t=list.find(t=>code(t.tid)===raw.slice(6).trim());
      if(!t)return answer('Проверка уже выполнена или смена завершена.');
      draft={tid:t.tid,shift:t.shift,schema:schema(t.site,t.slot.journal),answers:[],expires:Date.now()+3600000};
      this.dialogs.set(id,draft);
    }else if(!draft||raw==='/today'||raw==='/start'){
      const menu=list.map(t=>t.site.name+' · '+t.slot.time+' · '+title(t.slot,t.site)+'\n/fill_'+code(t.tid));
      return answer(menu.length?('Ждут заполнения\n'+menu.slice(0,12).join('\n\n')):'Сейчас нет незаполненных заданий вашей смены.');
    }
    const job=list.find(t=>t.tid===draft.tid&&t.shift===draft.shift);
    if(!job||draft.schema!==schema(job.site,job.slot.journal)||draft.expires<Date.now()){
      this.dialogs.delete(id);return answer('Проверка уже закрыта или черновик устарел. Новые задания — /today');
    }
    const {slot,site}=job,fields=questions(blockById(site,slot.journal,slot.block).fields);
    const info=site.name+' · '+title(slot,site)+'\n'+dateLabel(slot.date)+' · по графику '+slot.time;
    const values=()=>Object.fromEntries(fields.map((f,i)=>[f.key,draft.answers[i]]));
    const next=(auto=true)=>{
      if(auto&&fields[draft.answers.length]&&managerField(fields[draft.answers.length]))draft.answers.push(u.fullName);
      const i=draft.answers.length;
      const f=fields[i];
      if(!f)return answer(info+'\n'+fields.map((f,i)=>f.label+' — '+(displayValue(draft.answers[i])||'—')).join('\n')+'\n\nСохранить? /save — да, /back — назад, /cancel — отменить.');
      return answer((i?'':info+'\n')+(i+1)+' из '+fields.length+' · '+f.label+
        (f.kind==='time'?' (ЧЧ:ММ)':f.kind==='date'?' (ДД.ММ.ГГГГ)':f.kind==='datetime-local'?' (ДД.ММ.ГГГГ ЧЧ:ММ)':'')+
        (draft.schema&&f.hint?'\nНапример, '+f.hint:'')+
        (equipmentLimit(slot.journal,f.key)?'\nПо бланку '+equipmentLimit(slot.journal,f.key)+'. Введите показание прибора.':'')+
        (managerField(f)?'\nУправляющий на смене — '+u.fullName+'. Введите имя или отправьте /skip, чтобы оставить поле пустым.':'')+
        (f.options?'\n'+f.options.map((o,n)=>(n+1)+'. '+o).join('\n'):'')+'\n'+
        (f.required?'Обязательное поле. ':'/skip — пропустить. ')+(i?'/back — назад. ':'')+'/cancel — отменить.');
    };
    if(raw.startsWith('/fill '))return next();
    if(raw==='/back'){draft.answers.pop();return next(false);}
    if(draft.answers.length===fields.length){
      if(raw!=='/save'&&raw.toLowerCase()!=='подтвердить')return next();
      const entry=this.saveEntry(s,u,{id:randomUUID(),point:site.id,journal:slot.journal,block:slot.block,
        slot:slot.key,task:slot.key,schema:draft.schema,values:{...values(),date:slot.date,planned:slot.time}});
      this.commit(s,{entry,author:u.id});this.dialogs.delete(id);
      return answer('Запись сохранена. Напоминаний по этой проверке больше не будет.');
    }
    const f=fields[draft.answers.length];
    if(raw.startsWith('/')&&raw!=='/skip')return next();
    const text=raw==='/skip'?'':normalizeAnswer(f,raw);
    const error=inputError(f,text);
    if(error)return answer(error+'. Попробуйте ещё раз. '+f.label);
    draft.answers.push(text);return next();
  }
  async poll(c,client){
    const name=c+'/'+client.botId;
    let cursor=JSON.parse(this.db.prepare('SELECT seen FROM cursors WHERE provider=?').get(name)?.seen||'null');
    while(this.running&&this.clients.get(c)===client){
      try{
        const result=await client.poll(cursor);
        if(!this.running||this.clients.get(c)!==client)return;
        if(this.issues.get(c)==='Бот не получает ответы. Проверьте доступ к сервису.')this.issues.delete(c);
        for(const m of result.list){
          try{await this.receive(c,client,m);}
          catch{
            if(!this.running||this.clients.get(c)!==client)return;
            this.issues.set(c,'Проверьте подключение и повторите команду.');
          }
        }
        cursor=result.cursor??cursor;
        if(cursor!=null)this.db.prepare('INSERT OR REPLACE INTO cursors VALUES (?,?)').run(name,JSON.stringify(cursor));
        await new Promise(resolve=>setTimeout(resolve,700));
      }catch{
        if(!this.running||this.clients.get(c)!==client)return;
        this.issues.set(c,'Бот не получает ответы. Проверьте доступ к сервису.');
        await new Promise(resolve=>setTimeout(resolve,8000));
      }
    }
  }
  start(){
    this.running=true;
    for(const [c,client] of this.clients)if(client.poll)void this.poll(c,client);
    this.channels.start();
    const cycle=()=>{
      void this.tick().catch(()=>console.error('Не удалось выполнить проверку расписания.'));
      void this.collect();
      void this.folder.collect();
      void this.local.drain();
    };
    cycle();this.timer=setInterval(cycle,10000);
  }
  stop(){this.running=false;this.local.closed=true;clearInterval(this.timer);this.channels.stop();this.clients.clear();this.db.close();}
}
