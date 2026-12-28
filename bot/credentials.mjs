import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';

// Only the operation name is part of the command. Binary input and output
// travel over anonymous pipes, never via argv, a script file or environment.
const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
const script=`
  $ErrorActionPreference='Stop'
  try {
    Add-Type -AssemblyName System.Security
    $stream=[IO.MemoryStream]::new()
    [Console]::OpenStandardInput().CopyTo($stream)
    $bytes=[Security.Cryptography.ProtectedData]::ACTION(
      $stream.ToArray(),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    [Console]::OpenStandardOutput().Write($bytes,0,$bytes.Length)
  } catch {exit 1}
`;
function dpapi(protect,input){
  return new Promise((resolve,reject)=>{
    const command=script.replace('ACTION',protect?'Protect':'Unprotect');
    const child=execFile(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],
      {windowsHide:true,timeout:15000,maxBuffer:65536,encoding:'buffer'},(error,output)=>{
        if(error||!output.length)reject(Error('DPAPI'));
        else resolve(output);
      });
    child.stdin.on('error',()=>reject(Error('DPAPI')));
    child.stdin.end(input);
  });
}

export class CredentialVault {
  constructor(dataDir){
    this.dir=path.join(dataDir,'credentials');
    this.available=process.platform==='win32'&&fs.existsSync(powershell);
  }
  // Keep the database identity inside the protected record. Leftover files
  // must never reconnect bots after a new, empty database has been created.
  bind(db){
    db.exec('CREATE TABLE IF NOT EXISTS credential_scope(id INTEGER PRIMARY KEY, label TEXT NOT NULL)');
    db.prepare('INSERT OR IGNORE INTO credential_scope(id,label) VALUES(1,?)').run(randomUUID());
    this.scope=db.prepare('SELECT label FROM credential_scope WHERE id=1').get().label;
  }
  file(channel){
    if(!['tg','max','mail'].includes(channel))throw Error('channel');
    return path.join(this.dir,channel+'.dpapi');
  }
  has(channel){
    try{return !!fs.lstatSync(this.file(channel),{throwIfNoEntry:false});}
    catch{return true;} // Include unreadable records in the administrator's cleanup controls.
  }
  async seal(channel,options){
    if(!this.available||!this.scope)throw Error('DPAPI');
    this.file(channel);
    const plain=Buffer.from(JSON.stringify({version:1,scope:this.scope,channel,options}));
    try{return await dpapi(true,plain);}
    finally{plain.fill(0);}
  }
  save(channel,ciphertext){
    const file=this.file(channel),pending=file+'.new';
    fs.mkdirSync(this.dir,{recursive:true,mode:0o700});
    fs.rmSync(pending,{force:true});
    try{
      fs.writeFileSync(pending,ciphertext,{flag:'wx',mode:0o600,flush:true});
      fs.renameSync(pending,file);
    }finally{fs.rmSync(pending,{force:true});}
  }
  async read(channel){
    if(!this.available||!this.scope)throw Error('DPAPI');
    const file=this.file(channel),stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.size>65536)throw Error('record');
    const plain=await dpapi(false,fs.readFileSync(file));
    try{
      const data=JSON.parse(plain.toString('utf8'));
      if(data?.version!==1||data.scope!==this.scope||data.channel!==channel||
        typeof data.options?.secret!=='string'||!data.options.secret)throw Error('record');
      return data.options;
    }finally{plain.fill(0);}
  }
  remove(channel){
    const file=this.file(channel);
    fs.rmSync(file+'.new',{force:true});
    fs.rmSync(file,{force:true});
    if(this.has(channel))throw Error('remove');
  }
}
