/* offline-sync.js — Offline data storage and synchronization (Professional Error Handling, No Emojis) */
'use strict';

const OFFLINE_SYNC = (() => {
  
  // ==================== CONFIGURATION ====================
  const DB_NAME = 'UG_Attendance_Offline';
  const DB_VERSION = 5;
  const LAST_SYNC_KEY = 'last_sync_time';
  const OFFLINE_DISABLED_KEY = 'offline_sync_disabled';
  
  let db = null;
  let isOnline = navigator.onLine;
  let syncInProgress = false;
  let isInitialized = false;
  let initPromise = null;
  
  const MAX_RETRIES = 5;
  const BACKOFF_DELAYS = [1000, 2000, 5000, 10000, 30000];
  
  // ==================== USER-FRIENDLY ERROR MESSAGES ====================
  
  function getUserFriendlyErrorMessage(error, defaultMessage = 'An error occurred. Please try again.') {
    const errorMap = {
      'QuotaExceededError': 'Storage space is full. Please clear some browser data or disable offline sync in settings.',
      'InvalidStateError': 'Storage connection issue. Please refresh the page.',
      'VersionError': 'Database version mismatch. Please clear browser cache and reload.',
      'AbortError': 'Operation was cancelled. Please try again.',
      'ConstraintError': 'Data conflict. Please try again.',
      'NotFoundError': 'Database not found. Please refresh the page.',
      'NetworkError': 'Network connection issue. Please check your internet connection.',
      'ReadOnlyError': 'Database is read-only. Please refresh the page.',
      'TransactionInactiveError': 'Transaction timed out. Please try again.',
      'permission-denied': 'Permission denied. Please check your browser settings.'
    };
    
    if (error && error.name && errorMap[error.name]) {
      return errorMap[error.name];
    }
    if (error && error.message) {
      if (error.message.includes('quota')) {
        return errorMap.QuotaExceededError;
      }
      if (error.message.includes('permission')) {
        return errorMap['permission-denied'];
      }
    }
    return defaultMessage;
  }

  // Check if offline sync is disabled
  function isOfflineSyncDisabled() {
    return localStorage.getItem(OFFLINE_DISABLED_KEY) === 'true';
  }
  
  function enableOfflineSync() {
    localStorage.removeItem(OFFLINE_DISABLED_KEY);
    console.log('[Offline] Offline sync enabled');
    init();
  }
  
  function disableOfflineSync() {
    localStorage.setItem(OFFLINE_DISABLED_KEY, 'true');
    if (db) {
      try {
        db.close();
      } catch(e) {}
      db = null;
    }
    console.log('[Offline] Offline sync disabled');
  }
  
  // ==================== INDEXEDDB INITIALIZATION ====================
  
  async function initDB() {
    if (isOfflineSyncDisabled()) {
      console.log('[Offline] Offline sync is disabled, skipping IndexedDB');
      return null;
    }
    
    return new Promise((resolve, reject) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        
        request.onerror = (event) => {
          console.error('[Offline] Database open error:', event.target.error);
          const userMessage = getUserFriendlyErrorMessage(event.target.error, 'Unable to open offline database. Please refresh the page.');
          reject(new Error(userMessage));
        };
        
        request.onsuccess = (event) => {
          db = event.target.result;
          console.log('[Offline] Database opened successfully');
          
          db.onclose = () => {
            console.warn('[Offline] Database connection closed');
            db = null;
          };
          
          db.onversionchange = () => {
            console.warn('[Offline] Database version change - closing');
            if (db) db.close();
            db = null;
          };
          
          db.onerror = (event) => {
            console.warn('[Offline] Database error:', event.target.error);
          };
          
          resolve(db);
        };
        
        request.onupgradeneeded = (event) => {
          const dbRef = event.target.result;
          console.log('[Offline] Creating/upgrading database stores');
          
          if (!dbRef.objectStoreNames.contains('syncQueue')) {
            const syncStore = dbRef.createObjectStore('syncQueue', { 
              keyPath: 'id', 
              autoIncrement: true 
            });
            syncStore.createIndex('type', 'type', { unique: false });
            syncStore.createIndex('timestamp', 'timestamp', { unique: false });
            syncStore.createIndex('synced', 'synced', { unique: false });
            console.log('[Offline] Created syncQueue store');
          }
          
          if (!dbRef.objectStoreNames.contains('cache')) {
            const cacheStore = dbRef.createObjectStore('cache', { keyPath: 'key' });
            cacheStore.createIndex('type', 'type', { unique: false });
            cacheStore.createIndex('expiry', 'expiry', { unique: false });
            console.log('[Offline] Created cache store');
          }
          
          if (!dbRef.objectStoreNames.contains('checkins')) {
            const checkinStore = dbRef.createObjectStore('checkins', { 
              keyPath: 'id', 
              autoIncrement: true 
            });
            checkinStore.createIndex('sessionId', 'sessionId', { unique: false });
            checkinStore.createIndex('timestamp', 'timestamp', { unique: false });
            checkinStore.createIndex('synced', 'synced', { unique: false });
            console.log('[Offline] Created checkins store');
          }
          
          if (!dbRef.objectStoreNames.contains('userData')) {
            dbRef.createObjectStore('userData', { keyPath: 'userId' });
            console.log('[Offline] Created userData store');
          }
          
          if (!dbRef.objectStoreNames.contains('sessions')) {
            const sessionStore = dbRef.createObjectStore('sessions', { keyPath: 'id' });
            sessionStore.createIndex('active', 'active', { unique: false });
            sessionStore.createIndex('date', 'date', { unique: false });
            console.log('[Offline] Created sessions store');
          }
        };
      } catch (err) {
        console.error('[Offline] Fatal error in initDB:', err);
        const userMessage = getUserFriendlyErrorMessage(err, 'Failed to initialize offline storage. Some offline features may not work.');
        reject(new Error(userMessage));
      }
    });
  }
  
  // ==================== SAFE DATABASE OPERATIONS ====================
  
  function isDBReady() {
    return db && !isOfflineSyncDisabled();
  }
  
  async function safeTransaction(storeName, mode, callback, fallbackValue = null) {
    if (!isDBReady()) {
      console.warn('[Offline] Database not available or disabled');
      return fallbackValue;
    }
    
    try {
      if (db && db.close) {
        const transaction = db.transaction([storeName], mode);
        const store = transaction.objectStore(storeName);
        const result = await callback(store, transaction);
        return result;
      }
      return fallbackValue;
    } catch (err) {
      console.warn('[Offline] Transaction error:', err.message);
      
      if (err.name === 'InvalidStateError') {
        console.log('[Offline] Attempting to reinitialize database...');
        try {
          await initDB();
          if (isDBReady()) {
            const transaction = db.transaction([storeName], mode);
            const store = transaction.objectStore(storeName);
            return await callback(store, transaction);
          }
        } catch (reinitErr) {
          console.error('[Offline] Reinitialization failed:', reinitErr);
        }
      }
      return fallbackValue;
    }
  }
  
  // ==================== CACHE MANAGEMENT ====================
  
  async function cacheData(key, data, type, ttl = 3600000) {
    if (!isDBReady()) return false;
    
    return await safeTransaction('cache', 'readwrite', async (store) => {
      return new Promise((resolve) => {
        const cacheItem = {
          key: key,
          data: data,
          type: type,
          timestamp: Date.now(),
          expiry: Date.now() + ttl
        };
        const request = store.put(cacheItem);
        request.onsuccess = () => resolve(true);
        request.onerror = () => resolve(false);
      });
    }, false);
  }
  
  async function getCachedData(key, maxAge = null) {
    if (!isDBReady()) return null;
    
    return await safeTransaction('cache', 'readonly', async (store) => {
      return new Promise((resolve) => {
        const request = store.get(key);
        request.onsuccess = () => {
          const item = request.result;
          if (item && (!maxAge || (Date.now() - item.timestamp) < maxAge)) {
            if (item.expiry > Date.now()) {
              resolve(item.data);
            } else {
              store.delete(key);
              resolve(null);
            }
          } else {
            resolve(null);
          }
        };
        request.onerror = () => resolve(null);
      });
    }, null);
  }
  
  async function clearCache(type = null) {
    if (!isDBReady()) return false;
    
    return await safeTransaction('cache', 'readwrite', async (store) => {
      return new Promise((resolve) => {
        if (type) {
          const index = store.index('type');
          const range = IDBKeyRange.only(type);
          const request = index.openCursor(range);
          let count = 0;
          request.onsuccess = (event) => {
            const cursor = event.target.result;
            if (cursor) {
              cursor.delete();
              count++;
              cursor.continue();
            } else {
              console.log(`[Offline] Cleared ${count} cache items of type ${type}`);
              resolve(true);
            }
          };
          request.onerror = () => resolve(false);
        } else {
          const request = store.clear();
          request.onsuccess = () => resolve(true);
          request.onerror = () => resolve(false);
        }
      });
    }, false);
  }
  
  // ==================== SYNC QUEUE MANAGEMENT ====================
  
  async function addToSyncQueue(operation) {
    if (!isDBReady()) {
      console.log('[Offline] Cannot add to sync queue - offline sync disabled');
      return null;
    }
    
    return await safeTransaction('syncQueue', 'readwrite', async (store) => {
      return new Promise((resolve) => {
        const queueItem = {
          ...operation,
          id: `${operation.type}_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
          timestamp: Date.now(),
          synced: false,
          retryCount: 0,
          failed: false
        };
        
        const request = store.add(queueItem);
        request.onsuccess = () => {
          console.log('[Offline] Added to sync queue:', operation.type);
          resolve(queueItem.id);
          
          if (isOnline && !syncInProgress) {
            setTimeout(() => processSyncQueue(), 100);
          }
        };
        request.onerror = () => resolve(null);
      });
    }, null);
  }
  
  async function getPendingSyncItems() {
    if (!isDBReady()) {
      return [];
    }
    
    return await safeTransaction('syncQueue', 'readonly', async (store) => {
      return new Promise((resolve) => {
        const request = store.getAll();
        request.onsuccess = () => {
          const allItems = request.result || [];
          const unsynced = allItems.filter(item => item.synced === false && item.failed !== true);
          resolve(unsynced);
        };
        request.onerror = () => resolve([]);
      });
    }, []);
  }
  
  async function markAsSynced(id) {
    if (!isDBReady()) return false;
    
    return await safeTransaction('syncQueue', 'readwrite', async (store) => {
      return new Promise((resolve) => {
        const request = store.get(id);
        request.onsuccess = () => {
          const item = request.result;
          if (item) {
            item.synced = true;
            item.syncedAt = Date.now();
            store.put(item);
          }
          resolve(true);
        };
        request.onerror = () => resolve(false);
      });
    }, false);
  }
  
  async function removeFromSyncQueue(id) {
    if (!isDBReady()) return false;
    
    return await safeTransaction('syncQueue', 'readwrite', async (store) => {
      return new Promise((resolve) => {
        const request = store.delete(id);
        request.onsuccess = () => resolve(true);
        request.onerror = () => resolve(false);
      });
    }, false);
  }
  
  async function incrementRetryCount(id) {
    if (!isDBReady()) return false;
    
    return await safeTransaction('syncQueue', 'readwrite', async (store) => {
      return new Promise((resolve) => {
        const request = store.get(id);
        request.onsuccess = () => {
          const item = request.result;
          if (item) {
            item.retryCount = (item.retryCount || 0) + 1;
            store.put(item);
          }
          resolve(true);
        };
        request.onerror = () => resolve(false);
      });
    }, false);
  }
  
  async function markAsFailed(id) {
    if (!isDBReady()) return false;
    
    return await safeTransaction('syncQueue', 'readwrite', async (store) => {
      return new Promise((resolve) => {
        const request = store.get(id);
        request.onsuccess = () => {
          const item = request.result;
          if (item) {
            item.failed = true;
            item.failedAt = Date.now();
            item.failedReason = 'max_retries_exceeded';
            store.put(item);
            console.log(`[Offline] Marked item ${id} as failed after ${item.retryCount} attempts`);
          }
          resolve(true);
        };
        request.onerror = () => resolve(false);
      });
    }, false);
  }
  
  // ==================== PROCESS SYNC QUEUE ====================
  
  async function processSyncQueue() {
    if (!isOnline || syncInProgress || !isDBReady()) {
      return;
    }
    
    syncInProgress = true;
    console.log('[Offline] Starting sync queue processing...');
    
    try {
      const pendingItems = await getPendingSyncItems();
      console.log(`[Offline] Found ${pendingItems.length} pending items to sync`);
      
      for (const item of pendingItems) {
        if (item.failed) {
          console.log(`[Offline] Skipping failed item ${item.id} (${item.type})`);
          continue;
        }
        
        if (item.retryCount >= MAX_RETRIES) {
          console.warn(`[Offline] Item ${item.id} exceeded retry limit (${MAX_RETRIES}), marking as failed`);
          await markAsFailed(item.id);
          continue;
        }
        
        if (item.retryCount > 0) {
          const delay = BACKOFF_DELAYS[Math.min(item.retryCount - 1, BACKOFF_DELAYS.length - 1)];
          console.log(`[Offline] Retry ${item.retryCount}/${MAX_RETRIES} for ${item.type}, waiting ${delay}ms`);
          await new Promise(r => setTimeout(r, delay));
        }
        
        try {
          let success = false;
          
          switch (item.type) {
            case 'checkin':
              success = await syncCheckin(item.data);
              break;
            case 'session_start':
              success = await syncSessionStart(item.data);
              break;
            case 'session_end':
              success = await syncSessionEnd(item.data);
              break;
            case 'enrollment':
              success = await syncEnrollment(item.data);
              break;
            case 'message':
              success = await syncMessage(item.data);
              break;
            case 'announcement':
              success = await syncAnnouncement(item.data);
              break;
            default:
              console.warn(`[Offline] Unknown operation type: ${item.type}`);
          }
          
          if (success) {
            await removeFromSyncQueue(item.id);
            console.log(`[Offline] Successfully synced: ${item.type}`);
          } else {
            await incrementRetryCount(item.id);
            console.warn(`[Offline] Failed to sync: ${item.type}, retry: ${item.retryCount + 1}/${MAX_RETRIES}`);
          }
          
        } catch (err) {
          console.error(`[Offline] Sync error for ${item.type}:`, err);
          await incrementRetryCount(item.id);
        }
        
        await new Promise(r => setTimeout(r, 500));
      }
      
      localStorage.setItem(LAST_SYNC_KEY, Date.now().toString());
      
    } catch (err) {
      console.error('[Offline] Sync queue processing error:', err);
    } finally {
      syncInProgress = false;
    }
  }
  
  // ==================== SYNC HANDLERS ====================
  
  async function syncCheckin(checkinData) {
    try {
      const session = await DB.SESSION.get(checkinData.sessionId);
      if (!session) {
        console.warn('[Offline] Session not found:', checkinData.sessionId);
        return false;
      }
      
      if (!session.active) {
        console.warn('[Offline] Session is no longer active');
        return false;
      }
      
      if (await DB.SESSION.hasSid(checkinData.sessionId, checkinData.studentId)) {
        console.warn('[Offline] Student already checked in');
        return true;
      }
      
      await DB.SESSION.addDevice(checkinData.sessionId, checkinData.biometricId);
      await DB.SESSION.addSid(checkinData.sessionId, checkinData.studentId);
      await DB.SESSION.pushRecord(checkinData.sessionId, checkinData.record);
      
      console.log('[Offline] Check-in synced successfully');
      return true;
      
    } catch (err) {
      console.error('[Offline] Sync checkin error:', err);
      return false;
    }
  }
  
  async function syncSessionStart(sessionData) {
    try {
      await DB.SESSION.set(sessionData.sessionId, sessionData);
      console.log('[Offline] Session start synced');
      return true;
    } catch (err) {
      console.error('[Offline] Sync session start error:', err);
      return false;
    }
  }
  
  async function syncSessionEnd(sessionData) {
    try {
      await DB.SESSION.update(sessionData.sessionId, { active: false, endedAt: Date.now() });
      console.log('[Offline] Session end synced');
      return true;
    } catch (err) {
      console.error('[Offline] Sync session end error:', err);
      return false;
    }
  }
  
  async function syncEnrollment(enrollmentData) {
    try {
      const key = `${enrollmentData.studentId}_${enrollmentData.lecId}_${enrollmentData.courseCode}_${enrollmentData.year}_${enrollmentData.semester}`;
      const sanitizedKey = key.replace(/[.#$[\]/]/g, '_');
      await DB.set(`enrollments/${sanitizedKey}`, enrollmentData);
      console.log('[Offline] Enrollment synced');
      return true;
    } catch (err) {
      console.error('[Offline] Sync enrollment error:', err);
      return false;
    }
  }
  
  async function syncMessage(messageData) {
    try {
      const path = `messages/course/${messageData.lecId}/${messageData.courseCode}_${messageData.year}_${messageData.semester}/${messageData.messageId}`;
      await DB.set(path, messageData);
      console.log('[Offline] Message synced');
      return true;
    } catch (err) {
      console.error('[Offline] Sync message error:', err);
      return false;
    }
  }
  
  async function syncAnnouncement(announcementData) {
    try {
      const path = `announcements/course/${announcementData.lecId}/${announcementData.courseCode}_${announcementData.year}_${announcementData.semester}/${announcementData.announcementId}`;
      await DB.set(path, announcementData);
      console.log('[Offline] Announcement synced');
      return true;
    } catch (err) {
      console.error('[Offline] Sync announcement error:', err);
      return false;
    }
  }
  
  // ==================== OFFLINE CHECK-IN ====================
  
  async function offlineCheckin(checkinData) {
    if (!isDBReady()) {
      console.log('[Offline] Cannot store offline check-in - sync disabled');
      return null;
    }
    
    const checkinId = await addToSyncQueue({
      type: 'checkin',
      data: checkinData,
      priority: 'high'
    });
    
    if (checkinId && isDBReady()) {
      await safeTransaction('checkins', 'readwrite', async (store) => {
        return new Promise((resolve) => {
          store.add({
            id: checkinId,
            ...checkinData,
            synced: false,
            timestamp: Date.now()
          });
          resolve(true);
        });
      });
    }
    
    if (typeof MODAL !== 'undefined') {
      await MODAL.alert(
        'Offline Check-in Recorded',
        `<div style="text-align:center">
           <div style="font-size:48px; margin-bottom:10px"><i class="fas fa-save" style="color: var(--teal);"></i></div>
           <p><strong>Check-in saved offline</strong></p>
           <p>You are currently offline. Your check-in has been saved to your device.</p>
           <p>It will sync automatically when you reconnect to the internet.</p>
         </div>`
      );
    }
    
    return checkinId;
  }
  
  // ==================== DATA PREFETCHING ====================
  
  async function prefetchUserData(userId, role) {
    if (!isDBReady()) return;
    
    console.log('[Offline] Prefetching user data for:', userId);
    
    try {
      if (role === 'lecturer' || role === 'ta') {
        const courses = await DB.COURSE.getAllForLecturer(userId);
        await cacheData(`courses_${userId}`, courses, 'courses', 86400000);
        
        const sessions = await DB.SESSION.byLec(userId);
        await cacheData(`sessions_${userId}`, sessions, 'sessions', 3600000);
      }
      
      if (role === 'student') {
        const enrollments = await DB.ENROLLMENT.getStudentEnrollments(userId);
        await cacheData(`enrollments_${userId}`, enrollments, 'enrollments', 86400000);
        
        const attendance = await DB.STUDENTS.getAttendanceStats(userId);
        await cacheData(`attendance_${userId}`, attendance, 'attendance', 3600000);
      }
      
      console.log('[Offline] Prefetch complete');
    } catch (err) {
      console.error('[Offline] Prefetch error:', err);
    }
  }
  
  // ==================== NETWORK STATUS MONITORING (NO EMOJIS) ====================
  
  function setupNetworkListeners() {
    window.addEventListener('online', async () => {
      console.log('[Offline] Network online');
      isOnline = true;
      
      if (typeof MODAL !== 'undefined') {
        MODAL.success('Connection Restored', 'You are back online! Your data is now syncing.');
      }
      
      if (isDBReady()) {
        await processSyncQueue();
      }
      refreshCurrentView();
    });
    
    window.addEventListener('offline', () => {
      console.log('[Offline] Network offline');
      isOnline = false;
      
      if (typeof MODAL !== 'undefined') {
        MODAL.alert('Offline Mode', 
          '<div style="text-align:center"><i class="fas fa-wifi" style="font-size: 48px; margin-bottom: 10px; color: var(--amber);"></i><br><br>You are offline.<br><br>Check-ins will be saved and synced when you reconnect.</div>',
          { icon: '<i class="fas fa-wifi"></i>', btnLabel: 'Got it' }
        );
      }
    });
  }
  
  async function refreshCurrentView() {
    const activeView = document.querySelector('.view.active');
    if (!activeView) return;
    
    if (activeView.id === 'view-lecturer') {
      if (typeof LEC !== 'undefined') {
        const activeTab = document.querySelector('#view-lecturer .tab-content.active')?.id;
        if (activeTab === 'mycourses-view') {
          if (LEC.loadDashboardStats) LEC.loadDashboardStats();
          if (LEC.loadMyCoursesGrid) LEC.loadMyCoursesGrid();
        } else if (activeTab === 'session-view' && LEC.loadActiveSessions) {
          LEC.loadActiveSessions();
        }
      }
    } else if (activeView.id === 'view-student-dashboard') {
      if (typeof STUDENT_DASH !== 'undefined') {
        const activeTab = document.querySelector('#view-student-dashboard .tab-content.active')?.id;
        if (activeTab === 'overview-view' && STUDENT_DASH.refreshOverview) {
          STUDENT_DASH.refreshOverview();
        } else if (activeTab === 'calendar-view' && STUDENT_DASH.loadCalendarView) {
          STUDENT_DASH.loadCalendarView();
        }
      }
    }
  }
  
  // ==================== SYNC STATUS ====================
  
  async function getSyncStatus() {
    if (isOfflineSyncDisabled()) {
      return {
        isOnline: isOnline,
        pendingCount: 0,
        lastSyncTime: localStorage.getItem(LAST_SYNC_KEY) ? new Date(parseInt(localStorage.getItem(LAST_SYNC_KEY))).toLocaleString() : 'Never',
        pendingItems: [],
        disabled: true,
        message: 'Offline sync is disabled. Enable it in settings.'
      };
    }
    
    let pendingItems = [];
    if (isDBReady()) {
      try {
        pendingItems = await getPendingSyncItems();
      } catch (err) {
        console.warn('[Offline] Could not get pending items:', err);
        pendingItems = [];
      }
    }
    
    const lastSync = localStorage.getItem(LAST_SYNC_KEY);
    
    return {
      isOnline: isOnline,
      pendingCount: pendingItems.length,
      lastSyncTime: lastSync ? new Date(parseInt(lastSync)).toLocaleString() : 'Never',
      pendingItems: pendingItems.slice(0, 10).map(i => ({ type: i.type, timestamp: new Date(i.timestamp).toLocaleString() }))
    };
  }
  
  async function forceSync() {
    if (!isOnline) {
      const userMessage = 'Cannot sync while offline. Please check your internet connection.';
      console.warn('[Offline]', userMessage);
      if (typeof MODAL !== 'undefined') {
        await MODAL.warning('Offline', userMessage);
      }
      return { success: false, reason: 'offline' };
    }
    
    if (isOfflineSyncDisabled()) {
      const userMessage = 'Offline sync is disabled. Please enable it in settings.';
      console.warn('[Offline]', userMessage);
      if (typeof MODAL !== 'undefined') {
        await MODAL.warning('Sync Disabled', userMessage);
      }
      return { success: false, reason: 'disabled' };
    }
    
    await processSyncQueue();
    const pendingItems = await getPendingSyncItems();
    
    if (pendingItems.length === 0) {
      if (typeof MODAL !== 'undefined') {
        await MODAL.success('Sync Complete', 'All data is up to date.');
      }
    } else {
      if (typeof MODAL !== 'undefined') {
        await MODAL.alert('Sync in Progress', `${pendingItems.length} item(s) remaining to sync. Please wait.`);
      }
    }
    
    return { success: true, pendingCount: pendingItems.length };
  }
  
  // ==================== INITIALIZATION ====================
  
  async function init() {
    if (isInitialized) {
      console.log('[Offline] Already initialized');
      return;
    }
    
    if (isOfflineSyncDisabled()) {
      console.log('[Offline] Offline sync disabled, skipping initialization');
      return;
    }
    
    if (initPromise) {
      return initPromise;
    }
    
    initPromise = (async () => {
      console.log('[Offline] Initializing offline support...');
      
      try {
        await initDB();
        setupNetworkListeners();
        
        if (isOnline && isDBReady()) {
          const pendingItems = await getPendingSyncItems();
          if (pendingItems.length > 0) {
            console.log(`[Offline] Found ${pendingItems.length} pending items, starting sync...`);
            await processSyncQueue();
          }
        }
        
        const user = await AUTH.getCurrentFirebaseUser();
        if (user && isOnline && isDBReady()) {
          const lecSnapshot = await firebase.database().ref('lecs').once('value');
          let role = null;
          let userId = null;
          
          if (lecSnapshot.exists()) {
            const lecs = Object.values(lecSnapshot.val());
            const lecturer = lecs.find(l => l.email === user.email);
            if (lecturer) {
              role = 'lecturer';
              userId = lecturer.id;
            }
          }
          
          if (!role) {
            const student = await DB.STUDENTS.byEmail(user.email);
            if (student) {
              role = 'student';
              userId = student.studentId;
            }
          }
          
          if (userId && role) {
            await prefetchUserData(userId, role);
          }
        }
        
        isInitialized = true;
        console.log('[Offline] Offline support initialized successfully');
      } catch (err) {
        console.error('[Offline] Initialization error:', err);
        const userMessage = getUserFriendlyErrorMessage(err, 'Failed to initialize offline support. Some features may not work offline.');
        
        if (err.name === 'QuotaExceededError' || err.name === 'InvalidStateError') {
          console.log('[Offline] Disabling offline sync due to persistent error');
          disableOfflineSync();
          if (typeof MODAL !== 'undefined') {
            await MODAL.warning('Offline Sync Disabled', userMessage + ' Offline sync has been disabled. You can re-enable it in settings.');
          }
        }
      }
    })();
    
    return initPromise;
  }
  
  // ==================== EXPORTS ====================
  
  return {
    init,
    initDB,
    cacheData,
    getCachedData,
    clearCache,
    addToSyncQueue,
    getPendingSyncItems,
    processSyncQueue,
    offlineCheckin,
    prefetchUserData,
    getSyncStatus,
    forceSync,
    enableOfflineSync,
    disableOfflineSync,
    isEnabled: () => !isOfflineSyncDisabled(),
    isOnline: () => isOnline
  };
})();

window.OFFLINE_SYNC = OFFLINE_SYNC;
console.log('[Offline] Offline sync module loaded with professional error handling');
