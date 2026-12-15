const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {mkdtemp,rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const url=process.env.LOS_TEST_URL||'http://127.0.0.1:8765/';
const executablePath=process.env.CHROMIUM||'/usr/bin/chromium';
const modes=[[800,480],[1024,600],[360,780],[780,360],[1440,900]];
const station=(id,name,place='Testdorf')=>({type:'stop',id,name,parent:{type:'locality',name:place}});
const home=station('H','Testheim'),goal=station('D','Testziel');
async function fixtures(page){
 const queries=[];
 const started=Date.now();
 let cancelled=false;
 await page.route('https://**/*',async route=>{
  const u=new URL(route.request().url()),p=u.searchParams;
  let json={};
  if(u.pathname.includes('STOPFINDER')){
   const q=p.get('name_sf');
   json.locations=q==='Teststart'?[station('S1',q,'Testwest'),station('S2',q,'Testost'),{id:'X',type:'street',name:q}]:[q===home.name?home:goal];
  }else if(u.pathname.includes('COORD_REQUEST'))json.locations=[{...station('G','Teststandort'),properties:{distance:100}}];
  else if(u.pathname.includes('TRIP_REQUEST')){
   queries.push(p);
   const iso=m=>new Date(started+m*60000).toISOString();
   json.journeys=[{isCancelled:cancelled,legs:[{origin:{name:'Teststart',departureTimePlanned:iso(40)},destination:{name:'Testziel',arrivalTimePlanned:iso(50)},transportation:{number:'T1'}}]}];
  }else json.features=[];
  await route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
 });
 return {queries,cancel:()=>{cancelled=true;}};
}
async function enter(page){
 await page.goto(url);
 await page.tap('#standby');
 await page.tap('[data-home=route-search]');
 await page.tap('#searchparams');
}
for(const [width,height] of modes)test('Routenstart über die Uhr '+width+' × '+height,async t=>{
 const browser=await chromium.launch({executablePath});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width,height},hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
 page.setDefaultTimeout(6000);
 const {queries,cancel}=await fixtures(page);
 await page.addInitScript(()=>{
  navigator.geolocation.getCurrentPosition=()=>{window.unexpectedGPS=true;};
  localStorage.setItem('los.preferences.v030',JSON.stringify({start:'Testheim',walk:17,scooter:9,buffer:4}));});
 await enter(page);
 assert.equal(await page.innerText('#originstatus'),'Testheim');
 await page.tap('#originstop');
 await page.fill('#stopquery','Teststart');
 await page.press('#stopquery','Enter');
 const hit=page.getByRole('button',{name:'Teststart · Testost'});
 await hit.waitFor();
 assert.equal(await page.locator('#stopchoices button').count(),2);
 if(process.env.LOS_SCREENSHOTS&&[800,1024].includes(width)){
  await page.locator('.originbox').evaluate(el=>el.scrollIntoView({block:'center'}));
  await page.screenshot({path:join(process.env.LOS_SCREENSHOTS,'routenstart-'+width+'.png')});
 }
 await page.press('#findstop','Tab');
 await page.keyboard.press('Tab');
 assert.equal(await hit.evaluate(el=>el===document.activeElement),true);
 await page.keyboard.press('Enter');
 assert.equal(await page.isVisible('#modes'),false);
 assert.match(await page.innerText('#originstatus'),/Testost · 4 min Puffer/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.tap('#paramdone');
 await page.fill('#destination','Testziel');
 await page.locator('.search-hit').first().tap();
 await page.waitForSelector('.trip .focusselect');
 assert.equal(await page.evaluate(()=>Boolean(window.unexpectedGPS)),false);
 assert.equal(queries.at(-1).get('name_origin'),'S2');
 assert.equal(queries.at(-1).get('name_destination'),'D');
 await page.locator('.trip .focusselect').first().tap();
 cancel();
 await page.tap('#focusrefresh');
 await page.tap('#altsearch');
 await page.tap('#altorigin');
 assert.equal(queries.at(-1).get('name_origin'),'S2');
 assert.match(await page.inputValue('#destination'),/Testziel/);
 await page.tap('#originhome');
 await page.tap('#paramdone');
 await page.tap('#repeatsearch');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Stand'));
 assert.equal(queries.at(-1).get('name_origin'),'H');
 assert.equal(queries.at(-1).get('name_destination'),'D');
});
test('Zuhause nach Chromium-Neustart, GPS und Zeitwahl im Fahrtabruf',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'los-start-'));
 const launch=()=>chromium.launchPersistentContext(dir,{executablePath,hasTouch:true,serviceWorkers:'block',permissions:['geolocation'],geolocation:{latitude:1,longitude:2,accuracy:4}});
 let context=await launch();
 t.after(async()=>{await context.close();await rm(dir,{recursive:true,force:true});});
 let page=context.pages()[0];
 await fixtures(page);await enter(page);
 await page.tap('#edithome');
 for(const [id,value] of Object.entries({start:'Testheim',walk:'17',scooter:'9',buffer:'4'}))await page.fill('#'+id,value);
 await page.tap('#backpage');
 assert.equal(await page.innerText('#originstatus'),'Testheim');
 await page.tap('#originstop');await page.fill('#stopquery','Teststart');await page.tap('#findstop');
 await page.getByRole('button',{name:'Teststart · Testost'}).tap();
 await page.selectOption('#timemode','dep');
 const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
 await page.fill('#tripdate',tomorrow);await page.fill('#triptime','12:00');
 await page.tap('#paramdone');await page.fill('#destination','Testziel');
 const trip=()=>page.waitForRequest(r=>r.url().includes('TRIP_REQUEST'));
 let pending=trip();await page.locator('.search-hit').first().tap();
 let p=new URL((await pending).url()).searchParams;
 assert.equal(p.get('name_origin'),'S2');assert.equal(p.get('itdTime'),'1204');assert.equal(p.get('itdTripDateTimeDepArr'),'dep');
 await page.tap('#backpage');await page.tap('#searchparams');await page.selectOption('#timemode','arr');
 await page.tap('#paramdone');pending=trip();await page.tap('#repeatsearch');p=new URL((await pending).url()).searchParams;
 assert.equal(p.get('itdTime'),'1200');assert.equal(p.get('itdTripDateTimeDepArr'),'arr');
 await context.close();context=await launch();page=context.pages()[0];await fixtures(page);await enter(page);
 assert.equal(await page.innerText('#originstatus'),'Testheim');
 for(const [id,val] of [['walk','17'],['scooter','9'],['buffer','4']])assert.equal(await page.inputValue('#'+id),val);
 await page.tap('#origingps');await page.waitForFunction(()=>document.querySelector('#origingps').getAttribute('aria-pressed')==='true');
 await page.tap('#paramdone');await page.fill('#destination','Testziel');
 pending=trip();await page.locator('.search-hit').first().tap();p=new URL((await pending).url()).searchParams;
 assert.equal(p.get('name_origin'),'G');assert.equal(p.get('name_destination'),'D');
});
