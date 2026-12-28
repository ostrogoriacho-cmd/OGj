import BotPage, {slotName} from './BotPage';
import { connected } from './api';
import StepForm from './StepForm';
import { plan,resolveTask,type Slot } from '../bot/plan.ts';
import { Bot, Bell } from 'lucide-react';
import { useState, useEffect, type ReactNode } from 'react';
import { Archive, ArchiveRestore, ArrowLeft, ArrowUpRight, BookOpen, Bookmark, CalendarDays, CheckCircle2,
  ChefHat, ChevronRight, ChevronsUpDown, Coffee, Flame, History, LayoutGrid, LogOut, Menu, Pencil, Plus,
  Printer, Search, Settings2, ShieldCheck, Sparkles, Store, Users, X, FileText, Monitor,
  List, UserCog, SlidersHorizontal, Info, FileDown } from 'lucide-react';
import { useAuth } from './AuthContext';
import AdminPanel from './AdminPanel';
import { sorted,sortedFor,type JournalDef, type Data, attention } from './journals';
import { type Site, type Entry, type Config, freshConfig, makeId, useLibrary, pretty, countLabel, showCount, searchKey } from './model';
import EntryEditor from './EntryEditor';
import Dialog from './Dialog';
import SiteEditor from './SiteEditor';
import { Sheet, PrintSettings, Preview } from './Print';
import DevicesPage from './DevicesPage';
import { Radio } from 'lucide-react';
import { localStamp } from '../bot/devices.ts';
import { defaultSchedule } from '../bot/plan.ts';

import JournalDesigner from './JournalDesigner';
import {useNotices} from './useNotices';

const definition=(s:Site,id:number)=>JSON.stringify(s.customJournals?.find(f=>f.id===id));
const primary=[['Все журналы',BookOpen],['Новые',Sparkles],['Избранное',Bookmark]] as const;
const groups=[['Контроль',ShieldCheck],['Кухня',ChefHat],['Бар',Coffee],['Персонал',Users]] as const;
type Screen = 'catalog'|'journal'|'history'|'bot'|'devices'|'designer';
type WindowMode = 'admin'|'site'|'newsite'|'settings'|'print'|'editor'|'choose'|'detail'|'archive'|'step'|null;

