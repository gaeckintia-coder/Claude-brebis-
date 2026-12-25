// OviLink – marche sans Internet.
// La page est gardée dans le téléphone. Avec du réseau, on prend toujours la dernière version mise sur GitHub ;
// sans réseau, on ouvre la copie gardée. Les données du troupeau ne passent jamais par ici (elles restent dans le téléphone).
const CACHE='ovilink-v7';
const BASE=['./','./index.html','./rationneur.html','./sync.js','./manifest.webmanifest','./icone-192.png','./icone-512.png','./icone-512-maskable.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(BASE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.indexOf('ovilink-')===0&&n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim()))});
// Jack 25/12 : au changement de version, ne jamais effacer la copie du carnet fromager (même site) : seulement les copies ovilink-…
// Jack 13/12 : démarrage plus lent avec peu de réseau → on attend la nouvelle version au plus 2,5 s ; sinon on ouvre la copie gardée
// (la nouvelle version finit de se télécharger en arrière-plan et sert à l'ouverture suivante)
function reseauDabord(e,url,cle){ const net=fetch(url,{cache:'no-cache'}).then(rep=>{ if(rep&&rep.ok){const c=rep.clone(); caches.open(CACHE).then(k=>k.put(cle,c))} return rep});
  e.waitUntil(net.catch(()=>{}));
  return new Promise(res=>{ let fait=false; const garde=()=>caches.match(cle).then(m=>m||caches.match('./'));
    const t=setTimeout(()=>garde().then(m=>{ if(m&&!fait){fait=true; res(m)} }),1200);   // Jack 25/12 soir : 2,5 s → 1,2 s (ouverture lente avec peu de réseau)
    net.then(r=>{ if(!fait){fait=true; clearTimeout(t); res(r)} }).catch(()=>garde().then(m=>{ if(!fait){fait=true; clearTimeout(t); res(m||Response.error())} })) }) }
// Jack 25/12 soir : le module en ligne s'ouvre depuis la copie gardée (sans attendre le réseau) ; la nouvelle version
// se télécharge en arrière-plan et sert à l'ouverture suivante. Il est lu en tête de page : l'attendre bloquait l'écran (blanc).
function copieDabord(e,url,cle){ const net=fetch(url,{cache:'no-cache'}).then(rep=>{ if(rep&&rep.ok){const c=rep.clone(); caches.open(CACHE).then(k=>k.put(cle,c))} return rep});
  e.waitUntil(net.catch(()=>{}));
  return caches.match(cle).then(m=>m||net) }
self.addEventListener('fetch',e=>{const r=e.request; if(r.method!=='GET') return;
  const u=new URL(r.url);
  // page de l'appli et KEENAN (rationneur.html) : réseau d'abord (mises à jour), copie gardée si le réseau traîne ou manque
  if(u.origin===location.origin&&/\/rationneur\.html$/.test(u.pathname)){ e.respondWith(reseauDabord(e,u.href,'./rationneur.html')); return}
  // Jack 17/12 : données en ligne (sync.js) : réseau d'abord aussi, pour recevoir les corrections
  if(u.origin===location.origin&&/\/sync\.js$/.test(u.pathname)){ e.respondWith(copieDabord(e,u.href,'./sync.js')); return}
  if(r.mode==='navigate'||(u.origin===location.origin&&/\/(index\.html)?$/.test(u.pathname))){ e.respondWith(reseauDabord(e,u.href,'./index.html')); return}
  // icônes, manifeste, polices : la copie gardée d'abord, sinon le réseau (et on garde une copie)
  e.respondWith(caches.match(r).then(m=>m||fetch(r).then(rep=>{ if(rep&&(rep.ok||rep.type==='opaque')){const c=rep.clone(); caches.open(CACHE).then(k=>k.put(r,c))} return rep}).catch(()=>m)))});
