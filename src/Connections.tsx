import { useState, useEffect } from 'react';
import { Mail, Send, MessagesSquare, Bell, Link2, CheckCircle2 } from 'lucide-react';
import { type Channel, channels } from '../bot/conversation.ts';
import { useAuth } from './AuthContext';
import type { BotMeta } from './model';
import { api, connected, explain } from './api';

const all=Object.keys(channels) as Channel[];
const icons={tg:Send,max:MessagesSquare,mail:Mail,web:Bell};
export function Connections({status,accept,routes,route}:{status:BotMeta;accept:(data:any)=>void;routes:Record<string,Channel>;route:(uid:string,c:Channel)=>Promise<boolean>}){
  const {users,currentUser,isAdmin}=useAuth();
  const me=currentUser!;
  const [chosen,setChosen]=useState<Channel>(routes[me.id]||'web');
  const [config,configure]=useState<Channel>();
  const [remember,setRemember]=useState(false);
  const [notice,setNotice]=useState('');
  const [secret,setSecret]=useState(''),[email,setEmail]=useState(''),[sender,setSender]=useState(''),[provider,pick]=useState('yandex');
  const [code,setCode]=useState(''),[received,setReceived]=useState(''),[busy,wait]=useState(false),[err,warn]=useState('');
  async function act(op:string,c:Channel,body:Record<string,unknown>={}){
    wait(true);warn('');setNotice('');
    try{
      const data=await api(op,{channel:c,actor:me.id,...body});
      if(op==='pair')setReceived(data.code||'email');
      else{
        accept(data);setReceived('');setCode('');configure(undefined);setRemember(false);
        if(op==='configure')setNotice(channels[c]+(body.disconnect?' · канал отключён. Сохранённых данных для входа нет.':
          data.providers[c]?.remembered?' · подключено. Данные для входа сохранены под защитой Windows.':' · подключено до остановки программы.'));
      }
    }catch(error){warn(explain(error));}
    finally{wait(false);setSecret('');}
  }
  const ready=(c:Channel)=>c==='web'||!!status.providers[c]?.ready;
  const ok=(u:string,c:Channel)=>c==='web'||(ready(c)&&!!status.bound[u]?.includes(c));
  const own=routes[me.id]||'web';
  useEffect(()=>{setChosen(own);setReceived('');setCode('');warn('');},[own]);
  const client=status.providers[chosen],selected=config?status.providers[config]:undefined;
  const editRoute=(id:string,c:Channel)=> <select aria-label={'Канал · '+users.find(u=>u.id===id)?.fullName} value={c} disabled={busy}
    onChange={async e=>{const next=e.target.value as Channel;if(await route(id,next)&&id===me.id){setChosen(next);setReceived('')}}}>
    {all.map(v=><option key={v} value={v}>{channels[v]}</option>)}</select>;
  return <div className="connections">
    {!connected&&<div className="hint">В отдельном HTML-файле доступна проверка на сайте. Для настоящих сообщений запустите «Открыть журналы.cmd» в папке OG-Bot.</div>}
    {err&&<p role="alert" className="formError">{err}</p>}
    {notice&&<p role="status" className="good">{notice}</p>}
    {isAdmin&&<section className="botBlock">
      <h2>Каналы системы</h2>
      <p className="botHelp">Сначала подключите нужный сервис. Затем каждый управляющий свяжет с ним свой личный аккаунт. Рассылка идёт только выбранному получателю.</p>
      <div className="services">{all.filter(c=>c!=='web').map(c=>{
        const Icon=icons[c],service=status.providers[c];
        return <article key={c}><Icon/><strong>{channels[c]}</strong><p>{service?.restoring?'Проверяем связь…':service?.ready?service.account:'Не подключено'}</p>
          {service?.remembered?<p>Данные сохранены в Windows</p>:service?.ready&&<p>До остановки программы</p>}
          <button type="button" className="link" disabled={!connected||busy} onClick={()=>{
            setSecret('');setRemember(false);setNotice('');warn('');configure(config===c?undefined:c);
          }}>{config===c?'Свернуть':service?.ready||service?.remembered?'Управлять':'Подключить'}</button>
          {service?.error&&<p className="danger">{service.error}</p>}</article>
      })}</div>
      {config&&<form className="ruleEdit" autoComplete="off" onSubmit={e=>{
        e.preventDefault();if(!busy)void act('configure',config,{email:sender,provider,secret,remember})
      }}>
        <h3>{channels[config]}</h3>
        {(selected?.ready||selected?.remembered)&&<div className="botActions">
          {selected?.remembered&&!selected.ready&&<button type="button" disabled={busy||selected.restoring} className="btn"
            onClick={()=>act('configure',config,{retry:true})}>{selected.restoring?'Проверяем связь…':'Повторить подключение'}</button>}
          <button type="button" disabled={busy} className="btn" onClick={()=>act('configure',config,{disconnect:true})}>
            {selected?.remembered?'Отключить и удалить сохранённые данные':'Отключить'}</button>
        </div>}
        <p className="botHelp">{config==='tg'?'В Telegram откройте @BotFather, отправьте /newbot и получите токен отдельного бота.':config==='max'?'Создайте отдельного бота на платформе «MAX для бизнеса». Скопируйте токен из его настроек.':'Используйте почтовый ящик для отправки и пароль приложения.'} Не пересылайте данные для входа в чат.</p>
        {config==='mail'&&<div className="formGrid"><label className="field"><span>Почтовый сервис</span><select value={provider} onChange={e=>pick(e.target.value)}>
          <option value="yandex">Яндекс</option><option value="mailru">Mail.ru</option><option value="google">Gmail</option></select></label>
          <label className="field"><span>Адрес отправителя</span><input type="email" required value={sender} onChange={e=>setSender(e.target.value)}/></label></div>}
        <label className="field"><span>{config==='mail'?'Пароль приложения':'Токен бота'}</span>
          <input required disabled={busy} type="password" autoComplete="new-password" maxLength={2048} value={secret} onChange={e=>setSecret(e.target.value)}/></label>
        {selected?.canRemember&&<label className="botActions">
          <input type="checkbox" checked={remember} disabled={busy} onChange={e=>setRemember(e.target.checked)}/>
          Запомнить на этом компьютере
        </label>}
        <p className="botHelp">{remember?'Windows зашифрует данные для текущей учётной записи. При следующем запуске программа сама проверит связь с сервисом.':
          'Данные будут действовать до остановки программы.'}
          {!remember&&selected?.remembered&&' После успешной проверки прежние данные для входа будут удалены.'}
          {!selected?.canRemember&&' Сохранение доступно только при работающей защите Windows.'}</p>
        <div className="botActions"><button disabled={busy} className="btn primary">Проверить и подключить</button></div>
      </form>}
    </section>}
    <section className="botBlock">
      <h2>Мой канал</h2>
      <p className="botHelp">На сайте напоминания видны всегда. Внешний канал можно выбрать один.</p>
      <div className="botActions">{editRoute(me.id,own)}
        <span className={ok(me.id,own)?'good':'caution'}>{ok(me.id,own)?'Готово':ready(own)?'Нужна привязка':'Канал недоступен'}</span></div>
      {chosen!=='web'&&(!client?.ready?<p className="footnote">{client?.restoring?'Проверяем связь с сервисом…':client?.remembered?'Связь с сервисом пока не подтверждена.':'Сначала администратор должен подключить '+channels[chosen]+'.'}</p>:
        ok(me.id,chosen)?<div className="botActions"><CheckCircle2/><span>Личный аккаунт подключён</span><button className="link" disabled={busy} onClick={()=>act('unlink',chosen)}>Отвязать</button></div>:
        <div className="ruleEdit">
          {chosen==='mail'&&<label className="field"><span>Ваш адрес</span><input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>}
          <button className="btn" disabled={busy} onClick={()=>act('pair',chosen,{email})}><Link2/>{chosen==='mail'?'Отправить код на почту':'Получить код для привязки'}</button>
          {received&&(chosen==='mail'?<><label className="field"><span>Код из письма</span><input value={code} onChange={e=>setCode(e.target.value)}/></label>
            <button type="button" disabled={busy} className="btn primary" onClick={()=>act('confirm',chosen,{code})}>Подтвердить адрес</button></>:
            <p>Откройте личный чат с ботом <b>{client.account}</b> в {channels[chosen]} и отправьте ему код <strong className="pairCode">{received}</strong> в течение 10 минут. Никому больше код не сообщайте.</p>)}
        </div>)}
    </section>
    {isAdmin&&<section className="botBlock"><h2>Получатели</h2><p className="botHelp">Настройка действует на всех точках, где работает управляющий. Доступ к журналам задаётся в разделе «Пользователи».</p>
      {users.filter(u=>u.canEdit||u.role==='admin').map(u=><div key={u.id} className="botRow">
        <div className="botMain"><strong>{u.fullName}</strong><p>{ok(u.id,routes[u.id]||'web')?'Канал готов':ready(routes[u.id])?'Управляющему нужно привязать аккаунт':'Канал недоступен'}</p></div>
        {u.id===me.id?<span>{channels[own]} · вы</span>:editRoute(u.id,routes[u.id]||'web')}</div>)}
    </section>}
  </div>
}
