/* sw.js — Service Worker with Background Updates (No Page Reload) */
'use strict';

const CACHE_VERSION = 'ugqr-v14';
const CACHE_NAME = `ug-attendance-${CACHE_VERSION}`;

const OFFLINE_ASSETS = [
  '/offline.html',
  '/index.html',
  '/css/main.css',
  '/css/components.css',
  '/css/dark.css',
  '/css/responsive.css',
  '/css/sonic.css',
  '/uo_ghana.png'
];

function isLocalRequest(url) {
  try {
    const requestUrl = new URL(url);
    const locationUrl = new URL(self.location.href);
    return requestUrl.origin === locationUrl.origin;
  } catch {
    return false;
  }
}

function isExtensionRequest(request) {
  return request.url.startsWith('chrome-extension://') ||
         request.url.startsWith('moz-extension://') ||
         request.url.startsWith('safari-web-extension://');
}

function isSupportedScheme(url) {
  return url.protocol === 'http:' || url.protocol === 'https:';
}

function shouldCache(request) {
  const url = new URL(request.url);
  
  if (isExtensionRequest(request)) {
    return false;
  }
  
  if (!isSupportedScheme(url)) {
    return false;
  }
  
  if (!isLocalRequest(request.url)) {
    return false;
  }
  
  return request.url.match(/\.(css|js|png|jpg|jpeg|gif|svg|ico|webp|json)$/);
}

self.addEventListener('install', event => {
  console.log('[SW] Installing version:', CACHE_VERSION);
  
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of OFFLINE_ASSETS) {
        try {
          const response = await fetch(asset);
          if (response && response.ok) {
            await cache.put(asset, response);
            console.log('[SW] Cached:', asset);
          }
        } catch (err) {
          console.log('[SW] Offline page not found');
        }
      }
    }).catch(err => {
      console.warn('[SW] Cache open failed:', err.message);
    })
  );
  
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  console.log('[SW] Activating - cleaning old caches');
  
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames.filter(name => name !== CACHE_NAME).map(name => {
          console.log('[SW] Deleting old cache:', name);
          return caches.delete(name);
        })
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('sync', event => {
  console.log('[SW] Background sync event:', event.tag);
  if (event.tag === 'sync-checkins') {
    event.waitUntil(syncPendingCheckins());
  }
});

async function syncPendingCheckins() {
  console.log('[SW] Syncing pending check-ins in background');
  const clients = await self.clients.matchAll();
  clients.forEach(client => {
    client.postMessage({
      type: 'SYNC_COMPLETE',
      message: 'Background sync completed'
    });
  });
}

self.addEventListener('message', event => {
  console.log('[SW] Message received:', event.data);
  
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  
  if (event.data && event.data.type === 'FETCH_UPDATE') {
    fetchAndUpdateCache(event.data.url, event.data.cacheKey);
  }
});

async function fetchAndUpdateCache(url, cacheKey) {
  try {
    const response = await fetch(url);
    if (response && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(cacheKey || url, response.clone());
      
      const clients = await self.clients.matchAll();
      clients.forEach(client => {
        client.postMessage({
          type: 'CACHE_UPDATED',
          url: url,
          timestamp: Date.now()
        });
      });
    }
  } catch (err) {
    console.log('[SW] Background fetch failed:', err);
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  
  if (request.method !== 'GET') {
    event.respondWith(fetch(request));
    return;
  }
  
  if (isExtensionRequest(request)) {
    event.respondWith(fetch(request));
    return;
  }
  
  if (!isLocalRequest(request.url)) {
    event.respondWith(fetch(request));
    return;
  }
  
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.status === 200) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(request, responseClone);
          });
        }
        return response;
      }).catch(async () => {
        const cachedResponse = await caches.match(request);
        if (cachedResponse) return cachedResponse;
        const offlineResponse = await caches.match('/offline.html');
        if (offlineResponse) return offlineResponse;
        return new Response('You are offline. Please check your connection.', { 
          status: 503,
          headers: { 'Content-Type': 'text/plain' }
        });
      })
    );
    return;
  }
  
  if (request.url.includes('firestore.googleapis.com') || 
      request.url.includes('firebasedatabase.googleapis.com')) {
    
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.status === 200) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(request, responseClone);
          });
        }
        return response;
      }).catch(async () => {
        const cachedResponse = await caches.match(request);
        if (cachedResponse) return cachedResponse;
        return new Response(JSON.stringify({ error: 'offline' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }
  
  if (shouldCache(request)) {
    event.respondWith(
      caches.match(request).then(cachedResponse => {
        if (cachedResponse) {
          fetch(request).then(response => {
            if (response && response.status === 200) {
              caches.open(CACHE_NAME).then(cache => {
                cache.put(request, response);
              });
            }
          }).catch(() => {});
          return cachedResponse;
        }
        return fetch(request).then(response => {
          if (response && response.status === 200) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(request, responseClone);
            });
          }
          return response;
        });
      })
    );
    return;
  }
  
  event.respondWith(fetch(request));
});

console.log('[SW] Loaded - Background updates only, no page reload');
