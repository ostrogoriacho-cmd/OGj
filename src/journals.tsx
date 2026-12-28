import type { CustomJournal } from '../bot/custom.ts';
import {
  ThermometerSnowflake, Droplets, ChefHat, Flame, SprayCan, PackageOpen, HeartPulse, Snowflake,
  Trash2, Coffee, Beer, Pizza, Thermometer, ClipboardCheck, GraduationCap, Truck, ClipboardList, type LucideIcon
} from 'lucide-react';

export type Data = Record<string,string>;
export interface Field {
  key: string;
  label: string;
  kind: 'text'|'date'|'time'|'decimal'|'person'|'select'|'memo'|'datetime-local';
  required?: boolean;
  options?: string[];
  hint?: string;
}
export interface Block { id:string; name?:string; fields:Field[] }
export interface JournalDef {
  id: number; // Stable internal ID, independent of printed document numbers.
  code: string;
  title: string;
  summary: string;
  icon: LucideIcon;
  source: string;
  blocks: Block[];
  area: 'Кухня'|'Бар'|'Контроль'|'Персонал';
  notes?: string;
}
const field = (key:string,label:string,kind:Field['kind']='text',required=false,hint?:string):Field => ({key,label,kind,required,hint});
const text = (key:string,label:string,required=false,hint?:string) => field(key,label,'text',required,hint);
const num = (key:string,label:string,required=false) => field(key,label,'decimal',required);
const memo = (key:string,label:string,required=false) => field(key,label,'memo',required);
const sign = (key='signature',label='Подпись') => field(key,label,'person');
const choice = (key:string,label:string,options:string[],required=true):Field => ({key,label,kind:'select',options,required});
const date = field('date','Дата','date',true);
const time = field('time','Время события','time');
const dt = [date,time];
const action = text('action','Действие');
const info = (r:number,s:number) => 'Рыбное, стр. '+r+' · Свердловск, стр. '+s;
const one = (...fields:Field[]):Block[] => [{id:'main',fields}];
const checked = ['Без замечаний','Есть замечания','Не применимо'];
const product = text('product','Продукт',true);
export const journals:JournalDef[] = [
  { id:1,code:'№ 1',title:'Температуры оборудования',summary:'Холодильники, морозильник, саладетта и напитки',icon:ThermometerSnowflake,
    area:'Контроль',source:info(10,7),blocks:one(...dt,
      num('fridge1','Холодильник №1 (сырьё), °C',true),num('fridge2','Холодильник №2 (готовое), °C',true),
      num('freezer','Морозильник, °C',true),num('saladette','Саладетта, °C',true),num('drinks','Напитки, °C'),
      text('correction','Коррекция'),sign(),memo('notes','Замечания')),
    notes:'В бланке указаны холодильники 0…+5 °C, морозильник ≤ −18 °C, саладетта ≤ +6 °C, напитки ≤ +14 °C.' },
  { id:2,code:'№ 2',title:'Фритюрное масло',summary:'Ванны, признаки качества, фильтрация и замена',icon:Droplets,
    area:'Кухня',source:info(11,8),blocks:one(...dt,
      text('fryer','Фритюр'),text('bath1','Ванна №1 (картофель)',true),text('bath2','Ванна №2 (курица)',true),
      text('quality','Признаки качества (органолептика)',true),num('pk','ПК, %',true),choice('filter','Фильтрация',['Да','Нет'],false),
      action,sign('signature','Подпись повара'),text('replacement','Замена масла'),sign('repSign','Подпись ответственного')),
    notes:'В памятках «Фритюр» из обоих документов граница для ПК указана как 25 % и выше.' },
  { id:3,code:'№ 3',title:'Контроль термообработки',summary:'Вес, режим приготовления и температура внутри',icon:ChefHat,
    area:'Кухня',source:info(12,9),blocks:one(...dt,product,text('weight','Вес',true),text('cookTime','Время жарки',true),
      text('mode','Режим'),num('temp','Внутри продукта, °C',true),text('result','Результат'),action,sign()) },
  { id:4,code:'№ 4',title:'Горячее хранение',summary:'Тепловой шкаф, закладка и время списания',icon:Flame,
    area:'Кухня',source:info(13,10),blocks:one(...dt,num('cabinet','Температура шкафа, °C'),product,field('setTime','Время закладки','time',true),
      num('tempStart','При закладке, °C',true),num('temp30','Через 30 мин, °C',true),num('temp60','Через 60 мин, °C'),
      field('until','Годен до','time'),field('writeOffTime','Время списания','time'),text('reason','Причина'),action,sign()) },
  { id:5,code:'№ 5',title:'Санитарная обработка и растворы',summary:'Оборудование, средства, концентрация и контроль',icon:SprayCan,
    area:'Контроль',source:info(14,11),blocks:one(...dt,text('equipment','Оборудование / объект',true),text('type','Вид обработки',true),
      text('agent','Средство',true),text('concentration','Концентрация'),text('exposure','Экспозиция'),text('control','Контроль'),sign()) },
  { id:6,code:'№ 6',title:'Вскрытие упаковок и заготовки',summary:'Сроки использования и условия хранения',icon:PackageOpen,
    area:'Кухня',source:info(15,12),blocks:one(date,field('time','Время вскрытия / заготовки','time'),product,text('shelfLife','Срок после вскрытия',true),
      text('storage','Условия хранения'),field('validUntil','Годен до','datetime-local',true),field('responsible','Ответственный','person'),
      text('result','Результат'),sign(),memo('note','Примечание')) },
  { id:7,code:'',title:'Здоровье персонала',summary:'Опрос перед сменой и состояние рук',icon:HeartPulse,
    area:'Персонал',source:'Исходный сайт, журнал № 7',blocks:one(date,field('fio','ФИО','person',true),text('position','Должность',true),
      text('survey','Опрос (ЖКТ, температура, гнойнички)',true),text('hands','Руки'),sign('empSign','Подпись сотрудника'),sign('mgrSign','Подпись управляющего')) },
  { id:8,code:'№ 8',title:'Лёд и льдогенератор',summary:'Лёд, бункер, совок и очистка оборудования',icon:Snowflake,
    area:'Бар',source:info(17,14),blocks:one(...dt,text('iceState','Состояние льда',true),text('scoop','Совок на месте',true),
      text('holder','Состояние совка / холдера'),text('cleanliness','Чистота бункера',true),text('wash','Мойка льдогенератора / очистка'),action,sign()) },
  { id:9,code:'',title:'Бракераж и списание продукции',summary:'Продукт, количество и причина списания',icon:Trash2,
    area:'Кухня',source:'Исходный сайт, журнал № 9',blocks:one(...dt,product,text('qty','Количество',true),memo('reason','Причина списания',true),
      sign('chefSign','Подпись повара'),sign('mgrSign','Подпись управляющего')) },
  { id:10,code:'№ 10',title:'Очистка кофемашины',summary:'Вид очистки, цикл, химия и тестовый напиток',icon:Coffee,
    area:'Бар',source:info(19,16),blocks:one(...dt,choice('cleanType','Вид очистки',['Ежедневная','Еженедельная','Декальцинация']),
      text('cycle','Цикл / ошибка'),text('chemical','Химия / экспозиция'),text('visual','Визуально / запах'),
      memo('actions','Выполненные действия',true),text('testDrink','Тест-напиток'),action,sign('barSign','Подпись бармена'),sign('mgrSign','Подпись управляющего')) },
  { id:13,code:'№ 7',title:'Проверка термощупов',summary:'Прибор, метод проверки, показание и допуск',icon:Thermometer,
    area:'Контроль',source:info(16,13),blocks:one(date,text('device','Прибор',true,'Например, щуп №1'),text('method','Метод / эталон',true),
      num('value','Показание, °C',true),text('tolerance','Допуск',true),text('decision','Действие',true),sign()) },
  { id:14,code:'№ 9',title:'Несоответствия и аудит сроков',summary:'Решение по продукту и проверка эффективности',icon:ClipboardCheck,
    area:'Контроль',source:info(18,15),blocks:one(...dt,text('object','Объект',true),text('issue','Несоответствие',true,'Или «Не выявлено»'),
      memo('decision','Изоляция / решение'),memo('prevent','Причина / профилактика'),memo('review','Проверка эффективности'),sign()),
    notes:'Результат повторной проверки можно добавить в эту же запись позже.' },
  { id:11,code:'№ 11',title:'Розлив пива и промывка системы',summary:'Температура кеги, вид промывки и результат',icon:Beer,
    area:'Бар',source:'Свердловск, стр. 17',blocks:one(...dt,num('keg','Температура кеги, °C',true),
      choice('washKind','Вид промывки',['Ежедневная','Еженедельная']),memo('actions','Выполненные действия',true),
      text('result','Результат (пена, цвет, вкус)',true),sign(),memo('notes','Замечания')),
    notes:'В примечании к форме указана температура кеги ≤ +6 °C. Для замечаний добавлено отдельное поле.' },
  { id:12,code:'№ 12',title:'Производство пиццы',summary:'Замес теста, выпечка и выдача',icon:Pizza,
    area:'Кухня',source:'Рыбное, стр. 19',blocks:[
      {id:'dough',name:'А. Замес теста',fields:[...dt,num('kg','Партия теста, кг',true),num('doughTemp','Температура теста после замеса, °C',true),
        field('useBy','Срок использования','datetime-local',true),sign(),memo('notes','Замечания')]},
      {id:'bake',name:'Б. Выпечка и выдача',fields:[...dt,text('pizza','Вид пиццы',true),num('oven','Температура печи, °C',true),
        num('center','В центре пиццы, °C',true),sign(),text('result','Результат',true)]}],
    notes:'В бланке указаны температура теста после замеса ≤ +26 °C и температура в центре пиццы ≥ +75 °C.' },
  { id:15,code:'п. 9.9',title:'Обучение персонала по ХАССП',summary:'Модуль, результат обучения и допуск сотрудника',icon:GraduationCap,
    area:'Персонал',source:info(52,49),blocks:one(date,field('fio','ФИО сотрудника','person',true),text('module','Модуль',true),
      text('result','Результат',true,'Например, 18 из 20'),text('admission','Допуск',true),text('signatures','Подписи')) },
  { id:16,code:'СОП № 8',title:'Приёмка сырья',summary:'Поставщик, документы, осмотр и решение о приёмке',icon:Truck,
    area:'Контроль',source:'По инструкции на стр. 31 обоих документов',blocks:one(...dt,text('supplier','Поставщик',true),product,
      choice('vehicle','Осмотр транспорта',checked),text('docs','Накладные и декларации',true),text('expiration','Срок годности',true),
      choice('pack','Целостность упаковки',['Цела','Повреждена','Без упаковки']),choice('type','Условия поставки',['Охлаждённое','Замороженное','Другое']),
      num('temp','Температура, °C'),choice('thaw','Признаки разморозки',['Нет','Есть','Не применимо']),num('remaining','Остаточный срок, %'),
      choice('decision','Решение',['Принято','Отказ','Частичный отказ']),memo('claim','Замечания / акт рекламации'),
      text('notify','Уведомление поставщика'),sign()),
    notes:'Форма составлена по СОП № 8. При отказе есть поля для акта рекламации и уведомления поставщика.' }
];
export const ids = journals.map(j=>j.id);
export const titleFor = (j:JournalDef) => (j.code && j.id!==16 ? j.code+' · ' : '') + j.title;
export const sorted = [...journals].sort((a,b) => (a.id>10?0:1)-(b.id>10?0:1));
type CatalogSite={customJournals?:CustomJournal[]};
export function customDefinition(j:CustomJournal):JournalDef{
  return {
    id:j.id,code:'',title:j.title,area:j.area,summary:j.summary||j.fields.slice(2,-1).map(f=>f.label).slice(0,3).join(' · '),
    icon:ClipboardList,source:'Свой журнал точки',blocks:[{id:'main',fields:j.fields}],
  };
}
// Disabled forms stay available to the administration and schedule editors.
// The shared built-in lists are never modified when switching sites or serving another user.
export const journalsFor=(site?:CatalogSite)=>[...journals,...(site?.customJournals||[]).map(customDefinition)];
export const sortedFor=(site?:CatalogSite)=>[...(site?.customJournals||[]).map(customDefinition),...sorted];
export const idsFor=(site?:CatalogSite)=>[...ids,...(site?.customJournals||[]).map(j=>j.id)];
export const decimal = (s:string) => Number(s.trim().replace(',','.').replace('−','-'));
export function attention(id:number, data:Data) {
  const keys:string[]=[];
  const outside=(key:string,min:number,max:number)=>{
    const v=data[key]?.trim();
    if(v && (decimal(v)<min || decimal(v)>max)) keys.push(key);
  };
  if(id===1) { outside('fridge1',0,5); outside('fridge2',0,5); outside('freezer',-Infinity,-18); outside('saladette',-Infinity,6); outside('drinks',-Infinity,14); }
  if(id===2 && data.pk && decimal(data.pk)>=25) keys.push('pk');
  if(id===3 && /куриц|филе|котлет.*говяд/i.test(data.product)) outside('temp',/куриц|филе/i.test(data.product)?74:71,Infinity);
  if(id===4) ['cabinet','tempStart','temp30','temp60'].forEach(k=>outside(k,65,Infinity));
  if(id===7 && data.survey && !/^нет[.! ]*$/i.test(data.survey)) keys.push('survey');
  if(id===11) outside('keg',-Infinity,6);
  if(id===12) { outside('center',75,Infinity); outside('doughTemp',-Infinity,26); }
  if(id===16) {
    if(data.type==='Охлаждённое') outside('temp',0,5);
    if(data.type==='Замороженное') outside('temp',-Infinity,-18);
    outside('remaining',60,100);
    if(data.thaw==='Есть') keys.push('thaw');
    if(data.pack==='Повреждена') keys.push('pack');
    if(data.decision && data.decision!=='Принято') keys.push('decision');
  }
  return keys;
}
