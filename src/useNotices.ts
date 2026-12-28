import {useEffect,useRef,useState} from 'react';
import {reminderStage} from '../bot/duty.ts';
import {api,connected} from './api';

type Job={t:{key:string};shift:string;elapsed:number};
type Notice={key:string;again:boolean;stage:number;shift:string};
const fallback=new Map<string,number>();
function inBrowser(key:string,stage:number,shift:string):Notice|undefined{
  const k='og_notice_v3_'+key;
  let previous=fallback.get(k)||0;
  try{
    const saved=localStorage.getItem(k);
    if(saved===null){
      // Older demos recorded one counter per recipient. Preserve the highest one.
      for(let i=0;i<localStorage.length;i++){
        const old=localStorage.key(i);
        if(!old?.startsWith('og_notice_')||!old.endsWith('_'+key))continue;
        const value=JSON.parse(localStorage.getItem(old)||'0');
        previous=Math.max(previous,Array.isArray(value)?value.length:Number(value)||0);
      }
    }else previous=Math.max(previous,Number(saved)||0);
    localStorage.setItem(k,String(Math.max(previous,stage)));
  }catch{/* A disabled local store must not cause alerts every ten seconds. */}
  fallback.set(k,Math.max(previous,stage));
  if(previous<stage)return {key,shift,stage,again:previous===1};
}

export function useNotices(jobs:Job[],user:string,paused:boolean,tick:Date){
  const [alerts,update]=useState<Notice[]>([]);
  const [visible,show]=useState(document.visibilityState!=='hidden');
  const requested=useRef(new Set<string>());
  const [unavailable,fail]=useState(false);
  const known=useRef(jobs);
  known.current=jobs;
  const signature=JSON.stringify(jobs.map(x=>[x.t.key,x.shift,reminderStage(x.elapsed)]));
  useEffect(()=>{
    const visibility=()=>show(document.visibilityState!=='hidden');
    document.addEventListener('visibilitychange',visibility);
    return ()=>document.removeEventListener('visibilitychange',visibility);
  },[]);
  useEffect(()=>{
    if(paused||!visible)return;
    // A request sent at 09:29:59 may already return the 09:30 server stage.
    const valid=(n:Notice)=>known.current.some(j=>j.t.key===n.key&&j.shift===n.shift&&n.stage>=reminderStage(j.elapsed));
    const add=(notices:Notice[])=>update(old=>{
      const current=new Map(old.filter(valid).map(n=>[n.key,n]));
      for(const n of notices.filter(valid)){
        if((current.get(n.key)?.stage??0)<n.stage)current.set(n.key,n);
      }
      return [...current.values()];
    });
    const requests=jobs.map(j=>({key:j.t.key,stage:reminderStage(j.elapsed),shift:j.shift,
      id:JSON.stringify([user,j.shift,j.t.key,reminderStage(j.elapsed)])}));
    const ids=new Set(requests.map(r=>r.id));
    for(const id of requested.current)if(!ids.has(id))requested.current.delete(id);
    const next=requests.filter(r=>!requested.current.has(r.id));
    if(!next.length){if(!jobs.length)fail(false);add([]);return;}
    next.forEach(r=>requested.current.add(r.id));
    if(!connected){
      add(next.map(r=>inBrowser(r.key,r.stage,r.shift)).filter((a):a is Notice=>!!a));
      return;
    }
    const claim=async()=>{
      for(let i=0;i<next.length;i+=256){
        const part=next.slice(i,i+256);
        try{
          const data=await api('notices',{actor:user,items:part.map(r=>r.key)});
          for(const row of part)if(data.retry?.includes(row.key))requested.current.delete(row.id);
          add(data.claims);fail(false);
        }catch{
          part.forEach(r=>requested.current.delete(r.id));
          fail(true);
        }
      }
    };
    void claim();
  },[signature,user,paused,visible,tick]);
  const shown=paused?[]:alerts.filter(n=>jobs.some(j=>j.t.key===n.key&&j.shift===n.shift&&n.stage>=reminderStage(j.elapsed)));
  return {shown,unavailable,dismiss:(key?:string)=>update(old=>key?old.filter(n=>n.key!==key):[])};
}
