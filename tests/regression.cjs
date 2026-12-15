// Start in the repository root: python3 -m http.server 8765 --bind 127.0.0.1
// Then run: node --test tests/regression.cjs (Node 20+, Playwright, Chromium)
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.LOS_TEST_URL || 'http://127.0.0.1:8765/';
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
  await page.tap('#altsearch');
  await page.waitForFunction(()=>document.querySelector('#altstatus').textContent.includes('keine passende'));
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
  for(const file of files)writeFileSync(join(dir,file),execFileSync('git',['show','254bbd6b83e24df16df0fd8221dbcff38323b010:'+file]));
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
  await page.tap('#home-settings summary');
  await page.fill('#buffer','7');
  await page.locator('#buffer').press('Tab');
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
  assert.equal(await offline.inputValue('#buffer'),'7');
  assert.equal(await offline.getAttribute('body','data-theme'),'warm');
  assert.equal(await offline.evaluate(()=>APP_VERSION),'0.49.2');
});

test('Querformat blättert erreichbare Abfahrten beider Haltestellen chronologisch', async t=>{
  const page=await open(t);
  await page.evaluate(()=>localStorage.setItem('los.nearby',JSON.stringify([
    {id:'B',name:'Musterpark',walk:5,scooter:2}
  ])));
  await page.reload();
  let count=12,broken=false;
  const start=Date.now();
  await page.route('https://**/*',route=>{
    if(broken)return route.abort();
    const second=new URL(route.request().url()).searchParams.get('name_dm')==='B';
    const stopEvents=Array.from({length:count},(_,i)=>({
      departureTimePlanned:new Date(start+(30+i*3+Number(second))*60000).toISOString(),
      cancelled:second&&i===0,
      location:{properties:{platformName:'Gleis 12'}},
      transportation:{number:second?'U2':'U1',destination:{name:'Messezentrum am Botanischen Garten mit Anschluss an die Technische Hochschule'}}
    }));
    return respond(route,{locations:[stop('A','Nürnberg Langwasser Süd')],stopEvents});
  });
  await page.click('#standby');
  await page.click('[data-home=board]');
  await page.waitForSelector('.board-row');
  const fits=()=>page.evaluate(()=>[document.documentElement,displaypanel,results].every(e=>
    e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1));
  for(const [width,height] of screens){
    await page.setViewportSize({width,height});
    await page.waitForTimeout(100);
    if(width<height){
      assert.equal(await page.locator('.departure:visible').count(),10);
      assert.equal(await page.locator('#boardpager:visible').count(),0);
      continue;
    }
    for(const theme of ['mono','glass','timetable','oled','warm']){
      await page.evaluate(theme=>{document.body.dataset.theme=theme;layoutBoard()},theme);
      assert.ok(await fits(),theme+' '+width);
      assert.match(await page.locator('.board-cancel:visible').innerText(),/Ausfall/);
    }
    const times=[];
    await page.focus('#boardnext');
    for(;;){
      times.push(...await page.locator('.board-row:visible').evaluateAll(rows=>
        rows.sort((a,b)=>a.offsetTop-b.offsetTop).map(r=>Number(r.dataset.time))));
      assert.ok(await fits());
      if(await page.locator('#boardnext').isDisabled())break;
      await page.keyboard.press('Enter');
    }
    assert.equal(times.length,24);
    assert.deepEqual(times,[...times].sort((a,b)=>a-b));
    assert.equal(await page.evaluate(()=>document.activeElement.id),'boardprev');
    while(await page.locator('#boardprev').isEnabled())await page.keyboard.press('Enter');
  }
  await page.setViewportSize({width:780,height:360});
  broken=true;
  await page.click('#refresh-visible');
  await page.waitForSelector('.data-warning');
  assert.match(await page.innerText('#status'),/unvollständig/);
  assert.ok(await fits());
  broken=false;count=1;
  await page.click('#refresh-visible');
  await page.waitForSelector('#boardpager',{state:'hidden'});
  assert.equal(await page.locator('.board-row:visible').count(),2);
  assert.equal(await page.locator('.data-warning').count(),0);
  count=0;
  await page.click('#refresh-visible');
  await page.waitForSelector('.board-note');
  assert.ok(await fits());
  await page.click('#backpage');
  await page.waitForSelector('#homepanel.active');
});

