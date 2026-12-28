import { useState } from 'react';
import { Check } from 'lucide-react';
import { journalsFor, ids as builtins,idsFor } from './journals';
import { type Site, makeId } from './model';
import Dialog from './Dialog';

export default function SiteEditor({site,others,close,submit}:{site?:Site;others:Site[];close:()=>void;submit:(v:Site)=>void}){
  const [v,set]=useState<Site>(()=>site||{id:makeId(),name:'',enabled:[...builtins],lead:'',address:''});
  const journals=journalsFor(v),ids=idsFor(v);
  const [error,warn]=useState('');
  return <Dialog title={site?'Настройки точки':'Новая точка'} close={close} subtitle="Сведения о точке и набор доступных журналов">
    <form onSubmit={e=>{e.preventDefault();
      if(!v.name.trim()||others.some(s=>s.id!==v.id&&s.name.toLowerCase()===v.name.trim().toLowerCase()))return warn('Введите уникальное название точки.');
      submit({...v,name:v.name.trim()});
    }}>
      <div className="dialogBody">
        <div className="formGrid">
          <label className="field"><span>Название точки</span><input value={v.name} maxLength={70} required onChange={e=>set({...v,name:e.target.value})}/></label>
          <label className="field"><span>Ответственный для печати</span><input value={v.lead} maxLength={70} onChange={e=>set({...v,lead:e.target.value})}/></label>
          <label className="field spanFull"><span>Адрес для печати</span><input value={v.address} maxLength={180} onChange={e=>set({...v,address:e.target.value})}/></label>
        </div>
        <div className="sectionLine"><h3>Включено {v.enabled.length} из {journals.length}</h3>
          <button type="button" className="link" onClick={()=>set({...v,enabled:v.enabled.length===ids.length?[]:[...ids]})}>{v.enabled.length===ids.length?'Снять все':'Выбрать все'}</button>
        </div>
        <p className="footnote">При отключении журнала записи сохранятся. Включите его снова, чтобы их открыть.</p>
        <div className="checkList">{journals.map(j=><label key={j.id} className="checkRow">
          <input type="checkbox" checked={v.enabled.includes(j.id)} onChange={e=>set({...v,enabled:e.target.checked?[...v.enabled,j.id]:v.enabled.filter(id=>id!==j.id)})}/>
          <j.icon size={16}/>{j.title}</label>)}</div>
      </div>
      {error&&<p className="formError">{error}</p>}
      <footer className="dialogFoot"><button type="button" className="btn" onClick={close}>Отмена</button>
        <button className="btn primary"><Check/>Сохранить точку</button></footer>
    </form>
  </Dialog>
}
