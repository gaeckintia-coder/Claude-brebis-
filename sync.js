/* OviLink – données en ligne (Firebase, projet gaec-kintia, base à Paris).
   Jack 17/12/2026 : ÉTEINT par défaut. Éteint, rien ne change : l'appli marche comme avant.
   Allumé (Nouveau téléphone → Données en ligne) :
   - chaque enregistrement (tiroirs cb_… et kn_…, comme la sauvegarde fichier) part aussi en ligne ;
   - sans réseau, il attend dans le téléphone et part au retour du réseau ;
   - ce qui arrive de l'autre téléphone est mis de côté, puis appliqué au prochain démarrage
     ou avec le bouton « Actualiser » (l'appli garde ses données en mémoire : on ne les change jamais en cours de route) ;
   - si les deux téléphones ont modifié le même tiroir : on fusionne (les listes s'additionnent, rien n'est effacé
     sauf ce que l'autre a vraiment supprimé) ; si une même valeur a changé des deux côtés, celle de ce téléphone
     est gardée et l'autre est notée dans le journal des conflits.
   Un seul compte autorisé : gaeckintia@gmail.com (règles de sécurité Firestore).
   Ce fichier est à garder : ne jamais le retirer de index.html, rationneur.html et sw.js. */
(function(){
'use strict';
var CFG={apiKey:"AIzaSyB6w_PCR0pwvNTu6MAuUUdUVYnHLZQ53tE",authDomain:"gaec-kintia.firebaseapp.com",projectId:"gaec-kintia",
  storageBucket:"gaec-kintia.firebasestorage.app",messagingSenderId:"505299480995",appId:"1:505299480995:web:3032190eb02d012ce3ea16"};
var FV='13.4.0', CDN='https://www.gstatic.com/firebasejs/'+FV+'/';
var COMPTE='gaeckintia@gmail.com', COL='ovilink', MORCEAU=300000;
// Tiroirs propres à chaque téléphone (compteurs de sauvegarde, onglet et affichage en cours) : jamais partagés.
// Jack 17/12 23 h 58 : KEENAN, restent sur chaque téléphone : minuteurs (mélange, robinet), case « cumul », « Depuis la dernière fois », envois en attente.
// Jack 18/12 01 h 15 : cb_keenan (résumé des effectifs pour KEENAN, avec son heure) est recalculé par chaque téléphone à l'ouverture d'OviLink → pas partagé (il faisait des conflits sur l'heure).
var LOCAL=/^(cb_(bk|bkn|bkt|where|tab|tv|smode|esess_vue|agsort|agstop|agscol|keenan)|kn_(timerEnd|timerPause|eauEnd|eauPause|cumul|snap|journalPending|cfgAuto))$/;   // 186e : kn_cfgAuto = effectifs du jour, propres à chaque téléphone
function partage(k){ return typeof k==='string' && (k.indexOf('cb_')===0||k.indexOf('kn_')===0) && !LOCAL.test(k) }

var LSt=window.localStorage, P=Storage.prototype, oSet=P.setItem, oRem=P.removeItem;
function lget(k){ try{return LSt.getItem(k)}catch(e){return null} }
function lset(k,v){ try{ if(v==null) oRem.call(LSt,k); else oSet.call(LSt,k,v) }catch(e){} }   // écrit sans être compté comme saisie
function lsetSur(k,v){ if(v==null) oRem.call(LSt,k); else oSet.call(LSt,k,v); if(lget(k)!==(v==null?null:v)) throw new Error('mémoire du téléphone pleine') }
var ON=lget('sy_on')==='1';

// ---- tiroirs modifiés, pas encore envoyés (petite liste gardée dans le téléphone)
function sales(){ try{return JSON.parse(lget('sy_dirty')||'[]')}catch(e){return []} }
function setSales(a){ lset('sy_dirty',JSON.stringify(a)) }
function marque(k){ var a=sales(); if(a.indexOf(k)<0){a.push(k); setSales(a)} planifie(); etat() }

// ---- on surveille tous les enregistrements (page principale et KEENAN) sans toucher à leur code
P.setItem=function(k,v){ oSet.call(this,k,v); if(ON&&this===LSt&&partage(k)) marque(k) };
P.removeItem=function(k){ oRem.call(this,k); if(ON&&this===LSt&&partage(k)) marque(k) };

// ---- petite base IndexedDB : versions de référence, arrivées en attente, conflits, copie avant synchro
var _db=null;
function idb(){ if(_db) return _db; _db=new Promise(function(ok,ko){ var r=indexedDB.open('ovilink-sync',1);
  r.onupgradeneeded=function(){ ['ref','pend','conf','copie'].forEach(function(s){ if(!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s) }) };
  r.onsuccess=function(){ok(r.result)}; r.onerror=function(){ko(r.error)} }); return _db }
function iget(s,k){ return idb().then(function(d){ return new Promise(function(ok,ko){ var q=d.transaction(s).objectStore(s).get(k); q.onsuccess=function(){ok(q.result)}; q.onerror=function(){ko(q.error)} }) }) }
function iput(s,k,v){ return idb().then(function(d){ return new Promise(function(ok,ko){ var t=d.transaction(s,'readwrite'); if(v===undefined) t.objectStore(s).delete(k); else t.objectStore(s).put(v,k); t.oncomplete=function(){ok()}; t.onerror=function(){ko(t.error)} }) }) }
function iall(s){ return idb().then(function(d){ return new Promise(function(ok,ko){ var o={}, q=d.transaction(s).objectStore(s).openCursor(); q.onsuccess=function(){ var c=q.result; if(c){o[c.key]=c.value; c.continue()} else ok(o) }; q.onerror=function(){ko(q.error)} }) }) }

// ---- fusion à trois (référence commune B, ce téléphone L, en ligne R)
function J(s){ if(s==null) return undefined; try{return JSON.parse(s)}catch(e){return {__texte:s}} }
function S(x){ return JSON.stringify(x) }
function isO(x){ return x!==null && typeof x==='object' && !Array.isArray(x) }
function cleListe(B,L,R){ var A=[Array.isArray(B)?B:[],L,R];
  for(var c of ['id','n','nom']){ var ok=A.every(function(T){ return T.every(function(x){ return isO(x)&&x[c]!=null&&x[c]!=='' }) });   // un doublon déjà là (même nom) est ramené à un seul
    if(ok&&(L.length||R.length)) return c }
  return null }
function fListe(B,L,R,ch,jr,c){ var b={}, r={}, l={}; var m1=function(T,o){ T.forEach(function(x){ var k=String(x[c]); if(!(k in o)) o[k]=x }) }; m1(Array.isArray(B)?B:[],b); m1(R,r); m1(L,l);
  var out=[], pris={}; L.forEach(function(x){ var k=String(x[c]); if(pris[k]) return; pris[k]=1;
    if(!(k in r)){ if(k in b&&S(x)===S(b[k])) return; out.push(x); return }        // supprimé là-bas sans changement ici : on enlève
    var v=f3(b[k],x,r[k],ch+'['+k+']',jr); if(v!==undefined) out.push(v) });
  R.forEach(function(x){ var k=String(x[c]); if(k in l||pris[k]) return; pris[k]=1; if(k in b&&S(x)===S(b[k])) return; out.push(x) });   // ajouté là-bas
  return out }
function f3(B,L,R,ch,jr){
  if(S(L)===S(R)) return L; if(S(L)===S(B)) return R; if(S(R)===S(B)) return L;
  // Jack 23/12/2026 : listes d'objets qui ont un nom ou un n° (lots et aliments de KEENAN, soins, flacons…) : fusion élément par élément,
  // sinon un lot modifié des deux côtés (effectifs repris d'OviLink) revenait en double → total de la mélangeuse doublé.
  if(Array.isArray(L)&&Array.isArray(R)){ var cle=cleListe(B,L,R); if(cle) return fListe(B,L,R,ch,jr,cle) }
  if(Array.isArray(L)&&Array.isArray(R)){ var b=Array.isArray(B)?B:[], sb={}, sr={}, sl={};
    b.forEach(function(x){sb[S(x)]=1}); R.forEach(function(x){sr[S(x)]=1}); L.forEach(function(x){sl[S(x)]=1});
    var out=L.filter(function(x){ var s=S(x); return !(sb[s]&&!sr[s]) });          // l'autre l'a supprimé
    R.forEach(function(x){ var s=S(x); if(!sb[s]&&!sl[s]) out.push(x) });           // l'autre l'a ajouté
    return out }
  if(isO(L)&&isO(R)){ var bo=isO(B)?B:{}, out2={}, vus={};
    Object.keys(L).concat(Object.keys(R),Object.keys(bo)).forEach(function(x){ if(vus[x]) return; vus[x]=1;
      var v=f3(bo[x],L[x],R[x],ch+'.'+x,jr); if(v!==undefined) out2[x]=v });
    return out2 }
  if(L===undefined) return R;                                       // supprimé ici, modifié là-bas : on garde
  if(R!==undefined) jr.push({chemin:ch,garde:L,ecarte:R});           // changé des deux côtés : ce téléphone gagne, l'autre est noté
  return L }
function fusion(k,Bs,Ls,Rs,jr){ var m=f3(J(Bs),J(Ls),J(Rs),k,jr); return m===undefined?null:(isO(m)&&m.__texte!=null&&Object.keys(m).length===1?m.__texte:S(m)) }
function noteConflits(k,jr){ if(!jr.length) return Promise.resolve(); var q=new Date().toISOString();
  return iput('conf',q+' '+k,{quand:q,tiroir:k,details:jr}).then(etat) }

// ---- Firebase, chargé seulement quand c'est allumé
var FB=null, U=null, ECOUTE=null, ENVOI=null, MSG='', OCC=false;
function charge(){ if(FB) return FB; FB=Promise.all([import(CDN+'firebase-app.js'),import(CDN+'firebase-auth.js'),import(CDN+'firebase-firestore.js')]).then(function(m){
    var app=m[0].initializeApp(CFG), au=m[1].getAuth(app), db=m[2].getFirestore(app);
    return {A:m[1],F:m[2],au:au,db:db} }).catch(function(e){ FB=null; throw e }); return FB }

function lireDoc(F,db,tx,snap){ var d=snap.data(); if(d.vide) return Promise.resolve(null); if(!d.n) return Promise.resolve(d.v==null?null:d.v);
  var ps=[]; for(var i=0;i<d.n;i++){ var r=F.doc(db,COL,snap.id,'p','p'+i); ps.push(tx?tx.get(r):F.getDoc(r)) }
  return Promise.all(ps).then(function(a){ if(a.some(function(x){return !x.exists()})) throw new Error('morceau manquant'); return a.map(function(x){return x.data().s}).join('') }) }

function envoieUn(k){ return charge().then(function(f){ var F=f.F, db=f.db, ref=F.doc(db,COL,k), L=lget(k), jr=[], sortie=null;
  return iget('ref',k).then(function(B){
    return F.runTransaction(db,function(tx){ return tx.get(ref).then(function(sn){ var avant=sn.exists()?(sn.data().n||0):0;
      return (sn.exists()?lireDoc(F,db,tx,sn):Promise.resolve(undefined)).then(function(R){ jr=[];
        if(R===undefined||R===B||R===L) sortie=L; else sortie=fusion(k,B,L,R,jr);
        if(R!==undefined&&sortie===R) return;                         // déjà identique en ligne
        var o={t:F.serverTimestamp(),de:navigator.userAgent.slice(0,80)};
        if(sortie==null){ o.vide=true; o.n=0 } else if(sortie.length<=MORCEAU){ o.v=sortie; o.n=0 }
        else { var n=Math.ceil(sortie.length/MORCEAU); o.n=n; o.v=null; for(var i=0;i<n;i++) tx.set(F.doc(db,COL,k,'p','p'+i),{s:sortie.slice(i*MORCEAU,(i+1)*MORCEAU)}) }
        for(var j=o.n||0;j<avant;j++) tx.delete(F.doc(db,COL,k,'p','p'+j));
        tx.set(ref,o) }) }) })
    .then(function(){ return noteConflits(k,jr) })
    .then(function(){ return iput('ref',k,L==null?undefined:L) })   // la référence suit ce que l'appli a en mémoire
    .then(function(){ var a=sales(); if(lget(k)===L){ a=a.filter(function(x){return x!==k}); setSales(a) } }) }) }) }

function planifie(){ clearTimeout(planifie.t); planifie.t=setTimeout(envoie,2500) }
function envoie(){ if(!ON||!U||ENVOI) return ENVOI||Promise.resolve();
  var a=sales(); if(!a.length){ etat(); return Promise.resolve() }
  if(!navigator.onLine){ MSG='pas de réseau'; etat(); return Promise.resolve() }
  MSG='envoi…'; etat();
  ENVOI=a.reduce(function(p,k){ return p.then(function(){ return envoieUn(k) }) },Promise.resolve())
    .then(function(){ MSG=''; lset('sy_last',new Date().toISOString()) })
    .catch(function(e){ MSG='envoi interrompu ('+(e&&e.code||e&&e.message||e)+'), nouvel essai bientôt'; console.warn('sync',e) })
    .then(function(){ ENVOI=null; etat(); if(sales().length) setTimeout(envoie,60000) });
  return ENVOI }

// ---- arrivées : mises de côté, appliquées au démarrage ou avec « Actualiser »
function recoit(F,db,sn){ var k=sn.id; if(!partage(k)) return Promise.resolve();
  return lireDoc(F,db,null,sn).then(function(R){ var L=lget(k);
    return iget('ref',k).then(function(B){
      if(R===L){ return Promise.all([iput('ref',k,R==null?undefined:R),iput('pend',k,undefined)]) }
      if(R===B) return iput('pend',k,undefined);
      return iput('pend',k,{v:R}) }) }).then(etat).catch(function(e){console.warn('sync reçu',k,e)}) }
function ecoute(){ if(ECOUTE||!U) return; charge().then(function(f){
  ECOUTE=f.F.onSnapshot(f.F.collection(f.db,COL),function(q){ var ps=[];
      q.docChanges().forEach(function(c){ if(c.type!=='removed') ps.push(recoit(f.F,f.db,c.doc)) });
      Promise.all(ps).then(function(){ lset('sy_last',new Date().toISOString()); etat() }) },
    function(e){ ECOUTE=null; MSG='réception interrompue'; etat(); setTimeout(ecoute,60000) }) }) }

function appliqueEnAttente(){ return iall('pend').then(function(P){ var ks=Object.keys(P); if(!ks.length) return false;
  return ks.reduce(function(p,k){ return p.then(function(){ var R=P[k].v, L=lget(k);
    return iget('ref',k).then(function(B){ var jr=[], M;
      if(R===L) M=L; else if(L===B||(L==null&&B==null)) M=R; else M=fusion(k,B,L,R,jr);
      lsetSur(k,M); var a=sales(); if(M!==R){ if(a.indexOf(k)<0){a.push(k); setSales(a)} } else setSales(a.filter(function(x){return x!==k}));
      return Promise.all([iput('ref',k,R==null?undefined:R),iput('pend',k,undefined),noteConflits(k,jr)]) }) }) },Promise.resolve()).then(function(){return true}) }) }
function actualise(){ if(OCC) return; OCC=true; MSG='mise à jour…'; etat();
  appliqueEnAttente().then(function(){ location.reload() }).catch(function(e){ OCC=false; MSG='mise à jour impossible : '+e; etat() }) }

// ---- connexion
function connecte(){ MSG='connexion…'; etat(); return charge().then(function(f){ var pr=new f.A.GoogleAuthProvider();
    pr.setCustomParameters({login_hint:COMPTE,prompt:'select_account'});
    // Jack 17/12 : la connexion par redirection reste bloquée sur une page blanche (appli hébergée sur GitHub, pas sur Firebase) :
    // on n'utilise que la petite fenêtre (popup), conseillée par la doc Firebase dans ce cas.
    return f.A.signInWithPopup(f.au,pr) })
  .then(function(){ MSG=''; etat() }).catch(function(e){ var c=e&&e.code||'';
    MSG=/popup-blocked/.test(c)?'la fenêtre de connexion a été bloquée : appuyer encore sur Se connecter (ou autoriser les pop-ups pour ce site dans Chrome)'
      :/popup-closed|cancelled-popup/.test(c)?'connexion annulée : appuyer encore sur Se connecter'
      :'connexion impossible ('+(c||e)+')'; etat() }) }
function deconnecte(){ return charge().then(function(f){ return f.A.signOut(f.au) }) }
var SUIVI=null;
function suitCompte(){ if(SUIVI) return SUIVI; SUIVI=charge().then(function(f){
  f.A.getRedirectResult(f.au).catch(function(){});
  f.A.onAuthStateChanged(f.au,function(u){
    if(u&&u.email!==COMPTE){ MSG='seul le compte '+COMPTE+' est autorisé ('+u.email+' refusé)'; f.A.signOut(f.au); return }
    U=u; if(ECOUTE&&!u){ ECOUTE(); ECOUTE=null }
    if(u){ if(lget('sy_init')!=='1') premiereFois(); else { ecoute(); envoie() } }
    etat() }); return f.au.authStateReady() }).catch(function(e){ SUIVI=null; MSG='Firebase injoignable (pas de réseau ?)'; etat(); setTimeout(function(){ if(ON) suitCompte() },60000) }); return SUIVI }

// ---- premier allumage sur ce téléphone
function copieLocale(){ var o={}; for(var i=0;i<LSt.length;i++){ var k=LSt.key(i); if(partage(k)) o[k]=lget(k) } return o }
function premiereFois(){ if(OCC) return; OCC=true; MSG='premier contact avec la base…'; etat();
  charge().then(function(f){ return f.F.getDocs(f.F.collection(f.db,COL)).then(function(q){
    var loc=copieLocale(), nLoc=Object.keys(loc).length;
    return iput('copie',new Date().toISOString(),loc).then(function(){
      if(q.empty){ setSales(Object.keys(loc)); return 'envoi' }                       // base vide : ce téléphone envoie tout
      var lus=[]; q.forEach(function(sn){ if(partage(sn.id)) lus.push(lireDoc(f.F,f.db,null,sn).then(function(R){return [sn.id,R]})) });
      return Promise.all(lus).then(function(arr){
        var rempl=nLoc===0 || choix('Des données sont déjà en ligne (envoyées par l’autre téléphone).\n\n'+
          'OK = prendre les données en ligne pour ce téléphone (recommandé pour un 2e téléphone).\n'+
          'Annuler = fusionner avec celles de ce téléphone.\n\nUne copie de ce téléphone est gardée avant.');
        var s=[];
        return arr.reduce(function(p,x){ return p.then(function(){ var k=x[0], R=x[1], L=lget(k), jr=[], M;
          if(rempl||L==null) M=R; else M=fusion(k,undefined,L,R,jr);
          lsetSur(k,M); if(M!==R) s.push(k);
          return Promise.all([iput('ref',k,R==null?undefined:R),noteConflits(k,jr)]) }) },Promise.resolve())
        .then(function(){ Object.keys(loc).forEach(function(k){ if(!arr.some(function(x){return x[0]===k})) s.push(k) }); setSales(s); return 'recharge' }) }) }) }) })
  .then(function(r){ lset('sy_init','1'); OCC=false;
    if(r==='recharge'){ MSG='données reçues, redémarrage…'; etat(); setTimeout(function(){location.reload()},800) }
    else { ecoute(); envoie() } })
  .catch(function(e){ OCC=false; MSG='premier contact impossible ('+(e&&e.code||e)+'), nouvel essai bientôt'; etat(); setTimeout(function(){ if(U) premiereFois() },60000) }) }
function choix(t){ try{return window.confirm(t)}catch(e){return true} }

function allume(){ lset('sy_on','1'); ON=true; MSG=''; etat(); suitCompte().then(function(){ if(!U){ MSG='appuyer sur « Se connecter avec Google »'; etat() } }) }
function eteint(){ lset('sy_on','0'); ON=false; if(ECOUTE){ECOUTE(); ECOUTE=null} MSG=''; etat() }

// ---- voyant (bandeau sous celui de la sauvegarde) et panneau dans « Nouveau téléphone »
function fh(iso){ if(!iso) return 'jamais'; var d=new Date(iso), j=Math.floor((Date.now()-d)/86400000);
  var h=d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}).replace(':',' h ');
  return j<1&&d.getDate()===new Date().getDate()?'aujourd’hui à '+h:j<2?'hier à '+h:'il y a '+j+' jours' }