for(const [width,height,longDestination] of [[800,480,false],[780,360,false],[1024,600,true],[800,480,true],[780,360,true]]){
  test('Monitor hält neue Warnungen und ganze Zeilen im Sichtbereich bei '+width+' × '+height+(longDestination?' mit langem Ziel':''),async t=>{
    const page=await open(t);
    await page.setViewportSize({width,height});
    await page.evaluate(()=>localStorage.setItem('los.nearby',JSON.stringify([
      {id:'B',name:'Musterpark',walk:5,scooter:2}
    ])));
    await page.reload();
    const start=Date.now();
    let failure='',holdRequest,requests=0;
    const lateRequest=new Promise(resolve=>{holdRequest=resolve;});
    await page.route('https://**/*',route=>{
      const url=new URL(route.request().url());
      if(!url.pathname.endsWith('XML_DM_REQUEST'))return respond(route,{locations:[stop('A','Nürnberg Langwasser Süd')]});
      requests++;
      const second=url.searchParams.get('name_dm')==='B';
      if(failure==='both')return route.abort();
      if(failure==='late'&&second){holdRequest(route);return;}
      const stopEvents=Array.from({length:20},(_,i)=>({
        departureTimePlanned:new Date(start+(40+2*i+Number(second))*60000).toISOString(),
        transportation:{number:'U1',destination:{name:longDestination?'Westend am Botanischen Garten mit Anschluss zur Technischen Hochschule':'Westend'}}
      }));
      return respond(route,{stopEvents});
    });
    await page.click('#standby');
    await page.click('[data-home=board]');
    await page.waitForFunction(()=>document.querySelectorAll('#results section[data-received]').length===2);
    async function check(warnings){
      await page.waitForFunction(n=>document.querySelectorAll('#results .data-warning').length===n,warnings);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      return page.evaluate(()=>{
        const list=results.getBoundingClientRect();
        const visible=[...results.querySelectorAll('.data-warning,.board-row')].filter(e=>e.offsetHeight);
        const rows=visible.filter(e=>e.matches('.board-row'));
        const next=results.querySelector('.board-row[hidden]');
        const bottom=Math.max(...visible.map(e=>e.getBoundingClientRect().bottom));
        return {
          rows:rows.length,
          whole:visible.every(e=>{
            const r=e.getBoundingClientRect();
            return r.top>=Math.max(0,list.top)-1&&r.bottom<=Math.min(innerHeight,list.bottom)+1&&
              r.left>=0&&r.right<=innerWidth+1;
          }),
          fits:[document.documentElement,displaypanel,results].every(e=>
            e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1&&e.scrollTop===0&&e.scrollLeft===0),
          full:!!next&&list.bottom-bottom<rows[0].offsetHeight
        };
      }).then(state=>{
        assert.ok(state.rows>0&&state.fits&&state.whole&&state.full,JSON.stringify(state));
        return state.rows;
      });
    }
    const fresh=await check(0);
    failure='both';
    await page.click('#refresh-visible');
    const both=await check(2);
    failure='';
    await page.click('#refresh-visible');
    assert.equal(await check(0),fresh);

    const previous=await page.locator('#results section').first().getAttribute('data-received');
    failure='late';
    await page.click('#refresh-visible');
    await page.waitForFunction(last=>document.querySelector('#results section').dataset.received!==last,previous);
    assert.equal(await check(0),fresh);
    await (await lateRequest).abort();
    const late=await check(1);

    failure='';
    await page.click('#refresh-visible');
    assert.equal(await check(0),fresh);
    const beforeAge=requests;
    await page.evaluate(()=>{
      for(const section of results.querySelectorAll('section'))section.dataset.received=Date.now()-121000;
    });
    const aged=await check(2);
    assert.equal(requests,beforeAge);
    assert.ok(both<=fresh&&late<=fresh&&aged===both);
    if(!longDestination) assert.ok(both<fresh);
    t.diagnostic('Sichtbare Abfahrten: frisch '+fresh+', beide Fehler '+both+', später Einzelfehler '+late+', Datenalter '+aged);
  });
}

