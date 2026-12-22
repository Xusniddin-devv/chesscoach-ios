// Loaded by sw.js (workbox importScripts). Before cacheId 'chessc', the precache used Workbox's
// default name, and some browsers hold an HTML page there under the app bundle's URL (cached
// mid-deploy). The new name makes them fetch everything again; this drops the old copy.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.delete(`workbox-precache-v2-${self.registration.scope}`))
})
