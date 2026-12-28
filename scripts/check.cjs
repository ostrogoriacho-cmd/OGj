const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'}),headless:true,args:['--disable-background-networking','--disable-extensions','--no-first-run']});
try {
const p=await browser.newPage({viewport:{width:1440,height:940},locale:'ru-RU',timezoneId:'Europe/Moscow'});
p.setDefaultTimeout(4000);
const url=pathToFileURL(path.resolve(process.env.OG_TEST_DIST||path.join(__dirname,'../dist'),'OG-Journals.html')).href;
const errors=[];
p.on('pageerror',err=>{errors.push(err.message);console.log(String(err))});
p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,200))});
p.on('dialog',async d=>{console.log(d.message());await d.dismiss()});
await p.route(/^https?:/,r=>r.abort());

const txt=(n)=>p.getByText(n,{exact:true}).first();
const click=n=>p.getByRole('button',{name:n,exact:true}).first().click();
const fill=(k,s)=>p.locator('dialog [name="'+k+'"]').fill(s);
const modalButton=n=>p.locator('dialog').getByRole('button',{name:n,exact:true}).first().click();
const exportPaper=async name=>{
 const [download]=await Promise.all([p.waitForEvent('download',{timeout:10000}),modalButton('Скачать PDF')]);
 assert.ok(download.suggestedFilename().endsWith('.pdf'));
 const pdf=require('node:fs').readFileSync(await download.path());
 assert.ok(pdf.subarray(0,5).toString()==='%PDF-');
 assert.ok(pdf.includes(Buffer.from('/ToUnicode')));
 assert.ok(!pdf.includes(Buffer.from('/CreationDate')));
 if(process.env.OG_PDF_DIR)await download.saveAs(path.join(process.env.OG_PDF_DIR,name+'.pdf'));
};
await p.goto(url);await p.waitForLoadState('load');

const formNames=await p.locator('.cardText h2').allTextContents();
assert.equal(formNames.length,16);
assert.equal(await p.locator('.newLabel').count(),6);
const log=[];
for(let i=0;i<16;i++){
 const name=formNames[i];
 await click('Открыть · '+name);
 await click('Чистый бланк');
 await exportPaper('blank-'+i);
 await p.pdf({preferCSSPageSize:true,printBackground:true});
 await p.keyboard.press('Escape');
 const blocks=i===3?2:1, keys=[];
 for(let bi=0;bi<blocks;bi++) {
   if(bi)await p.locator('.content .switcher button').nth(1).click();
   await click('Добавить запись');
   const selector=p.locator('dialog [name]');
   const missing=await selector.evaluateAll(controls=>controls.filter(el=>{
     if(el.name==='date')return !el.value;
     if(el.value!=='')return true;
     if(el.tagName==='SELECT')return !el.options[0].text || el.options[0].value!=='';
     if(el.type==='time'||el.type==='datetime-local')return !el.parentElement.querySelector('.calendarExample')?.textContent;
     return !el.placeholder || !el.matches(':placeholder-shown');
   }).map(el=>el.name));
   assert.deepEqual(missing,[],name+' · each blank input needs an example rather than a value');
   const fields=await selector.evaluateAll(inputs=>inputs.map(f=>[f.name,f.tagName,f.type,f.inputMode]));
   keys.push(fields.map(f=>f[0]));
   await modalButton('Сохранить запись');
   assert(await p.locator('dialog [aria-invalid=true]').count()>=1);
   for(const [k,tag,type,mode] of fields){
     if(tag==='SELECT')await p.locator('dialog [name="'+k+'"]').selectOption({index:1});
     else {
       const inputs={device:'Щуп №17',method:'Ледяная точка',value:'0,4',tolerance:'0 ± 1',decision:'Годен',signature:'Сотрудник',pizza:'Маргарита',oven:'+285',center:'77,2',keg:'4',supplier:'Тестовый поставщик',product:'Сыр',kg:'2,5',doughTemp:'24',result:'Проверено',actions:'Выполнено',module:'Вводное занятие'};
       const v=type==='date'?'2026-10-19':type==='time'?(k==='planned'?'08:00':'10:17'):type==='datetime-local'?'2026-10-20T07:15':(inputs[k]||(mode==='decimal'?'4,3':'Тест '+(i+1)));
       await fill(k,v);
     }
   }
   await modalButton('Сохранить запись');
   await p.locator('dialog').waitFor({state:'detached'});
   assert.equal(await p.locator('.dataTable tbody tr').count(),1);
 }
 await click('Печать / PDF');
 await exportPaper('filled-'+i);
 await p.pdf({preferCSSPageSize:true,printBackground:true});
 const sheet=await p.locator('.paperPreview').innerText();
 for(const forbidden of ['08:00','Администратор','История','Запись добавлена','Локальная версия'])assert(!sheet.includes(forbidden));
 if(i===3){assert(sheet.includes('Маргарита'));assert(sheet.includes('2,5'));}
 if(['Здоровье персонала','Проверка термощупов','Обучение персонала по ХАССП'].includes(name)){
   await modalButton('Настроить форму');
   await p.getByLabel('Плановое время на листе').selectOption('planned');
   await modalButton('Сохранить форму');
   await p.locator('.paperPreview').waitFor();
   assert.ok((await p.locator('.paperPreview').innerText()).includes('08:00'));
   await exportPaper('planned-'+i);
 }
 await p.keyboard.press('Escape');await click('К журналам');
 console.log('OK',i,name);log.push({name,keys});
}
assert.equal(log.length,16);
await p.reload();
assert.equal(await p.locator('.cardFoot').filter({hasText:'1 запись'}).count(),15);
assert.equal(await p.locator('.cardFoot').filter({hasText:'2 записи'}).count(),1);
await p.locator('.siteBox select').selectOption('sve');
assert.equal(await p.locator('.cardFoot').filter({hasText:'0 записей'}).count(),16);
await p.locator('.siteBox select').selectOption('ryb');
await click('История действий');assert.equal(await p.locator('.dataTable tbody tr').count(),17);console.log('PASS 16 journals, 17 blocks, two sites, reload and history');
await p.evaluate(()=>{
  const key='ostrogoryacho:demo:catalog:v2',lib=JSON.parse(localStorage.getItem(key));
  const source=lib.entries.find(e=>e.journal===1);
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');ctx.fillStyle='#bc3526';ctx.fillRect(0,0,180,120);
  lib.templates['ryb:1']={title:'Проверка длинного журнала',orientation:'landscape',logo:canvas.toDataURL(),hidden:['main.fridge2'],
    aliases:{'main.freezer':'Морозильник, температура'},signature:'Проверил',order:{},time:'planned',signMode:'blank',brand:false};
  lib.entries=Array.from({length:62},(_,i)=>({...source,id:'long'+i,values:{...source.values,
    fridge1:'2,6',fridge2:'441,51',time:'13:23',planned:'09:45',signature:'Скрытоеимя',
    notes:i===30?'Сверка '.repeat(97)+'Хвост':'Строка '+i}}));
  localStorage.setItem(key,JSON.stringify(lib));
});
await p.reload();await click('Открыть · Температуры оборудования');await click('Печать / PDF');
await exportPaper('long');console.log('PASS direct PDFs for all forms and long records with logo, alias, signature and column controls');
assert.deepEqual(errors,[]);} finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1;});
