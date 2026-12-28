import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronRight, ClipboardList, Copy, Eye, EyeOff, FilePlus2, Pencil, Plus, Printer, SprayCan, Trash2 } from 'lucide-react';
import { customAreas, customFields, customKinds, customLimits as limits, validateCustomJournals, type CustomJournal } from '../bot/custom.ts';
import { customDefinition, journals, type Field, type JournalDef } from './journals';
import { type Site, showCount } from './model';
import { exampleFor } from './examples';
import Dialog from './Dialog';
import './designer.css';

type Props={
  site:Site;
  sites:Site[];
  save:(next:Site)=>Promise<boolean>;
  openJournal?:(j:JournalDef)=>void;
};
type Session={initial:CustomJournal;existing:boolean};
const builtinTitles=journals.map(j=>j.title);
const newField=(label='',kind:Field['kind']='text',required=false):Field=>({
  key:'f_'+crypto.randomUUID().replace(/-/g,''),label,kind,required,
});
const cleaning=():Omit<CustomJournal,'id'>=>({
  title:'Уборка по зонам',area:'Контроль',summary:'Место уборки, результат проверки и комментарий',
  fields:customFields([
    {...newField('Зона','text',true),hint:'Зал у входа'},
    {...newField('Результат проверки','select',true),options:['Чисто','Нужна повторная уборка']},
    {...newField('Комментарий','memo'),hint:'Что сделали после проверки'},
  ]),
});
function newId(sites:Site[]){
  const taken=new Set(sites.flatMap(s=>s.customJournals?.map(j=>j.id)||[]));
  let id:number;
  do{id=1000+crypto.getRandomValues(new Uint32Array(1))[0];}while(taken.has(id));
  return id;
}
const own=(j:CustomJournal)=>j.fields.slice(2,-1);
const fieldType=(f:Field)=>f.key.endsWith('Sign')?'sign':f.kind;
function cleanDraft(d:CustomJournal):CustomJournal{
  const fields=own(d).map(f=>{
    const hint=f.hint?.trim();
    return {
      key:f.key,label:f.label.trim(),kind:f.kind,required:!!f.required,
      ...(hint?{hint}:{}),
      ...(f.kind==='select'?{options:(f.options||[]).map(o=>o.trim()).filter(Boolean)}:{}),
    };
  });
  return {...d,title:d.title.trim(),summary:d.summary.trim(),fields:customFields(fields,!!d.fields[1].required)};
}

