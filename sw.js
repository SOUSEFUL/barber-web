// Shows a notification when the server sends one, and opens the bookings when it is pressed.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{let m={};try{m=e.data.json()}catch{}
  e.waitUntil(Promise.all([self.registration.showNotification(m.title||'Ustavu',{body:m.body||'لديك جديد في مواعيدك',icon:'/icon-192.png?v=4',lang:'ar',dir:'rtl'}),
    self.clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>l.forEach(c=>c.postMessage('push')))]))});
self.addEventListener('notificationclick',e=>{e.notification.close();
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{const c=l.find(c=>new URL(c.url).pathname==='/');return c?c.focus().then(()=>c.postMessage('open')):self.clients.openWindow('/')}))});
