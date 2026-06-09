/* cache-manager.js — Intelligent caching for faster dashboard loading with real-time updates */
'use strict';

const CACHE_MANAGER = (() => {
  
  const CONFIG = {
    TTL: {
      SESSIONS: 5 * 60 * 1000,
      ENROLLMENTS: 15 * 60 * 1000,
      ATTENDANCE: 2 * 60 * 1000,
      COURSES: 30 * 60 * 1000,
      LECTURERS: 60 * 60 * 1000,
      STUDENT_INFO: 5 * 60 * 1000,
      OVERVIEW: 3 * 60 * 1000,
      HISTORY: 5 * 60 * 1000
    },
    MAX_MEMORY_ITEMS: 100,
    CACHE_VERSION: 4
  };
  
  const memoryCache = new Map();
  let db = null;
  let dbReady = false;
  let initPromise = null;
  
  async function initIndexedDB() {
    if (initPromise) return initPromise;
    
    initPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('UG_Attendance_Cache_V2', CONFIG.CACHE_VERSION);
      
      request.onerror = () => {
        console.warn('[CACHE_MANAGER] IndexedDB error:', request.error);
        resolve(false);
      };
      
      request.onsuccess = (event) => {
        db = event.target.result;
        dbReady = true;
        
        db.onversionchange = () => {
          if (db) db.close();
        };
        
        console.log('[CACHE_MANAGER] IndexedDB initialized');
        resolve(true);
      };
      
      request.onupgradeneeded = (event) => {
        const dbRef = event.target.result;
        
        if (!dbRef.objectStoreNames.contains('cache')) {
          const store = dbRef.createObjectStore('cache', { keyPath: 'key' });
          store.createIndex('type', 'type', { unique: false });
          store.createIndex('expiry', 'expiry', { unique: false });
          store.createIndex('userId', 'userId', { unique: false });
        }
      };
    });
    
    return initPromise;
  }
  
  async function get(key) {
    if (memoryCache.has(key)) {
      const item = memoryCache.get(key);
      if (item.expiry > Date.now()) {
        return item.data;
      }
      memoryCache.delete(key);
    }
    
    if (dbReady && db) {
      try {
        const transaction = db.transaction(['cache'], 'readonly');
        const store = transaction.objectStore('cache');
        
        return new Promise((resolve) => {
          const request = store.get(key);
          request.onsuccess = () => {
            const item = request.result;
            if (item && item.expiry > Date.now()) {
              memoryCache.set(key, { data: item.data, expiry: item.expiry });
              resolve(item.data);
            } else {
              resolve(null);
            }
          };
          request.onerror = () => resolve(null);
        });
      } catch (err) {
        return null;
      }
    }
    
    return null;
  }
  
  async function set(key, data, ttl) {
    const expiry = Date.now() + ttl;
    
    memoryCache.set(key, { data: data, expiry: expiry });
    
    if (memoryCache.size > CONFIG.MAX_MEMORY_ITEMS) {
      const oldestKey = memoryCache.keys().next().value;
      memoryCache.delete(oldestKey);
    }
    
    if (dbReady && db) {
      try {
        const transaction = db.transaction(['cache'], 'readwrite');
        const store = transaction.objectStore('cache');
        store.put({
          key: key,
          data: data,
          expiry: expiry,
          timestamp: Date.now(),
          version: CONFIG.CACHE_VERSION
        });
      } catch (err) {
        console.warn('[CACHE_MANAGER] Write error:', err);
      }
    }
  }
  
  async function clear(keyPrefix = null) {
    if (keyPrefix) {
      for (const key of memoryCache.keys()) {
        if (key.startsWith(keyPrefix)) {
          memoryCache.delete(key);
        }
      }
      
      if (dbReady && db) {
        const transaction = db.transaction(['cache'], 'readwrite');
        const store = transaction.objectStore('cache');
        const range = IDBKeyRange.bound(keyPrefix, keyPrefix + '\uffff');
        const request = store.index('type').openCursor(range);
        
        request.onsuccess = (event) => {
          const cursor = event.target.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
      }
    } else {
      memoryCache.clear();
      if (dbReady && db) {
        const transaction = db.transaction(['cache'], 'readwrite');
        const store = transaction.objectStore('cache');
        store.clear();
      }
    }
  }
  
  async function getOrFetch(key, fetchFn, ttl) {
    const cached = await get(key);
    if (cached !== null) {
      return cached;
    }
    
    const data = await fetchFn();
    if (data !== null) {
      await set(key, data, ttl);
    }
    return data;
  }
  
  function invalidatePattern(pattern) {
    let count = 0;
    for (const key of memoryCache.keys()) {
      if (key.includes(pattern)) {
        memoryCache.delete(key);
        count++;
      }
    }
    console.log(`[CACHE_MANAGER] Invalidated ${count} keys matching: ${pattern}`);
  }
  
  // Initialize
  initIndexedDB();
  
  return {
    init: initIndexedDB,
    get,
    set,
    clear,
    getOrFetch,
    invalidatePattern,
    CONFIG
  };
})();

window.CACHE_MANAGER = CACHE_MANAGER;
console.log('[CACHE_MANAGER] Module loaded with real-time support');
