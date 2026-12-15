// Start in the repository root: python3 -m http.server 8765 --bind 127.0.0.1
// Then run: node --test tests/regression.cjs (Node 20+, Playwright, Chromium)
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = 'http://127.0.0.1:8765/';
const screens = [[1024,600],[800,480],[360,780],[780,360],[1440,900]];
let browser;
before(async () => {
  browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'});
});
after(() => browser.close());

async function open(t, serviceWorkers = 'block') {
  const page = await browser.newPage({serviceWorkers, hasTouch:true, reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.goto(url);
  await page.waitForSelector('#standby.active');
  return page;
}

const stop = (id,name) => ({
  id, name, type:'stop', coord:[49.451146,11.077512], parent:{type:'locality',name:'Nürnberg'}
});
const station = stop('A','Lorenzkirche');
const feature = properties => ({geometry:{coordinates:[11.07773,49.45095]},properties});
const respond = (route,json) => route.fulfill({json,headers:{'access-control-allow-origin':'*'}});

test('Suche trennt IDs, ordnet Adresse und Praxis zu und erhält Favoriten', async t => {
  const page = await open(t);
  await page.route('https://**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname==='photon.komoot.io') return respond(route,{features:[
      feature({name:'Lorenzkirche',osm_key:'railway',osm_value:'station',city:'Nürnberg'})
    ]});
    if (u.pathname.endsWith('XML_STOPFINDER_REQUEST')) {
      const decimal = u.searchParams.get('coordOutputFormat')==='WGS84[dd.ddddd]';
      return respond(route,{locations:[station,station,stop('B',station.name)].map(s =>
        decimal ? s : {...s,coord:[494511458,110775120]})});
    }
    return respond(route,{journeys:[]});
  });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.fill('#destination','Lorenzkirche');
  await page.press('#destination','Enter');
  await page.waitForSelector('#suggestions[aria-busy=false] .search-hit');
  assert.deepEqual(await page.evaluate(()=>found.map(n=>n.id)),['A','B']);
  await page.press('#destination','ArrowDown');
  await page.keyboard.press('Enter');
  await page.click('#backpage');
  await page.click('#recentpanel summary');
  await page.click('#savedtargets button[aria-pressed=false]');
  await page.press('#destination','Enter');
  await page.locator('.search-hit').nth(1).click();
  await page.reload();
  assert.deepEqual(await page.evaluate(()=>saved.map(n=>[n.id,n.favorite])),[['B',false],['A',true]]);
  assert.deepEqual(await page.evaluate(()=>[
    classifyPhoton({type:'house',osm_key:'place',osm_value:'house',housenumber:'12'}),
    classifyPhoton({type:'house',osm_key:'amenity',osm_value:'dentist',housenumber:'1a'})
  ]),[['address','Adresse'],['poi','Zahnarztpraxis']]);
});

test('Monitor beendet Ladeanzeige, kennzeichnet alte Daten und erholt sich', async t => {
  const page = await open(t);
  let broken = true;
  const time = new Date(Date.now()+3600000).toISOString();
  await page.route('https://**/*',route=>{
    if (broken) return route.abort();
    return respond(route,{locations:[stop('A','Nürnberg Langwasser Süd')],stopEvents:[
      {departureTimePlanned:time,transportation:{number:'U1',destination:{name:'<b>Test</b>'}}},
      {departureTimePlanned:time,cancelled:true,transportation:{number:'U2'}}
    ]});
  });
  await page.tap('#standby');
  await page.tap('[data-home=board]');
  await page.waitForSelector('.data-warning');
  assert.equal(await page.locator('#results .loading-state').count(),0);
  broken=false;
  await page.evaluate(()=>load());
  assert.equal(await page.locator('.departure').count(),1);
  assert.match(await page.innerText('#results'),/<b>Test<\/b>/);
  await page.evaluate(()=>{
    document.querySelector('#results section').dataset.received=String(Date.now()-121000);
    tick();
  });
  assert.match(await page.innerText('.data-warning'),/Veraltete Daten/);
  await page.evaluate(()=>load());
  assert.equal(await page.locator('.data-warning').count(),0);
});

