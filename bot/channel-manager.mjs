const channels=['tg','max','mail'];
const disconnectError='Канал остановлен на этот запуск. Не удалось удалить сохранённые данные. Проверьте права на папку data и повторите отключение до перезапуска.';
const storageError='Не удалось сохранить данные канала. Проверьте доступ к папке data и защите Windows. Можно подключить канал без запоминания.';
const readError='Windows не смогла прочитать сохранённые данные. Войдите в прежнюю учётную запись Windows или подключите канал заново.';
const offline='Нет подтверждения связи с сервисом. Повторим проверку через минуту.';
function problem(message,status=400){
  return Object.assign(Error(message),{status});
}
function connectionError(error){
  if(error?.message==='webhook')return 'Этот бот уже подключён к другому сервису. Используйте отдельного бота.';
  if(error?.status===401||error?.status===403||error?.code==='EAUTH'||['token','mail','bot'].includes(error?.message))
    return 'Сервис не подтвердил данные. Проверьте токен или пароль приложения и подключите канал заново.';
  return '';
}
function credentials(c,config){
  // Only persist the minimum fields, never the incoming HTTP request.
  return c==='mail'?{email:config.email,provider:config.provider,secret:config.secret}:{secret:config.secret};
}

export class ChannelManager {
  constructor(centre,vault){
    this.centre=centre;
    this.vault=vault;
    this.saved=new Set();
    this.pending=new Map();
    this.controllers=new Map();
    this.errors=new Map();
    this.timers=new Map();
    if(vault){
      vault.bind(centre.db);
      for(const c of channels)if(vault.has(c))this.saved.add(c);
    }
  }
  status(c,admin){
    const client=this.centre.clients.get(c);
    const error=client?this.centre.issues.get(c):this.errors.get(c);
    return {ready:!!client,account:client?.account||'',error:error&&(admin||client)?error:'',
      ...(admin?{remembered:this.saved.has(c),canRemember:!!this.vault?.available,
        restoring:!!this.pending.get(c)?.restoring}:{})};
  }
  start(){
    for(const c of this.saved)if(!this.centre.clients.has(c))this.retry(c);
  }
  stop(){
    for(const c of channels){
      this.cancel(c);
      this.controllers.get(c)?.abort();
      this.centre.clients.get(c)?.close?.();
    }
    this.controllers.clear();
  }
  retry(c){
    void this.configure(c,{retry:true}).catch(()=>{}); // Status is visible in the administrator's channel card.
  }
  cancel(c){
    clearTimeout(this.timers.get(c));
    this.timers.delete(c);
    this.pending.get(c)?.controller.abort();
    this.pending.delete(c);
  }
  clear(c){
    this.controllers.get(c)?.abort();
    this.controllers.delete(c);
    const {clients,pairs,dialogs,issues}=this.centre;
    clients.get(c)?.close?.();
    clients.delete(c);
    for(const [key,pair] of pairs)if(pair.c===c)pairs.delete(key);
    for(const key of dialogs.keys())if(key.startsWith(c+'/'))dialogs.delete(key);
    issues.delete(c);
    this.errors.delete(c);
  }
  forget(c){
    try{
      if(this.saved.has(c)||this.vault?.has(c))this.vault.remove(c);
      this.saved.delete(c);
    }catch{
      this.saved.add(c);
      this.clear(c);
      this.errors.set(c,disconnectError);
      throw problem(disconnectError,409);
    }
  }
  async configure(c,config){
    const restoring=config.retry===true,remember=config.remember===true;
    if(config.disconnect===true){
      this.cancel(c);
      this.clear(c);
      this.forget(c);
      return;
    }
    if(restoring&&(!this.saved.has(c)||this.centre.clients.has(c)))throw problem('Обновите список каналов.',409);
    if(!restoring&&remember&&(!this.vault?.available||typeof config.secret!=='string'||!config.secret))
      throw problem(storageError);

    this.cancel(c);
    const controller=new AbortController(),operation={controller,restoring};
    this.pending.set(c,operation);
    const active=()=>this.pending.get(c)===operation;
    const check=()=>{if(!active())throw problem('Настройка канала уже изменилась. Обновите страницу.',409);};
    const failure=(message,retry=false)=>{
      check();
      if(!this.centre.clients.has(c))this.errors.set(c,message);
      if(retry&&this.centre.running&&this.saved.has(c)&&!this.centre.clients.has(c))
        this.timers.set(c,setTimeout(()=>this.retry(c),60000).unref());
      throw problem(message);
    };
    let client;
    try{
      let options;
      if(restoring){
        this.errors.delete(c);
        try{options=await this.vault.read(c);}
        catch{failure(readError);}
        check();
      }else options=credentials(c,config);
      try{client=await this.centre.connect(c,{...options,signal:controller.signal});}
      catch(error){
        const permanent=connectionError(error);
        failure(permanent||(restoring?offline:'Не удалось подключиться. Проверьте интернет и данные канала.'),
          restoring?!permanent:this.saved.has(c));
      }
      check();
      if(!restoring){
        if(remember){
          let encrypted;
          try{encrypted=await this.vault.seal(c,options);}
          catch{failure(storageError,this.saved.has(c));}
          check(); // No pending restore or older connection may overwrite a later disconnect.
          try{this.vault.save(c,encrypted);}
          catch{failure(storageError,this.saved.has(c));}
          this.saved.add(c);
        }else this.forget(c);
      }
      this.clear(c);
      this.controllers.set(c,controller);
      this.centre.clients.set(c,client);
      if(this.centre.running&&client.poll)void this.centre.poll(c,client);
    }finally{
      if(active())this.pending.delete(c);
      if(this.controllers.get(c)!==controller){controller.abort();client?.close?.();}
    }
  }
}
