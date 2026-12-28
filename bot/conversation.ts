// The same questions drive the browser wizard and chat replies.
export type Prompt = {
  key:string; kind:string; label:string; required?:boolean; options?:string[]; hint?:string;
};
// A generic signature or the manager's own field. Never impersonate another role.
export function managerField(f:Prompt){
  return f.kind==='person'&&(f.key==='mgrSign'||(f.key==='signature'&&f.label==='Подпись'));
}
export function managerDefaults(fields:Prompt[],name=''):Record<string,string>{
  return name?Object.fromEntries(fields.filter(managerField).map(f=>[f.key,name])):{};
}
const equipment:Record<string,string>={
  fridge1:'от 0 до +5 °C',fridge2:'от 0 до +5 °C',freezer:'не выше −18 °C',
  saladette:'не выше +6 °C',drinks:'не выше +14 °C'
};
export const equipmentLimit=(id:number,key:string)=>id===1?equipment[key]||'':'';
export function inputError(f:Prompt,raw?:string){
  const v=raw?.trim()||'';
  if(!v)return f.required?'Заполните поле':'';
  if(v.length>(f.kind==='memo'?700:200))return 'Сократите ответ';
  if(f.kind==='select'&&!f.options?.includes(v))return 'Выберите один из вариантов';
  if(f.kind==='time'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))return 'Введите время в формате ЧЧ:ММ';
  if(f.kind==='date'||f.kind==='datetime-local'){
    const date=v.slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)return 'Проверьте дату';
    if(f.kind==='date'&&date!==v)return 'Проверьте дату';
    if(f.kind==='datetime-local'&&!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(v))return 'Укажите дату и время';
  }
  if(f.kind==='decimal'){
    const n=Number(v.replace(',','.').replace('−','-'));
    if(!/^[+−-]?(?:\d+(?:[,.]\d+)?|[,.]\d+)$/.test(v)||!Number.isFinite(n))return 'Введите число, например 4,5';
    if(['remaining','pk'].includes(f.key)&&(n<0||n>100))return 'Допустимо число от 0 до 100';
    if(f.key==='kg'&&n<=0)return 'Масса должна быть больше нуля';
  }
  return '';
}
export function normalizeAnswer(f:Prompt,raw:string){
  let s=raw.trim();
  if(f.options){
    const ix=Number(s)-1;
    s=f.options[ix]??f.options.find(v=>v.toLowerCase()===s.toLowerCase())??s;
  }
  if(f.kind==='date')s=s.replace(/^(\d\d)\.(\d\d)\.(\d{4})$/,'$3-$2-$1');
  if(f.kind==='datetime-local')s=s.replace(/^(\d\d)\.(\d\d)\.(\d{4})[ ,]+/,'$3-$2-$1T');
  return s;
}
export function questions<T extends Prompt>(fields:T[]){
  return fields.filter(f=>f.key!=='date'&&f.key!=='planned');
}
export function displayValue(s:string){
  return s.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3.$2.$1').replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/,'$3.$2.$1 $4');
}
export type Channel='web'|'tg'|'max'|'mail';
export const channels:Record<Channel,string>={web:'На сайте',tg:'Telegram',max:'MAX',mail:'Электронная почта'};
export const reminderHeading=(site:string,title:string,time:string,again=false)=>
  site+' · '+time+'\n'+(again?'Напоминаю ещё раз. ':'')+'В журнале «'+title+'» пока нет записи.\n';
export const reminder=(site:string,title:string,time:string,again=false)=>
  reminderHeading(site,title,time,again)+'Подготовить запись? Точку, дату и время по графику я подставлю. Вам останется указать фактические данные и подтвердить.';