test('Fahrt behält Abrufzeit, Verspätung und Ausfall trotz Verbindungsfehler', async t => {
  const page = await open(t);
  const iso = minutes => new Date(start + minutes*60000).toISOString();
  const start = Date.now();
  let state='normal';
  const leg = (number,from,to,dep,arr) => ({
    origin:{name:from,departureTimePlanned:iso(dep)},
    destination:{name:to,arrivalTimePlanned:iso(arr)},
    transportation:{number}
  });
  await page.route('https://**/*', route=>{
    if (state==='error') return route.abort();
    if (route.request().url().includes('STOPFINDER')) return respond(route,{locations:[
      stop('A','Nürnberg Langwasser Süd'),stop('B','Nürnberg Hauptbahnhof')
    ]});
    const legs=[leg('U1','A','B',30,40), leg('U2','B','C',42,50)];
    if (state==='late') legs[0].destination.arrivalTimeEstimated=iso(45);
    return respond(route,{journeys:state==='missing'?[]:[{legs,isCancelled:state==='cancel'}]});
  });
  await page.tap('#standby');
  await page.tap('[data-home=route-search]');
  await page.locator('[data-target]').first().tap();
  await page.waitForSelector('.trip');
  const received = await page.evaluate(()=>Number(document.querySelector('#results section').dataset.received));
  state='error';
  await page.evaluate(()=>load());
  await page.click('.trip .focusselect');
  assert.equal(await page.evaluate(()=>focusTrip.last),received);
  assert.match(await page.innerText('#focusstatus'),/fehlgeschlagen/);
  state='late';
  await page.evaluate(()=>load());
  assert.equal(await page.innerText('#focuscount'),'ANSCHLUSS VERPASST');
  for (const [width,height] of screens){
    await page.setViewportSize({width,height});
    for(const theme of ['mono','timetable','oled','glass','warm']){
      await page.evaluate(id=>setLosDesign(id),theme);
      const issues=await page.evaluate(()=>['#focusback','#focusrefresh','#focusfull','#focuswarnings','#focuscount','.focusmetrics'].filter(q=>{
        const el=document.querySelector(q),r=el.getBoundingClientRect(),box=el.closest('.focushero')?.getBoundingClientRect();
        return r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight||el.scrollWidth>el.clientWidth+1||(box&&r.bottom>box.bottom);
      }));
      assert.deepEqual(issues,[],theme+' '+width);
    }
  }
  for (state of ['cancel','missing','error']) {
    await page.evaluate(()=>load());
    assert.equal(await page.innerText('#focuscount'),'AUSFALL');
  }
  await page.press('#focusback','Escape');
  await page.waitForSelector('.data-warning');
  assert.equal(await page.locator('.trip').count(),0);
});

test('Fünf Themes in fünf Viewports, keine horizontale Seitenüberbreite', async t => {
  const page=await open(t);
  await page.tap('#standby');
  await page.tap('#homesetup');
  await page.click('#theme-panel summary');
  for(const theme of ['mono','glass','timetable','oled','warm']){
    await page.click('[data-design="'+theme+'"]');
    assert.equal(await page.getAttribute('body','data-theme'),theme);
    await page.click('#backpage');
    await page.click('[data-home=route-search]');
    for(const [width,height] of screens){
      await page.setViewportSize({width,height});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),theme+' '+width);
      assert.ok(await page.locator('#backpage').evaluate(e=>e.offsetHeight>=44));
    }
    await page.click('#backpage');
    await page.click('#homesetup');
  }
  await page.reload();
  assert.equal(await page.getAttribute('body','data-theme'),'warm');
});

test('Service Worker installiert konsistente Version und lädt offline',async t=>{
  const page=await open(t,'allow');
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.reload();
  await page.tap('#standby');
  await page.waitForSelector('#homepanel.active');
});

