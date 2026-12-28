import fs from 'node:fs';
import path from 'node:path';
import {destination} from './devices.ts';
import {readingFileLimit} from './reading-folder-info.ts';

const perCycle=32;
const unavailable='Папка недоступна. Проверьте права на папку данных и уберите ссылки из пути.';
const invalidFile='Нужен обычный файл. Ссылки и папки с расширением .json не принимаются.';
const deviceIssues=new Set([
  'Датчик не привязан или отключён.','Требуется число в градусах Цельсия.',
  'Проверьте время измерения.','С тем же временем получено другое значение.'
]);
const reserved=/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
function siteCode(id){
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(id))return '';
  // Keep the usual codes readable. Avoid Windows device names and case collisions.
  return reserved.test(id)||/[A-Z]/.test(id)?'id.'+Buffer.from(id).toString('hex'):id;
}
const active=site=>site.sensors?.some(s=>s.source&&!s.paused&&site.enabled.includes(destination(s.field)?.journal));
const stats=()=>({accepted:0,duplicates:0,rejected:0,error:'',more:false});
const stamp=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/');
const regular=s=>s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n;
const real=file=>path.relative(file,fs.realpathSync.native(file))==='';
const fileInfo=file=>fs.lstatSync(file,{bigint:true});

// Neither the web client nor a reading may supply a path. Create and check one
// component at a time, before descending into it. No recursive mkdir across links.
function directory(root,id,create=false){
  const code=siteCode(id);
  if(!root||!code)throw Error(unavailable);
  let dir=root;
  for(const part of ['','sensors','inbox',code]){
    if(part)dir=path.join(dir,part);
    let s=fs.lstatSync(dir,{throwIfNoEntry:false});
    if(!s&&create&&part){
      fs.mkdirSync(dir,{mode:0o700});
      s=fs.lstatSync(dir);
    }
    if(!s||s.isSymbolicLink()||!s.isDirectory()||!real(dir))throw Error(unavailable);
  }
  return dir;
}
function readSample(file,info){
  const fingerprint=stamp(info);
  const flags=fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0);
  const fd=fs.openSync(file,flags);
  try{
    const same=()=>{
      const current=fs.fstatSync(fd,{bigint:true});
      const named=fileInfo(file);
      return regular(current)&&regular(named)&&stamp(current)===fingerprint&&stamp(named)===fingerprint&&real(file);
    };
    if(!same())throw Error('changed');
    const data=Buffer.alloc(Number(info.size));
    if(fs.readSync(fd,data,0,data.length,0)!==data.length||!same())throw Error('changed');
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));}
    catch{return null;}
  }finally{fs.closeSync(fd);}
}
function rejected(reason){return {result:'rejected',reason};}
function ingest(store,site,sample){
  if(!sample||typeof sample!=='object'||Array.isArray(sample))return rejected('Нужен один объект JSON в кодировке UTF-8.');
  const {point,source,measuredAt,value,unit}=sample;
  if(point!==site.id)return rejected('Код точки в поле point не совпадает с папкой.');
  if(typeof source!=='string'||!source||source.length>100)return rejected('Проверьте номер датчика в поле source.');
  if(typeof measuredAt!=='string')return rejected('Укажите время измерения в поле measuredAt.');
  try{
    const saved=store.ingest(site,{point,source,measuredAt,value,unit});
    return {result:saved.duplicate?'duplicates':'accepted',reason:''};
  }catch(e){
    if(deviceIssues.has(e.message))return rejected(e.message);
    throw e; // A transient database failure must never mark a file as processed.
  }
}
function count(report,name,item){
  report[item.result]++;
  if(item.reason&&!report.error)report.error='Файл «'+name+'» — '+item.reason;
}

