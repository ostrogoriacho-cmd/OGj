import nodemailer from 'nodemailer';

const ENDPOINT='https://platform-api2.max.ru';
const mailServers={yandex:'smtp.yandex.ru',mailru:'smtp.mail.ru',google:'smtp.gmail.com'};
async function request(url,method,payload,headers={},signal){
  const timeout=AbortSignal.timeout(18000);
  const res=await fetch(url,{method,headers:{'Content-Type':'application/json',...headers},
    body:payload?JSON.stringify(payload):undefined,redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
  if(!res.ok){
    const err=new Error('Ошибка сервиса '+res.status);
    err.status=res.status;throw err;
  }
  return res.json();
}
export async function connect(kind,opts,mailer=nodemailer){
  const {signal}=opts;
  signal?.throwIfAborted();
  if(typeof opts.secret!=='string'||!opts.secret.trim()||opts.secret.length>2048)throw Error('token');
  if(kind==='mail'){
    const {email,secret,provider}=opts;
    if(typeof email!=='string'||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||
      typeof provider!=='string'||!Object.hasOwn(mailServers,provider))throw Error('mail');
    const transport=mailer.createTransport({host:mailServers[provider],port:465,secure:true,
      auth:{user:email,pass:secret},connectionTimeout:14000,greetingTimeout:12000,socketTimeout:20000,
      logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true});
    const close=()=>transport.close?.();
    try{await transport.verify();signal?.throwIfAborted();}
    catch(error){close();throw error;}
    return {account:email,close,send:async(to,text,links=[])=>{
      signal?.throwIfAborted();
      const body=[text,...links.map(b=>b.label+'\n'+b.url)].join('\n\n');
      const report=await transport.sendMail({from:{name:'ОстроГорячо · Журналы',address:email},to,
        subject:'ОстроГорячо · '+(text.startsWith('Код')?'Подтверждение адреса':'Напоминание о журнале'),text:body});
      if(!report.accepted?.length)throw Error('mail delivery');
    }};
  }
  const token=String(opts.secret||'').trim();
  if(kind==='tg'){
    if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token))throw Error('token');
    const api=async(method,body={})=>{
      const result=await request('https://api.telegram.org/bot'+token+'/'+method,'POST',body,{},signal);
      if(!result.ok)throw Error('telegram');return result.result;
    };
    const me=await api('getMe');
    if(!me.is_bot||!me.id||!me.username)throw Error('bot');
    if((await api('getWebhookInfo')).url)throw Error('webhook');
    return {account:'@'+me.username,botId:String(me.id),
      send:(to,text,links=[])=>api('sendMessage',{chat_id:to,text,link_preview_options:{is_disabled:true},
        ...(links.length?{reply_markup:{inline_keyboard:links.map(b=>[{text:b.label,url:b.url}])}}:{})}),
      poll:async cursor=>{
        const updates=await api('getUpdates',{offset:cursor??0,timeout:8,limit:40,allowed_updates:['message']});
        const list=[];
        for(const u of updates){
          const m=u.message;
          if(m?.chat?.type==='private'&&!m.from?.is_bot&&m.from?.id===m.chat.id&&m.text)
            list.push({uid:String(m.chat.id),text:m.text,id:String(u.update_id)});
        }
        return {list,cursor:updates.length?updates.at(-1).update_id+1:cursor};
      }};
  }
  if(kind==='max'){
    if(!token||token.length>600||/[\r\n]/.test(token))throw Error('token');
    const api=(method,path,body)=>request(ENDPOINT+path,method,body,{Authorization:token},signal);
    const me=await api('GET','/me');
    if(!me.user_id)throw Error('bot');
    if((await api('GET','/subscriptions')).subscriptions?.length)throw Error('webhook');
    return {account:me.username?'@'+me.username:me.name||'MAX',botId:String(me.user_id),
      send:(to,text,links=[])=>api('POST','/messages?user_id='+encodeURIComponent(to),
        {text,...(links.length?{attachments:[{type:'inline_keyboard',payload:{buttons:links.map(b=>[{type:'link',text:b.label,url:b.url}])}}]}:{})}),
      poll:async cursor=>{
        const q=new URLSearchParams({timeout:'8',limit:'40',types:'message_created'});
        if(cursor!=null)q.set('marker',String(cursor));
        const response=await api('GET','/updates?'+q);
        const list=[];
        for(const u of response.updates||[]){
          const m=u.message;
          if(u.update_type==='message_created'&&m?.recipient?.chat_type==='dialog'&&m.sender?.user_id&&!m.sender.is_bot&&m.body?.text&&m.body.mid)
            list.push({uid:String(m.sender.user_id),text:m.body.text,id:m.body.mid});
        }
        return {list,cursor:response.marker??cursor};
      }};
  }
  throw Error('provider');
}
