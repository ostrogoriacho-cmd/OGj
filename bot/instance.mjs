import {createHash} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {userInfo,tmpdir} from 'node:os';
import path from 'node:path';
import net from 'node:net';

// Local control is deliberately separate from the website. No PID file,
// public shutdown route, broad process search or process-name-based kill.
function endpoint(dir,port){
  const win=process.platform==='win32';
  const folder=realpathSync.native(dir);
  const user=userInfo();
  const identity=JSON.stringify([win?folder.toLowerCase():folder,user.homedir,user.username,port]);
  const name='og-journals-'+createHash('sha256').update(identity).digest('hex').slice(0,40);
  if(win)return '\\\\.\\pipe\\'+name;
  return process.platform==='linux'?'\0'+name:path.join(tmpdir(),name+'.socket');
}
export function listen(server,...args){
  return new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(...args,()=>{server.off('error',reject);resolve(server);});
  });
}
export async function controlServer(dir,port,stop){
  const server=net.createServer(socket=>{
    socket.setEncoding('ascii');
    socket.setTimeout(3000,()=>socket.destroy());
    socket.on('error',()=>socket.destroy());
    let data='';
    function receive(chunk){
      data+=chunk;
      if(data.length>16)return socket.destroy();
      if(!data.endsWith('\n'))return;
      socket.off('data',receive);
      if(data==='status\n')return socket.end('ready');
      if(data!=='stop\n')return socket.destroy();
      socket.setTimeout(0);
      stop().then(()=>socket.end('stopped'),()=>socket.end('failed'));
    }
    socket.on('data',receive);
  });
  return listen(server,endpoint(dir,port));
}
export function command(dir,port,action='status'){
  return new Promise(resolve=>{
    const socket=net.createConnection(endpoint(dir,port));
    socket.setEncoding('ascii');
    socket.setTimeout(action==='stop'?15000:2000,()=>socket.destroy());
    let reply='';
    socket.on('connect',()=>socket.write(action+'\n'));
    socket.on('data',chunk=>{
      reply+=chunk;
      if(reply.length>16)socket.destroy();
    });
    socket.on('error',()=>socket.destroy());
    socket.on('close',()=>resolve(reply));
  });
}

// Only diagnose the conflict. Never open a different database automatically.
export async function anotherCopy(port){
  try{
    const response=await fetch('http://127.0.0.1:'+port+'/health',{
      redirect:'error',signal:AbortSignal.timeout(1500)
    });
    if(!response.ok||!response.body)return false;
    let text='';
    for await(const part of response.body){
      if(text.length+part.length>512)return false;
      text+=Buffer.from(part).toString('utf8');
    }
    return JSON.parse(text).app==='og-journals';
  }catch{return false;}
}
