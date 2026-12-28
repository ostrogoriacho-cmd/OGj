import { useState } from 'react';
import { Plus, Trash2, Check } from 'lucide-react';
import { journalsFor } from './journals';
import type { Site } from './model';
import { defaultSchedule, type Schedule, type Rule, clock, dueMinute, validateSchedule } from '../bot/plan.ts';

const every=[1,2,3,4,5,6,7];
const week=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const zones=[
 ['Europe/Kaliningrad','Калининград'],['Europe/Moscow','Москва'],['Europe/Samara','Самара'],['Asia/Yekaterinburg','Екатеринбург'],
 ['Asia/Omsk','Омск'],['Asia/Novosibirsk','Новосибирск'],['Asia/Irkutsk','Иркутск'],['Asia/Yakutsk','Якутск'],
 ['Asia/Vladivostok','Владивосток'],['Asia/Magadan','Магадан'],['Asia/Kamchatka','Камчатка'],
];
const defaults=(journal:number):Rule=>({journal,block:journal===12?'dough':'main',mode:'at',at:'09:00',offset:30,days:every});
export default function ScheduleEditor({site,save}:{site:Site;save:(s:Schedule)=>Promise<boolean>}){
  const journals=journalsFor(site);
  const [s,set]=useState<Schedule>(()=>site.schedule||defaultSchedule);
  const [index,edit]=useState<number|null>(null);
  const [draft,setDraft]=useState<Rule>(()=>defaults(site.enabled[0]));
  const [err,warn]=useState('');
  function patch(ch:Partial<Schedule>){set({...s,...ch});warn('');}
  function change(ch:Partial<Rule>){setDraft({...draft,...ch});warn('');}
  function add(){setDraft({...defaults(site.enabled[0]),at:s.open});edit(s.rules.length);warn('');}
  const submit=async(next:Schedule)=>{
    const error=validateSchedule(next,journals.map(j=>j.id));
    if(error){warn(error);return;}
    if(await save(next)){set(next);edit(null);warn('');}
  };
  return <section className="botBlock">
    <h2>Расписание · {site.name}</h2>
    <p className="botHelp">Начало и конец рабочего дня по местному времени. Поставьте только нужные проверки. Для журнала по событию оставьте расписание пустым.</p>
    <div className="timeInputs">
      <label className="field"><span>Открытие</span><input type="time" value={s.open} onChange={e=>patch({open:e.target.value})}/></label>
      <label className="field"><span>Закрытие</span><input type="time" value={s.close} onChange={e=>patch({close:e.target.value})}/></label>
      <label className="field"><span>Часовой пояс</span><select value={s.zone} onChange={e=>patch({zone:e.target.value})}>{zones.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
      <button className="btn" disabled={index!==null} onClick={()=>submit(s)}>Сохранить часы</button>
    </div>
    <div className="sectionLine"><h3>Плановые записи</h3>{index===null&&<button className="btn primary" disabled={!site.enabled.length} onClick={add}><Plus/>Добавить проверку</button>}</div>
    {index!==null&&<form className="ruleEdit" onSubmit={e=>{e.preventDefault();const rules=[...s.rules];rules[index]=draft;void submit({...s,rules})}}>
      <div className="formGrid">
        <label className="field spanFull"><span>Журнал</span>
          <select value={draft.journal+':'+draft.block} onChange={e=>{const [id,block]=e.target.value.split(':');change({journal:Number(id),block})}}>
            {journals.filter(j=>site.enabled.includes(j.id)).flatMap(j=>j.blocks.map(b=>
              <option key={j.id+b.id} value={j.id+':'+b.id}>{j.title}{b.name?' · '+b.name:''}</option>))}</select></label>
        <label className="field"><span>Когда</span><select value={draft.mode} onChange={e=>change({mode:e.target.value as Rule['mode']})}>
          <option value="at">В точное время</option><option value="afterOpen">После открытия</option><option value="beforeClose">До закрытия</option>
        </select></label>
        {draft.mode==='at'?<label className="field"><span>Время</span><input type="time" value={draft.at} required onChange={e=>change({at:e.target.value})}/></label>:
          <label className="field"><span>Минуты</span><input type="number" min={draft.mode==='afterOpen'?0:1} max={1439} value={draft.offset} required onChange={e=>change({offset:Number(e.target.value)})}/></label>}
      </div>
      <div className="weekdays">{week.map((label,i)=><button type="button" key={label} aria-pressed={draft.days.includes(i+1)}
        onClick={()=>change({days:draft.days.includes(i+1)?draft.days.filter(d=>d!==i+1):[...draft.days,i+1].sort()})}>{label}</button>)}
        <button type="button" className="link" onClick={()=>change({days:draft.days.length===7?[]:every})}>{draft.days.length===7?'Снять все':'Ежедневно'}</button>
      </div>
      <div className="botActions"><button type="submit" className="btn primary"><Check/>Сохранить проверку</button>
        <button className="btn" type="button" onClick={()=>{edit(null);warn('')}}>Отмена</button></div>
    </form>}
    {err&&<p role="alert" className="formError">{err}</p>}
    {!s.rules.length&&index===null&&<p className="footnote">Напоминаний пока нет. Для двух замеров в день задайте две проверки.</p>}
    {s.rules.map((r,i)=>{
      const j=journals.find(j=>j.id===r.journal);
      const disabled=!j||!site.enabled.includes(r.journal);
      return <div key={i} className="botRow">
        <b>{clock(dueMinute(s,r))}</b>
        <div className="botMain"><strong>{j?.title||'Журнал недоступен'} {j?.blocks.find(b=>b.id===r.block)?.name}</strong>
          <p>{disabled?'Журнал отключён':r.days.length===7?'Каждый день':r.days.map(d=>week[d-1]).join(', ')}
            {r.mode==='at'?'':r.mode==='afterOpen'?' · через '+r.offset+' мин после открытия':' · за '+r.offset+' мин до закрытия'}</p></div>
        <button disabled={index!==null||disabled} className="link" onClick={()=>{edit(i);setDraft(r);warn('')}}>Изменить</button>
        <button className="iconBtn" type="button" aria-label="Удалить проверку" disabled={index!==null} onClick={()=>{if(confirm('Убрать это напоминание? Записи сохранятся.'))void submit({...s,rules:s.rules.filter((_,k)=>k!==i)})}}><Trash2/></button>
      </div>
    })}
  </section>
}