test('Empfehlung wechselt am Loszeitpunkt über Haltestellen und Seiten hinweg', async t=>{
  const page=await open(t);
  const start=new Date('2026-05-05T08:00:00Z');
  await page.clock.setFixedTime(start);
  await page.evaluate(()=>localStorage.setItem('los.nearby',JSON.stringify([
    {id:'B',name:'Musterpark',walk:5,scooter:2}
  ])));
  await page.reload();
  let failure=false;
  await page.route('https://**/*',route=>{
    const u=new URL(route.request().url());
    if(!u.pathname.endsWith('XML_DM_REQUEST'))return respond(route,{locations:[stop('A','Nürnberg Langwasser Süd')]});
    const second=u.searchParams.get('name_dm')==='B';
    if(second&&failure)return route.abort();
    const event=(minutes,name,forecast=true,cancelled=false)=>{
      const time=new Date(+start+minutes*60000).toISOString();
      return {departureTimePlanned:time,departureTimeEstimated:forecast?time:undefined,cancelled,
        transportation:{number:second?'U2':'U1',destination:{name}}};
    };
    return respond(route,{stopEvents:second?[
      event(8,'Nur Fahrplan',false),event(10,'Entfällt',true,true),event(22,'Musterhafen')
    ]:[event(16,'Puffer unterschritten'),event(19,'Musterwald'),
      ...Array.from({length:12},(_,i)=>event(20+i,'Planfahrt '+i,false))]});
  });
  await page.setViewportSize({width:800,height:480});
  await page.tap('#standby');
  await page.tap('[data-home=board]');
  const pick=page.locator('.next-reachable');
  await page.waitForSelector('.next-reachable');
  assert.match(await pick.innerText(),/Musterwald/);
  assert.match(await pick.innerText(),/In 2 Min. los/);
  assert.equal(await page.getByText('Puffer unterschritten').count(),0);
  for(const width of [800,1024]){
    await page.setViewportSize({width,height:width===800?480:600});
    await page.evaluate(()=>layoutBoard());
    if(process.env.MONITOR_SCREENSHOTS)await page.evaluate(()=>setLosDesign('warm'));
    if(process.env.MONITOR_SCREENSHOTS)await page.screenshot({path:'docs/monitor-loszeit-'+width+'.png'});
  }
  await page.tap('#boardnext');
  const range=await page.innerText('#boardrange');
  await page.clock.setFixedTime(new Date(+start+60000));
  await page.tap('#refresh-visible');
  await page.waitForFunction(()=>[...document.querySelectorAll('#results section')].every(s=>Number(s.dataset.received)===Date.now()));
  await page.clock.setFixedTime(new Date(+start+120000));
  await page.waitForFunction(()=>document.querySelector('.next-reachable .go')?.textContent==='Jetzt los');
  assert.match(await pick.textContent(),/Musterwald/);
  await page.clock.setFixedTime(new Date(+start+120001));
  await page.waitForFunction(()=>document.querySelector('.next-reachable')?.textContent.includes('Musterhafen'));
  assert.equal(await page.innerText('#boardrange'),range);
  failure=true;
  await page.tap('#refresh-visible');
  await page.waitForSelector('.data-warning');
  assert.equal(await pick.count(),0);
});

test('Empfehlung ab Fahrt sechs bleibt kompakt und lange Ziele passen bei Statuswechseln', async t=>{
  const page=await open(t);
  await page.setViewportSize({width:360,height:780});
  const now=new Date('2026-05-05T08:00:00Z');
  await page.clock.setFixedTime(now);
  const longName='Musterzentrum am Botanischen Garten mit Anschluss zur Technischen Hochschule';
  await page.route('https://**/*',route=>respond(route,{
    locations:[stop('A','Nürnberg Langwasser Süd')],
    stopEvents:Array.from({length:14},(_,i)=>{
      const time=new Date(+now+17*60000+i*1000).toISOString();
      return {departureTimePlanned:time,departureTimeEstimated:i>=5?time:undefined,
        transportation:{number:'U1',destination:{name:longName+' '+(i+1)}}};
    })
  }));
  await page.tap('#standby');
  await page.tap('[data-home=board]');
  const pick=page.locator('.next-reachable:visible');
  await pick.waitFor();
  assert.equal(await pick.locator('b').textContent(),longName+' 6');
  assert.equal(await pick.locator('.board-count small').textContent(),'Empfehlung');
  assert.equal(await page.locator('.departure:visible').count(),5);
  await page.setViewportSize({width:800,height:480});
  await page.tap('#boardnext');
  const range=await page.innerText('#boardrange');
  const pageIndex=await page.evaluate(()=>boardPage);
  async function wholeRows(){
    assert.equal(await page.evaluate(()=>boardPage),pageIndex);
    assert.ok(await page.locator('.board-row:visible').evaluateAll(rows=>{
      const box=document.querySelector('#results').getBoundingClientRect();
      return rows.length>0&&rows.every(row=>{
        const rect=row.getBoundingClientRect();
        return rect.top>=box.top-1&&rect.bottom<=box.bottom+1;
      });
    }));
  }
  await wholeRows();
  await page.clock.setFixedTime(new Date(+now+5500));
  await page.waitForFunction(()=>document.querySelector('.next-reachable b')?.textContent.endsWith(' 7'));
  await wholeRows();
  assert.equal(await page.innerText('#boardrange'),range);
  await page.clock.setFixedTime(new Date(+now+120001));
  await page.waitForSelector('.data-warning');
  await page.waitForFunction(()=>document.querySelector('.board-count .go')?.textContent==='Stand veraltet');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await wholeRows();
  assert.equal(await page.locator('.board-count small:visible').count(),0);
});

