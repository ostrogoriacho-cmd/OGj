import { useAuth } from './AuthContext';
import { connected, api, explain } from './api';
import type { PlanSite } from '../bot/plan.ts';
import { reconcileShift } from '../bot/duty.ts';
import type { CustomJournal } from '../bot/custom.ts';
import type { Channel } from '../bot/conversation.ts';
import type { Sensor, Sources, SyncInfo } from '../bot/devices.ts';
import { useEffect, useState, useRef } from 'react';
import type { User } from './types';
import { ids, type JournalDef, type Data, type Block, type Field } from './journals';

export type Site = PlanSite & {id:string; name:string; address:string; enabled:number[]; lead:string;
  customJournals?:CustomJournal[];
  folder?:import('../bot/reading-folder-info.ts').ReadingFolderInfo;
  sensors?:Sensor[];sync?:SyncInfo;collector?:boolean;sensorError?:string};
export type Config = {
  title:string; orientation:'landscape'|'portrait'; hidden:string[]; aliases:Data;
  order:Record<string,string[]>; time:'event'|'planned'|'off';
  signature:string; logo:string; brand:boolean; signMode:'values'|'blank'|'off';
};
export type Entry = {
  id:string; point:string; journal:number; block:string; values:Data;
  task?:string|null;
  history:{time:string; author:string; verb:string; previous?:Data;previousSources?:Sources;previousTask?:string|null}[];
  sources?:Sources;
  archived?:boolean;
};
export type Library = {routes?:Record<string,Channel>;sites:Site[]; entries:Entry[]; templates:Record<string,Config>};
export const opening:Library = {
  sites:[
    {id:'ryb',name:'Рыбное',address:'',lead:'',enabled:[...ids]},
    {id:'sve',name:'Свердловск',address:'',lead:'',enabled:[...ids]}
  ],entries:[],templates:{}
};
const LIB='ostrogoryacho:demo:catalog:v2';
const err='Браузер не смог сохранить изменения. Проверьте доступ к локальному хранилищу и свободное место.';
function read(){
  try {
    const raw=localStorage.getItem(LIB);
    const value:Library=raw?JSON.parse(raw):opening;
    if(!value.sites?.length || !Array.isArray(value.entries) || !value.templates) throw Error();
    return {value,raw,fail:false};
  } catch {return {value:opening,raw:null,fail:true};}
}
export interface BotMeta {
  bound:Record<string,string[]>; providers:Record<string,{ready:boolean;account:string;error?:string;remembered?:boolean;restoring?:boolean;canRemember?:boolean}>;
}
const disconnected:BotMeta={bound:{},providers:{}};
export function useLibrary(){
  const {users,currentUser,syncProfiles}=useAuth();
  const [snapshot,snapshotSet]=useState(()=>connected?{value:opening,raw:null as string|null,fail:false}:read());
  const [version,setVersion]=useState(-1);
  const latest=useRef(-1);
  const [status,setStatus]=useState<BotMeta>(disconnected);
  const [problem,warn]=useState('');
  function accept(data:{lib:Library;version:number;user:User;users:User[];unchanged?:boolean}&BotMeta){
    if(data.version<latest.current||data.unchanged&&data.version!==latest.current)return;
    latest.current=data.version;
    syncProfiles?.(data);
    if(data.user?.id!==currentUser?.id)return;
    snapshotSet(prev=>{
      if(!data.unchanged)return {value:data.lib,raw:null,fail:false};
      const updates=new Map(data.lib.sites.map(s=>[s.id,s]));
      const sites=prev.value.sites.map(s=>({...s,...updates.get(s.id)}));
      return {value:{...prev.value,sites},raw:null,fail:false};
    });
    setVersion(data.version);setStatus({bound:data.bound,providers:data.providers});warn('');
  }
  useEffect(()=>{
    if(connected){
      let stopped=false;
      async function refresh(){
        try{
          const data=await api('state',{since:{user:currentUser?.id,version:latest.current}});
          if(!stopped)accept(data);
        }catch(e){if(!stopped)warn(explain(e));}
      }
      void refresh();
      const id=window.setInterval(refresh,6000);
      return ()=>{stopped=true;clearInterval(id)};
    }
    function refresh(e:StorageEvent){ if(e.key===LIB || e.key===null) snapshotSet(read()); }
    window.addEventListener('storage',refresh);
    return ()=>window.removeEventListener('storage',refresh);
  },[users]);
  const save=async(value:Library,cmd:Record<string,unknown>)=>{
    if(connected){
      try{accept(await api('write',{...cmd,version,actor:currentUser?.id}));return true;}
      catch(e){alert(explain(e));return false;}
    }
    try {
      if(snapshot.fail) throw Error();
      if(localStorage.getItem(LIB)!==snapshot.raw){
        snapshotSet(read());
        alert('Другая вкладка изменила данные. Сверьте записи и повторите сохранение.');
        return false;
      }
      const raw=JSON.stringify(value);
      localStorage.setItem(LIB,raw);
      snapshotSet({value,raw,fail:false});
      return true;
    } catch {alert(err);return false;}
  };
  useEffect(()=>{
    if(connected||!currentUser||snapshot.fail)return;
    const advance=()=>{
      const now=new Date(),fresh=read();
      if(fresh.fail||fresh.raw!==snapshot.raw)return;
      const sites=fresh.value.sites.map(p=>reconcileShift(p,users,now));
      if(sites.some((p,i)=>fresh.value.sites[i]!==p))void save({...fresh.value,sites},{});
    };
    advance();const id=window.setInterval(advance,10000);
    return ()=>window.clearInterval(id);
  },[snapshot.raw,users,currentUser]);
  return {lib:snapshot.value,save,fail:snapshot.fail,problem,loading:connected&&version<0,status,accept};
}
export function makeId(){return crypto.randomUUID();}
export const localDate = (d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
export function pretty(s:string|undefined){
  if(!s)return '';
  return s.replace(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?$/,(_,y,m,d,t)=>d+'.'+m+'.'+y+(t?' '+t:''));
}
export const searchKey=(s:string)=>s.toLowerCase().replace(/ё/g,'е').trim();
export const freshConfig=(j:JournalDef):Config=>({
  title:j.title,orientation:j.blocks.some(b=>b.fields.length>7)?'landscape':'portrait',
  hidden:[],aliases:{},order:{},time:'event',signature:'Ответственный',logo:'',brand:true,signMode:'values'
});
export function ordered(b:Block,cfg:Config):Field[]{
  const order=cfg.order[b.id]||[];
  const fields=b.fields.slice();
  if(cfg.time==='planned'&&!fields.some(f=>f.key==='time'))
    fields.splice(fields.findIndex(f=>f.key==='date')+1,0,{key:'time',kind:'time',label:'Время по графику'});
  const byKey=new Map(fields.map(f=>[f.key,f]));
  const keys=new Set([...order,...byKey.keys()]);
  return [...keys].map(k=>byKey.get(k)).filter((f):f is Field=>!!f);
}
export const isSign=(f:Field)=>f.key==='signatures'||f.key.toLowerCase().endsWith('sign')||f.key==='signature';
export const visible=(b:Block,c:Config)=>ordered(b,c).filter(f=>
  !c.hidden.includes(b.id+'.'+f.key) && !(f.key==='time' && c.time==='off') && !(isSign(f)&&c.signMode==='off')
);
// Only journal fields and the optional planned clock reach print. No history or user timestamps.
export function paperLabel(f:Field,b:Block,c:Config){
  if(f.key==='time' && c.time==='planned') return 'Время по графику';
  return c.aliases[b.id+'.'+f.key]?.trim()||f.label;
}
export function paperValue(f:Field,values:Data,c:Config) {
  if(isSign(f) && c.signMode==='blank') return '';
  const key=f.key==='time'&&c.time==='planned'?'planned':f.key;
  return pretty(values[key]);
}
export function countLabel(n:number) {
  return n+' '+(n%100>=11 && n%100<=14?'записей':n%10===1?'запись':[2,3,4].includes(n%10)?'записи':'записей');
}
export function showCount(n:number) {
  return n+' '+(n%100>=11 && n%100<=14?'журналов':n%10===1?'журнал':[2,3,4].includes(n%10)?'журнала':'журналов');
}
