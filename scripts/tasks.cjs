// Exercises a fresh browser profile and a disposable copy of the demo library.
// node scripts/tasks.cjs [path to the standalone HTML]
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const url=pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'../dist/OG-Journals.html'))).href;
const key='ostrogoryacho:demo:catalog:v2';
const rule=(at,journal=1,block='main')=>({journal,block,days:[1,2,3,4,5,6,7],mode:'at',at,offset:0});
const day={zone:'Europe/Moscow',open:'09:00',close:'22:00',rules:[
  rule('09:00'),rule('17:00'),rule('11:00',7),rule('10:30',12,'dough'),rule('14:20',12,'bake')
]};
const night={...day,open:'18:00',close:'02:00',rules:[rule('19:00'),rule('01:00')]};
const site={id:'ryb',name:'Тестовая точка',address:'',lead:'',enabled:[1,7,12],schedule:day};
const title='Температуры оборудования';
async function main(){
  const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'}),
    headless:true,args:['--disable-background-networking','--disable-extensions','--no-first-run']});
  try{
    const page=await browser.newPage({viewport:{width:1366,height:800},locale:'ru-RU',timezoneId:'Europe/Moscow'});
    const issues=[];
    page.on('pageerror',err=>issues.push(err.message));
    page.on('dialog',async dialog=>{issues.push(dialog.message());await dialog.dismiss();});
    page.setDefaultTimeout(5000);
    await page.route(/^https?:/,request=>request.abort());
    await page.clock.setFixedTime(new Date('2026-12-28T17:05:00+03:00'));
    await page.addInitScript(({key,site})=>{
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({sites:[site],entries:[],templates:{}}));
    },{key,site});
    const dialog=page.locator('dialog');
    const task=dialog.locator('select[name=task]');
    const button=name=>page.getByRole('button',{name,exact:true}).first();
    const open=name=>button('Открыть · '+name).click();
    const add=()=>button('Добавить запись').click();
    const fill=(name,value)=>dialog.locator('[name="'+name+'"]').fill(value);
    const save=async()=>{await button('Сохранить запись').click();await dialog.waitFor({state:'detached'});};
    const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
    const update=lib=>page.evaluate(({key,lib})=>{
      localStorage.setItem(key,JSON.stringify(lib));
      window.dispatchEvent(new StorageEvent('storage',{key}));
    },{key,lib});
    const temperatures=async time=>{
      await fill('time',time);
      for(const [field,value] of Object.entries({fridge1:'3',fridge2:'2',freezer:'-18',saladette:'5'}))await fill(field,value);
    };
    const option=match=>task.locator('option').filter({hasText:match});
    await page.goto(url);
    await open(title);await add();
    assert.equal(await task.inputValue(),'');
    assert.equal(await dialog.locator('input[name=planned]').count(),0);
    await temperatures('17:05');await save();
    assert.equal((await read()).entries[0].task,null);
    await add();await temperatures('17:05');
    const evening=await option('17:00').getAttribute('value');
    await task.selectOption(evening);await save();
    let row=(await read()).entries[0];
    assert.equal(row.task,evening);assert.equal(row.values.time,'17:05');assert.equal(row.values.planned,'17:00');
    await add();
    assert.ok(await option('17:00').evaluate(o=>o.disabled));assert.ok(await option('09:00').evaluate(o=>!o.disabled));
    await page.keyboard.press('Escape');
    await button('Изменить запись').click();assert.equal(await task.inputValue(),evening);
    await fill('notes','Повторная сверка');await save();assert.equal((await read()).entries[0].task,evening);
    await button('Изменить запись').click();await fill('date','2026-12-29');
    assert.ok(await button('Сохранить запись').isDisabled());
    await task.selectOption('');await save();
    row=(await read()).entries[0];
    assert.equal(row.task,null);assert.ok(!row.values.planned);assert.equal(row.values.time,'17:05');
    console.log('OK: manual choice, occupied time, edit, date change and explicit opt-out');

    await button('К журналам').click();await open('Здоровье персонала');await add();
    assert.equal(await dialog.locator('input[name=time]').count(),0);
    await task.selectOption({index:1});
    await fill('fio','Иванов');await fill('position','Повар');await fill('survey','Нет');
    await save();row=(await read()).entries[0];
    assert.equal(row.values.planned,'11:00');assert.equal(row.task,'ryb/2026-12-28/7/main/660');
    await button('К журналам').click();await open('Производство пиццы');await add();
    await task.selectOption({index:1});const dough=await task.inputValue();
    await dialog.locator('.switcher button').nth(1).click();
    assert.equal(await task.inputValue(),'');assert.equal(await option('10:30').count(),0);
    await task.selectOption({index:1});assert.match(await task.inputValue(),/\/bake\//);
    await dialog.locator('.switcher button').first().click();
    assert.equal(await task.inputValue(),dough);await page.keyboard.press('Escape');
    console.log('OK: form without event time, separate pizza drafts');

    await update({sites:[{...site,schedule:night}],entries:[],templates:{}});
    await page.clock.setFixedTime(new Date('2026-12-28T01:10:00+03:00'));
    await page.reload();await open(title);await add();await temperatures('01:05');
    assert.equal(await dialog.locator('[name=date]').inputValue(),'2026-12-28');
    assert.match(await option('01:00').innerText(),/27\.12\.2026/);
    assert.match(await option('19:00').innerText(),/28\.12\.2026/);
    await task.selectOption({index:1});await save();
    row=(await read()).entries[0];assert.equal(row.task,'ryb/2026-12-27/1/main/1500');
    assert.equal(row.values.date,'2026-12-28');assert.equal(row.values.time,'01:05');
    const checkShift=async expected=>{
      await page.locator('button.navLink').filter({hasText:'Бот'}).click();
      const report=page.locator('.botBlock').filter({hasText:'Задания смены'});
      assert.ok((await report.innerText()).includes(expected+' из 2 выполнено'));
    };
    await checkShift(1);
    await page.clock.setFixedTime(new Date('2026-12-28T19:15:00+03:00'));
    await page.reload();await checkShift(0);
    await page.reload();await open(title);await add();await task.selectOption({index:2});
    const lib=await read();lib.sites[0].schedule={...night,rules:[rule('01:00')]};await update(lib);
    await dialog.getByRole('alert').waitFor();
    assert.ok(await button('Сохранить запись').isDisabled());await task.selectOption('');
    assert.ok(await button('Сохранить запись').isEnabled());await page.keyboard.press('Escape');
    assert.deepEqual(issues,[]);
    console.log('OK: overnight shift boundaries, reload, schedule changed during input');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