function searchForms(forms:JournalDef[],q:string){
  const needle=searchKey(q).replace(/^кега$/,'кег');
  return needle?forms.filter(j=>searchKey([j.code,j.title,j.summary,j.area,j.source,...j.blocks.flatMap(b=>[b.name,...b.fields.map(f=>f.label)])].join(' ')).includes(needle)):forms;
}
function SearchBox({value,change,label}:{value:string;change:(s:string)=>void;label:string}){
  return <div className="searchbox"><Search/><input type="search" aria-label={label} placeholder={label} value={value} onChange={e=>change(e.target.value)}/>
    {value&&<button aria-label="Очистить поиск" onClick={()=>change('')}><X size={15}/></button>}</div>
}
function Badge({j}:{j:JournalDef}){return <span className={'glyph area-'+j.area}><j.icon aria-hidden/></span>}
function Empty({children,body,button}:{children:ReactNode;body:string;button?:ReactNode}){
  return <div className="empty"><FileText/><h3>{children}</h3><p>{body}</p>{button}</div>
}
function safeRead<T>(k:string,fallback:T):T{try{return JSON.parse(localStorage.getItem(k)||'null')??fallback;}catch{return fallback;}}
function remember(k:string,v:unknown){try{localStorage.setItem(k,JSON.stringify(v));}catch{/* Preferences are optional. */}}
const counts=(j:JournalDef,e:Entry[])=>e.filter(x=>x.journal===j.id&&!x.archived).length;
export default function App(){
  const {currentUser:account,isAdmin,logout}=useAuth();
  const user=account!;
  const canEdit=isAdmin||user.canEdit;
  const {lib,save,fail,problem,loading,status,accept}=useLibrary();
  const [slot,prepare]=useState<Slot>();
  const [now,setNow]=useState(()=>new Date());
  const [draft,startDraft]=useState<{point:string;schema?:string}>();
  useEffect(()=>{
    const tick=()=>setNow(new Date());
    const id=window.setInterval(tick,10000);
    window.addEventListener('focus',tick);
    return ()=>{window.clearInterval(id);window.removeEventListener('focus',tick);};
  },[]);
  const sites=lib.sites.filter(s=>isAdmin||user.assignedJournals.length>0&&(!user.assignedSites||user.assignedSites.includes(s.id)));
  const [siteId,setSite]=useState(()=>safeRead('og_site_'+user.id,''));
  const site=sites.find(s=>s.id===siteId)||sites[0];
  const [nav,toggleNav]=useState(false);
  const [screen,navigate]=useState<Screen>(()=>canEdit&&location.hash==='#bot-test'?'bot':location.hash==='#devices'?'devices':'catalog');
  const [tab,filter]=useState('Все журналы');
  const [q,query]=useState('');
  const [query2,search2]=useState('');
  const [compact,changeLayout]=useState<boolean>(()=>safeRead('og_compact',false));
  const [favs,star]=useState<number[]>(()=>safeRead('og_fav_'+user.id,[]));
  const [modal,open]=useState<WindowMode>(null);
  const [routeHash,routeChanged]=useState(()=>location.hash);
  useEffect(()=>{
    const changed=()=>routeChanged(location.hash);
    window.addEventListener('hashchange',changed);
    return ()=>window.removeEventListener('hashchange',changed);
  },[]);
  const [sid,pick]=useState(0);
  const [blockId,pickBlock]=useState('');
  const [snapshot,select]=useState<Entry>();
  const current=snapshot&&lib.entries.find(e=>e.id===snapshot.id&&e.point===site?.id&&e.journal===sid&&
    !e.archived&&site.enabled.includes(e.journal)&&(isAdmin||user.assignedJournals.includes(e.journal)));
  const target=modal==='detail'?current:current?snapshot:undefined;
  const [draftBlank,setBlank]=useState(false);
  const [backPrint,setBackPrint]=useState(false);
  const [from,setFrom]=useState(''),[to,setTo]=useState('');
  const [msg,toast]=useState('');
  useEffect(()=>{
    if(!loading&&snapshot&&!current&&['detail','archive','editor'].includes(modal||'')){
      open(null);select(undefined);startDraft(undefined);prepare(undefined);
      toast('Запись больше недоступна. Список обновлён.');
    }
  },[loading,snapshot,current,modal]);
  useEffect(()=>{if(!msg)return;const t=window.setTimeout(()=>toast(''),3000);return()=>window.clearTimeout(t);},[msg]);
  useEffect(()=>{if(!nav)return;const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')toggleNav(false)};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);},[nav]);
  const plans=sites.map(point=>({point,day:plan(point,lib.entries,now)}));
  const jobs=plans.flatMap(({point,day})=>day.onDuty?.user===user.id&&canEdit?
    day.pending.filter(t=>isAdmin||user.assignedJournals.includes(t.journal))
      .map(t=>({point,t,elapsed:day.minute-t.due,shift:day.onDuty!.started})):[]);
  const {shown:shownAlerts,dismiss,unavailable}=useNotices(jobs,user.id,loading||!!problem,now);
  const notice=jobs.find(x=>x.t.key===shownAlerts[0]?.key);
  useEffect(()=>{
    if(loading||problem||modal||!connected||!location.hash)return;
    const hash=new URLSearchParams(location.hash.slice(1));
    const key=hash.get('chat')||hash.get('form');
    if(!key)return;
    history.replaceState(null,'',location.pathname);
    routeChanged('');
    const job=jobs.find(x=>x.t.key===key);
    if(!job){toast('Задание уже закрыто или относится к другой смене.');return;}
    setSite(job.point.id);openTask(job.t,hash.has('chat'),job.point);
  },[loading,problem,lib,modal,routeHash]);
  if(loading)return <div className="og loginPage"><article>{problem||'Открываем данные точки…'}</article></div>;
  if(!site)return <div className="og"><Empty body="Обратитесь к администратору." button={<button className="btn" onClick={logout}>Выйти</button>}>Нет доступных точек</Empty></div>;
  const forms=sortedFor(site).filter(j=>site.enabled.includes(j.id)&&(isAdmin||user.assignedJournals.includes(j.id)));
  const duty=plans.find(p=>p.point.id===site.id)?.day.onDuty;
  const manager=duty?.user===user.id?user.fullName:'';
  const records=lib.entries.filter(e=>e.point===site.id && forms.some(j=>j.id===e.journal));
  const matches=(t:string)=>forms.filter(j=>t==='Все журналы'||(t==='Новые'?j.id>10&&j.id<=16:t==='Избранное'?favs.includes(j.id):t===j.area));
  const filtered=searchForms(matches(tab),q);
  const active=forms.find(j=>j.id===sid);
  const j=active||forms[0]||sorted[0];
  const changedForm=(modal==='editor'||modal==='step')&&(!active||!canEdit||draft?.point!==site.id||
    draft?.schema!==definition(site,sid)||!!snapshot&&!current);
  const block=j.blocks.find(b=>b.id===blockId)||j.blocks[0];
  const key=site.id+':'+j.id;
  const cfg=lib.templates[key]||freshConfig(j);
  const rows=records.filter(e=>e.journal===j.id&&!e.archived);
  const selected=rows.filter(e=>(!from||e.values.date>=from)&&(!to||e.values.date<=to));
  const shown=selected.filter(e=>e.block===block.id);
  const dates=selected.map(e=>e.values.date).sort();
  const dayRange=dates.length?(pretty(dates[0])+(dates[0]===dates[dates.length-1]?'':' — '+pretty(dates[dates.length-1]))):'';
  const period=from&&to?pretty(from)+' — '+pretty(to):from?'с '+pretty(from):to?'по '+pretty(to):dayRange;
  const actual:Screen=screen==='journal'&&!active?'catalog':screen;
  const printProps={site,j,cfg,period,entries:selected,blank:draftBlank || !selected.length};
  const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(new Date());
  const close=()=>{open(null);prepare(undefined);startDraft(undefined);};
  function openTask(t:Slot,step:boolean,point=site){
    startDraft({point:point.id,schema:definition(point,t.journal)});
    pick(t.journal);pickBlock(t.block);select(undefined);prepare(t);open(step?'step':'editor');dismiss(t.key);
  }
  function showBot(jump=false){
    const current=(jump&&notice?notice.point:site);
    if(jump&&jobs.length&&!jobs.some(j=>j.point.id===current.id))setSite(jobs[0].point.id);
    else setSite(current.id);
    navigate('bot');toggleNav(false);dismiss();window.scrollTo(0,0);
  }
  function go(t:string){
    filter(t);navigate('catalog');query('');close();toggleNav(false);window.scrollTo(0,0);
  }
  function chooseSite(id:string){
    setSite(id);remember('og_site_'+user.id,id);
    if(screen==='devices'){close();toggleNav(false);window.scrollTo(0,0);}else go('Все журналы');
  }
  function openJournal(item:JournalDef,entry?:Entry){
    pick(item.id);pickBlock(entry?.block||item.blocks[0].id);select(entry);setFrom('');setTo('');setBlank(false);
    navigate('journal');close();toggleNav(false);window.scrollTo(0,0);
  }
  function starred(item:JournalDef){
    const marked=favs.includes(item.id);
    return <button aria-pressed={marked} className={'bookmark iconBtn'+(marked?' saved':'')} aria-label={(marked?'Убрать из избранного · ':'В избранное · ')+item.title} onClick={()=>{
      const next=marked?favs.filter(id=>id!==item.id):[...favs,item.id];
      star(next);remember('og_fav_'+user.id,next);
    }}><Bookmark fill={marked?'currentColor':'none'}/></button>
  }
  function begin(e?:Entry,form=j){
    startDraft({point:site.id,schema:definition(site,form.id)});
    select(e);open('editor');
  }
  async function persist(entry:Entry,old:Entry|undefined,verb:string,sourceIds?:Data){
    if(!canEdit||!forms.some(x=>x.id===entry.journal)||entry.point!==site.id)return;
    const latest=lib.entries.find(x=>x.id===entry.id);
    if(old && latest?.history.length!==old.history.length){alert('Запись уже изменена. Откройте её заново.');close();return;}
    let link=resolveTask(site,lib.entries,entry);
    if(link.error&&old?.archived&&!entry.archived&&entry.task!==null){
      if(!confirm(link.error+' Восстановить запись вне графика? Данные останутся в журнале.'))return false;
      link=resolveTask(site,lib.entries,{...entry,task:null});
    }
    if(link.error){alert(link.error);return false;}
    const change={time:new Date().toISOString(),author:user.fullName,verb,previous:old?.values,previousTask:old?.task,previousSources:old?.sources};
    const updated={...entry,task:link.task,history:[change,...entry.history]};
    const entries=[updated,...lib.entries.filter(e=>e.id!==entry.id)];
    const data={id:entry.id,journal:entry.journal,point:entry.point,block:entry.block,values:entry.values,
      archived:entry.archived,previous:old?.history.length,slot:slot?.key,sourceIds,task:link.task,schema:draft?.schema};
    if(await save({...lib,entries},{type:'entry',data})){close();toast(verb);return true;}
    return false;
  }
  async function submit(values:Data,b:string,sourceIds?:Data,task?:string|null){
    if(changedForm){alert('Откройте обновлённый бланк.');return;}
    if(slot){
      const check=plan(site,lib.entries,new Date());
      if(check.onDuty?.user!==user.id||!check.slots.some(t=>t.key===slot.key&&!t.filled)){
        alert('Проверка уже выполнена или смена завершена.');close();return;
      }
    }
    const e=target||{id:makeId(),journal:j.id,point:site.id,history:[],block:b,values};
    if(await persist({...e,values,task:slot?.key??task},target,target?'Запись изменена':'Запись добавлена',sourceIds)){
      pickBlock(b);setFrom('');setTo('');setBlank(false);
    }
  }
  async function storeCustom(next:Site){
    if(!isAdmin||next.id!==site.id)return false;
    const sites=lib.sites.map(s=>s.id===next.id?{...s,enabled:next.enabled,customJournals:next.customJournals}:s);
    const form=next.customJournals?.find(f=>definition(site,f.id)!==JSON.stringify(f));
    const ok=await save({...lib,sites},{type:'custom',site:next.id,enabled:next.enabled,form});
    if(ok)toast('Список журналов сохранён');
    return ok;
  }
  async function storeSite(s:Site){
    const {id,name,address,lead,enabled}=s;
    const data={id,name,address,lead,enabled};
    const updated=modal==='newsite'?[...lib.sites,data]:lib.sites.map(item=>item.id===s.id?{...item,...data}:item);
    if(await save({...lib,sites:updated},{type:'site',data})){chooseSite(s.id);toast('Настройки точки сохранены');}
  }
  function showSettings(back=false){setBackPrint(back);open('settings');}
  function showPrint(){setBlank(!selected.length);open('print');}
  async function storeConfig(c:Config){
    if(await save({...lib,templates:{...lib.templates,[key]:c}},{type:'print',site:site.id,journal:j.id,cfg:c})){open(backPrint?'print':null);toast('Печатная форма сохранена');}
  }
  function newButton(){return canEdit?<button className="btn primary" onClick={()=>begin()}><Plus/>Добавить запись</button>:null;}
  function menu(label:string,icon:ReactNode,count?:number){
    const on=actual==='catalog'&&tab===label;
    return <button className={'navLink'+(on?' active':'')} key={label} aria-current={on?'page':undefined} onClick={()=>go(label)}>{icon}{label}<span>{count}</span></button>
  }
  const actionHistory=records.flatMap(entry=>entry.history.map((change,i)=>({entry,change,i}))).sort((a,b)=>b.change.time.localeCompare(a.change.time));
  return <>
    <div className="og shell">
      {nav&&<button className="navShade" aria-label="Скрыть меню" onClick={()=>toggleNav(false)}/>}
      <aside className={'leftRail'+(nav?' expanded':'')}>
        <button className="brand" onClick={()=>go('Все журналы')}><span><Flame size={25} fill="currentColor"/></span><strong>Остро<em>Горячо</em></strong></button>
        <div className="siteBox"><Store/><div><small>Точка</small><strong>{site.name}</strong></div><ChevronsUpDown/>
          <select aria-label="Выбрать точку" value={site.id} onChange={e=>e.target.value==='+'?open('newsite'):chooseSite(e.target.value)}>
            {sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
            {isAdmin&&<option value="+">+ Добавить точку</option>}</select>
        </div>
        <nav>
          {primary.map(([label,Icon])=>menu(label,<Icon/>,matches(label).length))}
          {canEdit&&<button className={'navLink'+(actual==='bot'?' active':'')} onClick={()=>showBot()}><Bot/>Бот{jobs.length>0&&<span>{jobs.length}</span>}</button>}
          <button className={'navLink'+(actual==='devices'?' active':'')} onClick={()=>{navigate('devices');toggleNav(false);window.scrollTo(0,0)}}><Radio/>Датчики и сеть</button>
          <h3>Разделы</h3>
          {groups.map(([label,Icon])=>menu(label,<Icon/>,matches(label).length))}
          {isAdmin&&<><h3>Управление</h3>
            <button className={'navLink'+(actual==='history'?' active':'')} onClick={()=>{navigate('history');toggleNav(false);window.scrollTo(0,0);}}><History/>История действий</button>
            <button className={'navLink'+(actual==='designer'?' active':'')} onClick={()=>{navigate('designer');toggleNav(false);window.scrollTo(0,0)}}><FileText/>Свои журналы</button>
            <button className="navLink" onClick={()=>{toggleNav(false);open('site')}}><Settings2/>Настройки точки</button>
            <button className="navLink" onClick={()=>{toggleNav(false);open('admin')}}><UserCog/>Пользователи</button>
          </>}
        </nav>
        <div className="profile"><div className="avatar">{user.fullName.split(' ').map(s=>s[0]).slice(0,2).join('')}</div>
          <div><strong>{isAdmin?'Администратор':user.fullName}</strong><small>{isAdmin?'Управление сетью':canEdit?'Управляющий':'Только просмотр'}</small></div>
          <button aria-label="Выйти" title="Выйти" className="iconBtn" onClick={logout}><LogOut/></button>
        </div>
      </aside>
      <main className="workArea">
        <div className="topline">
          <button aria-label="Открыть меню" className="iconBtn miniMenu" onClick={()=>toggleNav(true)}><Menu/></button>
          <strong className={connected?'liveMode':'demoMode'}><Monitor/>{connected?'Рабочая база':'Демо'}</strong><span>{connected?'На этом компьютере':'Только для примеров. Для работы запустите «Открыть журналы.cmd»'}</span>
          {canEdit&&<button className="link topBot" onClick={()=>showBot(true)}><Bell/>{jobs.length?'К заполнению · '+jobs.length:'Бот'}</button>}
          <div className="today"><CalendarDays/>{date}</div>
        </div>
        {fail&&<p role="alert" className="formError">Хранилище браузера недоступно. Записи не будут сохранены.</p>}
        {problem&&<div className="formError" role="alert">{problem}</div>}
        {unavailable&&!problem&&<div className="formError" role="alert">Не удалось проверить напоминания. Список заданий доступен в разделе «Бот».</div>}
        {notice&&<div role="status" className="botNotice">
          <Bell/><div className="botMain"><strong>{notice.point.name} · {notice.t.time}{shownAlerts[0].again?' · Повторное напоминание':''}</strong><p>Нет записи в журнале «{slotName(notice.t,notice.point)}». Подготовить запись?</p>
            {shownAlerts.length>1&&<button className="link" onClick={()=>dismiss(notice.t.key)}>Следующее напоминание · ещё {shownAlerts.length-1}</button>}</div>
          <div className="botActions"><button className="btn" onClick={()=>{setSite(notice.point.id);openTask(notice.t,false,notice.point)}}>Открыть форму</button>
          <button className="btn primary" onClick={()=>{setSite(notice.point.id);openTask(notice.t,true,notice.point)}}>Заполнить с ботом</button>
          <button className="iconBtn" aria-label="Скрыть напоминание" onClick={()=>dismiss(notice.t.key)}><X/></button></div></div>}
        {actual==='bot'&&canEdit&&<BotPage key={site.id} site={site} lib={lib} status={status} accept={accept} now={now} save={save} toast={toast} start={openTask}/>}
        {actual==='devices'&&<DevicesPage key={site.id} site={site} lib={lib} now={now} save={save} toast={toast}/>}
        {actual==='designer'&&isAdmin&&<JournalDesigner key={site.id} site={site} sites={lib.sites} save={storeCustom} openJournal={openJournal}/>}
        {actual==='catalog'&&<div className="content">
          <div className="pageHead"><div>
            <h1>{tab==='Все журналы'?'Журналы ХАССП':tab==='Новые'?'Новые журналы':tab}</h1>
            <p>{tab==='Новые'?'Пять бланков из документов и приёмка сырья по СОП № 8':site.name+'  ·  '+showCount(matches(tab).length)+'  ·  '+countLabel(records.filter(x=>!x.archived&&matches(tab).some(f=>f.id===x.journal)).length)}</p>
          </div>
          {canEdit&&forms.length>0&&<button className="btn primary" onClick={()=>{search2('');open('choose')}}><Plus/>Новая запись</button>}</div>
          <div className="tools"><SearchBox value={q} change={query} label="Найти журнал или графу"/>
            <div className="viewSwitch">{[LayoutGrid,List].map((Icon,i)=><button key={i} aria-label={i?'Список':'Карточки'} aria-pressed={compact===!!i} onClick={()=>{changeLayout(!!i);remember('og_compact',!!i)}}><Icon/></button>)}</div>
          </div>
          <div className={'journalGrid'+(compact?' compact':'')}>{filtered.map(item=>{
            const n=counts(item,records);
            return <article className="journalCard" key={item.id}>
              <button className="cardLink" onClick={()=>openJournal(item)} aria-label={'Открыть · '+item.title}>
              <div className="cardTop"><Badge j={item}/><span className="eyebrow">{item.id>=1000?item.area:item.code||'Сеть'}</span>
                  {item.id>10&&<span className="newLabel">{item.id>=1000?'Свой':'Новый'}</span>}</div>
                <div className="cardText"><h2>{item.title}</h2><p>{item.summary}</p></div>
                <div className="cardFoot"><span>{countLabel(n)}</span><ArrowUpRight/></div>
              </button>
              {starred(item)}
            </article>
          })}</div>
          {!filtered.length&&<Empty body={q?'Попробуйте другое слово.':tab==='Избранное'?'Нажмите на закладку в карточке журнала.':'Проверьте выбранный раздел и настройки точки.'}
            button={<button className="btn" onClick={()=>go('Все журналы')}>Ко всем журналам</button>}>{q?'Ничего не найдено':'Здесь пока нет журналов'}</Empty>}
        </div>}
        {actual==='journal'&&<div className="content">
          <button className="back" onClick={()=>{navigate('catalog');window.scrollTo(0,0)}}><ArrowLeft/>К журналам</button>
          <div className="detailHeading">
            <Badge j={j}/><div><div className="kicker">{j.code?j.code+'  ·  ':''}{j.area}  /  {site.name}</div>
            <h1>{j.title}</h1></div>{starred(j)}
          </div>
          <div className="sourceLine"><FileText/>{j.source}</div>
          {j.notes&&<div className="hint"><Info/>{j.notes}</div>}
          <div className="tools actions">
            {newButton()}
            <button className="btn" onClick={showPrint} disabled={!!(from&&to&&to<from)}><Printer/>Печать / PDF</button>
            {isAdmin&&<button className="btn quiet" onClick={()=>showSettings()}><SlidersHorizontal/>Печатная форма</button>}
          </div>
          {j.blocks.length>1&&<div className="switcher">{j.blocks.map(b=>
            <button key={b.id} aria-pressed={b.id===block.id} onClick={()=>pickBlock(b.id)}>{b.name} · {selected.filter(e=>e.block===b.id).length}</button>)}</div>}
          <div className="tableBox"><div className="tableHead">
            <h3>{countLabel(shown.length)}</h3>
            <div className="dates"><label>С <input aria-label="Начало периода" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
              <label>по <input aria-label="Конец периода" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
              {(from||to)&&<button className="iconBtn" aria-label="Весь период" onClick={()=>{setFrom('');setTo('')}}><X/></button>}</div>
          </div>
          {from&&to&&from>to?<p className="formError">Дата окончания раньше начала периода.</p>:
            shown.length?<div className="scrollTable"><table className="dataTable">
              <thead><tr>{block.fields.map(f=><th key={f.key}>{f.label}</th>)}<th className="stickyTools">Действия</th></tr></thead>
              <tbody>{shown.map(e=>{
                const flags=attention(j.id,e.values);
                return <tr key={e.id}>
                  {block.fields.map(f=><td key={f.key} className={flags.includes(f.key)?'flag':''}>{pretty(e.values[f.key])||'—'}</td>)}
                  <td className="stickyTools"><div>
                    <button className="iconBtn" title="Открыть запись" aria-label="Открыть запись" onClick={()=>{select(e);open('detail')}}><FileText/></button>
                    {canEdit&&<><button className="iconBtn" title="Изменить" aria-label="Изменить запись" onClick={()=>begin(e)}><Pencil/></button>
                    <button className="iconBtn" title="В архив" aria-label="В архив" onClick={()=>{select(e);open('archive')}}><Archive/></button></>}</div></td>
                </tr>})}</tbody>
            </table></div>
            :<Empty body={from||to?'Выберите другой период или сбросьте даты.':'Добавьте первую запись или посмотрите бланк перед печатью.'}
              button={<button className="btn" onClick={()=>{setBlank(true);open('print')}}><FileDown/>Чистый бланк</button>}>
              {from||to?'За выбранный период записей нет':'Записей пока нет'}</Empty>}
          </div>
          {j.blocks.length>1&&<p className="footnote">При печати оба раздела попадут на один бланк за выбранный период.</p>}
        </div>}
        {actual==='history'&&isAdmin&&<div className="content">
          <div className="pageHead"><div><h1>История действий</h1><p>{site.name} · Служебные сведения видит администратор. Они не печатаются.</p></div></div>
          <div className="tableBox">{!actionHistory.length?<Empty body="Здесь появятся добавления, изменения и архивирование записей.">История пуста</Empty>:
            <div className="scrollTable"><table className="dataTable"><thead><tr><th>Время действия</th><th>Сотрудник</th><th>Журнал</th><th>Действие</th><th>Запись</th></tr></thead>
              <tbody>{actionHistory.map(({entry:e,change:h,i})=>{
                const form=forms.find(f=>f.id===e.journal)!;
                return <tr key={e.id+i}><td>{new Date(h.time).toLocaleString('ru-RU')}</td><td>{h.author}</td>
                  <td>{form.title}</td><td>{h.verb}</td><td>
                    {e.archived?(i===0?<button className="link" onClick={()=>persist({...e,archived:false},e,'Запись восстановлена')}><ArchiveRestore size={15}/>Восстановить</button>:'В архиве'):
                      <button className="link" onClick={()=>{openJournal(form,e);open('detail')}}>Открыть</button>}</td></tr>
              })}</tbody></table></div>}</div></div>}
      </main>
      {msg&&<div role="status" className="toast"><CheckCircle2/>{msg}</div>}
      {modal==='choose'&&<Dialog title="Выберите журнал" close={close} subtitle={site.name}>
        <div className="dialogBody choose"><SearchBox label="Поиск по журналам" value={query2} change={search2}/>
          {searchForms(forms,query2).map(item=><button key={item.id} className="choice" onClick={()=>{openJournal(item);begin(undefined,item)}}><Badge j={item}/>{item.title}<ChevronRight/></button>)}
          {!searchForms(forms,query2).length&&<p className="footnote">Журналы не найдены.</p>}</div>
      </Dialog>}
      {changedForm&&<Dialog title="Бланк изменился" close={close}><div className="dialogBody">Проверьте доступ и откройте бланк заново. Запись ещё не сохранена.</div><footer className="dialogFoot"><button className="btn primary" onClick={close}>К журналу</button></footer></Dialog>}
      {modal==='editor'&&!changedForm&&active&&canEdit&&<EntryEditor entries={lib.entries} journal={j} initial={block.id} entry={target} slot={slot} manager={manager} point={site.name} location={site} close={close} submit={submit}/>}
      {modal==='step'&&!changedForm&&active&&slot&&canEdit&&<StepForm j={j} site={site.name} slot={slot} manager={manager} location={site} close={close} finish={(values,sourceIds)=>submit(values,slot.block,sourceIds,slot.key)}/>}
      {modal==='archive'&&target&&canEdit&&<Dialog title="Перенести запись в архив?" close={close}>
        <div className="dialogBody"><p>{j.title} · {pretty(target.values.date)}</p><p className="footnote">Запись перестанет выводиться при печати. Администратор сможет вернуть её из истории.</p></div>
        <footer className="dialogFoot"><button className="btn" onClick={close}>Отмена</button>
          <button className="btn primary" onClick={()=>persist({...target,archived:true},target,'Запись в архиве')}>В архив</button></footer></Dialog>}
      {modal==='detail'&&active&&target&&<Dialog title={j.title} subtitle={site.name+(block.name?' · '+block.name:'')} close={close}>
        <div className="dialogBody"><dl className="detailData">
          {block.fields.map(f=><div key={f.key}><dt>{f.label}</dt><dd>{pretty(target.values[f.key])||'—'}
            {target.sources?.[f.key]&&<small className="stepExample">Датчик «{target.sources[f.key].name}» · {localStamp(target.sources[f.key].measuredAt,site.schedule?.zone||defaultSchedule.zone)}</small>}</dd></div>)}
          {target.task===null&&<div><dt>Проверка</dt><dd>Вне графика</dd></div>}
          {target.values.planned&&<div><dt>Время по графику</dt><dd>{target.values.planned}</dd></div>}
        </dl>
        {isAdmin&&<><h3 className="subHead">История записи</h3>
          {target.history.map((h,i)=><div className="audit" key={i}>
            <strong>{h.verb} · {h.author}</strong><p>{new Date(h.time).toLocaleString('ru-RU')}</p>
            {h.previous&&<details><summary>Предыдущие значения</summary>{[...block.fields,{key:'planned',label:'Время по графику'}].map(f=>
              h.previous![f.key]?<p key={f.key}>{f.label} — {pretty(h.previous![f.key])}</p>:null)}</details>}
          </div>)}</>}</div>
        <footer className="dialogFoot"><button className="btn" onClick={close}>Закрыть</button>
          {canEdit&&<button className="btn primary" onClick={()=>begin(target)}><Pencil/>Изменить запись</button>}</footer></Dialog>}
      {modal==='settings'&&active&&isAdmin&&<PrintSettings j={j} config={cfg} close={()=>open(backPrint?'print':null)} save={storeConfig}/>}
      {modal==='print'&&active&&<Preview {...printProps} changeBlank={setBlank} settings={isAdmin?()=>showSettings(true):undefined} close={close}/>}
      {(modal==='site'||modal==='newsite')&&isAdmin&&<SiteEditor site={modal==='site'?site:undefined} others={sites} close={close} submit={storeSite}/>}
    </div>
    {modal==='admin'&&isAdmin&&<div className="adminLayer"><AdminPanel sites={sites} onClose={close}/></div>}
    {actual==='journal'&&active?<div className="onlyPrint">
      <style>{'@page {size: A4 '+cfg.orientation+'; margin: 11mm;}'}</style>
      <Sheet {...printProps} blank={modal==='print'?printProps.blank:!selected.length}/>
    </div>:<div className="onlyPrint">Откройте нужный журнал и выберите «Печать / PDF».</div>}
  </>;
}