function etat(){ clearTimeout(etat.t); etat.t=setTimeout(etat0,300) }
function etat0(){ if(!document.body) return; Promise.all([iall('pend'),iall('conf')]).catch(function(){return [{},{}]}).then(function(r){
  var np=Object.keys(r[0]).length, nc=Object.keys(r[1]).length, ns=sales().length, last=lget('sy_last');
  var vieux=last&&(Date.now()-new Date(last))>2*86400000;
  var band=document.getElementById('sy-band');
  if(!band){ band=document.createElement('div'); band.id='sy-band'; var bk=document.getElementById('c-lect')||document.getElementById('bk-alert');   // Jack 18/12 : juste sous « Connecter le lecteur »
    if(bk&&bk.parentNode) bk.parentNode.insertBefore(band,bk.nextSibling); else document.body.insertBefore(band,document.body.firstChild) }
  if(!ON){ band.hidden=true } else { band.hidden=false; var cls='ok', t, b='';
    if(!U){ cls='warn'; t='☁️ Données en ligne : '+(MSG||'connexion au compte du GAEC à faire'); b='<button type="button" data-sy="cnx">Se connecter</button>' }
    else if(np){ cls='info'; t='☁️ Nouvelles saisies reçues de l’autre téléphone'; b='<button type="button" data-sy="act">Actualiser</button>' }
    else if(ns){ cls='warn'; t='☁️ '+ns+' tiroir'+(ns>1?'s':'')+' en attente d’envoi'+(MSG?' — '+MSG:''); b='<button type="button" data-sy="go">Synchroniser</button>' }
    else if(vieux){ cls='warn'; t='☁️ Dernière synchro '+fh(last)+' : passer dans le Wi-Fi'; b='<button type="button" data-sy="go">Synchroniser</button>' }
    else { t='☁️ En ligne : à jour'+(last?' · '+fh(last):'')+(MSG?' — '+MSG:'') }
    band.className='sy-band sy-'+cls; band.innerHTML='<span>'+t+'</span>'+b }
  var pn=document.getElementById('sy-pan'), v=document.getElementById('bk-st');
  if(!pn&&v&&v.parentNode){ pn=document.createElement('div'); pn.id='sy-pan'; v.parentNode.insertBefore(pn,v.nextSibling) }
  if(pn){ pn.innerHTML='<h2 style="margin-top:16px">Données en ligne</h2>'+
    '<p class="hint">Partage le troupeau entre les téléphones du GAEC (compte '+COMPTE+'). Éteint : rien ne change. Les données restent aussi dans ce téléphone et la sauvegarde fichier marche toujours.</p>'+
    '<label style="display:flex;gap:10px;align-items:center;font-size:18px"><input type="checkbox" data-sy="on"'+(ON?' checked':'')+' style="width:26px;height:26px"> Données en ligne '+(ON?'allumées':'éteintes')+'</label>'+
    (ON?'<p class="state">'+(U?'Connecté : '+U.email:'Pas connecté')+' · dernière synchro : '+fh(last)+' · en attente d’envoi : '+ns+' · reçues à appliquer : '+np+(MSG?' · '+MSG:'')+'</p>'+
      '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap">'+(U?'<button type="button" class="btn2" data-sy="go">Synchroniser maintenant</button>'+(np?'<button type="button" class="btn2" data-sy="act">Actualiser</button>':'')+'<button type="button" class="btn2" data-sy="out">Se déconnecter</button>':'<button type="button" class="btn2" data-sy="cnx">Se connecter avec Google</button>')+'</div>':'')+
    (nc?'<p class="state">Conflits notés : '+nc+' (même valeur changée sur les deux téléphones ; celle de ce téléphone a été gardée). </p><div class="row" style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn2" data-sy="conf">📋 Copier le journal pour Claude</button><button type="button" class="btn2 b-retour" data-sy="confdel">'+(CONFDEL?'Confirmer : vider le journal':'Vider le journal')+'</button></div>':'') }
  }) }