test('Teilausfall, Entprellung und Abbruch einer laufenden Suche',async t=>{
  const page=await open(t);
  const calls=[];
  await page.route('https://**/*',async route=>{
    const url=new URL(route.request().url());
    const q=url.searchParams.get('q')||url.searchParams.get('name_sf');
    calls.push(q);
    if(url.hostname==='photon.komoot.io')return route.abort();
    if(q==='Langsam')await new Promise(resolve=>setTimeout(resolve,300));
    return respond(route,{locations:q==='Leer'?[]:[stop('A',q)]});
  });
  await page.tap('#standby');
  await page.tap('[data-home=route-search]');
  await page.fill('#destination','Test');
  await page.fill('#destination','Leer');
  await page.waitForSelector('.search-retry');
  assert.deepEqual(calls,['Leer','Leer']);
  assert.match(await page.innerText('#suggestions'),/Photon gerade nicht erreichbar/);
  const pending=page.waitForRequest(r=>r.url().includes('name_sf=Langsam'));
  await page.fill('#destination','Langsam');
  await page.press('#destination','Enter');
  await pending;
  await page.fill('#destination','Neu');
  await page.press('#destination','Enter');
  await page.waitForSelector('.search-hit');
  await page.waitForTimeout(500);
  assert.equal(await page.innerText('.search-hit strong'),'Neu');
  assert.match(await page.innerText('#suggestions'),/Photon gerade nicht erreichbar/);
});

test('Defekte lokale Einträge blockieren Start und Nachbarhaltestellen nicht',async t=>{
  const page=await open(t);
  await page.evaluate(()=>{
    localStorage.setItem('los.nearby',JSON.stringify([null,{name:'Test',walk:'<img>',scooter:1},
      {name:'Beispiel',id:'B',walk:'4',scooter:1}]));
    localStorage.setItem('los-targets-v1',JSON.stringify([null,{name:'Test',favorite:true}]));
  });
  await page.reload();
  assert.deepEqual(await page.evaluate(()=>[nearby.length,nearby[0].walk,saved.length,saved[0].favorite]),[1,4,1,true]);
  await page.evaluate(()=>{document.querySelector('#buffer').value='-5'});
  await page.tap('#standby');
  await page.tap('[data-home=board]');
  assert.match(await page.innerText('#results'),/gültige Wegzeiten/);
});

for(const first of ['Photon','VGN']){
  test(first+' liefert bedienbare Teiltreffer, Fokus und getrennte IDs bleiben erhalten',async t=>{
    const page=await open(t);
    let resolve;
    const promise=new Promise(done=>{resolve=done});
    t.after(resolve);
    const names=['Lorenzkirche','Lorenzkirche Süd'];
    await page.route('https://**/*',async route=>{
      const photon=route.request().url().includes('photon.komoot');
      if(photon!==(first==='Photon'))await promise;
      return respond(route,photon?{features:names.map(name=>feature({name,osm_key:'railway',osm_value:'station',city:'Nürnberg'}))}
        :{locations:[stop('A',names[0]),stop('B',names[1]),stop('C',names[0])]});
    });
    await page.tap('#standby');
    await page.tap('[data-home=route-search]');
    await page.fill('#destination',names[0]);
    await page.waitForSelector('#suggestions[aria-busy=true] .search-hit');
    await page.press('#destination','ArrowDown');
    await page.keyboard.press('ArrowDown');
    const selected=await page.locator(':focus strong').innerText();
    resolve();
    await page.waitForSelector('#suggestions[aria-busy=false] .search-hit');
    assert.equal(await page.locator(':focus strong').innerText(),selected);
    assert.ok(await page.locator('.search-hit').nth(1).evaluate(el=>el===document.activeElement));
    assert.deepEqual(await page.evaluate(()=>found.map(n=>n.id).sort()),['A','B','C']);
  });
}

test('Später VGN-Ausfall lässt die gewählte Photon-Adresse bedienbar',async t=>{
  const page=await open(t);
  let fail;
  const delayed=new Promise(resolve=>{fail=resolve});
  t.after(fail);
  await page.route('https://**/*',async route=>{
    if(route.request().url().includes('STOPFINDER')){await delayed;return route.abort()}
    return respond(route,{features:[feature({type:'house',street:'Königstraße',housenumber:'12',city:'Nürnberg'})]});
  });
  await page.tap('#standby');
  await page.tap('[data-home=route-search]');
  await page.fill('#destination','Königstraße 12');
  await page.waitForSelector('#suggestions[aria-busy=true] .search-hit');
  await page.press('#destination','ArrowDown');
  fail();
  await page.waitForSelector('#suggestions[aria-busy=false] .search-hit');
  assert.match(await page.innerText('#suggestions'),/VGN gerade nicht erreichbar/);
  assert.match(await page.locator(':focus').innerText(),/Königstraße 12\nAdresse/);
});

