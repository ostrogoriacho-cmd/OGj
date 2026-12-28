import { useMemo, useState } from 'react';
import { Check, AlertCircle } from 'lucide-react';
import { type JournalDef, type Field, type Data, attention } from './journals';
import { inputError, equipmentLimit, managerDefaults, managerField } from '../bot/conversation.ts';
import { type Entry, type Site, localDate, pretty } from './model';
import { useReadings } from './SensorHint';
import { atLocation, defaultSchedule, nextDate, slotsOnDate, type Slot } from '../bot/plan.ts';
import { useAuth } from './AuthContext';
import Dialog from './Dialog';
import { exampleFor } from './examples';

type Draft={values:Data;task?:string|null;choose?:boolean};
type EditorProps={
  journal:JournalDef;initial:string;entry?:Entry;entries?:Entry[];close:()=>void;
  submit:(v:Data,block:string,sourceIds?:Data,task?:string|null)=>void;
  point:string;slot?:Slot;manager?:string;trial?:Data;location?:Site;
};
const shiftDate=(t:Slot)=>pretty(t.due>=1440?nextDate(t.date,-1):t.date);

export default function EntryEditor({journal,initial,entry,entries=[],close,submit,point,slot,manager,trial,location}:EditorProps){
  const [blockId,pick]=useState(entry?.block||initial);
  const {currentUser} = useAuth();
  const b=journal.blocks.find(b=>b.id===blockId)!;
  const [drafts,setDrafts]=useState<Record<string,Draft>>(()=>{
    const date=location?atLocation(location.schedule?.zone||defaultSchedule.zone,new Date()).date:localDate();
    return Object.fromEntries(journal.blocks.map(o=>[o.id,entry?.block===o.id?
      {values:entry.values,task:entry.task}:
      {values:{...(slot?{date:slot.date,planned:slot.time}:{date}),...trial,...managerDefaults(o.fields,manager)},task:slot?.key??null}]));
  });
  const draft=drafts[b.id],{values:data,task}=draft;
  const update=(patch:Partial<Draft>)=>setDrafts({...drafts,[b.id]:{...draft,...patch}});
  const set=(key:string,value:string)=>update({values:{...data,[key]:value}});
  const readings=useReadings(entry||trial?undefined:location,journal.id,b.id,data.date,set);
  const scheduled=location?.schedule?.rules.some(r=>r.journal===journal.id&&r.block===b.id);
  const showTasks=!slot&&(scheduled||!!task||draft.choose);
  const options=useMemo(()=>location&&showTasks?slotsOnDate(location,entries,data.date)
    .filter(t=>t.journal===journal.id&&t.block===b.id):[],[location,entries,data.date,b.id,journal.id,showTasks]);
  const selected=options.find(t=>t.time===data.planned&&(task===undefined||task===t.key));
  const occupied=(t:Slot)=>!!t.filled&&t.filled!==entry?.id;
  const original=entry&&task===entry.task&&data.date===entry.values.date&&data.planned===entry.values.planned;
  const unavailable=!!(showTasks&&(selected?occupied(selected):task&&!original));
  function change(key:string,value:string){
    if(key!=='date'){readings.manual(key,value);return;}
    if(value===data.date||slot)return;
    const choose=draft.choose||!!task||!!selected;
    update({task:null,choose,values:{...data,...readings.reset(),date:value,...(choose?{planned:''}:{})}});
  }
  const [check,setCheck]=useState(false);
  const warnings=attention(journal.id,data);
  const planned:Field={key:'planned',label:'Время по графику',kind:'time'};
  const fields=[...b.fields];
  const timeIndex=fields.findIndex(f=>f.key==='time');
  fields.splice(timeIndex<0?1:timeIndex+1,0,planned);
  function taskPicker(){
    const keep=!selected&&!!(task||data.planned);
    const value=draft.choose?'choose':selected?.key??(keep?'keep':'');
    const problem=unavailable?'Проверка уже заполнена или расписание изменилось. Выберите другой вариант.':
      draft.choose?'Дата изменилась. Выберите проверку или «Вне графика».':'';
    return <label key="planned" className={'field '+(timeIndex<0?'':'spanFull')}>
      <span>Проверка по графику</span>
      <select name="task" value={value} aria-invalid={!!problem} onChange={e=>{
        const target=options.find(t=>t.key===e.target.value);
        update({task:target?.key??null,choose:false,values:{...data,planned:target?.time||''}});
      }}>
        {draft.choose&&<option value="choose" disabled>Выберите проверку</option>}
        {keep&&<option value="keep" disabled>{task?'Прежняя проверка':'Вне графика'} · {data.planned}</option>}
        <option value="">Вне графика</option>
        {options.map(t=><option key={t.key} value={t.key} disabled={occupied(t)}>
          {t.time} · смена от {shiftDate(t)}{occupied(t)?' · заполнено':''}
        </option>)}
      </select>
      {problem?<small className="danger" role="alert">{problem}</small>:
        <small className="stepExample">{selected?'Запись закроет только эту проверку.':
          keep?'Прежнее время сохранится. Запись не закрывает проверку.':
          options.length?'Вне графика запись не закрывает плановые проверки.':'На эту дату нет плановых проверок.'}</small>}
    </label>;
  }
  function render(f:Field) {
    if(f.key==='planned'&&showTasks)return taskPicker();
    const value=data[f.key]||'';
    const example=exampleFor(journal.id,f);
    const error=check&&inputError(f,value);
    const props={name:f.key, value, 'aria-invalid':!!error, required:f.required,
      onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>)=>change(f.key,e.target.value)};
    const node=<label key={f.key} className={'field '+(f.kind==='memo'?'spanFull':'')}>
      <span>{f.label}{f.required&&<i aria-hidden>*</i>}</span>
      {f.kind==='select'?<select {...props} data-empty={!value}>
          <option value="">{example ? (f.key==='filter' ? example : 'Например, '+example.toLocaleLowerCase('ru')) : 'Выберите'}</option>
          {f.options?.map(o=><option key={o}>{o}</option>)}</select>
        :f.kind==='memo'?<textarea {...props} placeholder={example} rows={2} maxLength={700}/>
        :f.kind==='time'||f.kind==='date'||f.kind==='datetime-local'?
          <span className="calendarField">
            <input {...props} type={f.kind} data-empty={!value} readOnly={!!slot&&['date','planned'].includes(f.key)} title={'Например, '+example}/>
            {!value&&<span className="calendarExample" aria-hidden="true">{example}</span>}
          </span>
        :<input {...props} type="text"
          inputMode={f.kind==='decimal'?'decimal':undefined} autoComplete="off" maxLength={200} list={f.kind==='person'?'persons':undefined}
          placeholder={example}/>}
      {error?<small className="danger">{error}</small>:warnings.includes(f.key)?<small className="caution">Проверьте значение</small>:null}
      {equipmentLimit(journal.id,f.key)&&<small className="stepExample">По бланку {equipmentLimit(journal.id,f.key)}</small>}
      {!entry&&manager&&managerField(f)&&<small className="stepExample">Имя управляющего можно изменить</small>}
      {f.key==='planned'&&!slot&&<small className="stepExample">Необязательно. Расписание для этой формы не задано.</small>}
      {f.key==='planned'&&slot&&slot.due>=1440&&<small className="stepExample">Смена от {shiftDate(slot)}</small>}
    </label>;
    const hint=readings.hint(f.key);
    return hint?<div key={f.key}>{node}{hint}</div>:node;
  }
  function handle(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();setCheck(true);
    const invalid=fields.find(f=>inputError(f,data[f.key]));
    if(invalid){(e.currentTarget.elements.namedItem(invalid.key) as HTMLElement)?.focus();return;}
    if(draft.choose||unavailable){(e.currentTarget.elements.namedItem('task') as HTMLElement)?.focus();return;}
    if(!readings.stale)submit(Object.fromEntries(fields.map(f=>[f.key,(data[f.key]||'').trim()])),b.id,readings.ids,task);
  }
  return <Dialog title={trial?'Пробная запись':slot?'Запись по напоминанию':entry?'Изменить запись':'Новая запись'} subtitle={point+' · '+journal.title} close={close}>
    <form onSubmit={handle} noValidate>
      <div className="dialogBody">
        {journal.blocks.length>1&&<div className="switcher">{journal.blocks.map(o=>
          <button type="button" key={o.id} aria-pressed={o.id===b.id} disabled={!!(entry||slot) && o.id!==b.id} onClick={()=>{
            if(o.id!==b.id){update({values:{...data,...readings.reset()}});pick(o.id);setCheck(false);}
          }}>{o.name}</button>)}</div>}
        {slot&&<p className="exampleNote">{trial?'В примере подставлены случайные температуры. Их можно изменить. Пример не попадёт в журнал.':'Бот подставил дату и время по графику. Фактические данные укажите сами.'}</p>}
        <p className="exampleNote">Серые подсказки не сохраняются. Проверьте заполненные поля перед подтверждением.</p>
        <div className="formGrid entryFields">{fields.map(render)}</div>
        <datalist id="persons">{currentUser?.responsiblePersons.map(s=><option key={s} value={s}/>)}</datalist>
        {journal.notes&&<p className="inlineNote"><AlertCircle size={16}/>{journal.notes}</p>}
        <p className="footnote">* Обязательные поля. Время сохранения фиксируется автоматически и не печатается.</p>
      </div>
      <footer className="dialogFoot"><button className="btn" type="button" onClick={close}>Отмена</button>
        <button className="btn primary" type="submit" disabled={readings.stale||draft.choose||unavailable}><Check/>{trial?'Подтвердить пример':'Сохранить запись'}</button></footer>
    </form>
  </Dialog>
}
