import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {Centre,makeServer} from './server.mjs';
import {CredentialVault} from './credentials.mjs';

const kinds=['tg','max','mail'];
async function until(done){
  const end=Date.now()+25000;
  while(!done()&&Date.now()<end)await delay(50);
  assert.ok(done(),'Channel verification timed out');
}
export async function testChannels(root){
  const dir=path.join(root,'private-channels');
  mkdirSync(dir);
  const db=path.join(dir,'test.sqlite');
  const token=Object.fromEntries(kinds.map(c=>[c,'example-'+randomUUID()+' Проба % " &']));
  const config=c=>({secret:token[c],...(c==='mail'?{email:'sample@example.invalid',provider:'google'}:{})});
  const safe=value=>{
    for(const text of Object.values(token))for(const encoding of ['utf8','utf16le'])
      assert(!value.includes(Buffer.from(text,encoding)),'Credential escaped protected storage');
  };
  const checkFiles=()=>{
    for(const name of readdirSync(dir,{recursive:true,withFileTypes:true}))
      if(name.isFile())safe(readFileSync(path.join(name.parentPath,name.name)));
  };
  let bot,vault,web,online=true,gate,calls=0,sent=0;
  const connector=async(c,options)=>{
    assert.ok(options.secret===token[c]);
    if(c==='mail')assert.ok(options.email===config(c).email&&options.provider==='google');
    calls++;
    if(!online)throw Error(options.secret);
    if(gate){gate.started=true;await gate.promise;}
    return {account:'demo-'+c,botId:c,send:async()=>{sent++;}};
  };
  function open(){
    vault=new CredentialVault(dir);
    bot=new Centre(db,{vault,connector});
  }
  try{
    open();
    const admin=bot.auth('tester','sample-password',true);
    const user=bot.users(admin,{profile:{username:'viewer',fullName:'Test',password:'sample-password',
      assignedSites:['ryb'],assignedJournals:[1],role:'user',responsiblePersons:[]}}).users.at(-1);
    const status=c=>bot.view(admin).providers[c];
    const configure=(c,extra={})=>bot.configure(admin,c,{...config(c),...extra});
    const off=c=>bot.configure(admin,c,{disconnect:true});
    await assert.rejects(bot.configure(user,'tg',{...config('tg'),remember:true}));
    assert.equal(calls,0);
    for(const remember of [undefined,false,'true',1]){
      await configure('tg',{remember});
      assert.ok(status('tg').ready&&!status('tg').remembered);
      assert.ok(!existsSync(vault.dir));
      await off('tg');
    }
    if(process.platform!=='win32'){
      await assert.rejects(configure('tg',{remember:true}));
      assert.ok(!existsSync(vault.dir));
      console.log('OK: session-only channel credentials, no insecure storage fallback');
      return;
    }
    assert.ok(vault.available);
    web=makeServer(bot,'<head></head>');
    await new Promise((resolve,reject)=>web.once('error',reject).listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+web.address().port;
    let cookie='';
    async function post(name,data){
      const response=await fetch(base+'/api/'+name,{method:'POST',redirect:'error',
        headers:{'Content-Type':'application/json','X-OG':'1',Origin:base,Cookie:cookie},body:JSON.stringify(data)});
      cookie=response.headers.get('set-cookie')?.split(';')[0]||cookie;
      const body=Buffer.from(await response.arrayBuffer());
      safe(body);
      return {code:response.status,body:JSON.parse(body.toString('utf8'))};
    }
    assert.equal((await post('login',{username:'tester',password:'sample-password'})).code,200);
    online=false;
    const refused=await post('configure',{channel:'tg',...config('tg'),remember:true});
    assert.equal(refused.code,400);
    assert.ok(!existsSync(vault.dir));
    online=true;
    await Promise.all(kinds.map(async c=>{
      const result=await post('configure',{channel:c,...config(c),remember:true});
      assert.equal(result.code,200);
      assert.ok(result.body.providers[c].remembered&&result.body.providers[c].ready);
    }));
    assert.equal((await post('state',{})).code,200);
    await new Promise(resolve=>web.close(resolve));web=null;
    assert.ok(!('remembered' in bot.view(user).providers.tg));
    assert.deepEqual(readdirSync(vault.dir).sort(),kinds.map(c=>c+'.dpapi').sort());
    checkFiles();
    bot.stop();
    open();online=false;
    bot.start();
    for(const c of kinds)assert.ok(status(c).restoring&&!status(c).ready);
    await until(()=>kinds.every(c=>!status(c).restoring));
    for(const c of kinds){
      const info=status(c);
      assert.ok(info.remembered&&!info.ready&&!info.account&&info.error.includes('минуту'));
      assert.ok(bot.channels.timers.has(c));
    }
    safe(Buffer.from(JSON.stringify(bot.view(admin))));
    online=true;
    await Promise.all(kinds.map(c=>bot.configure(admin,c,{retry:true})));
    assert.ok(kinds.every(c=>status(c).ready));
    assert.equal(bot.channels.timers.size,0);
    bot.stop();
    open();bot.start();
    await until(()=>kinds.every(c=>!status(c).restoring));
    assert.ok(kinds.every(c=>status(c).ready&&status(c).remembered));

    // A replacement without consent must remove the old protected record.
    await configure('tg');
    assert.ok(!vault.has('tg')&&status('tg').ready&&!status('tg').remembered);
    const remove=vault.remove.bind(vault);
    vault.remove=()=>{throw Error('access');};
    await assert.rejects(off('mail'),/не удалось удалить/i);
    assert.ok(!status('mail').ready&&status('mail').remembered&&vault.has('mail'));
    vault.remove=remove;
    await off('mail');
    assert.ok(!vault.has('mail'));

    // Simulate a remote check finishing after a disconnect. It must not
    // save its token or attach a client, even if it ignored the abort signal.
    bot.stop();open();
    gate=Promise.withResolvers();
    const slow=assert.rejects(bot.configure(admin,'max',{retry:true}),/изменилась/);
    await until(()=>gate.started);
    await off('max');gate.resolve();await slow;gate=null;
    assert.ok(!vault.has('max')&&!status('max').ready);
    const encrypted=Promise.withResolvers();
    const oldSeal=vault.seal.bind(vault);
    vault.seal=()=>{encrypted.started=true;return encrypted.promise;};
    const late=assert.rejects(configure('tg',{remember:true}),/изменилась/);
    await until(()=>encrypted.started);
    await off('tg');encrypted.resolve(Buffer.alloc(10));await late;
    vault.seal=oldSeal;
    assert.ok(!vault.has('tg')&&!status('tg').ready);
    // A malformed or foreign record stays disconnected and can still be removed.
    writeFileSync(vault.file('tg'),Buffer.alloc(64));
    bot.stop();open();const before=calls;bot.start();
    await until(()=>!status('tg').restoring);
    assert.ok(status('tg').remembered&&!status('tg').ready&&status('tg').error);
    assert.equal(calls,before);
    await off('tg');
    assert.deepEqual(readdirSync(vault.dir),[]);
    bot.stop();open();bot.start();
    assert.ok(kinds.every(c=>!status(c).ready&&!status(c).restoring&&!status(c).remembered));
    assert.equal(calls,before);assert.equal(sent,0);checkFiles();
    console.log('OK: Windows CurrentUser DPAPI, explicit consent, HTTP redaction, offline restart, retry and safe disconnect');
  }finally{
    if(web?.listening)await new Promise(resolve=>web.close(resolve));
    if(bot&&!bot.local.closed)bot.stop();
  }
}