for(const control of ['.search-filter','.search-more']){
  test('Späte Antwort erhält den Tastaturfokus auf '+control,async t=>{
    const page=await open(t);
    let release;
    const delayed=new Promise(resolve=>{release=resolve});
    t.after(release);
    await page.route('https://**/*',async route=>{
      if(route.request().url().includes('STOPFINDER')){
        await delayed;
        return respond(route,{locations:[stop('Z','Ziel Bahnhof')]});
      }
      return respond(route,{features:Array.from({length:8},(_,i)=>feature({
        name:'Ziel '+i,osm_key:i?'amenity':'railway',osm_value:i?'dentist':'station',city:'Nürnberg'
      }))});
    });
    await page.tap('#standby');
    await page.tap('[data-home=route-search]');
    await page.fill('#destination','Ziel');
    await page.waitForSelector(control);
    const target=control==='.search-filter'?page.getByRole('button',{name:'Haltestellen',exact:true}):page.locator(control);
    for(let i=0;i<20&&!await target.evaluate(el=>el===document.activeElement);i++)await page.keyboard.press('Tab');
    assert.ok(await target.evaluate(el=>el===document.activeElement));
    release();
    await page.waitForSelector('#suggestions[aria-busy=false] .search-hit');
    assert.ok(await target.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Enter');
    if(control==='.search-more')assert.equal(await page.locator('.search-hit').count(),9);
    else assert.equal(await target.getAttribute('aria-pressed'),'true');
  });
}

test('Update von 0.49.1 über den Dialog, Offline-Neustart mit Favorit und Theme',async t=>{
  const {execFileSync,spawn}=require('node:child_process');
  const {mkdtempSync,writeFileSync,copyFileSync,rmSync}=require('node:fs');
  const {join}=require('node:path');
  const dir=mkdtempSync(join(require('node:os').tmpdir(),'los-update-'));
  const files=['index.html','sw.js','version.json','manifest.webmanifest','icon-192.png','icon-512.png'];
  for(const file of files)writeFileSync(join(dir,file),execFileSync('git',['show','8ece041:'+file]));
  const server=spawn('python3',['-u','-m','http.server','0','--bind','127.0.0.1','--directory',dir]);
  t.after(()=>{server.kill();rmSync(dir,{recursive:true,force:true})});
  const line=await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('error',reject)});
  const origin='http://127.0.0.1:'+String(line).match(/port (\d+)/)[1]+'/';
  const context=await browser.newContext({hasTouch:true,reducedMotion:'reduce'});
  t.after(()=>context.close());
  const page=await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(origin);
  assert.equal(await page.evaluate(()=>APP_VERSION),'0.49.1');
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await page.route('https://**/*',route=>respond(route,{locations:[],journeys:[]}));
  await page.tap('#standby');
  await page.tap('[data-home=route-search]');
  await page.locator('[data-target]').first().tap();
  await page.tap('#backpage');
  await page.tap('#recentpanel summary');
  await page.tap('#savedtargets button[aria-pressed=false]');
  await page.tap('#backpage');
  await page.tap('#homesetup');
  await page.tap('#theme-panel summary');
  await page.tap('[data-design=warm]');
  for(const file of files)copyFileSync(file,join(dir,file));
  await page.tap('#updatecheck');
  await page.waitForSelector('#updatebar:not([hidden])');
  assert.match(await page.innerText('#updatemeta'),/0\.49\.2/);
  await page.tap('#updateapply');
  await page.waitForURL(/updated=/);
  assert.equal(await page.evaluate(()=>APP_VERSION),'0.49.2');
  const keys=()=>page.evaluate(()=>caches.keys());
  const deadline=Date.now()+5000;
  while((await keys()).includes('los-shell-v0491')&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
  assert.deepEqual(await keys(),['los-shell-v0492']);
  await context.setOffline(true);
  await page.close();
  const offline=await context.newPage();
  await offline.goto(origin);
  await offline.tap('#standby');
  await offline.tap('[data-home=route-search]');
  await offline.tap('#recentpanel summary');
  assert.match(await offline.innerText('#savedtargets'),/Hauptbahnhof/);
  assert.equal(await offline.locator('#savedtargets button[aria-pressed=true]').count(),1);
  assert.equal(await offline.getAttribute('body','data-theme'),'warm');
  assert.equal(await offline.evaluate(()=>APP_VERSION),'0.49.2');
});
