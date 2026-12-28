import {atLocation} from './plan.ts';

// Physical equipment has one stable destination per point. Product probes need separate batch identity.
export const targets=[
  {journal:1,block:'main',field:'fridge1',label:'Холодильник №1 (сырьё)'},
  {journal:1,block:'main',field:'fridge2',label:'Холодильник №2 (готовое)'},
  {journal:1,block:'main',field:'freezer',label:'Морозильник'},
  {journal:1,block:'main',field:'saladette',label:'Саладетта'},
  {journal:1,block:'main',field:'drinks',label:'Напитки'},
  {journal:4,block:'main',field:'cabinet',label:'Тепловой шкаф'},
  {journal:11,block:'main',field:'keg',label:'Кега'},
  {journal:12,block:'bake',field:'oven',label:'Печь для пиццы'}
];
export const destination=(field:string)=>targets.find(t=>t.field===field);
export type Reading={id:string;binding:string;generation:string;value:number;measuredAt:string;receivedAt:string;unit:'C';name:string};
export type Sources=Record<string,Reading>;
export type Sensor={
  id:string;field:string;name:string;source:string;minutes:number;paused:boolean;
  generation?:string;since?:string;latest?:Reading;hasSource?:boolean;
};
export type SyncInfo={
  pending:number;conflicts:number;entry:number;shift:number;reading:number;lastSync?:string;
  mode:'local'|'ready'|'waiting'|'retry';
};
export function sensorError(sensor:Sensor,others:Sensor[],enabled:number[]){
  const target=destination(sensor?.field);
  if(!target||!enabled.includes(target.journal))return 'Выберите оборудование из включённого журнала.';
  if(typeof sensor.id!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(sensor.id))return 'Проверьте номер привязки.';
  if(typeof sensor.name!=='string'||!sensor.name.trim()||sensor.name.length>70||/[\r\n]/.test(sensor.name))return 'Укажите название оборудования.';
  if(typeof sensor.source!=='string'||sensor.source.length>100||/[\r\n]/.test(sensor.source))return 'Проверьте идентификатор датчика.';
  if(!Number.isInteger(sensor.minutes)||sensor.minutes<1||sensor.minutes>1440)return 'Укажите срок от 1 до 1440 минут.';
  if(typeof sensor.paused!=='boolean')return 'Проверьте статус датчика.';
  if(others.some(s=>s.id!==sensor.id&&s.field===sensor.field))return 'За этой графой уже закреплён датчик. Измените его настройки.';
  if(sensor.source.trim()&&others.some(s=>s.id!==sensor.id&&s.source===sensor.source.trim()))return 'Этот номер уже используется на точке.';
  return '';
}
export function normalizeSensor(sensor:Sensor):Sensor{
  return {id:sensor.id,field:sensor.field,name:sensor.name.trim(),source:sensor.source.trim(),minutes:sensor.minutes,paused:sensor.paused};
}
export function fresh(sensor:Sensor,now:Date){
  const at=sensor.latest?Date.parse(sensor.latest.measuredAt):NaN;
  const age=now.getTime()-at;
  return !sensor.paused&&age>=0&&age<=sensor.minutes*60000;
}
export function matchesReading(reading:Reading,value:string){
  return !!value?.trim()&&Number(value.replace(',','.').replace('−','-'))===reading.value;
}
export function usableSample(sensor:Sensor,reading:Reading,journal:number,block:string,date:string,zone:string,now:Date){
  const t=destination(sensor.field);
  return t?.journal===journal&&t.block===block&&sensor.id===reading.binding&&sensor.generation===reading.generation&&
    fresh({...sensor,latest:reading},now)&&atLocation(zone,new Date(reading.measuredAt)).date===date;
}
export function availableReadings(sensors:Sensor[]|undefined,journal:number,block:string,date:string,zone:string,now:Date):Sources{
  const result:Sources={};
  for(const s of sensors||[]){
    if(s.latest&&usableSample(s,s.latest,journal,block,date,zone,now))result[s.field]=s.latest;
  }
  return result;
}
export function localStamp(iso:string,zone:string){
  return new Date(iso).toLocaleString('ru-RU',{timeZone:zone,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
}
export const celsius=(v:number)=>String(v).replace('.',',');
export type Acknowledgement={id:string;status:'accepted'|'duplicate'|'conflict'};
export function receipt(id:string,ack?:Acknowledgement){
  if(ack&&ack.id===id){
    if(ack.status==='accepted'||ack.status==='duplicate')return 'sent';
    if(ack.status==='conflict')return 'conflict';
  }
  return 'retry';
}