export default function JournalDesigner({site,sites,save,openJournal}:Props){
  const [session,edit]=useState<Session>();
  const [busy,wait]=useState(false);
  const [error,warn]=useState('');
  const [copyId,choose]=useState('');
  const list=site.customJournals||[];
  const otherSites=sites.filter(s=>s.id!==site.id&&s.customJournals?.length);
  const canCreate=list.length<limits.journals;
  function start(template?:Omit<CustomJournal,'id'>){
    const base=template||{title:'',area:'Контроль',summary:'',fields:customFields([newField('','text',true)])};
    warn('');
    edit({initial:{...base,id:newId(sites)},existing:false});
  }
  async function toggle(j:CustomJournal){
    const on=site.enabled.includes(j.id);
    if(busy||on&&!confirm('Скрыть «'+j.title+'» на точке «'+site.name+'»? Напоминания остановятся. Записи, права и настройки печати сохранятся.'))return;
    wait(true);warn('');
    try{
      const enabled=on?site.enabled.filter(id=>id!==j.id):[...site.enabled,j.id];
      if(!await save({...site,enabled}))warn('Не удалось изменить видимость журнала. Проверьте данные точки.');
    }finally{wait(false);}
  }
  return <div className="content designer">
    <div className="pageHead">
      <div><h1>Свои журналы</h1><p>{site.name} · {showCount(list.length)} · включено {list.filter(j=>site.enabled.includes(j.id)).length}</p></div>
      <button className="btn primary" disabled={!canCreate||busy} onClick={()=>start()}><Plus/>Создать журнал</button>
    </div>
    {!canCreate&&<p className="footnote">На точке уже создано {limits.journals} своих журналов.</p>}
    {error&&<div className="formError" role="alert">{error}</div>}
    {list.length>0&&<section className="designerList" aria-label="Журналы этой точки">
      {list.map(j=>{
        const active=site.enabled.includes(j.id);
        return <article className="designerRow" key={j.id}>
          <div className={'glyph area-'+j.area}><ClipboardList/></div>
          <div className="designerName">
            <div className="eyebrow">{j.area} · Полей {j.fields.length} · <span className={active?'designerOn':''}>{active?'Включён':'Скрыт'}</span></div>
            <h3>{j.title}</h3>
            <p>{customDefinition(j).summary}</p>
          </div>
          <div className="designerActions">
            <button type="button" className="btn quiet" disabled={busy} onClick={()=>void toggle(j)}>{active?<EyeOff/>:<Eye/>}{active?'Скрыть':'Вернуть'}</button>
            <button type="button" className="btn" disabled={busy} onClick={()=>{warn('');edit({initial:j,existing:true});}}><Pencil/>Изменить</button>
            {active&&openJournal&&<button type="button" className="btn" disabled={busy} onClick={()=>openJournal(customDefinition(j))}>Открыть<ChevronRight/></button>}
          </div>
        </article>;
      })}
    </section>}
    {canCreate&&<section className="designerStart">
      <h2>{list.length?'Ещё один журнал':'Выберите основу для первого журнала'}</h2>
      <div className="designerBases">
        <button type="button" disabled={busy} onClick={()=>start()}>
          <span className="glyph area-Бар"><FilePlus2/></span>
          <span><strong>Чистый бланк</strong><small>Добавьте свои вопросы и выберите, на какие из них нужно ответить обязательно.</small></span>
          <ChevronRight size={18}/>
        </button>
        <button type="button" disabled={busy} onClick={()=>start(cleaning())}>
          <span className="glyph area-Контроль"><SprayCan/></span>
          <span><strong>Уборка по зонам</strong><small>Готовые поля для места, результата и комментария. Измените их под свою задачу.</small></span>
          <ChevronRight size={18}/>
        </button>
      </div>
      {otherSites.length>0&&<div className="designerCopy">
        <label className="field"><span>Взять бланк другой точки</span><select value={copyId} onChange={e=>choose(e.target.value)}>
          <option value="">Выберите журнал</option>
          {otherSites.map(s=><optgroup key={s.id} label={s.name}>{s.customJournals?.map(j=>
            <option key={j.id} value={j.id}>{s.name} · {j.title}</option>)}</optgroup>)}
        </select></label>
        <button type="button" className="btn" disabled={!copyId||busy} onClick={()=>{
          const source=otherSites.flatMap(s=>s.customJournals||[]).find(j=>j.id===Number(copyId));
          if(source)start(source);else choose('');
        }}><Copy/>Копировать бланк</button>
        <small>Копируются только поля и описание. Записи, доступы и расписание остаются на прежней точке.</small>
      </div>}
    </section>}
    <div className="hint"><Printer/><div>После создания откройте журнал, чтобы внести запись или настроить печать. Доступ сотрудникам назначьте в разделе «Пользователи», а напоминания — в расписании бота.</div></div>
    {session&&<DesignerEditor key={session.initial.id} {...session} site={site} sites={sites} save={save} exit={()=>edit(undefined)}/>}
  </div>;
}

