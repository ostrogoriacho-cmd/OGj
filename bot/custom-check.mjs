import assert from 'node:assert/strict';
import {customFields,customKinds,customLimits,validateCustomJournals} from './custom.ts';
import {ids,journals,journalsFor,sortedFor,idsFor,attention} from '../src/journals.tsx';
import {exampleFor} from '../src/examples.ts';
import {inputError,managerDefaults,questions} from './conversation.ts';
import {defaultSchedule,validateSchedule,plan} from './plan.ts';

export function checkCustom(){
  const builtin=JSON.stringify(journals);
  const fields=customFields([
    {key:'f_1',label:'Зона',kind:'text',required:true,hint:'Витрина'},
    {key:'f_2',label:'Показание',kind:'decimal'},
    {key:'f_3',label:'Состояние',kind:'select',options:['Сухо','Влажно']},
    {key:'f_4',label:'Описание',kind:'memo'},
    {key:'f_5',label:'Повторная проверка',kind:'date'},
    {key:'f_6',label:'Начало',kind:'time'},
    {key:'f_7',label:'Завершение',kind:'datetime-local'},
    {key:'f_8Sign',label:'Подпись повара',kind:'person'},
  ]);
  const form={id:1000,title:'Проверка по зонам',summary:'',area:'Контроль',fields};
  const other={...form,id:1001,title:'Проверка в другом месте'};
  const a={id:'a',name:'А',enabled:[1000],customJournals:[form]};
  const b={id:'b',name:'Б',enabled:[1001],customJournals:[other]};
  assert.equal(validateCustomJournals([form],[],[other.id],journals.map(j=>j.title)),'');
  assert.equal(validateCustomJournals([]),'');
  assert.equal(journals.length,16);
  assert.equal(journalsFor(a).length,17);
  assert.equal(sortedFor(a)[0].title,form.title);
  assert.equal(sortedFor(b)[0].title,other.title);
  assert.deepEqual(idsFor(a),[...ids,form.id]);
  assert.deepEqual(idsFor(b),[...ids,other.id]);
  assert.deepEqual(idsFor({}),ids);
  assert.deepEqual(journalsFor(a).find(j=>j.id===1000).blocks,[{id:'main',fields}]);
  assert.deepEqual(journalsFor(b).find(j=>j.id===12).blocks.map(v=>v.id),['dough','bake']);
  assert.deepEqual(attention(1,{freezer:'−15'}),['freezer']);
  assert.deepEqual(managerDefaults(fields,'Управляющий'),{signature:'Управляющий'});
  assert.deepEqual(new Set(fields.map(f=>f.kind)),new Set(Object.keys(customKinds)));
  assert.ok(questions(fields).some(f=>f.key==='f_5'));
  assert.equal(exampleFor(1000,fields[2]),'Витрина');
  assert.ok(fields.every(f=>exampleFor(1000,f)));
  for(const [i,bad,good] of [[2,'  ','Стол'],[3,'о,5','−0,5'],[4,'Нет','Влажно'],[5,'x'.repeat(701),'Запись'],[6,'2026-02-29','2028-02-29'],[7,'25:01','22:20'],[8,'2026-01-21','2026-01-21T11:10']]){
    assert.ok(inputError(fields[i],bad));
    assert.equal(inputError(fields[i],good),'');
  }
  const fail=(value,previous=[])=>assert.ok(validateCustomJournals(value,previous),JSON.stringify(value));
  for(const bad of [null,{},'form',[null],[form,form],[form,{...other,title:'ПРОВЕРКА  ПО ЗОНАМ'}]])fail(bad);
  for(const id of [12,999,-1,1000.5,'1000',Number.MAX_SAFE_INTEGER+1])fail([{...form,id}]);
  assert.ok(validateCustomJournals([form],[],[1000]));
  assert.ok(validateCustomJournals([form],[],[],[form.title]));
  for(const changes of [{title:''},{title:'Зал\nКухня'},{summary:42},{area:'Склад'},{blocks:[]},{fields:[]},{fields:customFields([])},{fields:customFields([null])}]){
    fail([{...form,...changes}]);
  }
  const changed=(i,patch)=>({...form,fields:fields.map((f,n)=>n===i?{...f,...patch}:f)});
  for(const key of ['__proto__','constructor','signature','planned','time','f_2','f_aSign'])fail([changed(2,{key})]);
  for(const patch of [{label:'Дата'},{label:'Время по графику'},{hint:123},{required:'true'},{kind:'prototype'},{kind:'toString'},{options:['x']},{kind:'text',extra:true}])fail([changed(2,patch)]);
  for(const options of [null,['Да'],['Да','да'],['Нет',''],['Да',false],Array(customLimits.options+1).fill('А')])fail([changed(4,{options})]);
  fail([changed(0,{required:false})]);fail([changed(1,{kind:'date'})]);fail([changed(fields.length-1,{label:'Подпись повара'})]);
  fail([],[form]);fail([other],[form]);fail([changed(2,{key:'f_0'})],[form]);
  fail([changed(2,{kind:'memo'})],[form]);fail([changed(4,{options:['Влажно','Другое']})],[form]);
  const expanded=changed(4,{options:['Влажно','Другое','Сухо']});
  const own=expanded.fields.slice(2,-1).reverse();
  assert.equal(validateCustomJournals([{...expanded,title:'Новая форма',fields:customFields([
    ...own,{key:'f_9',kind:'date',label:'Следующая проверка',required:true},
  ],true)}],[form]),'');
  const schedule={...defaultSchedule,rules:[{journal:1000,block:'main',mode:'at',at:'09:00',offset:0,days:[1]}]};
  assert.equal(validateSchedule(schedule,idsFor(a)),'');
  assert.ok(validateSchedule(schedule,idsFor(b)));
  const now=new Date('2026-12-28T06:00:00Z');
  assert.equal(plan({...a,schedule},[],now).slots.length,1);
  assert.equal(plan({...a,schedule,enabled:[]},[],now).slots.length,0);
  assert.equal(JSON.stringify(journals),builtin);
}
