// Both the cabinet and the delivery process use the same local business day and slot matching.
export type Rule = {
  journal:number; block:string; mode:'at'|'afterOpen'|'beforeClose'; at:string; offset:number; days:number[];
};
export type Schedule = {
  zone:string; open:string; close:string; rules:Rule[];
};
export type Shift = { day:string; user:string; name:string; started:string; ended?:string; auto?:boolean; released?:boolean };
export type PlanSite = {id:string; name:string; enabled:number[]; schedule?:Schedule; shift?:Shift; shiftHistory?:Shift[]};
// A key points to a single check. Null opts out. Only historical rows omit task.
export type PlanEntry = {id:string; point:string; journal:number; block:string; archived?:boolean; values:Record<string,string>; task?:string|null};
export type Slot = {key:string; journal:number; block:string; due:number; time:string; date:string; filled?:string};
export const defaultSchedule:Schedule={zone:'Europe/Moscow',open:'09:00',close:'22:00',rules:[]};
export const validClock=(s:string)=>typeof s==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export function minutes(time:string) { const [h,m]=time.split(':').map(Number);return h*60+m; }
const pad=(n:number)=>String(n).padStart(2,'0');
export const clock=(minute:number)=>pad(Math.floor(minute%1440/60))+':'+pad(minute%60);
export const nextDate=(d:string,n:number)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const formats = new Map<string,Intl.DateTimeFormat>();
export function atLocation(zone:string,now:Date){
  let formatter=formats.get(zone);
  if(!formatter){
    formatter=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    formats.set(zone,formatter);
  }
  const p=Object.fromEntries(formatter.formatToParts(now).map(({type,value})=>[type,value]));
  return {date:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)};
}
export function range(s:Schedule){
  const begin=minutes(s.open), end=minutes(s.close);
  return {begin,end:end<=begin?end+1440:end};
}
export function dueMinute(s:Schedule,r:Rule){
  const {begin,end}=range(s);
  if(r.mode==='afterOpen')return begin+r.offset;
  if(r.mode==='beforeClose')return end-r.offset;
  const t=minutes(r.at);
  return end>=1440&&t<begin?t+1440:t;
}
export function validateSchedule(s:Schedule,enabled:number[]){
  if(!s||!validClock(s.open)||!validClock(s.close)||!Array.isArray(s.rules)||s.rules.length>128)
    return 'Проверьте время работы и список напоминаний.';
  try{ if(!s.zone)return 'Выберите часовой пояс.'; atLocation(s.zone,new Date()); } catch{ return 'Выберите часовой пояс.'; }
  const {begin,end}=range(s);
  const keys=new Set<string>();
  for(const r of s.rules){
    // Built-in and user-defined journals have one main block, except pizza.
    if(!r||!Number.isSafeInteger(r.journal)||!enabled.includes(r.journal)||
      !(r.journal===12?['dough','bake'].includes(r.block):r.block==='main'))return 'Выберите доступный журнал и раздел.';
    if(!['at','afterOpen','beforeClose'].includes(r.mode)||!validClock(r.at)||!Number.isInteger(r.offset)||r.offset<0||r.offset>=1440)
      return 'Укажите время проверки или число минут от 0 до 1439.';
    if(!Array.isArray(r.days)||!r.days.length||r.days.some(d=>!Number.isInteger(d)||d<1||d>7))return 'Выберите дни недели.';
    const due=dueMinute(s,r);
    if(due<begin||due>=end)return 'Проверка должна быть в рабочее время, до закрытия точки.';
    for(const d of r.days){
      const k=[d,r.journal,r.block,due].join('/');
      if(keys.has(k))return 'Для этого журнала уже есть проверка в это время. Сверьте дни недели.';
      keys.add(k);
    }
  }
  return '';
}
function daySlots(site:PlanSite,day:string):Slot[]{
  const s=site.schedule||defaultSchedule;
  const weekday=new Date(day+'T00:00:00Z').getUTCDay()||7;
  return s.rules.filter(r=>site.enabled.includes(r.journal)&&r.days.includes(weekday)).map(r=>{
    const due=dueMinute(s,r),date=due>=1440?nextDate(day,1):day;
    return {key:[site.id,day,r.journal,r.block,due].join('/'),journal:r.journal,block:r.block,time:clock(due),date,due};
  }).sort((a,b)=>a.due-b.due);
}
function sameCheck(slot:Slot,e:PlanEntry){
  return slot.journal===e.journal&&slot.block===e.block&&slot.date===e.values.date&&slot.time===e.values.planned;
}
function fillSlots(site:PlanSite,slots:Slot[],entries:PlanEntry[]){
  if(!slots.length)return slots;
  const byKey=new Map(slots.map(t=>[t.key,t]));
  const dates=new Set(slots.map(t=>t.date));
  const used=new Set<string>();
  const legacy:PlanEntry[]=[];
  for(const e of entries){
    if(e.point!==site.id||e.archived||e.task===null||!e.values.planned||!dates.has(e.values.date)||used.has(e.id))continue;
    if(e.task===undefined){legacy.push(e);continue;}
    const slot=byKey.get(e.task);
    if(slot&&!slot.filled&&sameCheck(slot,e)){slot.filled=e.id;used.add(e.id);}
  }
  // Never fall back from an invalid key to a matching clock time.
  for(const e of legacy){
    if(used.has(e.id))continue;
    const slot=slots.find(t=>!t.filled&&sameCheck(t,e));
    if(slot){slot.filled=e.id;used.add(e.id);}
  }
  return slots;
}
// A calendar date can contain the end of yesterday's shift and the start of today's.
export function slotsOnDate(site:PlanSite,entries:PlanEntry[],date:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||nextDate(date,0)!==date)return [];
  const days=range(site.schedule||defaultSchedule).end>1440?[nextDate(date,-1),date]:[date];
  return fillSlots(site,days.flatMap(day=>daySlots(site,day)).filter(t=>t.date===date),entries);
}
export function resolveTask(site:PlanSite,entries:PlanEntry[],candidate:PlanEntry):{task:PlanEntry['task'];error:string}{
  const old=entries.find(e=>e.id===candidate.id);
  const unchanged=old&&candidate.values.date===old.values.date&&(candidate.values.planned||'')===(old.values.planned||'');
  // Old clients may omit task on edits. A new row never receives a task by inference.
  let task=candidate.task;
  if(task===undefined)task=unchanged?old?.task:old?.task??null;
  const ok={task,error:''};
  const invalid={task,error:'Проверка недоступна. Сверьте дату, журнал и расписание или выберите «Вне графика».'};
  if(candidate.point!==site.id||!site.enabled.includes(candidate.journal)||
    old&&(old.point!==candidate.point||old.journal!==candidate.journal||old.block!==candidate.block))return invalid;
  if(candidate.archived)return old&&unchanged&&task===old.task?ok:invalid;
  if(task===null)return ok;
  if(task!==undefined&&(typeof task!=='string'||!task))return invalid;
  if(task===undefined&&!candidate.values.planned)return ok;
  // Several older rows can share the same planned clock. An unrelated edit
  // to the already credited row must not promote a different legacy row.
  if(old&&unchanged&&!old.archived&&task===old.task){
    const assigned=slotsOnDate(site,entries,candidate.values.date).find(t=>t.filled===old.id);
    if(assigned&&sameCheck(assigned,candidate)&&(task===undefined||task===assigned.key))return ok;
  }
  const slots=slotsOnDate(site,entries.filter(e=>e.id!==candidate.id),candidate.values.date);
  const slot=slots.find(t=>sameCheck(t,candidate)&&(task===undefined||t.key===task));
  // A deleted rule must not erase the previous assignment on an unrelated correction.
  if(!slot)return unchanged&&task===old?.task?ok:invalid;
  if(slot.filled)return {task,error:'Для этой проверки уже есть запись. Выберите другую проверку или «Вне графика».'};
  return ok;
}
export function plan(site:PlanSite,entries:PlanEntry[],now=new Date()){
  const s=site.schedule||defaultSchedule;
  const {begin,end}=range(s),local=atLocation(s.zone,now);
  const afterMidnight=end>1440 && local.minute<end-1440;
  const day=afterMidnight?nextDate(local.date,-1):local.date;
  const minute=local.minute+(afterMidnight?1440:0);
  const active=minute>=begin&&minute<end;
  const onDuty=active&&site.shift?.day===day&&!site.shift.ended?site.shift:undefined;
  const slots=fillSlots(site,daySlots(site,day),entries);
  const pending=slots.filter(t=>!t.filled&&t.due<=minute&&active);
  return {slots,pending,onDuty,active,day,minute,local,begin,end};
}
export type Operator={id:string;fullName:string;role:string;canEdit:boolean;assignedSites?:string[]};
export function eligible(site:PlanSite,user?:Operator){
  return !!user && (user.role==='admin'||user.canEdit&&(!user.assignedSites||user.assignedSites.includes(site.id)));
}
export function changeShift<T extends PlanSite>(site:T,user:Operator,now:Date,auto=false):T{
  const {day}=plan(site,[],now), started=now.toISOString();
  const history=site.shift?[{...site.shift},...(site.shiftHistory||[])]:[];
  if(history[0]?.day===day&&!history[0]?.ended)history[0].ended=started;
  return {...site,shiftHistory:history,shift:{user:user.id,name:user.fullName,started,auto,day}};
}
export function carryShift<T extends PlanSite>(site:T,users:Operator[],now:Date):T{
  const prev=site.shift;
  if(!prev)return site;
  const {day,active}=plan(site,[],now);
  if(!active||prev.day>=day)return site;
  const last=users.find(u=>u.id===prev.user);
  return last&&eligible(site,last)?changeShift(site,last,now,true):site;
}
