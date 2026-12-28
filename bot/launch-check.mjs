// Run after bot:build. This test never opens a browser or writes to the original database.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {command,listen} from './instance.mjs';

const execute=promisify(execFile);
const source=path.resolve(process.argv[2]||'dist');
const start='Открыть журналы.cmd',stop='Остановить журналы.cmd';
const windows=process.platform==='win32';
const scratch=fs.mkdtempSync(path.join(tmpdir(),'og-start-'));
const first=path.join(scratch,'Журналы (тест) & 1'),second=path.join(scratch,'Копия 2');
const probe=await listen(net.createServer(),0,'127.0.0.1');
const port=probe.address().port;
await new Promise(resolve=>probe.close(resolve));
const url='http://127.0.0.1:'+port;
async function run(folder,action,flags={}){
  const file=windows?process.env.ComSpec:process.execPath;
  const args=windows?['/d','/c','call',action==='stop'?stop:start,
    action==='stop'?'--quiet':action==='check'?'--check':'--no-browser']:
    ['--no-warnings','service.cjs',...(action==='stop'?['--stop']:action==='check'?['--check']:['--background','--no-browser'])];
  return execute(file,args,{cwd:folder,timeout:25000,windowsHide:true,encoding:'utf8',
    env:{...process.env,...flags,OG_PORT:String(port)}});
}
async function health(){
  const req=await fetch(url+'/health',{redirect:'error',signal:AbortSignal.timeout(2000)});
  assert.equal(req.status,200);
  assert.equal((await req.json()).app,'og-journals');
}
try{
  for(const folder of [first,second]){
    fs.mkdirSync(folder);
    for(const file of ['service.cjs','OG-Journals.html',start,stop])
      fs.copyFileSync(path.join(source,file),path.join(folder,file));
  }
  const check=await run(first,'check');
  assert.match(check.stdout,/OK v\d+/);
  assert.ok(!fs.existsSync(path.join(first,'data')));
  const launch=await run(first,'start');
  assert.ok(launch.stdout.includes(url));
  await health();
  assert.equal(await command(first,port),'ready');
  const html=await (await fetch(url+'/')).text();
  assert.ok(html.includes('name="og-mode" content="connected"'));
  const repeat=await run(first,'start');
  assert.match(repeat.stdout,/уже открыта/);
  await health();
  for(const action of ['start','stop']){
    await assert.rejects(run(second,action),error=>error.code===1&&error.stderr.includes('другая копия'));
    assert.ok(!fs.existsSync(path.join(second,'data')));
    await health();
  }
  const refused=await fetch(url+'/stop',{method:'POST',headers:{Origin:url}});
  assert.equal(refused.status,403);
  await health();
  const closed=await run(first,'stop');
  assert.match(closed.stdout,/Журналы остановлены/);
  assert.equal(await command(first,port),'');
  await assert.rejects(health(),/fetch failed/);
  assert.match((await run(first,'stop')).stdout,/уже остановлена/);
  assert.ok(fs.existsSync(path.join(first,'data','journals.sqlite')));
  await run(second,'start');
  assert.equal(await command(second,port),'ready');
  await assert.rejects(run(first,'stop'),error=>error.code===1&&error.stderr.includes('другая копия'));
  await health();
  await run(second,'stop');
  await assert.rejects(health(),/fetch failed/);
  console.log('OK: isolated background startup, duplicate launch, wrong directory refused, per-copy stop');
}finally{
  for(const folder of [first,second])if(fs.existsSync(folder))await command(folder,port,'stop');
  const parent=fs.realpathSync(tmpdir()),target=fs.realpathSync(scratch);
  if(path.dirname(target)===parent&&path.basename(target).startsWith('og-start-'))
    fs.rmSync(scratch,{recursive:true,force:true,maxRetries:10,retryDelay:200});
}
