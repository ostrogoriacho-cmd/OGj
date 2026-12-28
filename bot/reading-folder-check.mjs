import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {Centre} from './centre.mjs';
import {readingFileLimit} from './reading-folder-info.ts';

// All paths, including the link targets, are inside the caller's temporary tree.
export async function testReadingFolder(dir){
  const root=fs.mkdtempSync(path.join(dir,'folder-'));
  const dataDir=path.join(root,'data'),file=path.join(dataDir,'test.sqlite');
  fs.mkdirSync(dataDir);
  let now=new Date('2026-01-12T06:00:00Z');
  const options={dataDir,now:()=>new Date(now)};
  let centre=new Centre(file,options);
  const sample=(point='ryb',n=0)=>({point,source:'FR-01',measuredAt:new Date(Date.parse('2026-01-12T06:00:00Z')+n*1000).toISOString(),value:8.3,unit:'C'});
  const place=(point,name,data)=>fs.writeFileSync(path.join(dataDir,'sensors','inbox',point,name),
    typeof data==='string'?data:JSON.stringify(data));
  const sensor={id:'a',source:'FR-01',name:'Холодильник',field:'fridge1',paused:false,minutes:15};
  const restricted=[];
  function linkTest(name,create,fallback){
    try{create();}catch(e){
      if(!['EPERM','EACCES','ENOTSUP','ENOSYS'].includes(e.code))throw e;
      restricted.push(name);
      fallback(); // Also exercise a non-file or a blocked directory in restricted environments.
    }
  }
  try{
    const admin=centre.auth('admin','test-password',true);
    const manager=centre.users(admin,{profile:{username:'test-user',fullName:'Тест',role:'user',password:'test-password',
      assignedSites:['ryb'],assignedJournals:[1],canEdit:true,responsiblePersons:[]}}).users.at(-1);
    const write=(cmd,me=admin)=>centre.write(me,{site:'ryb',version:centre.load().version,...cmd});
    const view=(id='ryb',me=admin)=>centre.view(me).lib.sites.find(p=>p.id===id);
    const summary=(id='ryb')=>view(id).folder;
    const readings=(id='ryb')=>view(id).sync.reading;
    const collect=()=>centre.folder.collect();
    const enable=(enabled=true,site='ryb',me=admin)=>write({type:'readingFolder',site,enabled},me);
    const checkPath=path.join(dataDir,'sensors','inbox','ryb');
    assert.equal(summary().enabled,false);
    assert.equal(view('ryb',manager).folder,undefined);
    assert.throws(()=>enable(true,'ryb',manager));
    assert.throws(()=>enable('yes'));
    assert.ok(centre.folder.configure({id:'../elsewhere'},true));
    write({type:'sensor',sensor});write({type:'sensor',site:'sve',sensor});
    await collect();assert.equal(fs.existsSync(checkPath),false);
    enable();
    assert.equal(summary().enabled,true);assert.equal(view('ryb',manager).folderEnabled,undefined);
    assert.ok(fs.statSync(checkPath).isDirectory());
    assert.equal(fs.existsSync(path.join(dataDir,'sensors','inbox','sve')),false);
    place('ryb','reading.json',sample());
    place('ryb','unfinished.tmp',sample('ryb',1));
    await Promise.all([collect(),collect()]);
    assert.equal(readings(),1);assert.equal(summary().accepted,1);assert.equal(summary().error,'');
    assert.equal(view().sensors[0].latest.value,8.3);
    assert.equal(centre.load().lib.entries.length,0);
    assert.equal(readings('sve'),0);
    assert.ok(fs.existsSync(path.join(checkPath,'reading.json')));
    const original=view().sensors[0].latest.id;
    centre.stop();centre=new Centre(file,options);
    now=new Date('2026-01-12T06:05:00Z');
    await collect();
    assert.equal(view().sensors[0].latest.id,original);assert.equal(readings(),1);
    assert.equal(summary().accepted,1);
    place('ryb','copy.json',sample());
    place('ryb','conflict.json',{...sample(),value:3});
    place('ryb','other-point.json',sample('sve',2));
    place('ryb','unknown.json',{...sample('ryb',3),source:'unknown'});
    place('ryb','unit.json',{...sample('ryb',4),unit:'F'});
    place('ryb','future.json',sample('ryb',999));
    place('ryb','before.json',sample('ryb',-1));
    place('ryb','broken.json','{');
    place('ryb','large.json',JSON.stringify(sample('ryb',6)).padEnd(readingFileLimit+1,' '));
    const outside=path.join(root,'outside.json');
    fs.writeFileSync(outside,JSON.stringify(sample('ryb',7)));
    const hardlink=path.join(checkPath,'hardlink.json');
    linkTest('hard link',()=>fs.linkSync(outside,hardlink),()=>fs.mkdirSync(hardlink));
    await collect();
    assert.equal(summary().rejected,9);assert.equal(summary().duplicates,1);
    assert.ok(summary().error);assert.equal(readings(),1);assert.equal(readings('sve'),0);
    place('ryb','broken.json',sample('ryb',8));
    await collect();assert.equal(summary().rejected,8);assert.equal(readings(),2);
    enable(false);
    place('ryb','waiting.json',sample('ryb',9));
    await collect();assert.equal(readings(),2);assert.equal(summary().enabled,false);
    enable();await collect();assert.equal(readings(),3);

    // A crash between ingest and the file receipt cannot duplicate the sample or outbox event.
    centre.db.exec("CREATE TRIGGER fail_test BEFORE INSERT ON sensor_files BEGIN SELECT RAISE(FAIL,'offline test'); END");
    place('ryb','retry.json',sample('ryb',10));
    await collect();assert.equal(readings(),4);
    centre.db.exec('DROP TRIGGER fail_test');
    await collect();assert.equal(readings(),4);
    enable(true,'sve');
    for(let i=0;i<34;i++)place('sve','batch-'+i+'.json',sample('sve',i));
    await collect();
    assert.equal(readings('sve'),32);assert.ok(summary('sve').more);
    await collect();
    assert.equal(readings('sve'),34);assert.equal(summary('sve').error,'');assert.ok(summary().error);
    assert.equal(summary('sve').more,false);assert.equal(summary('sve').accepted,34);

    centre.readSensors=async()=>[sample('sve',33),sample('sve',34)];
    await Promise.all([centre.collect(),collect()]);
    assert.equal(readings('sve'),35);
    assert.equal(readings(),4);
    write({type:'sensor',sensor:{...sensor,paused:true}});
    place('ryb','paused.json',sample('ryb',11));
    await collect();assert.equal(readings(),4);assert.ok(summary().error);
    write({type:'sensor',sensor});
    write({type:'site',data:{id:'ryb',name:'Тест',enabled:[2]}});
    assert.ok(summary().enabled);
    place('ryb','disabled.json',sample('ryb',300));
    await collect();assert.equal(readings(),4);
    assert.equal(centre.load().lib.entries.length,0);

    const linkRoot=path.join(root,'other-data'),outsideDir=path.join(root,'outside');
    fs.mkdirSync(linkRoot);fs.mkdirSync(outsideDir);
    const junction=path.join(linkRoot,'sensors');
    linkTest('junction',()=>fs.symlinkSync(outsideDir,junction,'junction'),()=>fs.writeFileSync(junction,'not a directory'));
    const linked=new Centre(':memory:',{...options,dataDir:linkRoot});
    try{
      const owner=linked.auth('admin','test-password',true);
      assert.throws(()=>linked.write(owner,{type:'readingFolder',site:'ryb',enabled:true,version:linked.load().version}));
      assert.deepEqual(fs.readdirSync(outsideDir),[]);
    }finally{linked.stop();}
    if(restricted.length)console.log('SKIP: OS did not allow test links ('+restricted.join(', ')+'). Tested non-regular paths instead.');
    console.log('OK: opt-in site folders, linked devices, limits, retries, restart, malformed files, path checks and parallel adapter');
  }finally{if(!centre.local.closed)centre.stop();}
}
