const CACHE='bella-cucina-v1-17';
const ASSETS=['./','./index.html','./styles.css','./app.js','./supabase-config.js','./manifest.json','./icon.svg','./icon-512.png','./logo-bella-cucina.jpg'];
self.addEventListener('install',event=>{self.skipWaiting();event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)))});
self.addEventListener('activate',event=>event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(key=>key.startsWith('bella-cucina-')&&key!==CACHE).map(key=>caches.delete(key)));await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET')return;
 const url=new URL(request.url);
 // Nunca cachear Supabase, autenticación ni recursos externos: son datos dinámicos y privados.
 if(url.origin!==self.location.origin)return;
 // Para navegación y archivos de la aplicación, priorizar siempre la versión publicada.
 event.respondWith((async()=>{
  try{
   const response=await fetch(request,{cache:'no-store'});
   if(response&&response.ok){const cache=await caches.open(CACHE);cache.put(request,response.clone())}
   return response;
  }catch(error){
   const cached=await caches.match(request);
   if(cached)return cached;
   if(request.mode==='navigate')return (await caches.match('./index.html'))||Response.error();
   throw error;
  }
 })());
});