// Jack 18/12 : le journal des conflits part dans le partage (pour l'envoyer à Claude) ; on peut le vider ensuite (2e appui)
var CONFDEL=0;
function envoieConf(btn){ iall('conf').then(function(c){   // Jack 18/12 01 h 05 : en texte, comme les autres « Envoyer à Claude » (le fichier ne passait pas)
  var court=function(v){ var t=typeof v==='string'?v:JSON.stringify(v); return t&&t.length>120?t.slice(0,120)+'…':t };
  var L=Object.keys(c).sort().map(function(k){ var x=c[k]; return (x.quand||'').slice(0,16).replace('T',' ')+' · '+x.tiroir+'\n'+(x.details||[]).map(function(d){ return '  '+d.chemin+' : gardé '+court(d.garde)+' · écarté '+court(d.ecarte) }).join('\n') });
  var txt='OviLink – journal des conflits ('+L.length+')\n\n'+L.join('\n\n');
  // Jack 18/12 01 h 13 : le partage ne passait pas → le texte s'affiche aussi dans une case, déjà copié : il n'y a plus qu'à le coller dans Claude
  var z=document.getElementById('sy-conftxt'); if(!z&&btn){ z=document.createElement('textarea'); z.id='sy-conftxt'; z.readOnly=true; z.style.cssText='width:100%;height:12em;font-size:13px;margin-top:8px;box-sizing:border-box'; var pn=document.getElementById('sy-pan'); if(pn&&pn.parentNode) pn.parentNode.insertBefore(z,pn.nextSibling); else btn.parentNode.appendChild(z) }   // hors du panneau : il n'est pas effacé quand l'état se met à jour
  if(z){ z.value=txt; z.focus(); z.select() }
  var ok=function(){ if(btn) btn.textContent='✔ Copié : colle-le dans Claude' };
  try{ navigator.clipboard.writeText(txt).then(ok,function(){ try{ document.execCommand('copy'); ok() }catch(e){} }) }catch(e){ try{ document.execCommand('copy'); ok() }catch(e2){} } }) }