test('Alternative ab gewähltem Start erst nach bewusster Wahl öffnen', async t => {
  const page=await open(t);
  const start=Date.now();
  const iso=m=>new Date(start+m*60000).toISOString();
  const leg=(number,a,b,dep,arr)=>({origin:{name:a,departureTimePlanned:iso(dep)},
    destination:{name:b,arrivalTimePlanned:iso(arr)},transportation:{number}});
  const original={legs:[leg('U1','Start','Mitte',30,40),leg('U2','Mitte','Ziel',45,55)]};
  const candidate={legs:[leg('U3','Start','Ziel',35,57)]};
  const invalid=[original,{...candidate,isCancelled:true,legs:[leg('Bus','Start','Ziel',20,39)]},
    {legs:[leg('U4','Start','Ziel',-2,20)]},
    {legs:[leg('U5','Start','Mitte',20,32),leg('U6','Mitte','Ziel',31,43)]}];
  let journeys=[original],state='ok',release,query;
  await page.route('https://**/*',async route=>{
    if(route.request().url().includes('STOPFINDER'))return respond(route,{locations:[
      stop('A','Nürnberg Langwasser Süd'),stop('B','Nürnberg Hauptbahnhof')]});
    query=new URL(route.request().url()).searchParams;
    if(state==='error')return route.abort();
    if(state==='slow')await new Promise(r=>release=r);
    if(state==='old')return route.fulfill({json:{journeys},headers:{Age:'130','access-control-expose-headers':'Age','access-control-allow-origin':'*'}});
    return respond(route,{journeys});
  });
  await page.tap('#standby');
  await page.tap('[data-home=route-search]');
  await page.locator('[data-target]').first().tap();
  await page.locator('.trip .focusselect').first().tap();
  assert.match(await page.innerText('#focusstatus'),/^VGN · Stand \d{2}:\d{2}$/);
  journeys=[{...original,isCancelled:true}];
  await page.tap('#focusrefresh');
  await page.waitForFunction(()=>document.querySelector('#focuscount').textContent==='AUSFALL');
  for(const [stateName,expected] of [['error','geladen'],['old','geladen'],['ok','keine passende']]){
    journeys=invalid;state=stateName;
    await page.tap('#altsearch');
    await page.waitForFunction(s=>document.querySelector('#altstatus').textContent.includes(s),expected);
    assert.equal(await page.isVisible('#altchoose'),false);
  }
  journeys=[...invalid,candidate];state='slow';
  await page.tap('#altsearch');
  await page.waitForFunction(()=>document.querySelector('#altstatus').textContent.includes('Suche ab'));
  while(!release)await new Promise(r=>setTimeout(r,10));
  assert.equal(await page.innerText('#focuscount'),'AUSFALL');
  state='ok';release();
  await page.waitForSelector('#altchoose');
  assert.equal(query.get('name_origin'),'A');
  assert.equal(query.get('name_destination'),'B');
  assert.equal(query.get('itdTripDateTimeDepArr'),'dep');
  assert.match(await page.innerText('#altstatus'),/Zuhause über .*Langwasser Süd.*U3/);
  for(const [width,height] of screens){
    await page.setViewportSize({width,height});
    const button=await page.locator('#altsearch').boundingBox();
    assert.ok(button.x>=0&&button.x+button.width<=width&&button.height>=44);
    if(process.env.LOS_SCREENSHOTS&&[800,1024].includes(width))
      await page.screenshot({path:process.env.LOS_SCREENSHOTS+'/alternative-'+width+'.png'});
  }
  await page.clock.setFixedTime(new Date(start+125000));
  await page.tap('#altchoose');
  assert.equal(await page.isVisible('#altchoose'),false);
  await page.tap('#altsearch');
  await page.tap('#altchoose');
  assert.equal(await page.evaluate(()=>focusTrip.trip.rides[0].transportation.number),'U3');
  assert.equal(await page.isVisible('#altsearch'),false);
  await page.clock.setFixedTime(new Date(start+36*60000));
  await page.waitForSelector('#altsearch');
  assert.equal(await page.innerText('#focuscount'),'ABFAHRT VORBEI');
  await page.tap('#altsearch');
  await page.waitForFunction(()=>document.querySelector('#altstatus').textContent.includes('keine passende'));
});

