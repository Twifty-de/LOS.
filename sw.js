const VERSION='0.49.2',CACHE='los-shell-v0492';
const FILES=['./index.html','./manifest.webmanifest','./version.json','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const entries=await Promise.all(FILES.map(async path=>{const url=new URL(path,self.registration.scope),response=await fetch(new Request(url,{cache:'reload'}));if(!response.ok)throw Error('Missing '+path);return [url,response]}));
 const html=await entries[0][1].clone().text(),version=await entries[2][1].clone().json();
 if(version.version!==VERSION||!html.includes("const APP_VERSION='"+VERSION+"'"))throw Error('Release not yet consistent');
 const cache=await caches.open(CACHE);await Promise.all(entries.map(([url,response])=>cache.put(url,response)));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('los-shell-')&&k!==CACHE).map(k=>caches.delete(k)));await self.clients.claim()})()));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING'||(event.data?.type==='APPLY_VERSION'&&event.data.version===VERSION))event.waitUntil(self.skipWaiting())});
self.addEventListener('fetch',event=>{const req=event.request,url=new URL(req.url);if(req.method!=='GET'||url.origin!==self.location.origin)return;
 if(req.mode==='navigate'){event.respondWith(fetch(req).catch(async()=>{const cache=await caches.open(CACHE);return (await cache.match(new URL('./index.html',self.registration.scope)))||Response.error()}));return}
 if(url.pathname===new URL('./version.json',self.registration.scope).pathname)return;
 if(FILES.some(f=>new URL(f,self.registration.scope).href===url.href))event.respondWith((async()=>{const cache=await caches.open(CACHE);return (await cache.match(req))||fetch(req)})());
});
