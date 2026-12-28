import { useState, useEffect } from 'react';
import { ArrowRight, Bell, Bot, CheckCircle2, Clock, ListChecks, MessagesSquare, Play, Settings2, UserCheck } from 'lucide-react';
import { channels, reminderHeading, type Channel } from '../bot/conversation.ts';
import { clock, defaultSchedule, plan, changeShift, carryShift, type Schedule, type Slot } from '../bot/plan.ts';
import {canManageShift} from '../bot/duty.ts';
import { journals,journalsFor, type Data } from './journals';
import { useAuth } from './AuthContext';
import { connected } from './api';
import { type Site, type Library, type BotMeta, pretty } from './model';
import ScheduleEditor from './ScheduleEditor';
import { Connections } from './Connections';
import EntryEditor from './EntryEditor';
import StepForm from './StepForm';

type Props={
  site:Site;lib:Library;status:BotMeta;accept:(data:any)=>void;now:Date;
  save:(v:Library,cmd:Record<string,unknown>)=>Promise<boolean>;
  toast:(s:string)=>void;start:(slot:Slot,step:boolean)=>void;
};
export function slotName(slot:Slot,site:Site){
  const j=journalsFor(site).find(x=>x.id===slot.journal);
  if(!j)return 'Журнал';
  return [j.title,j.blocks.find(b=>b.id===slot.block)?.name].filter(Boolean).join(' · ');
}
// Only this isolated exercise creates sample readings. Its finish callback never writes to the library.
function trialReadings():Data{
  const sample=(min:number,max:number)=>((min*10+Math.floor(Math.random()*((max-min)*10+1)))/10).toFixed(1).replace('.',',');
  return {fridge1:sample(0,5),fridge2:sample(0,5),freezer:sample(-23,-18),saladette:sample(1,6),drinks:sample(3,14)};
}
function Trial({site,channel}:{site:Site;channel:Channel}){
  const [offset,move]=useState(0);
  const [filled,set]=useState<number|null>(null);
  const [session,start]=useState<{mode:'step'|'form';readings:Data}>();
  const open=(mode?:'step'|'form')=>start(mode?{mode,readings:trialReadings()}:undefined);
  const [scenario,choose]=useState<'auto'|'early'|'late'>('auto');
  const managers=['Анна','Иван'].map((fullName,i)=>({id:String(i),fullName,role:'user',canEdit:true,assignedSites:[site.id]}));
  const sample=journals.find(j=>j.id===1)!;
  const demoTime=new Date(Date.UTC(2026,0,12,6,offset));
  const blank={id:site.id,name:site.name,enabled:[1],schedule:{...defaultSchedule,rules:[{journal:1,block:'main',mode:'at' as const,at:'09:00',offset:0,days:[1]}]}};
  const last=changeShift(blank,managers[0],new Date('2026-01-11T06:00:00Z'));
  const morning=scenario==='early'?changeShift(last,managers[1],new Date('2026-01-12T05:55:00Z')):last;
  const first=carryShift(morning,managers,new Date('2026-01-12T06:00:00Z'));
  const demoSite=scenario==='late'?changeShift(first,managers[1],new Date('2026-01-12T06:10:00Z')):first;
  const trial=plan(demoSite,filled!==null?[{id:'sample',point:site.id,journal:1,block:'main',values:{date:'2026-01-12',planned:'09:00'}}]:[],demoTime);
  const slot=trial.slots[0];
  const finish=(_:Data)=>{set(offset);open(undefined)};
  return <section className="botBlock trial">
    <h2>Проверить без отправки</h2>
    <p className="botHelp">Вчера работала Анна. Сегодня точка открывается в 09:00. Выберите, что произошло утром. Пример не меняет смену, расписание и записи.</p>
    <label className="field"><span>Кто открыл смену сегодня</span>
      <select value={scenario} onChange={e=>{
        const value=e.target.value as typeof scenario;
        choose(value);move(value==='late'?30:0);set(null);
      }}>
        <option value="auto">Никто не открыл смену к 09:00</option>
        <option value="early">Иван открыл смену заранее в 08:55</option>
        <option value="late">Иван принял смену в 09:10 после автооткрытия</option>
      </select>
    </label>
    <p className="botHelp">{scenario==='late'?'В 09:00 бот открыл смену за Анну и напомнил ей. В 09:10 Иван принял смену.':trial.onDuty?.auto?'В 09:00 бот автоматически открыл смену за Анну.':'Иван уже на смене. Анне ничего не придёт.'}</p>
    <div className="demoClock"><Clock/><b>{clock(trial.minute)}</b><span>{trial.onDuty?.name} · {channels[channel]} · только пример</span></div>
    {!trial.pending.length?<div className="botTalk"><CheckCircle2/><strong>{filled===30?'Пример заполнен. По этому заданию больше не будет напоминаний.':offset?'Повтор отменён. Журнал уже заполнен.':'Пример заполнен. Повторное напоминание не понадобится.'}</strong></div>:
      <div className="botTalk"><Bot/><div>{reminderHeading(site.name,sample.title,slot.time,offset>0)}В примере я подставлю случайные температуры и имя управляющего. Вы сможете изменить их до подтверждения.
        <div className="botActions"><button className="btn primary" onClick={()=>open('step')}><MessagesSquare/>Заполнить с ботом</button>
        <button className="btn" onClick={()=>open('form')}>Открыть форму</button></div>
      </div></div>}
    <div className="botActions">{!offset&&<button className="btn" onClick={()=>move(30)}>Перейти на 30 минут вперёд<ArrowRight/></button>}
      <button className="link" onClick={()=>{choose('auto');move(0);set(null)}}>Начать заново</button></div>
    {session?.mode==='step'&&<StepForm j={sample} slot={slot} site={site.name} manager={trial.onDuty?.name} close={()=>open()} finish={finish} trial={session.readings}/>}
    {session?.mode==='form'&&<EntryEditor initial="main" journal={sample} point={site.name} manager={trial.onDuty?.name} slot={slot} close={()=>open()} submit={finish} trial={session.readings}/>}
  </section>
}

