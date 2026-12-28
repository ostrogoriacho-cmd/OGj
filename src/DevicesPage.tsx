import { useState,useEffect } from 'react';
import { ArrowRight, Check, CheckCircle2, Cloud, CloudOff, Database, FolderOpen, HardDrive, History, Pause, Pencil, Play, Plus, Radio, RefreshCw, Thermometer, Trash2 } from 'lucide-react';
import { celsius, destination, fresh, localStamp, normalizeSensor, receipt, sensorError, targets, type Sensor, type Reading } from '../bot/devices.ts';
import { readingFileLimit } from '../bot/reading-folder-info.ts';
import { defaultSchedule } from '../bot/plan.ts';
import { connected, api, explain } from './api';
import { useAuth } from './AuthContext';
import Dialog from './Dialog';
import { journals } from './journals';
import { type Library, makeId, type Site } from './model';
import './devices.css';

type Props={site:Site;lib:Library;now:Date;toast:(s:string)=>void;save:(lib:Library,cmd:Record<string,unknown>)=>Promise<boolean>};
const journalTitle=(id:number)=>journals.find(j=>j.id===id)?.title||'';
function useInternet(){
  const [online,set]=useState(()=>navigator.onLine);
  useEffect(()=>{
    const refresh=()=>set(navigator.onLine);
    window.addEventListener('offline',refresh);window.addEventListener('online',refresh);
    return ()=>{window.removeEventListener('offline',refresh);window.removeEventListener('online',refresh)};
  },[]);
  return online;
}
function Trial({close}:{close:()=>void}){
  const [value,setValue]=useState('3,4');
  const [sample,read]=useState<number>();
  const [sent,send]=useState(false);
  const number=Number(value.replace(',','.').replace('−','-'));
  const valid=/^[+−-]?(?:\d+(?:[,.]\d+)?|[,.]\d+)$/.test(value)&&Number.isFinite(number)&&number>=-273.15;
  return <Dialog title="Проверка без оборудования" subtitle="Учебный пример · Данные остаются в этом окне" close={close}>
    <div className="dialogBody deviceDemo">
      <div className="deviceHint"><Thermometer/><div><strong>Холодильник №1 · Сырьё</strong><p>Представим, что пропал интернет, а датчик передал температуру на компьютер.</p></div></div>
      {sample===undefined?<form onSubmit={e=>{e.preventDefault();if(valid)read(number);}}>
        <label className="field"><span>Пробное показание, °C</span><input value={value} inputMode="decimal" onChange={e=>setValue(e.target.value.trim())} maxLength={14}/></label>
        {!valid&&<p role="alert" className="formError">Введите температуру числом.</p>}
        <button className="btn primary" type="submit" disabled={!valid}>Принять пробное показание<ArrowRight/></button>
      </form>:<>
        <div className="deviceTrack">
          <div><Thermometer/><strong>{celsius(sample)} °C</strong><span>Показание</span></div>
          <ArrowRight/><div><HardDrive/><strong>{sent?'0 в очереди':'1 в очереди'}</strong><span>Компьютер</span></div>
          <ArrowRight/><div>{sent?<CheckCircle2/>:<CloudOff/>}<strong>{sent?'Принято':'Нет связи'}</strong><span>Условный сервер</span></div>
        </div>
        {sample<0||sample>5?<p className="caution">Пример выходит за пределы из бланка. Значение осталось без изменений.</p>:null}
        <p aria-live="polite" className="botHelp">{sent?'В примере сервер подтвердил получение. Повторно отправлять замер не нужно.':'Замер ждёт отправки. Журнал остаётся открытым, пока управляющий не подтвердит запись.'}</p>
        <div className="botActions">{!sent&&<button className="btn primary" onClick={()=>send(receipt('demo',{id:'demo',status:'accepted'})==='sent')}><RefreshCw/>Вернуть связь в примере</button>}
          <button className="btn" onClick={()=>{read(undefined);send(false)}}>Начать заново</button></div>
      </>}
      <p className="footnote">В рабочей базе и очереди ничего не изменится. Пример не обращается к внешним сервисам.</p>
    </div>
    <footer className="dialogFoot"><button className="btn" onClick={close}>Готово</button></footer>
  </Dialog>
}
function Queue({site,admin}:{site:Site;admin:boolean}){
  const info=site.sync,zone=site.schedule?.zone||defaultSchedule.zone;
  const online=useInternet();
  const waiting=info?.mode==='retry';
  return <>
    <section className="botBlock">
      <div className="deviceRow">
        <span className="deviceGlyph"><Database/></span>
        <div><h2>{connected?'Записи хранятся на компьютере':'Записи хранятся в этом браузере'}</h2>
          <p>{connected?'Пока программа запущена, можно вести журналы без интернета.':'Это отдельная демонстрация. Для работы с очередью запустите «Открыть журналы.cmd».'}</p></div>
      </div>
      {!online&&<p className="deviceOffline"><CloudOff size={17}/>Браузер сообщает, что нет сети. Можно продолжать работу локально.</p>}
      <div className="deviceQueue">
        <div><HardDrive/><strong>Эта точка</strong><p>{site.name}</p></div>
        <div><RefreshCw/><strong>В очереди</strong><p>{info?String(info.pending):connected?'Видит администратор':'Только в программе'}</p></div>
        <div><Cloud/><strong>Общий сервер</strong><p>{!info||info.mode==='local'?'Не подключён':waiting?'Повторим попытку':info.mode==='waiting'?'Ожидает отправки':'Подключён'}</p></div>
      </div>
      {info?.lastSync&&<p className="footnote">Последнее подтверждение · {localStamp(info.lastSync,zone)}</p>}
      {info&&info.conflicts>0&&<p className="formError" role="alert">Требуют сверки · {info.conflicts}. Местные данные сохранены. Передача спорных записей приостановлена.</p>}
      {info&&admin&&<div className="syncBreakdown">
        <div><span>Изменения записей</span><strong>{info.entry}</strong></div>
        <div><span>Изменения смен</span><strong>{info.shift}</strong></div>
        <div><span>Показания датчиков</span><strong>{info.reading}</strong></div>
      </div>}
    </section>
    <section className="botBlock">
      <h2>Как будет работать синхронизация</h2>
      <ol className="deviceSteps">
        <li><b>1</b><div><strong>Сохранение на точке</strong><p>Программа записывает изменения в местную базу и добавляет их в очередь. Она сохраняется после перезапуска.</p></div></li>
        <li><b>2</b><div><strong>Отправка после восстановления связи</strong><p>Когда подключим общий сервер, программа сможет отправлять изменения автоматически. Сейчас данные журналов из очереди никуда не передаются.</p></div></li>
        <li><b>3</b><div><strong>Подтверждение от сервера</strong><p>Изменение останется в очереди до подтверждения. Если версии записи отличаются, программа сохранит местную копию для сверки.</p></div></li>
      </ol>
      <p className="footnote">Для Telegram, MAX и почты нужен интернет. Синхронизация не заменяет резервные копии.</p>
    </section>
  </>
}

