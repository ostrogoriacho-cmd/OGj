import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fork,spawn} from 'node:child_process';
import {Centre,check,random} from './centre.mjs';
import {CredentialVault} from './credentials.mjs';
import {anotherCopy,command,controlServer,listen} from './instance.mjs';
export {Centre};

export function makeServer(centre,html,server=http.createServer()){
  const sessions=new Map(),failed=new Map();
  server.on('request',async(req,res)=>{
    const local='http://127.0.0.1:'+req.socket.localPort;
    const finish=(status,b)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(b));};
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try{
      check(req.headers.host===local.slice(7),'Откройте программу через «Открыть журналы.cmd».',403);
      if(req.method==='GET'&&req.url==='/'){
        res.setHeader('Content-Type','text/html; charset=utf-8');
        res.end(html.replace('<head>','<head><meta name="og-mode" content="connected">'));return;
      }
      if(req.url==='/health'){finish(200,{app:'og-journals',ready:true});return;}
      if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return;}
      check(req.method==='POST'&&req.headers.origin===local&&req.headers['x-og']==='1'&&req.headers['content-type']==='application/json','Доступ запрещён.',403);
      const body=[];let total=0;
      for await(const b of req){total+=b.length;check(total<800000,'Слишком большой запрос.');body.push(b);}
      const data=JSON.parse(Buffer.concat(body).toString('utf8')),op=req.url;
      const sid=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(s=>s.startsWith('ogs='))?.slice(4);
      const session=sessions.get(sid);
      const state=centre.load();
      const me=session?.expires>Date.now()&&state.users.find(u=>u.id===session.id&&u.salt===session.salt);
      function end(){sessions.delete(sid);res.setHeader('Set-Cookie','ogs=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');}
      if(op==='/api/session'){
        finish(200,me?centre.profiles(state,me):{setup:!state.users.length});return;
      }
      if(op==='/api/login'){
        const addr=req.socket.remoteAddress,tries=(failed.get(addr)||[]).filter(t=>t>Date.now()-60000);
        check(tries.length<10,'Повторите вход через минуту.',429);
        failed.set(addr,[...tries,Date.now()]);
        const u=centre.auth(data.username,data.password,data.setup===true);
        failed.delete(addr);
        const token=random();sessions.delete(sid);
        sessions.set(token,{id:u.id,salt:u.salt,expires:Date.now()+12*3600000});
        res.setHeader('Set-Cookie','ogs='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200');
        finish(200,centre.profiles(centre.load(),u));return;
      }
      if(op==='/api/logout'){end();finish(200,{});return;}
      check(me,'Войдите в систему ещё раз.',401);
      if(data.actor)check(me.id===data.actor,'В другой вкладке сменился пользователь. Обновите страницу.',409);
      if(op==='/api/state'){finish(200,centre.view(me,data.since,state));return;}
      if(op==='/api/notices'){finish(200,centre.claimNotices(me,data.items));return;}
      if(op==='/api/samples'){
        check(me.role==='admin','История доступна администратору.',403);
        const point=state.lib.sites.find(p=>p.id===data.site);
        check(point?.sensors?.some(s=>s.id===data.sensor),'Привязка не найдена.',404);
        finish(200,{items:centre.local.history(point.id,data.sensor)});return;
      }
      if(op==='/api/write'){finish(200,centre.write(me,data));return;}
      if(op==='/api/users'){
        const result=centre.users(me,data);
        session.salt=centre.load().users.find(x=>x.id===me.id).salt;
        finish(200,result);return;
      }
      if(op==='/api/configure')await centre.configure(me,data.channel,data);
      else if(op==='/api/pair'){finish(200,await centre.pair(me,data.channel,data.email));return;}
      else if(op==='/api/confirm')centre.confirm(me,data.code);
      else if(op==='/api/unlink')centre.unlink(me,data.channel);
      else check(false,'Неизвестный запрос.',404);
      finish(200,centre.view(me));
    }catch(error){
      const safe=Number.isInteger(error.status)&&error.status>=400&&error.status<500;
      finish(safe?error.status:500,{error:safe?error.message:'Операция не выполнена. Проверьте данные.'});
    }
  });
  return server;
}
function browser(url){
  if(process.platform!=='win32'||!process.argv.includes('--open')||process.argv.includes('--no-browser'))return;
  const tool=path.join(process.env.SystemRoot||'C:\\Windows','System32','rundll32.exe');
  const child=spawn(tool,['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'});
  child.on('error',()=>console.log('Откройте в браузере '+url));child.unref();
}
const messages={
  other:'Уже открыта другая копия «ОстроГорячо». У каждой папки своя база. Сначала остановите программу в той папке, откуда её запустили.',
  port:'Локальный адрес занят другой программой или недоступен. Закройте её и повторите запуск.',
  missing:'Не найден файл OG-Journals.html. Распакуйте весь комплект в одну папку.',
  database:'Не удалось открыть базу журналов. Проверьте доступ на запись к папке data и свободное место. Сохраните имеющуюся базу.',
  control:'Не удалось открыть управление фоновым процессом. Проверьте права пользователя Windows.',
  stop:'Не удалось подтвердить остановку. Повторите её из той же папки под тем же пользователем Windows.',
  failed:'Не удалось запустить программу. Проверьте комплект файлов и версию Node.js.'
};