function videConf(){ if(!CONFDEL){ CONFDEL=1; etat(); setTimeout(function(){ if(CONFDEL){ CONFDEL=0; etat() } },4000); return }
  CONFDEL=0; iall('conf').then(function(c){ return Promise.all(Object.keys(c).map(function(k){ return iput('conf',k,undefined) })) }).then(etat) }
function telecharge(nom,obj){ var a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,1)],{type:'application/json'})); a.download=nom; document.body.appendChild(a); a.click(); a.remove() }
document.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('[data-sy]'); if(!b||b.dataset.sy==='on') return; var a=b.dataset.sy;
  if(a==='cnx') connecte(); else if(a==='act') actualise(); else if(a==='out') deconnecte(); else if(a==='go'){ planifie.t&&clearTimeout(planifie.t); envoie() }
  else if(a==='conf') envoieConf(b); else if(a==='confdel') videConf() });
document.addEventListener('change',function(e){ if(!e.target.matches||!e.target.matches('[data-sy="on"]')) return;
  if(e.target.checked) allume(); else if(choix('Éteindre les données en ligne sur ce téléphone ?\nLes données restent dans le téléphone ; plus rien n’est envoyé ni reçu.')) eteint(); else { e.target.checked=true } });
var css=document.createElement('style'); css.textContent='.sy-band{border-radius:14px;padding:8px 12px;margin:0 0 10px;font-size:15px;line-height:1.3;border:2px solid;display:flex;gap:8px;align-items:center;justify-content:space-between}'+
  '.sy-band[hidden]{display:none}.sy-band button{flex:0 0 auto;padding:8px 10px;font-size:14px;border-radius:10px;border:1px solid currentColor;background:#fff;color:inherit}'+
  '.sy-ok{background:#e3f3e6;border-color:#2f7d4a;color:#1d4d2e}.sy-warn{background:#ffe0b2;border-color:#ef8a00;color:#5a3300}.sy-info{background:#dceefe;border-color:#1e6fc4;color:#0d3a66}'+
  'body.page #sy-band{display:none!important}';
(document.head||document.documentElement).appendChild(css);

// ---- démarrage
window.addEventListener('online',function(){ MSG=''; envoie(); etat() });
window.addEventListener('offline',function(){ MSG='pas de réseau'; etat() });
function demarre(){ etat(); if(!ON) return;
  iall('pend').then(function(p){ if(Object.keys(p).length&&lget('sy_init')==='1'){ actualise(); return } suitCompte() }).catch(function(){ suitCompte() }) }
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',demarre); else demarre();
window.OviSync={etat:function(){return {allume:ON,compte:U&&U.email,enAttente:sales(),msg:MSG}},_f3:f3};
})();
