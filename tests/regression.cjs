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
  await page.waitForSelector('.search-hit');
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
  assert.match(await page.innerText('#suggestions'),/Ein Suchdienst/);
  const pending=page.waitForRequest(r=>r.url().includes('name_sf=Langsam'));
  await page.fill('#destination','Langsam');
  await page.press('#destination','Enter');
  await pending;
  await page.fill('#destination','Neu');
  await page.press('#destination','Enter');
  await page.waitForSelector('.search-hit');
  await page.waitForTimeout(500);
  assert.equal(await page.innerText('.search-hit strong'),'Neu');
  assert.match(await page.innerText('#suggestions'),/Ein Suchdienst/);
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
