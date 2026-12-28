import type { Field, JournalDef } from '../src/journals';

// Persist only the editable description. Icons, block IDs and callbacks belong to the app.
export type CustomJournal = {
  id:number;
  title:string;
  area:JournalDef['area'];
  summary:string;
  fields:Field[];
};
export const customAreas:CustomJournal['area'][]=['Контроль','Кухня','Бар','Персонал'];
export const customLimits={journals:64, fields:30, title:100, summary:160, label:80, hint:120, options:24, option:90};
export const customKinds:Record<Field['kind'],string>={
  text:'Короткий текст',decimal:'Число',select:'Выбор из списка',memo:'Комментарий',
  person:'Имя сотрудника',date:'Дата',time:'Время','datetime-local':'Дата и время',
};

// The general signature is the manager's editable name. Other names always start blank.
export function customFields(fields:Field[], requireTime=false):Field[]{
  return [
    {key:'date',label:'Дата',kind:'date',required:true},
    {key:'time',label:'Время события',kind:'time',required:requireTime},
    ...fields,
    {key:'signature',label:'Подпись',kind:'person'},
  ];
}
const clean=(s:unknown,n:number,optional=false):s is string=>
  typeof s==='string' && (optional||s.length>0) && s===s.trim() &&
  s.length<=n && !/[\x00-\x1f\x7f\u2028\u2029]/.test(s);
const nameKey=(s:string)=>s.normalize('NFC').replace(/\s+/gu,' ').toLowerCase().replace(/ё/g,'е');
const only=(v:unknown,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).every(key=>keys.includes(key));

export function fieldIssue(field:Field,previous?:Field):string{
  const c=customLimits;
  if(!only(field,['key','kind','label','hint','required','options']) ||
    typeof field.key!=='string'|| !/^f_[a-z0-9_]{1,40}(Sign)?$/.test(field.key) ||
    typeof field.kind!=='string'|| !Object.prototype.hasOwnProperty.call(customKinds,field.kind) ||
    (field.key.toLowerCase().endsWith('sign')&&field.kind!=='person') ||
    (field.required!==undefined&&typeof field.required!=='boolean'))return 'Проверьте тип поля.';
  if(previous&&previous.kind!==field.kind)return 'У сохранённого поля нельзя менять тип. Добавьте новое поле.';
  if(!clean(field.label,c.label))return 'Укажите название поля до '+c.label+' символов.';
  if(field.hint!==undefined&&!clean(field.hint,c.hint,true))return 'Укажите пример до '+c.hint+' символов в одну строку.';
  if(field.kind==='select'){
    const options=field.options;
    if(!Array.isArray(options)||options.length<2||options.length>c.options)
      return 'Укажите от 2 до '+c.options+' вариантов ответа, каждый с новой строки.';
    if(options.some(o=>!clean(o,c.option)))return 'Укажите каждый вариант одной строкой до '+c.option+' символов.';
    if(new Set(options.map(nameKey)).size!==options.length)return 'Уберите повторяющиеся варианты ответа.';
    if(previous?.options?.some(o=>!options.includes(o)))return 'Сохранённые варианты нужны для старых записей. Можно добавить новые.';
  }else if(field.options!==undefined)return 'Варианты ответа доступны только для списка.';
  return '';
}

export function validateCustomJournals(next:unknown,previous:CustomJournal[]=[],reservedIds:number[]=[],reservedTitles:string[]=[]):string{
  const c=customLimits;
  if(!Array.isArray(next)||next.length>c.journals)return 'На точке можно создать до '+c.journals+' своих журналов.';
  const ids=new Set<number>(), names=new Set(reservedTitles.map(nameKey)), reserved=new Set(reservedIds);
  const old=new Map(previous.map(j=>[j.id,j]));
  for(const journal of next as CustomJournal[]){
    if(!only(journal,['id','title','area','summary','fields']) ||
      !Number.isSafeInteger(journal.id)||journal.id<1000||ids.has(journal.id)||reserved.has(journal.id))
      return 'Неверный или занятый номер журнала. Откройте конструктор заново.';
    ids.add(journal.id);
    if(!clean(journal.title,c.title))return 'Укажите название журнала до '+c.title+' символов.';
    if(names.has(nameKey(journal.title)))return 'На точке уже есть журнал с таким названием.';
    names.add(nameKey(journal.title));
    if(!customAreas.includes(journal.area)||!clean(journal.summary,c.summary,true))
      return 'Выберите раздел и проверьте описание журнала.';
    const {fields}=journal;
    if(!Array.isArray(fields)||fields.length<4||fields.length>c.fields+3)
      return 'Добавьте от 1 до '+c.fields+' своих полей.';
    const controls=customFields([]);
    const fixed=[fields[0],fields[1],fields[fields.length-1]];
    if(fixed.some((f,i)=>!only(f,['key','kind','label','required']) ||
      f.key!==controls[i].key||f.kind!==controls[i].kind||f.label!==controls[i].label ||
      (f.required!==undefined&&typeof f.required!=='boolean')) ||
      fields[0].required!==true||fixed[2].required)
      return 'Сохраните дату, время события и подпись управляющего.';
    const previousFields=new Map(old.get(journal.id)?.fields.slice(2,-1).map(f=>[f.key,f]));
    const labels=new Set([...controls.map(f=>f.label),'Время по графику','Проверка по графику','Подпись управляющего'].map(nameKey));
    const keys=new Set<string>();
    for(let i=2;i<fields.length-1;i++){
      const field=fields[i];
      const issue=fieldIssue(field,previousFields.get(field?.key));
      if(issue)return 'Поле '+(i-1)+'. '+issue;
      if(keys.has(field.key))return 'В журнале повторяется код поля.';
      if(labels.has(nameKey(field.label)))return 'Поле '+(i-1)+'. Название «'+field.label+'» уже используется.';
      labels.add(nameKey(field.label));
      keys.add(field.key);
    }
    for(const key of previousFields.keys())if(!keys.has(key))
      return 'Сохранённые поля нужны для старых записей. Лишние графы можно скрыть в настройках печати.';
  }
  if(previous.some(j=>!ids.has(j.id)))return 'Сохранённый журнал можно скрыть, чтобы не потерять записи.';
  return '';
}
