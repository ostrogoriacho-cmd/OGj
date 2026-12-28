import { useState,useRef } from 'react';
import { ArrowDown,ArrowUp,Check,Printer,RotateCcw,Settings2,FileDown } from 'lucide-react';
import {downloadPdf} from './downloadPdf';
import type { JournalDef, Block, Field } from './journals';
import { type Config, type Entry, type Site, freshConfig, visible, ordered, paperLabel, paperValue, isSign } from './model';
import Dialog from './Dialog';

interface PrintProps {
  site:Site; j:JournalDef; cfg:Config; entries:Entry[]; period:string; blank:boolean;
}
function chunks(fields:Field[],max:number) {
  if(fields.length<=max) return [fields];
  const anchor=fields.find(f=>f.key==='date');
  const rest=fields.filter(f=>f!==anchor);
  const size=Math.ceil(rest.length/Math.ceil(rest.length/(max-(anchor?1:0))));
  const groups:Field[][]=[];
  for(let i=0;i<rest.length;i+=size) groups.push([...(anchor?[anchor]:[]),...rest.slice(i,i+size)]);
  return groups;
}
function colWidth(f:Field,n:number,c:Config){
  if(n < (c.orientation==='portrait' ? 7:9))return;
  if(f.key==='date')return '23mm';
  if(f.key==='time')return '21mm';
  if(['useBy','mgrSign','responsible','issue','review','wash','chemical','claim','notify'].includes(f.key))return '32mm';
}
export function Sheet({site,j,cfg:c,entries,period,blank}:PrintProps) {
  return <section className={'sheet '+c.orientation}>
    <header>
      <div>{c.logo?<img src={c.logo} alt="Логотип"/>:c.brand?<strong>ОстроГорячо</strong>:null}
        <span>ХАССП {j.code?' · '+j.code:''}</span></div>
      <h1>{c.title.trim()||j.title}</h1>
      <div className="paperMeta"><div><b>Точка </b>{site.name}{site.address?', '+site.address:''}</div>
        <div><b>Период </b>{blank?'______________________':period}</div></div>
    </header>
    {j.blocks.map(b=>{
      const list=entries.filter(e=>e.block===b.id).slice().reverse().sort((x,y)=>(x.values.date+' '+(x.values.time||'')).localeCompare(y.values.date+' '+(y.values.time||'')));
      const sets=chunks(visible(b,c),c.orientation==='landscape'?10:7);
      return <section key={b.id}>
        {b.name&&<h2>{b.name}</h2>}
        {sets.map((fields,index)=><div key={index} className="paperPart">
          {sets.length>1&&<p>Часть {index+1} из {sets.length} · Номера строк совпадают во всех частях</p>}
          <table><thead><tr><th className="serial">№</th>{fields.map(f=><th key={f.key} style={{width:colWidth(f,fields.length,c)}}>{paperLabel(f,b,c)}</th>)}</tr></thead>
          <tbody>{blank?Array.from({length:j.blocks.length>1?8:sets.length>1?(c.orientation==='landscape'?6:7):(c.orientation==='portrait'?20:12)},(_,i)=>
            <tr key={i}><td>{i+1}</td>{fields.map(f=><td key={f.key}>&nbsp;</td>)}</tr>)
            :!list.length?<tr><td colSpan={fields.length+1}>Нет записей за этот период</td></tr>
            :list.map((e,i)=><tr key={e.id}><td>{i+1}</td>{fields.map(f=>
              <td key={f.key}>{paperValue(f,e.values,c)}</td>)}</tr>)}</tbody></table>
        </div>)}
      </section>
    })}
    {c.signature.trim()&&<div className="paperSign"><b>{c.signature}</b> {site.lead} _____________________</div>}
  </section>
}
export function Preview(p:PrintProps & {close:()=>void; changeBlank:(v:boolean)=>void;settings?:(()=>void)}) {
  const preview=useRef<HTMLDivElement>(null);
  const [busy,wait]=useState(false);
  const [problem,warn]=useState('');
  const pdf=async()=>{
    if(busy)return;
    wait(true);warn('');
    try{await downloadPdf(preview.current!.querySelector<HTMLElement>('.sheet')!);}
    catch{warn('Не удалось создать PDF. Проверьте логотип или откройте окно печати.');}
    finally{wait(false);}
  };
  return <Dialog wide close={p.close} title="Предпросмотр печати" subtitle={'А4 · '+(p.cfg.orientation==='landscape'?'Альбомная':'Книжная')+' ориентация'}>
    <div className="previewBar"><div className="switcher">
      <button aria-pressed={!p.blank} disabled={!p.entries.length} onClick={()=>p.changeBlank(false)}>С записями</button>
      <button aria-pressed={p.blank} onClick={()=>p.changeBlank(true)}>Чистый бланк</button>
    </div>
    {p.settings&&<button className="btn quiet" onClick={p.settings}><Settings2/>Настроить форму</button>}</div>
    <div className="paperPreview" ref={preview}><Sheet {...p}/></div>
    {problem&&<div role="alert" className="formError">{problem}</div>}
    <footer className="dialogFoot"><p className="footnote">PDF сохраняется без адреса страницы и времени печати. Для печати на бумаге можно открыть скачанный файл.</p>
      <button className="btn" onClick={()=>window.print()}><Printer/>Печать</button>
      <button className="btn primary" disabled={busy} onClick={pdf}><FileDown/>{busy?'Подготовка…':'Скачать PDF'}</button></footer>
  </Dialog>
}