function DesignerEditor({site,sites,save,exit,initial,existing}:Props&Session&{exit:()=>void}){
  const [draft,setDraft]=useState(initial);
  const [busy,wait]=useState(false);
  const [error,warn]=useState('');
  const [preview,show]=useState(false);
  const fields=own(draft);
  const savedFields=new Map(existing?own(initial).map(f=>[f.key,f]):[]);
  const focusKey=useRef('');
  useLayoutEffect(()=>{
    if(!focusKey.current||preview)return;
    const input=document.getElementById('designer-'+focusKey.current);
    focusKey.current='';
    input?.focus({preventScroll:true});
    (input?.closest('article')||input)?.scrollIntoView({block:'center'});
  });
  function patch(ch:Partial<CustomJournal>){setDraft({...draft,...ch});warn('');}
  function update(next:Field[]){patch({fields:customFields(next,draft.fields[1].required)});}
  function change(index:number,ch:Partial<Field>){update(fields.map((f,i)=>i===index?{...f,...ch}:f));}
  function move(i:number,by:number){
    const next=[...fields];
    [next[i],next[i+by]]=[next[i+by],next[i]];
    update(next);
    focusKey.current=fields[i].key;
  }
  function add(){
    const field=newField();
    update([...fields,field]);
    focusKey.current=field.key;
  }
  function close(){
    if(!busy&&(JSON.stringify(initial)===JSON.stringify(draft)||confirm('Закрыть без сохранения изменений?')))exit();
  }
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(busy)return;
    const result=cleanDraft(draft);
    const current=site.customJournals||[];
    const before=current.find(j=>j.id===initial.id);
    if(existing?JSON.stringify(before)!==JSON.stringify(initial):!!before){
      warn('Бланк изменился в другом окне. Откройте его заново, чтобы сверить изменения.');return;
    }
    const next=existing?current.map(j=>j.id===result.id?result:j):[result,...current];
    const reserved=sites.filter(s=>s.id!==site.id).flatMap(s=>s.customJournals?.map(j=>j.id)||[]);
    const issue=validateCustomJournals(next,current,reserved,builtinTitles);
    if(issue){
      warn(issue);show(false);
      const number=Number(issue.match(/^Поле (\d+)\./)?.[1]);
      focusKey.current=fields[number-1]?.key||'title';
      return;
    }
    wait(true);warn('');
    try{
      const enabled=existing?site.enabled:[...site.enabled,result.id];
      if(await save({...site,customJournals:next,enabled}))exit();
      else warn('Бланк не сохранился. Проверьте данные и повторите попытку.');
    }finally{wait(false);}
  }
  return <Dialog wide title={existing?'Изменить журнал':'Создать журнал'} subtitle={site.name+' · Только для этой точки'} close={close}>
    <form className="designerEditor" onSubmit={submit} noValidate>
      <div className="dialogBody">
        <div className="switcher designerTabs">
          <button type="button" aria-pressed={!preview} onClick={()=>show(false)}>Поля журнала</button>
          <button type="button" aria-pressed={preview} onClick={()=>show(true)}>Предпросмотр</button>
        </div>
        {preview?<FormPreview draft={draft} scheduled={!!site.schedule?.rules.some(r=>r.journal===draft.id)}/>:<fieldset disabled={busy}>
          <div className="designerMeta">
            <label className="field"><span>Название журнала<i>*</i></span>
              <input id="designer-title" autoFocus required value={draft.title} maxLength={limits.title} placeholder="Например, «Проверка витрины»" onChange={e=>patch({title:e.target.value})}/></label>
            <label className="field"><span>Раздел</span>
              <select value={draft.area} onChange={e=>patch({area:e.target.value as CustomJournal['area']})}>
                {customAreas.map(a=><option key={a}>{a}</option>)}
              </select></label>
            <label className="field spanFull"><span>Краткое описание</span>
              <input value={draft.summary} maxLength={limits.summary} placeholder="Что проверяет сотрудник" onChange={e=>patch({summary:e.target.value})}/></label>
          </div>
          <div className="sectionLine"><h3>Поля бланка</h3>
            <label className="checkRow"><input type="checkbox" checked={!!draft.fields[1].required} onChange={e=>patch({fields:customFields(fields,e.target.checked)})}/>Время события обязательно</label>
          </div>
          <p className="designerHelp">Дата, время события и подпись управляющего уже есть в бланке. Подпись другого сотрудника добавляйте отдельным полем.</p>
          {existing&&<p className="inlineNote">При переименовании заголовок изменится и у прежних записей. Сохранённые поля и варианты ответа остаются в бланке, чтобы не потерять данные.</p>}
          {fields.map((f,i)=>{
            const previous=savedFields.get(f.key);
            const base=previous?.options||[];
            const name=f.label.trim()||'Поле '+(i+1);
            return <article className="designerField" key={f.key} aria-label={'Поле '+(i+1)}>
              <div className="designerFieldHead">
                <strong>Поле {i+1}</strong>
                <button className="iconBtn" type="button" aria-label={'Выше · '+name} title="Переместить выше" disabled={!i} onClick={()=>move(i,-1)}><ArrowUp/></button>
                <button className="iconBtn" type="button" aria-label={'Ниже · '+name} title="Переместить ниже" disabled={i===fields.length-1} onClick={()=>move(i,1)}><ArrowDown/></button>
                {!previous&&<button type="button" className="iconBtn" aria-label={'Удалить · '+name} title="Удалить поле" disabled={fields.length===1} onClick={()=>update(fields.filter((_,k)=>k!==i))}><Trash2/></button>}
              </div>
              <div className="designerMeta">
                <label className="field"><span>Название поля<i>*</i></span>
                  <input id={'designer-'+f.key} value={f.label} maxLength={limits.label} required placeholder="Например, «Зона осмотра»" onChange={e=>change(i,{label:e.target.value})}/></label>
                <label className="field"><span>Тип поля</span>
                  <select disabled={!!previous} value={fieldType(f)} onChange={e=>{
                    const kind=e.target.value;
                    const key=f.key.replace(/Sign$/,'')+(kind==='sign'?'Sign':'');
                    change(i,{kind:kind==='sign'?'person':kind as Field['kind'],key});
                  }}>
                    {Object.entries(customKinds).map(([v,label])=><option key={v} value={v}>{label}</option>)}
                    <option value="sign">Подпись сотрудника</option>
                  </select></label>
                {f.kind==='select'&&<div className="spanFull">
                  {base.length>0&&<div className="designerOptions">{base.map(o=><span key={o}>{o}</span>)}</div>}
                  {base.length<limits.options&&<label className="field"><span>{base.length?'Добавить варианты ответа':'Варианты ответа'} · каждый с новой строки</span>
                    <textarea rows={2} placeholder={'Да\nНет'} value={(f.options||[]).slice(base.length).join('\n')}
                      onChange={e=>change(i,{options:[...base,...e.target.value.split('\n')]})}/></label>}
                </div>}
                <label className="field"><span>Подсказка для сотрудника</span>
                  <input value={f.hint||''} maxLength={limits.hint} placeholder="Пример ответа, не попадёт в запись" onChange={e=>change(i,{hint:e.target.value})}/></label>
                <label className="checkRow"><input type="checkbox" checked={!!f.required} onChange={e=>change(i,{required:e.target.checked})}/>Обязательное поле</label>
              </div>
            </article>;
          })}
          <button type="button" className="btn designerAdd" disabled={fields.length>=limits.fields} onClick={add}><Plus/>Добавить поле</button>
          <p className="footnote">Свои поля · {fields.length} из {limits.fields}. Звёздочкой отмечены обязательные поля.</p>
        </fieldset>}
      </div>
      <footer className="dialogFoot">
        {error&&<div className="formError" role="alert">{error}</div>}
        <button type="button" className="btn" disabled={busy} onClick={close}>Отмена</button>
        <button type="submit" className="btn primary" disabled={busy}><Check/>{busy?'Сохраняем…':'Сохранить журнал'}</button>
      </footer>
    </form>
  </Dialog>;
}

function FormPreview({draft,scheduled}:{draft:CustomJournal;scheduled:boolean}){
  const j=cleanDraft(draft);
  const planned:Field=scheduled?{key:'planned',label:'Проверка по графику',kind:'select',hint:'Вне графика'}:
    {key:'planned',label:'Время по графику',kind:'time'};
  const fields=[...j.fields.slice(0,2),planned,...j.fields.slice(2)];
  return <section className="designerPreview">
    <h3>{j.title||'Новый журнал'}</h3>
    <p className="exampleNote">Так сотрудник увидит поля при вводе. Серые примеры не сохраняются. Оформление листа А4 можно настроить после сохранения журнала.</p>
    <div className="formGrid entryFields">
      {fields.map(f=><div key={f.key} className={'field '+(f.kind==='memo'||f.key==='planned'&&scheduled?'spanFull':'')}>
        <span>{f.label||'Поле без названия'}{f.required&&<i>*</i>}</span>
        <div className="designerPreviewValue">{exampleFor(j.id,f)}{f.kind==='select'&&<ChevronRight size={15}/>}</div>
        {f.options?.length?<small>{f.options.join(' · ')}</small>:null}
      </div>)}
    </div>
  </section>;
}
