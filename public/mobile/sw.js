const cacheName='bsb-mobile-0.10.0';
const shell=['/','/mobile.css','/mobile.js','/icon.png','/small.png','/manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(shell))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(
  keys.filter(k=>k.startsWith('bsb-mobile-')&&k!==cacheName).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(e.request.method==='GET'&&url.origin===location.origin&&shell.includes(url.pathname))
    e.respondWith(fetch(e.request).catch(()=>caches.match(url.pathname)));
});
self.addEventListener('push',e=>{
  e.waitUntil(self.registration.showNotification('BotSwitchboard',{
    body:'有新待審項目 · Approval requested',icon:'/small.png',tag:'approval',
  }));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>list.length?list[0].focus():clients.openWindow('/')));
});