export function PrintSettings({j,config,close,save}:{j:JournalDef;config:Config;close:()=>void;save:(c:Config)=>void}){
  const [c,set]=useState<Config>(config);
  const [error,warn]=useState('');
  function patch(ch:Partial<Config>){set(p=>({...p,...ch}));warn('');}
  function move(b:Block,idx:number,step:number){
    const order=ordered(b,c).map(f=>f.key);
    [order[idx],order[idx+step]]=[order[idx+step],order[idx]];
    patch({order:{...c.order,[b.id]:order}});
  }
  function changeLogo(f?:File){
    if(!f)return;
    if(f.size>300000 || !['image/png','image/jpeg','image/webp'].includes(f.type)){
      warn('Выберите PNG, JPEG или WebP до 300 КБ.');return;
    }
    const reader=new FileReader();
    reader.onload=()=>{const img=new Image();img.onload=()=>patch({logo:String(reader.result)});
      img.onerror=()=>warn('Не удалось прочитать изображение.');img.src=String(reader.result);};
    reader.onerror=()=>warn('Не удалось открыть файл.');
    reader.readAsDataURL(f);
  }
  const timed=j.blocks.some(b=>b.fields.some(f=>f.key==='time'));
  return <Dialog title="Печатная форма" close={close} subtitle={j.title}>
    <div className="dialogBody">
      <div className="formGrid">
        <label className="field spanFull"><span>Заголовок на листе</span>
          <input value={c.title} maxLength={140} placeholder={j.title} onChange={e=>patch({title:e.target.value})}/></label>
        <label className="field"><span>Ориентация А4</span><select value={c.orientation} onChange={e=>patch({orientation:e.target.value as Config['orientation']})}>
          <option value="landscape">Альбомная</option><option value="portrait">Книжная</option></select></label>
        {timed?<label className="field"><span>Время события на листе</span>
          <select value={c.time} onChange={e=>patch({time:e.target.value as Config['time']})}>
            <option value="event">Время события из записи</option><option value="planned">Время по графику</option><option value="off">Не выводить</option></select></label>:
          <label className="field"><span>Плановое время на листе</span>
            <select value={c.time==='planned'?'planned':'off'} onChange={e=>patch({
              time:e.target.value as Config['time'],hidden:c.hidden.filter(h=>!h.endsWith('.time'))})}>
              <option value="off">Не выводить</option><option value="planned">Время по графику</option>
            </select></label>}
        <label className="field"><span>Подписи в таблице</span><select value={c.signMode} onChange={e=>patch({signMode:e.target.value as Config['signMode']})}>
          <option value="values">Как в записи</option><option value="blank">Оставить место для подписи</option><option value="off">Скрыть графы подписей</option></select></label>
        <label className="field"><span>Строка для подписи под таблицей</span>
          <input value={c.signature} maxLength={80} onChange={e=>patch({signature:e.target.value})} placeholder="Пусто — без строки"/></label>
        <label className="field spanFull"><span>Логотип до 300 КБ</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>changeLogo(e.target.files?.[0])}/></label>
      </div>
      {c.logo?<div className="logoRow"><img src={c.logo} alt="Логотип"/><button className="link" onClick={()=>patch({logo:''})}>Убрать логотип</button></div>
        :<label className="checkRow"><input type="checkbox" checked={c.brand} onChange={e=>patch({brand:e.target.checked})}/>Название «ОстроГорячо» в шапке</label>}
      <h3 className="subHead">Графы для печати</h3>
      <p className="footnote">Снимите отметку, чтобы скрыть графу. Названия и порядок меняются только в печати. Служебное время всегда скрыто.</p>
      {j.blocks.map(b=><div key={b.id} className="colGroup">
        {b.name&&<h4>{b.name}</h4>}
        {ordered(b,c).map((f,i,fields)=>{
          const k=b.id+'.'+f.key;
          const disabled=(f.key==='time' && c.time==='off') || (isSign(f)&&c.signMode==='off');
          const planned=f.key==='time'&&c.time==='planned';
          return <div key={k} className="colSetting">
            <input aria-label={'Печатать графу «'+f.label+'»'} type="checkbox" disabled={disabled}
              checked={!disabled&&!c.hidden.includes(k)} onChange={e=>patch({hidden:e.target.checked?c.hidden.filter(h=>h!==k):[...c.hidden,k]})}/>
            <input className="rename" aria-label={'Название графы «'+f.label+'»'} disabled={disabled||planned||c.hidden.includes(k)} maxLength={70}
              value={planned?'Время по графику':c.aliases[k]??f.label} placeholder={f.label}
              onChange={e=>patch({aliases:{...c.aliases,[k]:e.target.value}})}/>
            <button type="button" className="iconBtn" aria-label={'Выше · '+f.label} disabled={i===0} onClick={()=>move(b,i,-1)}><ArrowUp/></button>
            <button type="button" className="iconBtn" aria-label={'Ниже · '+f.label} disabled={i===fields.length-1} onClick={()=>move(b,i,1)}><ArrowDown/></button>
          </div>
        })}
      </div>)}
    </div>
    {error&&<p role="alert" className="formError">{error}</p>}
    <footer className="dialogFoot"><button className="btn quiet pushLeft" onClick={()=>{set(freshConfig(j));warn('')}}><RotateCcw/>Сбросить</button>
      <button className="btn" onClick={close}>Отмена</button>
      <button className="btn primary" onClick={()=>{
        if(j.blocks.some(b=>visible(b,c).length===0))return warn('Оставьте хотя бы одну графу в каждом разделе.');
        save(c);
      }}><Check/>Сохранить форму</button></footer>
  </Dialog>
}
