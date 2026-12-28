import {useState} from 'react';
import {Thermometer} from 'lucide-react';
import type {Site} from './model';
import {availableReadings, celsius, localStamp, usableSample, type Sources} from '../bot/devices.ts';
import {defaultSchedule} from '../bot/plan.ts';

export function useReadings(site:Site|undefined,journal:number,block:string,date:string,setField:(key:string,text:string)=>void){
  const [picked,mark]=useState<Sources>({});
  const zone=site?.schedule?.zone||defaultSchedule.zone;
  const now=new Date();
  const samples=availableReadings(site?.sensors,journal,block,date,zone,now);
  const current=(key:string)=>site?.sensors?.some(s=>s.field===key&&usableSample(s,picked[key],journal,block,date,zone,now));
  function manual(key:string,value:string){
    const keep={...picked};
    delete keep[key];
    mark(keep);
    setField(key,value);
  }
  function hint(key:string,summary=false){
    const item=samples[key],selected=picked[key];
    if(!item&&!selected)return null;
    const valid=selected&&current(key);
    const presented=valid?selected:item;
    return <span className="sensorHint">
      {selected&&!valid&&<small role="alert">Замер изменился или устарел. Обновите показание или введите его вручную.</small>}
      {presented&&(!summary||valid)&&<span><Thermometer aria-hidden size={15}/>{presented.name} · {localStamp(presented.measuredAt,zone)}</span>}
      {valid&&<small>Показание с датчика · {celsius(selected.value)} °C</small>}
      {item&&item.id!==selected?.id&&!summary&&<button className="link" type="button" onClick={()=>{
        mark({...picked,[key]:item});setField(key,celsius(item.value));
      }}>{selected?'Обновить':'Взять с датчика'} · {celsius(item.value)} °C</button>}
      {selected&&!summary&&<button type="button" className="link" onClick={()=>manual(key,'')}>Ввести вручную</button>}
    </span>
  }
  function reset(){
    mark({});
    return Object.fromEntries(Object.keys(picked).map(key=>[key,'']));
  }
  const ids=Object.fromEntries(Object.entries(picked).map(([field,sample])=>[field,sample.id]));
  const stale=Object.keys(picked).some(field=>!current(field));
  return {manual,hint,reset,ids,stale};
}