export class ReadingFolder {
  constructor(dataDir,store,sites){
    this.root=typeof dataDir==='string'&&dataDir?path.resolve(dataDir):'';
    this.store=store;this.sites=sites;this.busy=false;
    this.reports=new Map();this.versions=new Map();
  }
  configure(site,enabled){
    if(typeof enabled!=='boolean'||!siteCode(site?.id))return 'Проверьте точку и способ приёма показаний.';
    if(enabled){
      if(!this.root)return 'Папка доступна только в программе на компьютере.';
      try{directory(this.root,site.id,true);}catch{return unavailable;}
    }
    this.versions.set(site.id,(this.versions.get(site.id)||0)+1);
    this.reports.delete(site.id);
    site.folderEnabled=enabled;
    return '';
  }
  status(site){
    const code=siteCode(site.id),available=!!(this.root&&code);
    const enabled=site.folderEnabled===true;
    return {available,enabled,path:available?path.join('data','sensors','inbox',code):'',
      ...stats(),...(enabled?this.reports.get(site.id):undefined)};
  }
  ledger(){
    if(this.cache)return this.cache;
    const db=this.store.db;
    // Sample and outbox persistence are atomic in LocalStore. If the program
    // exits before this receipt, retrying the same reading returns its original ID.
    db.exec(`CREATE TABLE IF NOT EXISTS sensor_files(
      point TEXT NOT NULL,name TEXT NOT NULL,stamp TEXT NOT NULL,result TEXT NOT NULL,reason TEXT NOT NULL,
      PRIMARY KEY(point,name))`);
    this.cache={
      get:db.prepare('SELECT result,reason FROM sensor_files WHERE point=? AND name=? AND stamp=?'),
      save:db.prepare('INSERT OR REPLACE INTO sensor_files(point,name,stamp,result,reason) VALUES(?,?,?,?,?)')
    };
    return this.cache;
  }
  async scan(site){
    const id=site.id,report=stats(),version=this.versions.get(id);
    const cancelled=()=>this.store.closed||this.versions.get(id)!==version;
    let budget=perCycle;
    try{
      if(!active(site)){
        report.error='Укажите номер действующего датчика и включите его журнал. Приём пока приостановлен.';
        return;
      }
      const dir=directory(this.root,id,true);
      const ledger=this.ledger();
      const folder=await fs.promises.opendir(dir);
      for await(const entry of folder){
        if(cancelled())return;
        const name=entry.name;
        if(!/\.json$/i.test(name))continue;
        if(!/^[a-z0-9_-][a-z0-9._-]{0,89}\.json$/i.test(name)||reserved.test(name)){
          report.rejected++;
          report.error||='Недопустимое имя файла. Используйте до 90 латинских букв, цифр, дефисов или подчёркиваний и добавьте .json.';
          continue;
        }
        let file,info;
        try{
          file=path.join(directory(this.root,id),name);
          info=fileInfo(file);
          if(!entry.isFile()||!regular(info)||!real(file)){
            count(report,name,rejected(invalidFile));continue;
          }
        }catch{count(report,name,rejected('Файл недоступен. Повторим проверку.'));continue;}
        const fingerprint=stamp(info);
        const prior=ledger.get.get(id,name,fingerprint);
        if(prior){count(report,name,prior);continue;}
        if(!budget){report.more=true;break;}
        let item;
        if(info.size>BigInt(readingFileLimit)){
          item=rejected('Размер файла превышает '+readingFileLimit/1024+' КБ.');
        }else{
          let sample;
          try{sample=readSample(file,info);}
          catch{count(report,name,rejected('Файл занят или изменился. Повторим проверку.'));continue;}
          const current=this.sites().find(s=>s.id===id);
          if(!current?.folderEnabled||cancelled())return;
          try{item=ingest(this.store,current,sample);}
          catch{report.error='Не удалось сохранить замер. Проверим папку ещё раз.';break;}
        }
        try{ledger.save.run(id,name,fingerprint,item.result,item.reason);}
        catch{report.error='Не удалось сохранить результат проверки файла. Повторим при следующем опросе.';break;}
        count(report,name,item);
        budget--;
      }
      report.checkedAt=this.store.clock().toISOString();
    }catch{report.error=unavailable;}
    finally{if(!cancelled())this.reports.set(id,report);}
  }
  async collect(){
    if(this.busy||this.store.closed||!this.root)return;
    this.busy=true;
    try{
      const sites=this.sites().filter(s=>s.folderEnabled===true);
      await Promise.all(sites.map(s=>this.scan(s)));
    }catch{
      for(const report of this.reports.values())report.error='Не удалось проверить настройки. Повторим при следующем опросе.';
    }finally{this.busy=false;}
  }
}
