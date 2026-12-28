// Isolated local volume and conditional refresh checks. All recipients are synthetic.
const {Centre}=require('../dist/service.cjs');
const assert=require('node:assert/strict');
let current='2026-12-28T17:05:00+03:00';
const now=()=>new Date(current),rule=at=>({at,days:[1,2,3,4,5,6,7],journal:1,block:'main',mode:'at',offset:0});
const sent=[],mock={botId:'fake',account:'fake',send:async(to,text)=>{if(text.includes('пока нет записи'))sent.push([to,text.split('\n')[0]]);}};
const c=new Centre(':memory:',{now,connector:async()=>mock});
const admin=c.auth('auditor','dummy_password',true);
const write=(u,data)=>c.write(u,{version:c.load().version,...data});
const user=(name,point)=>c.users(admin,{profile:{username:name,password:'dummy_password',fullName:name,role:'user',canEdit:true,assignedSites:[point],assignedJournals:[1],responsiblePersons:[]}}).users.at(-1);
async function main(){
 await c.configure(admin,'tg',{});
 for(let i=3;i<=12;i++)write(admin,{type:'site',data:{name:'Точка '+i,id:'location'+i,enabled:[1,2]}});
 const points=c.load().lib.sites;
 const managers=[];
 for(const p of points){
   const u=user('Тест '+p.id,p.id);managers.push(u);
   const {code}=await c.pair(u,'tg');
   await c.receive('tg',mock,{text:code,uid:u.username,id:'id'+u.username});
   write(u,{type:'route',uid:u.id,channel:'tg'});
   write(admin,{type:'settings',site:p.id,schedule:{zone:'Europe/Moscow',open:'09:00',close:'22:00',rules:[rule('17:00')]}});
   write(u,{type:'shift',start:true,site:p.id});
 }
 const state=c.load();
 for(const days of [30,180]){
   for(let i=state.lib.entries.length;i<days*10*12;i++){
     const point=points[i%12].id,measured=new Date(now()-86400000*(Math.floor(i/120)+1));
     state.lib.entries.push({id:'row'+i,point,journal:1,block:'main',task:null,archived:false,values:{date:measured.toISOString().slice(0,10),time:'17:05',fridge1:'3',fridge2:'2',freezer:'-18',saladette:'5',signature:'Имя управляющего',notes:'Контрольный замер'},history:[{time:measured.toISOString(),author:'Имя управляющего',verb:'Запись добавлена'}]});
   }
   c.commit(state);
   const t=performance.now(),a=JSON.stringify(c.view(admin)),t1=performance.now();
   for(const u of managers){const v=c.view(u);assert.equal(v.lib.sites.length,1);assert.equal(v.lib.entries.length,days*10);assert.ok(v.lib.entries.every(x=>x.point===u.assignedSites[0]));}
   const delta=c.view(admin,{user:admin.id,version:state.version});
   assert.equal(delta.unchanged,true);
   const compact=Buffer.byteLength(JSON.stringify(delta));
   assert.ok(compact<25000);
   console.log('unchanged=' + compact+' bytes vs full='+Buffer.byteLength(a));
   const t2=performance.now();await c.tick();const t3=performance.now();
   assert.equal(sent.length,days===30?12:24);
   assert.equal(new Set(sent.slice(-12).map(x=>x[0])).size,12);
   console.log({days,rows:state.lib.entries.length,viewMb:Math.round(Buffer.byteLength(a)/10000)/100,adminMs:Math.round(t1-t),managers12Ms:Math.round(t2-t1),deliver12Ms:Math.round(t3-t2),sent:sent.length});
   current='2026-12-28T17:30:00+03:00';
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>c.stop());
