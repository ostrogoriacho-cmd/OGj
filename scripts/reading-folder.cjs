// node scripts/reading-folder.cjs [directory with service.cjs and OG-Journals.html]
// Disposable inbox, in-memory database, clean browser profile and loopback HTTP only.
const fs=require('node:fs');
const path=require('node:path');
const {tmpdir}=require('node:os');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const build=path.resolve(process.argv[2]||path.join(__dirname,'../dist'));
const {makeServer,Centre}=require(path.join(build,'service.cjs'));

async function main(){
  const temp=fs.realpathSync(tmpdir());
  const dir=fs.mkdtempSync(path.join(temp,'og-reading-folder-'));
  let browser,server,centre;
  try{
    const dataDir=path.join(dir,'data');
    fs.mkdirSync(dataDir);
    const moment=new Date('2026-12-28T06:00:00Z');
    centre=new Centre(':memory:',{dataDir,now:()=>moment});
    server=makeServer(centre,fs.readFileSync(path.join(build,'OG-Journals.html'),'utf8'));
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+server.address().port+'/';
    browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'}),
      headless:true,args:['--disable-background-networking','--disable-extensions','--no-first-run']});
    const page=await browser.newPage({viewport:{width:1366,height:900},locale:'ru-RU',timezoneId:'Europe/Moscow'});
    const errors=[];
    page.setDefaultTimeout(5000);
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});
    await page.clock.setFixedTime(moment);
    await page.route(/^https?:/,r=>r.request().url().startsWith(url)?r.continue():r.abort());
    const wait=text=>page.getByText(text,{exact:true}).first().waitFor();
    const click=name=>page.getByRole('button',{name,exact:true}).first().click();
    const section=page.locator('.readingInbox');
    await page.goto(url);
    await page.locator('[autocomplete=username]').fill('admin');
    await page.locator('[autocomplete=new-password]').fill('test-password-only');
    await click('Создать администратора');
    await click('Датчики и сеть');await click('Добавить датчик');
    await page.locator('.deviceForm input[autocomplete=off]').fill('FR-A');
    await click('Сохранить привязку');
    await wait('Настройки датчика сохранены');
    assert.ok(!fs.existsSync(path.join(dataDir,'sensors')));
    await click('Включить приём из папки');await wait('Приём из папки включён');
    const folder=path.join(dataDir,'sensors','inbox','ryb');
    assert.ok(fs.statSync(folder).isDirectory());
    const reading={point:'ryb',source:'FR-A',measuredAt:moment.toISOString(),value:8.2,unit:'C'};
    fs.writeFileSync(path.join(folder,'f1.json'),JSON.stringify(reading));
    await centre.folder.collect();
    fs.writeFileSync(path.join(folder,'f2.json'),JSON.stringify(reading));
    fs.writeFileSync(path.join(folder,'bad.json'),JSON.stringify({...reading,point:'sve'}));
    await centre.folder.collect();
    await page.reload();await click('Датчики и сеть');await wait('Свежий замер');
    const body=await section.innerText();
    assert.match(body,/Принято\s+1/);assert.match(body,/Повторы\s+1/);assert.match(body,/Отклонено\s+1/);
    assert.match(body,/bad\.json/);
    assert.equal(centre.load().lib.entries.length,0);
    await section.locator('summary').click();
    assert.equal(JSON.parse(await section.locator('pre').innerText()).source,'FR-A');
    await page.setViewportSize({width:374,height:785});
    assert.ok(await section.evaluate(e=>e.scrollWidth<=e.clientWidth));
    await page.setViewportSize({width:1366,height:900});
    await page.getByLabel('Выбрать точку').selectOption('sve');
    assert.doesNotMatch(await section.innerText(),/bad\.json/);
    assert.match(await section.innerText(),/Приём выключен/);
    await page.getByLabel('Выбрать точку').selectOption('ryb');
    await click('Отключить приём из папки');await wait('Приём из папки отключён');
    assert.equal(centre.load().lib.sites[0].folderEnabled,false);
    await page.locator('.navLink').first().click();await click('Открыть · Температуры оборудования');
    await click('Добавить запись');await click('Взять с датчика · 8,2 °C');
    assert.equal(await page.locator('dialog input[name=fridge1]').inputValue(),'8,2');
    assert.equal(centre.load().lib.entries.length,0);
    for(const [field,value] of Object.entries({fridge2:'3',freezer:'-18',saladette:'5'})){
      await page.locator('dialog input[name="'+field+'"]').fill(value);
    }
    await click('Сохранить запись');await wait('Запись добавлена');
    const entries=centre.load().lib.entries;
    assert.equal(entries.length,1);assert.equal(entries[0].sources.fridge1.value,8.2);
    assert.deepEqual(errors,[]);
    console.log('PASS folder UI, mobile width, per-site errors, enabled/disabled, manual approval and reading provenance');
  }finally{
    await browser?.close();
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    centre?.stop();
    if(path.dirname(dir)===temp&&path.basename(dir).startsWith('og-reading-folder-')){
      fs.rmSync(dir,{recursive:true,force:true});
    }
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