for(const [width,height] of [[800,480],[360,780]]){
  test('Sollzeiten, Prognosen und Bedienung bei '+width+' × '+height,async t=>{
    const page=await open(t);
    await page.setViewportSize({width,height});
    const start=Date.now();
    const iso=m=>new Date(start+m*60000).toISOString();
    const leg=(number,a,b,dep,arr)=>({transportation:{number},
      origin:{name:a,departureTimePlanned:iso(dep)},destination:{name:b,arrivalTimePlanned:iso(arr)}});
    const original={legs:[leg('U1','Start','Ziel',32,51)]};
    const proposal={legs:[leg('U2','Start','Mitte',35,45),leg('U3','Mitte','Ziel',50,60)]};
    let journeys=[original];
    await page.route('https://**/*',route=>route.request().url().includes('STOPFINDER')?
      respond(route,{locations:[stop('A','Nürnberg Langwasser Süd'),stop('B','Nürnberg Hauptbahnhof')]}):
      respond(route,{journeys}));
    await page.tap('#standby');
    await page.tap('[data-home=route-search]');
    await page.locator('[data-target]').first().tap();
    for(const keyboard of [false,true]){
      journeys=[original];
      await page.locator('.trip .focusselect').first().tap();
      journeys=[{...original,isCancelled:true}];
      await page.tap('#focusrefresh');
      await page.waitForSelector('#altsearch');
      journeys=[proposal];
      const search=async()=>{
        await page.tap('#altsearch');
        await page.waitForSelector('#altchoose');
        return page.innerText('#altstatus');
      };
      const [first,second]=proposal.legs;
      const planned=await search();
      assert.match(planned,/Aufbruch .*\(laut Fahrplan\).*Ankunft .*\(laut Fahrplan\).*Umstieg .*laut Fahrplan, ohne Prognosen/);
      assert.match(await page.innerText('.altoriginhint'),/Suche ändern.*aktuellen Standort/);
      if(keyboard){
        first.origin.departureTimeEstimated=iso(36);
        first.destination.arrivalTimeEstimated=iso(46);
        assert.match(await search(),/Aufbruch .*\(Prognose\).*Ankunft .*\(laut Fahrplan\).*nur teilweise mit Prognose/);
        second.origin.departureTimeEstimated=iso(52);
        second.destination.arrivalTimeEstimated=iso(63);
        assert.match(await search(),/Aufbruch .*\(Prognose\).*Ankunft .*\(Prognose\).*6 min \(mit Ankunfts- und Abfahrtsprognose\)/);
        for(let i=0;i<6&&!await page.locator('#altchoose').evaluate(el=>el===document.activeElement);i++)
          await page.keyboard.press('Tab');
        assert.ok(await page.locator('#altchoose').evaluate(el=>el===document.activeElement));
        await page.keyboard.press('Enter');
      }else{
        await page.tap('#altchoose');
      }
      await page.waitForSelector('#altsearch',{state:'hidden'});
      assert.equal(await page.evaluate(()=>focusTrip.trip.rides[0].transportation.number),'U2');
      journeys=[original];
      if(keyboard){
        assert.ok(await page.locator('#focusback').evaluate(el=>el===document.activeElement));
        await page.keyboard.press('Enter');
      }else await page.tap('#focusback');
      await page.waitForSelector('#focuspanel',{state:'hidden'});
      await page.waitForSelector('.trip .focusselect');
    }
  });
}
