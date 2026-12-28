import { useState } from 'react';
import { Bot, Check, ArrowRight, ArrowLeft } from 'lucide-react';
import { attention, type JournalDef, type Data } from './journals';
import type { Slot } from '../bot/plan.ts';
import { questions, inputError, displayValue, equipmentLimit, managerDefaults, managerField } from '../bot/conversation.ts';
import { pretty, type Site } from './model';
import { useReadings } from './SensorHint';
import { exampleFor } from './examples';
import Dialog from './Dialog';

export default function StepForm({j,slot,site,manager,close,finish,trial,location}:{
  j:JournalDef;slot:Slot;site:string;manager?:string;close:()=>void;finish:(data:Data,sourceIds?:Data)=>void;trial?:Data;location?:Site
}){
  const block=j.blocks.find(b=>b.id===slot.block)!;
  const prompts=questions(block.fields);
  const [values,set]=useState<Data>(()=>({...trial,...managerDefaults(block.fields,manager)}));
  const [i,step]=useState(0);
  const [error,warn]=useState('');
  const q=prompts[i];
  const entry={date:slot.date,planned:slot.time,...values};
  const flagged=attention(j.id,entry);
  const go=(n:number)=>{warn('');step(n)};
  const text=q?values[q.key]||'':'';
  const readings=useReadings(trial?undefined:location,j.id,block.id,slot.date,(key,value)=>{set({...values,[key]:value});warn('');});
  const props={value:text,onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>)=>readings.manual(q.key,e.target.value)};
  return <Dialog title={trial?'Пробный диалог':'Заполнить с ботом'} subtitle={site+' · '+j.title+(block.name?' · '+block.name:'')} close={close}>
    <form onSubmit={e=>{e.preventDefault();
      if(!q){if(!readings.stale)finish(entry,readings.ids);return;}
      const msg=inputError(q,text);if(msg){warn(msg);return;}
      set({...values,[q.key]:text.trim()});go(i+1);
    }}>
    <div className="dialogBody">
      <div className="botTalk"><Bot/><div>Я подставил дату {pretty(slot.date)} и время по графику {slot.time}. {trial?'Температуры в примере случайные. Их можно менять. В журнал ничего не попадёт.':'Укажите фактические данные. Перед сохранением вы сможете их проверить.'}</div></div>
      {q?<div key={q.key} className="nextStep">
        <p>Вопрос {i+1} из {prompts.length}</p>
        <label className="field"><span>{q.label}{q.required?' *':''}</span>
          {q.options?<select autoFocus {...props} data-empty={!text}><option value="">Выберите</option>{q.options.map(o=><option key={o}>{o}</option>)}</select>
            :q.kind==='memo'?<textarea autoFocus {...props} placeholder={exampleFor(j.id,q)}/>
            :<input autoFocus {...props} type={q.kind==='time'||q.kind==='date'||q.kind==='datetime-local'?q.kind:'text'}
              inputMode={q.kind==='decimal'?'decimal':undefined} placeholder={exampleFor(j.id,q)}/>}
        </label>
        {readings.hint(q.key)}
        {equipmentLimit(j.id,q.key)&&<p className="footnote">По бланку {equipmentLimit(j.id,q.key)}. {trial?'Значение можно изменить.':'Введите показание прибора.'}</p>}
        {manager&&managerField(q)&&<p className="footnote">Управляющий на смене — {manager}. Имя можно изменить или убрать.</p>}
        {(q.kind==='time'||q.kind==='date'||q.kind==='datetime-local'||q.options)&&!text&&exampleFor(j.id,q)&&<small className="stepExample">Например, {exampleFor(j.id,q)}</small>}
        {!error&&flagged.includes(q.key)&&<p className="caution">Проверьте значение</p>}
        {error&&<p role="alert" className="danger">{error}</p>}
        {!equipmentLimit(j.id,q.key)&&!(manager&&managerField(q))&&<p className="footnote">{q.required?'Обязательное поле':'Можно оставить пустым и перейти дальше.'}</p>}
      </div>:<>
        <h3 className="subHead">Проверьте запись</h3>
        <dl className="detailData">{prompts.map((f,n)=><div key={f.key}><dt>{f.label}</dt><dd>{displayValue(values[f.key]||'')||'—'} <button className="link" type="button" onClick={()=>go(n)}>Изменить</button>{flagged.includes(f.key)&&<div className="caution">Проверьте значение</div>}{readings.ids[f.key]&&readings.hint(f.key,true)}</dd></div>)}</dl>
      </>}
    </div>
    <footer className="dialogFoot">
      <button className="btn quiet pushLeft" type="button" onClick={()=>i?go(i-1):close()}><ArrowLeft/>{i?'Назад':'Отмена'}</button>
      {q?<button className="btn primary" type="submit">{!text&&!q.required?'Пропустить':'Далее'}<ArrowRight/></button>
      :<button className="btn primary" type="submit" disabled={readings.stale}><Check/>{trial?'Подтвердить пример':'Подтвердить и сохранить'}</button>}
    </footer></form>
  </Dialog>
}