function RecentReadings({site,sensor,close}:{site:Site;sensor:Sensor;close:()=>void}){
  const [list,set]=useState<(Reading&{source:string;field:string})[]>();
  const [error,warn]=useState('');
  const {currentUser}=useAuth();
  const zone=site.schedule?.zone||defaultSchedule.zone;
  useEffect(()=>{
    let active=true;
    api('samples',{site:site.id,sensor:sensor.id,actor:currentUser?.id}).then(r=>{if(active)set(r.items)}).catch(e=>{if(active)warn(explain(e))});
    return ()=>{active=false};
  },[site.id,sensor.id,currentUser?.id]);
  return <Dialog title="Последние показания" subtitle={site.name+' · '+sensor.name} close={close} wide>
    <div className="dialogBody">
      {error?<p role="alert" className="formError">{error}</p>:!list?<p>Загружаем показания…</p>:!list.length?<p>У этой привязки ещё нет показаний.</p>:
        <><p className="botHelp">До 30 последних замеров по времени точки. Отображаются и прошлые приборы, если вы меняли номер в этой привязке.</p>
        <div className="scrollTable"><table className="dataTable"><thead><tr><th>Источник</th><th>Измерение</th><th>Получено</th><th>°C</th></tr></thead>
          <tbody>{list.map(r=><tr key={r.id}><td>{r.source} · {destination(r.field)?.label}</td><td>{localStamp(r.measuredAt,zone)}</td><td>{localStamp(r.receivedAt,zone)}</td><td>{celsius(r.value)}</td></tr>)}</tbody>
        </table></div></>}
    </div>
    <footer className="dialogFoot"><button className="btn" onClick={close}>Готово</button></footer>
  </Dialog>
}
function ReadingInbox({site,save,lib,toast}:Omit<Props,'now'>){
  const [busy,wait]=useState(false);
  const info=site.folder,zone=site.schedule?.zone||defaultSchedule.zone;
  const sensor=site.sensors?.find(s=>s.source&&!s.paused&&site.enabled.includes(destination(s.field)?.journal||0));
  if(!connected||!info?.available)return <section className="botBlock">
    <h2>Показания из папки</h2>
    <p className="botHelp">{connected?'Для программы не задана папка данных.':'Чтобы принимать файлы с показаниями, запустите «Открыть журналы.cmd» и войдите как администратор.'}</p>
  </section>;
  async function toggle(){
    if(busy||!info)return;
    const enabled=!info.enabled;
    wait(true);
    try{
      if(await save(lib,{type:'readingFolder',site:site.id,enabled})){
        toast(enabled?'Приём из папки включён':'Приём из папки отключён');
      }
    }finally{wait(false)}
  }
  const specimen={point:site.id,source:sensor?.source||'FR-01',measuredAt:'2026-01-12T06:10:00Z',value:3.4,unit:'C'};
  return <section className="botBlock readingInbox">
    <div className="sectionLine">
      <h2>Показания из папки</h2>
      <button className="btn" disabled={busy} onClick={toggle}>{info.enabled?<Pause/>:<Play/>}
        {info.enabled?'Отключить приём из папки':'Включить приём из папки'}
      </button>
    </div>
    <p className="botHelp">{info.enabled?
      'Программа проверяет папку точки «'+site.name+'» примерно раз в 10 секунд. Файлы остаются на месте.':
      'Приём выключен. После включения программа создаст папку точки «'+site.name+'» и проверит в том числе файлы, которые уже в ней лежат.'}</p>
    <div className="inboxPath"><FolderOpen size={18} aria-hidden/><code>{info.path}</code></div>
    {info.enabled&&<>
      {info.checkedAt?<div className="inboxResults">
        <p>Проверено {localStamp(info.checkedAt,zone)} · файлы в папке</p>
        <div className="syncBreakdown">
          <div><span>Принято</span><strong>{info.accepted}</strong></div>
          <div><span>Повторы</span><strong>{info.duplicates}</strong></div>
          <div><span>Отклонено</span><strong>{info.rejected}</strong></div>
        </div>
        {info.more&&<p>Проверка продолжается. Остальные файлы программа прочитает при следующем опросе.</p>}
      </div>:!info.error&&<p className="botHelp">Ждём первую проверку папки.</p>}
      {info.error&&<p role="alert" className="formError">{info.error}</p>}
    </>}
    <details>
      <summary>Как передавать показания</summary>
      <ol className="deviceSteps">
        <li><b>1</b><div><strong>Укажите номер прибора</strong>
          <p>В настройках датчика выберите графу действующего журнала. Укажите тот же номер, который передаёт прибор. Пробные файлы в рабочую папку не кладите.</p></div></li>
        <li><b>2</b><div><strong>Настройте выгрузку на этот компьютер</strong>
          <p>Укажите программе прибора папку выше. Она находится внутри папки программы. Дайте доступ на запись только доверенному источнику.</p>
          <p>Один замер — один файл JSON в кодировке UTF-8 до {readingFileLimit/1024} КБ. Используйте латинские буквы, цифры, дефис или подчёркивание. Сначала запишите файл с расширением .tmp, затем замените его на .json.</p>
          <p>Пример структуры файла для специалиста</p>
          <pre>{JSON.stringify(specimen,null,2)}</pre>
          <p>В поле <code>point</code> нужен код этой точки, в <code>source</code> — номер датчика. Укажите фактическое время замера в <code>measuredAt</code> по UTC с буквой Z. В <code>value</code> передавайте число в градусах Цельсия с точкой, без кавычек.</p>
        </div></li>
        <li><b>3</b><div><strong>Проверьте результат</strong>
          <p>Посмотрите статус и историю показаний. Исправьте отклонённый файл и сохраните заново. Повторный замер с тем же номером и временем не заменяет принятый. Обработанные файлы можно перенести в архив вручную.</p></div></li>
      </ol>
    </details>
  </section>;
}
export default function DevicesPage({site,lib,now,save,toast}:Props){
  const {isAdmin,currentUser}=useAuth();
  const [view,change]=useState<'sensors'|'sync'>('sensors');
  const [trial,show]=useState(false);
  const [draft,edit]=useState<Sensor>();
  const [historySensor,inspect]=useState<Sensor>();
  const [error,warn]=useState('');
  const [busy,wait]=useState(false);
  const devices=site.sensors||[];
  const enabled=site.enabled.filter(j=>isAdmin||currentUser?.assignedJournals.includes(j));
  const options=targets.filter(t=>enabled.includes(t.journal));
  const free=options.find(t=>!devices.some(s=>s.field===t.field));
  const existing=draft&&devices.find(s=>s.id===draft.id);
  const visible=devices.filter(s=>isAdmin||enabled.includes(destination(s.field)?.journal||0));
  const zone=site.schedule?.zone||defaultSchedule.zone;
  useEffect(()=>{
    if(location.hash==='#devices')history.replaceState(null,'',location.href.split('#')[0]);
  },[]);
  function patch(data:Partial<Sensor>){if(draft)edit({...draft,...data});warn('');}
  function begin(sensor?:Sensor){
    warn('');
    if(sensor)edit(sensor);
    else if(free)edit({id:makeId(),name:free.label,source:'',field:free.field,minutes:15,paused:false});
  }
  async function commit(device:Sensor,remove=false){
    if(!isAdmin||busy)return;
    if(remove&&!confirm('Убрать привязку «'+device.name+'»? Прежние показания и записи останутся в базе.'))return;
    if(!remove){
      const error=sensorError(device,devices,enabled);
      if(error){warn(error);return;}
    }
    const clean=normalizeSensor(device);
    const sensors=devices.filter(d=>d.id!==clean.id);
    if(!remove)sensors.push(clean);
    wait(true);
    try{
      const changed=await save({...lib,sites:lib.sites.map(s=>s.id===site.id?{...s,sensors}:s)},
        {type:'sensor',site:site.id,sensor:clean,remove});
      if(changed){edit(undefined);warn('');toast(remove?'Привязка удалена':'Настройки датчика сохранены');}
    }finally{wait(false)}
  }
  const add=()=>isAdmin&&free?<button className="btn primary" onClick={()=>begin()}><Plus/>Добавить датчик</button>:null;
  return <div className="content botPage devicesPage">
    <div className="pageHead"><div><h1>Датчики и сеть</h1><p>{site.name} · Оборудование и хранение данных</p></div>
      <button className="btn" onClick={()=>show(true)}><Play/>Проверить на примере</button>
    </div>
    <div className="botTabs">
      <button aria-pressed={view==='sensors'} onClick={()=>change('sensors')}><Radio/>Датчики</button>
      <button aria-pressed={view==='sync'} onClick={()=>change('sync')}><RefreshCw/>Синхронизация{site.sync?.pending?' · '+site.sync.pending:''}</button>
    </div>
    {view==='sync'?<Queue site={site} admin={isAdmin}/>:<>
      <section className="botBlock">
        <div className="sectionLine"><h2>Температурные датчики</h2>{visible.length>0&&add()}</div>
        {!site.collector&&<p className="botHelp">Оборудование пока не подключено. {isAdmin?'Можно заранее указать место установки и выбрать графу журнала. Номер датчика можно добавить позже.':'Пока показания можно внести вручную.'}</p>}
        {site.sensorError&&<p className="formError" role="alert">{site.sensorError}</p>}
        {!visible.length?<div className="deviceEmpty">
          <span className="deviceGlyph"><Thermometer/></span><h3>На точке пока нет датчиков</h3>
          <p>{options.length?'Например, для холодильника с сырьём можно подготовить графу в журнале температур.':'Включите журнал с подходящей графой в настройках точки.'}</p>{add()}
        </div>:<div className="deviceList">{visible.map(d=>{
          const t=destination(d.field)!;
          const linked=d.source||d.hasSource;
          const active=enabled.includes(t.journal)&&!d.paused;
          const usable=active&&fresh(d,now);
          const status=!enabled.includes(t.journal)?'Журнал отключён':d.paused?'Приостановлен':!linked?'Нужен номер':usable?'Свежий замер':d.latest?'Замер устарел':site.collector?'Ожидаем замер':'Ждёт подключения';
          return <div className="deviceRow" key={d.id}>
            <span className="deviceGlyph"><Thermometer/></span><div className="deviceInfo">
              <strong>{d.name}</strong><p>{journalTitle(t.journal)} · {t.label}</p>
              <p>{isAdmin&&d.source?'№ '+d.source+' · ':''}Срок актуальности · {d.minutes} мин</p>
            </div>
            <div className="deviceStatus"><span className={usable?'live':''}>{status}</span>
              {d.latest&&<p>{celsius(d.latest.value)} °C · {localStamp(d.latest.measuredAt,zone)}</p>}</div>
            {isAdmin&&<div className="deviceControls">
              {connected&&<button className="iconBtn" title="История показаний" aria-label={'История показаний '+d.name} onClick={()=>inspect(d)}><History/></button>}
              <button className="iconBtn" title="Изменить" aria-label={'Изменить датчик '+d.name} onClick={()=>begin(d)}><Pencil/></button>
              <button className="iconBtn" title={d.paused?'Возобновить':'Приостановить'} aria-label={(d.paused?'Возобновить ':'Приостановить ')+d.name} disabled={busy||!enabled.includes(t.journal)} onClick={()=>commit({...d,paused:!d.paused})}>{d.paused?<Play/>:<Pause/>}</button>
              <button className="iconBtn" title="Убрать привязку" aria-label={'Убрать привязку '+d.name} disabled={busy} onClick={()=>commit(d,true)}><Trash2/></button>
            </div>}
          </div>;
        })}</div>}
        {isAdmin&&!free&&options.length>0&&<p className="footnote">Все доступные графы уже заняты. Для замены датчика измените его номер.</p>}
      </section>
      {isAdmin&&<ReadingInbox site={site} lib={lib} save={save} toast={toast}/>}
      <section className="botBlock">
        <h2>Как замер попадёт в журнал</h2>
        <p className="botHelp">В форме или в диалоге на сайте управляющий выбирает свежий замер либо вводит значение вручную. Запись появится в журнале только после проверки и подтверждения.</p>
        <div className="deviceHint"><CheckCircle2/><div>Устаревший замер останется в истории датчика. Если связи с прибором нет, журнал можно заполнить вручную.</div></div>
      </section>
    </>}
    {trial&&<Trial close={()=>show(false)}/>}
    {historySensor&&<RecentReadings site={site} sensor={historySensor} close={()=>inspect(undefined)}/>}
    {draft&&<Dialog title={existing?'Настройки датчика':'Добавить датчик'} subtitle={site.name+' · Температура, °C'} close={()=>edit(undefined)}>
      <form onSubmit={e=>{e.preventDefault();void commit(draft)}}>
        <div className="dialogBody deviceForm">
          <label className="field"><span>Оборудование и графа журнала</span>
            <select value={draft.field} onChange={e=>{
              const t=destination(e.target.value)!;
              patch({field:t.field,name:!draft.name||draft.name===destination(draft.field)?.label?t.label:draft.name});
            }}>
              {existing&&!enabled.includes(destination(existing.field)!.journal)&&<option disabled value={existing.field}>Журнал отключён · выберите другую графу</option>}
              {options.map(t=><option key={t.field} value={t.field} disabled={devices.some(d=>d.field===t.field&&d.id!==draft.id)}>{t.label} — {journalTitle(t.journal)}</option>)}
            </select>
          </label>
          <label className="field"><span>Название на точке</span><input required maxLength={70} value={draft.name} onChange={e=>patch({name:e.target.value})} placeholder="Холодильник у мойки"/></label>
          <label className="field"><span>Номер датчика · необязательно</span><input autoComplete="off" maxLength={100} value={draft.source} onChange={e=>patch({source:e.target.value})} placeholder="Например, FR-01"/>
            <small className="stepExample">Укажите идентификатор прибора, когда он появится. Ключи и пароли сюда вводить не нужно.</small></label>
          <label className="field"><span>Срок актуальности замера, мин</span><input required type="number" min={1} max={1440} value={draft.minutes||''} onChange={e=>patch({minutes:Number(e.target.value)})}/>
            <small className="stepExample">По истечении этого времени форма перестанет предлагать замер. Настройте срок под своё оборудование.</small></label>
          {error&&<p className="formError" role="alert">{error}</p>}
        </div>
        <footer className="dialogFoot"><button type="button" className="btn" onClick={()=>edit(undefined)}>Отмена</button>
        <button className="btn primary" disabled={busy} type="submit"><Check/>Сохранить привязку</button></footer>
      </form>
    </Dialog>}
  </div>
}