export default function BotPage({site,lib,status,save,accept,now,toast,start}:Props){
  const {currentUser,isAdmin,users}=useAuth();
  const me=currentUser!;
  const [section,go]=useState(()=>location.hash==='#bot-test'?'Проверить бота':'Моя смена');
  useEffect(()=>{
    if(location.hash==='#bot-test')history.replaceState(null,'',location.href.split('#')[0]);
  },[]);
  const p=plan(site,lib.entries,now);
  const s=site.schedule||defaultSchedule;
  const who=site.shift?.day===p.day&&!site.shift.ended&&p.minute<p.end?site.shift:null;
  const mine=who?.user===me.id;
  const orphan=who&&(isAdmin||!connected)&&!canManageShift(site,users.find(u=>u.id===who.user));
  const released=!who&&site.shift?.day===p.day&&site.shift.released;
  const route=lib.routes?.[me.id]||'web';
  const canStart=canManageShift(site,me)&&(p.active||p.minute<p.begin)&&(!who||who.auto||orphan);
  const list=p.slots.filter(t=>isAdmin||me.assignedJournals.includes(t.journal));
  const tabs=[['Моя смена',UserCheck],...(isAdmin?[['Расписание',Clock] as const]:[]),['Каналы',Settings2],['Проверить бота',Play]] as const;
  async function change(next:Site,cmd:Record<string,unknown>,message:string){
    const done=await save({...lib,sites:lib.sites.map(o=>o.id===next.id?next:o)},{...cmd,site:site.id});
    if(done)toast(message);return done;
  }
  async function shift(begin:boolean){
    if(!begin&&!confirm('Завершить смену? Напоминания на сегодня прекратятся.'))return;
    if(begin&&who?.auto&&!mine&&!confirm('Принять смену? Следующие напоминания будут приходить вам.'))return;
    const updated=begin?changeShift(site,me,now):{...site,shift:{...who!,ended:now.toISOString()}};
    await change(updated,{type:'shift',start:begin},begin?'Смена открыта':'Смена завершена');
  }
  const schedule=(schedule:Schedule)=>change({...site,schedule},{type:'settings',schedule},'Расписание сохранено');
  async function choose(uid:string,channel:Channel){
    const result=await save({...lib,routes:{...lib.routes,[uid]:channel}},{type:'route',uid,channel});
    if(result)toast('Канал выбран');return result;
  }
  return <div className="content botPage">
    <div className="pageHead"><div><h1>Бот напоминаний</h1><p>{site.name} · {pretty(p.local.date)} · {clock(p.minute)} по времени точки</p></div>
      {section!=='Проверить бота'&&<button className="btn" onClick={()=>go('Проверить бота')}><Play/>Проверить без отправки</button>}
    </div>
    <div className="botTabs">{tabs.map(([name,Icon])=><button key={name} onClick={()=>go(name)} aria-pressed={section===name}><Icon/>{name}</button>)}</div>
    {section==='Моя смена'&&<>
      <section className="botBlock">
        <div className="botRow">
          <div className="glyph area-Контроль"><UserCheck/></div>
          <div className="botMain">
            <h2>{who?(mine?'Вы на смене':who.name):released&&p.minute<p.end?'Смена свободна':p.minute>=p.end||site.shift?.day===p.day&&site.shift.ended?'Смена завершена':'Смена не открыта'}</h2>
            <p>{s.open} – {s.close} · {who?.auto?'Смену открыл бот':who?'Смену открыл управляющий':'Часы работы точки'}</p>
          </div>
          {canStart&&<button className="btn primary" onClick={()=>shift(true)}>{who?(mine?'Подтвердить смену':'Принять смену'):'Начать смену'}</button>}
          {who&&(mine||isAdmin)&&<button className="btn" onClick={()=>shift(false)}>Завершить смену</button>}
        </div>
        <p className="botHelp">Если к открытию никто не начнёт смену, бот назначит последнего управляющего этой точки. Другой управляющий сможет принять смену. Для первого назначения откройте смену вручную.</p>
        <div className="hint"><Bell/>Напоминание приходит в назначенное время и ещё раз через 30 минут, если записи всё ещё нет. Только управляющему на смене.</div>
        {(orphan||released)&&p.minute<p.end&&<p className="caution">Права предыдущего управляющего изменились. Начните смену, чтобы получать напоминания.</p>}
        {route!=='web'&&!status.bound[me.id]?.includes(route)&&<button className="link" onClick={()=>go('Каналы')}>Канал «{channels[route]}» ещё не подключён. Настроить</button>}
      </section>
      <section className="botBlock">
        <div className="sectionLine"><h2>Задания смены</h2><strong>{list.filter(t=>t.filled).length} из {list.length} выполнено</strong></div>
        {!list.length&&<div className="noTasks"><ListChecks/><h3>На этот день проверок нет</h3>
          <p>Проверки появятся после настройки времени и дней недели.</p>
          {isAdmin&&<button className="btn primary" onClick={()=>go('Расписание')}>Настроить расписание</button>}</div>}
        {list.map(t=><div key={t.key} className="botRow">
          <b>{t.time}</b><div className="botMain"><strong>{slotName(t,site)}</strong>
            <p className={t.filled?'good':''}>{t.filled?'Заполнено':!p.active&&p.minute>=p.end?'Рабочий день завершён':t.due<=p.minute?'Ждёт записи':'По графику'}</p></div>
          {!t.filled&&mine&&p.active&&canManageShift(site,me)&&<div className="botActions">
            <button className="btn" onClick={()=>start(t,false)}>Открыть форму</button>
            <button className="btn primary" onClick={()=>start(t,true)}><Bot/>Заполнить с ботом</button>
          </div>}
        </div>)}
      </section>
      {isAdmin&&site.shift&&<section className="botBlock"><h2>История смен</h2>{[site.shift,...site.shiftHistory||[]].slice(0,20).map((w,i)=>
        <div className="botRow" key={i}><div className="botMain"><strong>{pretty(w.day)} · {w.name}</strong>
          <p>{w.auto?'Открыто автоматически':'Открыто вручную'} · {new Date(w.started).toLocaleTimeString('ru-RU',{timeZone:s.zone,hour:'2-digit',minute:'2-digit'})}
          {w.released?' · доступ отозван':w.ended?' · завершено или передано':''}</p></div></div>)}</section>}
    </>}
    {isAdmin&&section==='Расписание'&&<ScheduleEditor site={site} save={schedule}/>}
    {section==='Каналы'&&<Connections status={status} accept={accept} routes={lib.routes||{}} route={choose}/>}
    {section==='Проверить бота'&&<Trial site={site} channel={route}/>}
    {!connected&&<p className="footnote">Демонстрация в браузере. Для фоновых напоминаний откройте программу «Открыть журналы.cmd».</p>}
  </div>
}