export async function launch(dir,port=17832,adapters={}){
  if(await command(dir,port)==='ready')return 'already';
  let html;
  try{html=fs.readFileSync(path.join(dir,'OG-Journals.html'),'utf8');}
  catch{return 'missing';}
  const server=http.createServer();
  // Acquire the loopback port before creating a database or talking to external services.
  try{await listen(server,port,'127.0.0.1');}
  catch(error){
    if(error.code==='EADDRINUSE'){
      const other=await anotherCopy(port);
      if(await command(dir,port)==='ready')return 'already';
      if(other)return 'other';
    }
    return 'port';
  }
  const data=path.join(path.basename(dir)==='dist'?path.dirname(dir):dir,'data');
  const base='http://127.0.0.1:'+port;
  let centre,control,stopping;
  function stop(){
    if(stopping)return stopping;
    control?.close();
    process.off('SIGINT',stop);
    process.off('SIGTERM',stop);
    stopping=new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>server.closeAllConnections(),5000);
      server.close(()=>{
        clearTimeout(timeout);
        try{centre?.stop();resolve();}
        catch{reject(Error('stop'));}
      });
    });
    return stopping;
  }
  let stage='database';
  try{
    fs.mkdirSync(data,{mode:0o700,recursive:true});
    centre=new Centre(path.join(data,'journals.sqlite'),{base,dataDir:data,vault:new CredentialVault(data),
      readSensors:adapters.readSensors,pushChange:adapters.pushChange,connector:adapters.connector});
    makeServer(centre,html,server);
    stage='control';
    control=await controlServer(dir,port,stop);
    stage='failed';
    centre.start();
    process.once('SIGINT',stop);process.once('SIGTERM',stop);
    return 'ready';
  }catch{await stop();return stage;}
}

function background(dir){
  return new Promise(resolve=>{
    const child=fork(path.join(dir,'service.cjs'),['--serve'],{
      execArgv:['--use-system-ca','--no-warnings'],cwd:dir,windowsHide:true,detached:true,
      stdio:['ignore','ignore','ignore','ipc']
    });
    child.once('error',()=>resolve('failed'));
    child.once('exit',()=>resolve('failed'));
    child.once('message',status=>{
      child.unref();
      resolve(status);
    });
  });
}
export async function main(dir){
  const argv=process.argv.slice(2);
  const port=Number(process.env.OG_PORT||17832);
  const report=status=>{
    if(process.send&&argv.includes('--serve')){
      process.send(status,()=>process.disconnect());
      return;
    }
    if(!['ready','already'].includes(status)){
      console.error(messages[status]||messages.failed);process.exitCode=1;return;
    }
    const url='http://127.0.0.1:'+port+'/';
    console.log(status==='already'?'Программа уже открыта. '+url:'ОстроГорячо · Журналы и бот\n'+url);
    if(status==='ready'&&!argv.includes('--background'))console.log('Чтобы остановить программу, нажмите Ctrl+C.');
    browser(url);
  };
  try{
    if(!Number.isInteger(port)||port<1||port>65535)return report('port');
    if(argv.includes('--check')){
      const centre=new Centre(':memory:');
      makeServer(centre,'');centre.stop();console.log('OK',process.version);return;
    }
    if(argv.includes('--stop')){
      const answer=await command(dir,port,'stop');
      if(answer==='stopped')console.log('Журналы остановлены. Базу можно копировать.');
      else if(answer)return report('stop');
      else if(await anotherCopy(port))return report('other');
      else console.log('В этой папке программа уже остановлена.');
      return;
    }
    report(argv.includes('--background')?await background(dir):await launch(dir,port));
  }catch{report('failed');}
}
