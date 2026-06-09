/* cache-system.js — Global Cache Manager for the entire application with Real-time Updates */
'use strict';

const GLOBAL_CACHE = (() => {
  // Memory cache storage
  const memoryCache = new Map();
  const pendingRequests = new Map();
  const subscribers = new Map();
  const activeListeners = new Map(); // Store Firestore listeners
  
  // Cache configuration
  const CONFIG = {
    TTL: {
      CRITICAL: 5000,      // 5 seconds - active sessions, check-ins
      HIGH: 30000,         // 30 seconds - courses, announcements
      MEDIUM: 60000,       // 1 minute - user profiles, enrollments
      LOW: 300000,         // 5 minutes - static data
      STUDENT_DATA: 5 * 60 * 1000,
      COURSES: 10 * 60 * 1000,
      SESSIONS: 30 * 1000,
      ANNOUNCEMENTS: 60 * 1000,
      ENROLLMENTS: 15 * 60 * 1000,
      LECTURERS: 30 * 60 * 1000,
      STUDENTS: 30 * 60 * 1000,
      REPORTS: 5 * 60 * 1000
    },
    MAX_CACHE_SIZE: 200,
    BATCH_DELAY: 1000
  };
  
  // Batch update queue
  let updateTimer = null;
  let batchQueue = [];
  
  // IndexedDB for persistent cache (optional, falls back to memory)
  let db = null;
  let dbReady = false;
  
  async function initIndexedDB() {
    return new Promise((resolve) => {
      try {
        const request = indexedDB.open('UG_Attendance_Cache', 3);
        
        request.onerror = () => {
          console.log('[CACHE] IndexedDB not available, using memory cache');
          resolve(false);
        };
        
        request.onsuccess = (event) => {
          db = event.target.result;
          dbReady = true;
          console.log('[CACHE] IndexedDB initialized');
          resolve(true);
        };
        
        request.onupgradeneeded = (event) => {
          const dbRef = event.target.result;
          if (!dbRef.objectStoreNames.contains('cache')) {
            const store = dbRef.createObjectStore('cache', { keyPath: 'key' });
            store.createIndex('type', 'type', { unique: false });
            store.createIndex('expiry', 'expiry', { unique: false });
          }
        };
      } catch(e) {
        resolve(false);
      }
    });
  }
  
  // Get from cache
  async function get(key, options = {}) {
    const { maxAge = null, bypassMemory = false } = options;
    
    // Check memory cache first
    if (!bypassMemory && memoryCache.has(key)) {
      const item = memoryCache.get(key);
      if (item.expiry > Date.now()) {
        return item.data;
      }
      memoryCache.delete(key);
    }
    
    // Check IndexedDB if available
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
      } catch(e) {
        return null;
      }
    }
    
    return null;
  }
  
  // Set to cache
  async function set(key, data, ttl = null) {
    const expiry = Date.now() + (ttl || CONFIG.TTL.MEDIUM);
    
    // Store in memory
    if (memoryCache.size >= CONFIG.MAX_CACHE_SIZE) {
      const firstKey = memoryCache.keys().next().value;
      memoryCache.delete(firstKey);
    }
    memoryCache.set(key, { data, expiry });
    
    // Store in IndexedDB
    if (dbReady && db) {
      try {
        const transaction = db.transaction(['cache'], 'readwrite');
        const store = transaction.objectStore('cache');
        store.put({ key, data, expiry, timestamp: Date.now() });
      } catch(e) {}
    }
    
    // Notify subscribers
    if (subscribers.has(key)) {
      subscribers.get(key).forEach(cb => cb(data, 'update', key));
    }
    
    return true;
  }
  
  // Get or fetch with deduplication
  async function getOrFetch(key, fetcher, options = {}) {
    const { ttl = null, forceRefresh = false, cacheKey = null } = options;
    const cacheKeyToUse = cacheKey || key;
    
    if (!forceRefresh) {
      const cached = await get(cacheKeyToUse);
      if (cached !== null) {
        return cached;
      }
    }
    
    // Prevent duplicate concurrent requests
    if (pendingRequests.has(key)) {
      return pendingRequests.get(key);
    }
    
    const promise = fetcher().then(async (data) => {
      await set(cacheKeyToUse, data, ttl);
      pendingRequests.delete(key);
      return data;
    }).catch(err => {
      pendingRequests.delete(key);
      throw err;
    });
    
    pendingRequests.set(key, promise);
    return promise;
  }
  
  // Subscribe to cache updates
  function subscribe(key, callback) {
    if (!subscribers.has(key)) {
      subscribers.set(key, new Set());
    }
    subscribers.get(key).add(callback);
    return () => subscribers.get(key)?.delete(callback);
  }
  
  // Invalidate specific cache
  function invalidate(key) {
    memoryCache.delete(key);
    if (dbReady && db) {
      try {
        const transaction = db.transaction(['cache'], 'readwrite');
        const store = transaction.objectStore('cache');
        store.delete(key);
      } catch(e) {}
    }
    // Notify subscribers
    if (subscribers.has(key)) {
      subscribers.get(key).forEach(cb => cb(null, 'invalidated', key));
    }
  }
  
  // Invalidate by pattern
  function invalidatePattern(pattern) {
    let count = 0;
    for (const key of memoryCache.keys()) {
      if (key.includes(pattern)) {
        memoryCache.delete(key);
        count++;
      }
    }
    if (dbReady && db) {
      try {
        const transaction = db.transaction(['cache'], 'readwrite');
        const store = transaction.objectStore('cache');
        const index = store.index('type');
        const range = IDBKeyRange.bound(pattern, pattern + '\uffff');
        const request = index.openCursor(range);
        request.onsuccess = (event) => {
          const cursor = event.target.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
      } catch(e) {}
    }
    console.log(`[CACHE] Invalidated ${count} keys matching: ${pattern}`);
    return count;
  }
  
  // Clear all cache
  async function clear() {
    memoryCache.clear();
    if (dbReady && db) {
      try {
        const transaction = db.transaction(['cache'], 'readwrite');
        const store = transaction.objectStore('cache');
        store.clear();
      } catch(e) {}
    }
    console.log('[CACHE] All cache cleared');
  }
  
  // ==================== REAL-TIME FIRESTORE LISTENERS ====================
  
  function setupRealtimeListener(collection, docId, cacheKey, transformer = null, onUpdate = null) {
    if (activeListeners.has(cacheKey)) {
      console.log(`[CACHE] Listener already exists for ${cacheKey}`);
      return activeListeners.get(cacheKey);
    }
    
    console.log(`[CACHE] Setting up real-time listener for ${cacheKey}`);
    
    let ref;
    if (docId) {
      ref = firebase.firestore().collection(collection).doc(docId);
    } else {
      ref = firebase.firestore().collection(collection);
    }
    
    const unsubscribe = ref.onSnapshot((snapshot) => {
      let data;
      if (docId) {
        data = snapshot.exists ? { id: snapshot.id, ...snapshot.data() } : null;
      } else {
        data = [];
        snapshot.forEach(doc => {
          data.push({ id: doc.id, ...doc.data() });
        });
      }
      
      if (transformer) {
        data = transformer(data);
      }
      
      if (data !== null) {
        set(cacheKey, data, CONFIG.TTL.HIGH);
        if (onUpdate) onUpdate(data);
        console.log(`[CACHE] Real-time update for ${cacheKey}`);
      }
      
    }, (err) => {
      console.error(`[CACHE] Listener error for ${cacheKey}:`, err);
    });
    
    activeListeners.set(cacheKey, unsubscribe);
    return unsubscribe;
  }
  
  function removeListener(cacheKey) {
    if (activeListeners.has(cacheKey)) {
      const unsubscribe = activeListeners.get(cacheKey);
      unsubscribe();
      activeListeners.delete(cacheKey);
      console.log(`[CACHE] Removed listener for ${cacheKey}`);
    }
  }
  
  function removeAllListeners() {
    for (const [key, unsubscribe] of activeListeners.entries()) {
      unsubscribe();
      activeListeners.delete(key);
    }
    console.log('[CACHE] All listeners removed');
  }
  
  // ==================== BATCH UPDATES ====================
  
  function queueUpdate(updateFn) {
    batchQueue.push(updateFn);
    
    if (updateTimer) clearTimeout(updateTimer);
    updateTimer = setTimeout(async () => {
      const updates = [...batchQueue];
      batchQueue = [];
      updateTimer = null;
      
      for (const update of updates) {
        try {
          await update();
        } catch (err) {
          console.error('[CACHE] Batch update error:', err);
        }
      }
    }, CONFIG.BATCH_DELAY);
  }
  
  // ==================== UI HELPERS ====================
  
  function showToast(message, type = 'info') {
    const existing = document.querySelector('.cache-toast');
    if (existing) existing.remove();
    
    const toast = document.createElement('div');
    toast.className = 'cache-toast';
    toast.innerHTML = `
      <div class="toast-content">
        <i class="fas ${type === 'success' ? 'fa-check-circle' : (type === 'error' ? 'fa-exclamation-circle' : 'fa-info-circle')}"></i>
        <span>${message}</span>
      </div>
    `;
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      z-index: 10000;
      background: var(--surface);
      border-radius: 8px;
      padding: 12px 16px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
      border-left: 4px solid ${type === 'success' ? '#1d9e75' : (type === 'error' ? '#d42b2b' : '#003087')};
      animation: slideInRight 0.3s ease;
      max-width: 350px;
    `;
    document.body.appendChild(toast);
    
    setTimeout(() => {
      toast.style.animation = 'slideOutRight 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }
  
  // Get cache stats
  function getStats() {
    return {
      memorySize: memoryCache.size,
      pendingRequests: pendingRequests.size,
      subscribers: subscribers.size,
      listeners: activeListeners.size,
      batchQueue: batchQueue.length
    };
  }
  
  // Initialize
  initIndexedDB();
  
  // Add animation styles if not present
  if (!document.getElementById('global-cache-styles')) {
    const style = document.createElement('style');
    style.id = 'global-cache-styles';
    style.textContent = `
      @keyframes slideInRight {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
      }
      @keyframes slideOutRight {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(100%); opacity: 0; }
      }
      .cache-toast {
        font-family: system-ui, -apple-system, sans-serif;
        pointer-events: none;
      }
      .toast-content {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .toast-content i {
        font-size: 18px;
      }
    `;
    document.head.appendChild(style);
  }
  
  return {
    get,
    set,
    getOrFetch,
    subscribe,
    invalidate,
    invalidatePattern,
    clear,
    setupRealtimeListener,
    removeListener,
    removeAllListeners,
    queueUpdate,
    showToast,
    getStats,
    CONFIG
  };
})();

window.GLOBAL_CACHE = GLOBAL_CACHE;
console.log('[CACHE] Global cache system loaded with real-time support');
