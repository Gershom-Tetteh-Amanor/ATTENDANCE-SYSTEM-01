/* db-firestore.js — Firestore Database Layer with Aggressive Caching and Quota Protection */
'use strict';

const DB = (() => {
  const fs = () => window._firestore;
  
  if (!fs()) {
    console.error('[DB] Firestore not initialized!');
  }
  
  // ==================== CACHE SYSTEM ====================
  const CACHE = {
    data: new Map(),
    ttl: {
      STUDENTS: 60000,      // 1 minute
      LECTURERS: 60000,     // 1 minute
      SESSIONS: 30000,      // 30 seconds
      ENROLLMENTS: 120000,  // 2 minutes
      COURSES: 120000,      // 2 minutes
      UIDS: 300000,         // 5 minutes
      BACKUPS: 600000,      // 10 minutes
      TAS: 60000,           // 1 minute
      CAS: 60000            // 1 minute
    },
    
    get(key, type = 'default') {
      const item = this.data.get(key);
      const ttlValue = this.ttl[type] || 30000;
      if (item && (Date.now() - item.timestamp) < ttlValue) {
        console.log(`[CACHE] Hit: ${key}`);
        return item.value;
      }
      if (item) {
        console.log(`[CACHE] Expired: ${key}`);
        this.data.delete(key);
      }
      return null;
    },
    
    set(key, value, type = 'default') {
      // Limit cache size to prevent memory issues
      if (this.data.size > 50) {
        const oldestKey = this.data.keys().next().value;
        this.data.delete(oldestKey);
        console.log(`[CACHE] Evicted oldest: ${oldestKey}`);
      }
      this.data.set(key, { value, timestamp: Date.now() });
      console.log(`[CACHE] Stored: ${key} (${type})`);
    },
    
    clear() {
      this.data.clear();
      console.log('[CACHE] Cleared all');
    },
    
    invalidate(pattern) {
      let count = 0;
      for (const key of this.data.keys()) {
        if (key.includes(pattern)) {
          this.data.delete(key);
          count++;
        }
      }
      if (count > 0) console.log(`[CACHE] Invalidated ${count} keys matching: ${pattern}`);
    }
  };
  
  // Helper function to safely get collection reference
  function getCollection(name) {
    if (!CONFIG.COLLECTIONS || !CONFIG.COLLECTIONS[name]) {
      console.error(`[DB] Collection ${name} not defined in CONFIG.COLLECTIONS`);
      return null;
    }
    return fs().collection(CONFIG.COLLECTIONS[name]);
  }
  
  // ==================== GENERAL GET WITH CACHE ====================
  
  async function get(path) {
    const cacheKey = `path_${path}`;
    const cached = CACHE.get(cacheKey, 'default');
    if (cached !== null) return cached;
    
    try {
      const segments = path.split('/');
      
      if (segments.length % 2 === 1) {
        const snapshot = await fs().collection(path).limit(50).get();
        const result = {};
        snapshot.forEach(doc => {
          result[doc.id] = doc.data();
        });
        const finalResult = Object.keys(result).length > 0 ? result : null;
        CACHE.set(cacheKey, finalResult, 'default');
        return finalResult;
      } else {
        const doc = await fs().doc(path).get();
        const result = doc.exists ? doc.data() : null;
        CACHE.set(cacheKey, result, 'default');
        return result;
      }
    } catch (err) {
      console.warn(`[DB] get() error:`, err.message);
      return null;
    }
  }
  
  async function set(path, data, merge = true) {
    try {
      const segments = path.split('/');
      
      if (segments.length % 2 === 0) {
        await fs().doc(path).set(data, { merge: merge });
        
        // Invalidate related caches
        const collectionName = segments[0];
        CACHE.invalidate(collectionName);
        return true;
      } else {
        const docRef = fs().collection(path).doc();
        await docRef.set(data, { merge: merge });
        CACHE.invalidate(path);
        return docRef.id;
      }
    } catch (err) {
      console.error(`[DB] set() error:`, err);
      throw err;
    }
  }
  
  async function update(path, data) {
    try {
      const segments = path.split('/');
      if (segments.length % 2 === 0) {
        await fs().doc(path).update(data);
        const collectionName = segments[0];
        CACHE.invalidate(collectionName);
        return true;
      } else {
        throw new Error(`Cannot update a collection reference: ${path}`);
      }
    } catch (err) {
      console.error(`[DB] update() error:`, err);
      throw err;
    }
  }
  
  async function remove(path) {
    try {
      const segments = path.split('/');
      if (segments.length % 2 === 0) {
        await fs().doc(path).delete();
        const collectionName = segments[0];
        CACHE.invalidate(collectionName);
      } else {
        const snapshot = await fs().collection(path).limit(100).get();
        const batch = fs().batch();
        snapshot.docs.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
        CACHE.invalidate(path);
      }
      return true;
    } catch (err) {
      console.error(`[DB] remove() error:`, err);
      throw err;
    }
  }
  
  function listen(path, callback) {
    try {
      const segments = path.split('/');
      let unsubscribe;
      
      if (segments.length % 2 === 1) {
        unsubscribe = fs().collection(path).onSnapshot(snapshot => {
          const result = {};
          snapshot.forEach(doc => {
            result[doc.id] = doc.data();
          });
          callback(result);
          // Invalidate cache on real-time update
          CACHE.invalidate(path);
        }, err => {
          console.warn(`[DB] listen() error:`, err);
        });
      } else {
        unsubscribe = fs().doc(path).onSnapshot(doc => {
          callback(doc.exists ? doc.data() : null);
          CACHE.invalidate(path);
        }, err => {
          console.warn(`[DB] listen() error:`, err);
        });
      }
      
      return unsubscribe;
    } catch (err) {
      console.error(`[DB] listen() error:`, err);
      return () => {};
    }
  }
  
  // ==================== STUDENT OPERATIONS ====================
  
  const STUDENTS = {
    async get(studentId) {
      const cacheKey = `student_${studentId}`;
      const cached = CACHE.get(cacheKey, 'STUDENTS');
      if (cached !== null) return cached;
      
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.STUDENTS).doc(studentId).get();
        const result = doc.exists ? { id: doc.id, ...doc.data() } : null;
        CACHE.set(cacheKey, result, 'STUDENTS');
        return result;
      } catch (err) {
        console.error('[DB] STUDENTS.get error:', err);
        return null;
      }
    },
    
    async set(studentId, data) {
      await fs().collection(CONFIG.COLLECTIONS.STUDENTS).doc(studentId).set(data, { merge: true });
      CACHE.invalidate(`student_${studentId}`);
      CACHE.invalidate('students_all');
    },
    
    async update(studentId, data) {
      await fs().collection(CONFIG.COLLECTIONS.STUDENTS).doc(studentId).update(data);
      CACHE.invalidate(`student_${studentId}`);
      CACHE.invalidate('students_all');
    },
    
    async delete(studentId) {
      await fs().collection(CONFIG.COLLECTIONS.STUDENTS).doc(studentId).delete();
      CACHE.invalidate(`student_${studentId}`);
      CACHE.invalidate('students_all');
    },
    
    async getAll(limit = 50) {
      const cacheKey = 'students_all';
      const cached = CACHE.get(cacheKey, 'STUDENTS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.STUDENTS).limit(limit).get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'STUDENTS');
        return result;
      } catch (err) {
        console.error('[DB] STUDENTS.getAll error:', err);
        return [];
      }
    },
    
    async byEmail(email) {
      const cacheKey = `student_email_${email}`;
      const cached = CACHE.get(cacheKey, 'STUDENTS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.STUDENTS)
          .where('email', '==', email)
          .limit(1)
          .get();
        const result = snapshot.empty ? null : { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
        CACHE.set(cacheKey, result, 'STUDENTS');
        return result;
      } catch (err) {
        console.error('[DB] STUDENTS.byEmail error:', err);
        return null;
      }
    },
    
    async byStudentId(studentId) {
      return await this.get(studentId);
    },
    
    async getAttendanceStats(studentId) {
      const cacheKey = `student_attendance_${studentId}`;
      const cached = CACHE.get(cacheKey, 'ENROLLMENTS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.ENROLLMENTS)
          .where('studentId', '==', studentId)
          .limit(50)
          .get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'ENROLLMENTS');
        return result;
      } catch (err) {
        console.error('[DB] STUDENTS.getAttendanceStats error:', err);
        return [];
      }
    }
  };
  
  // ==================== LECTURER OPERATIONS ====================
  
  const LEC = {
    async get(lecId) {
      const cacheKey = `lec_${lecId}`;
      const cached = CACHE.get(cacheKey, 'LECTURERS');
      if (cached !== null) return cached;
      
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.LECTURERS).doc(lecId).get();
        const result = doc.exists ? { id: doc.id, ...doc.data() } : null;
        CACHE.set(cacheKey, result, 'LECTURERS');
        return result;
      } catch (err) {
        console.error('[DB] LEC.get error:', err);
        return null;
      }
    },
    
    async set(lecId, data) {
      await fs().collection(CONFIG.COLLECTIONS.LECTURERS).doc(lecId).set(data, { merge: true });
      CACHE.invalidate(`lec_${lecId}`);
      CACHE.invalidate('lecturers_all');
    },
    
    async update(lecId, data) {
      await fs().collection(CONFIG.COLLECTIONS.LECTURERS).doc(lecId).update(data);
      CACHE.invalidate(`lec_${lecId}`);
      CACHE.invalidate('lecturers_all');
    },
    
    async delete(lecId) {
      await fs().collection(CONFIG.COLLECTIONS.LECTURERS).doc(lecId).delete();
      CACHE.invalidate(`lec_${lecId}`);
      CACHE.invalidate('lecturers_all');
    },
    
    async getAll(limit = 50) {
      const cacheKey = 'lecturers_all';
      const cached = CACHE.get(cacheKey, 'LECTURERS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.LECTURERS).limit(limit).get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'LECTURERS');
        return result;
      } catch (err) {
        console.error('[DB] LEC.getAll error:', err);
        return [];
      }
    },
    
    async byEmail(email) {
      const cacheKey = `lec_email_${email}`;
      const cached = CACHE.get(cacheKey, 'LECTURERS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.LECTURERS)
          .where('email', '==', email)
          .limit(1)
          .get();
        const result = snapshot.empty ? null : { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
        CACHE.set(cacheKey, result, 'LECTURERS');
        return result;
      } catch (err) {
        console.error('[DB] LEC.byEmail error:', err);
        return null;
      }
    }
  };
  
  // ==================== TA OPERATIONS ====================
  
  const TA = {
    async get(taId) {
      const cacheKey = `ta_${taId}`;
      const cached = CACHE.get(cacheKey, 'TAS');
      if (cached !== null) return cached;
      
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.TAS).doc(taId).get();
        const result = doc.exists ? { id: doc.id, ...doc.data() } : null;
        CACHE.set(cacheKey, result, 'TAS');
        return result;
      } catch (err) {
        console.error('[DB] TA.get error:', err);
        return null;
      }
    },
    
    async set(taId, data) {
      await fs().collection(CONFIG.COLLECTIONS.TAS).doc(taId).set(data, { merge: true });
      CACHE.invalidate(`ta_${taId}`);
      CACHE.invalidate('tas_all');
    },
    
    async update(taId, data) {
      await fs().collection(CONFIG.COLLECTIONS.TAS).doc(taId).update(data);
      CACHE.invalidate(`ta_${taId}`);
      CACHE.invalidate('tas_all');
    },
    
    async delete(taId) {
      await fs().collection(CONFIG.COLLECTIONS.TAS).doc(taId).delete();
      CACHE.invalidate(`ta_${taId}`);
      CACHE.invalidate('tas_all');
    },
    
    async getAll(limit = 50) {
      const cacheKey = 'tas_all';
      const cached = CACHE.get(cacheKey, 'TAS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.TAS).limit(limit).get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'TAS');
        return result;
      } catch (err) {
        console.error('[DB] TA.getAll error:', err);
        return [];
      }
    }
  };
  
  // ==================== CO-ADMIN OPERATIONS ====================
  
  const CA = {
    async getAll() {
      const cacheKey = 'cas_all';
      const cached = CACHE.get(cacheKey, 'CAS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.CAS).limit(50).get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'CAS');
        return result;
      } catch (err) {
        console.error('[DB] CA.getAll error:', err);
        return [];
      }
    },
    
    async get(id) {
      const cacheKey = `ca_${id}`;
      const cached = CACHE.get(cacheKey, 'CAS');
      if (cached !== null) return cached;
      
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.CAS).doc(id).get();
        const result = doc.exists ? { id: doc.id, ...doc.data() } : null;
        CACHE.set(cacheKey, result, 'CAS');
        return result;
      } catch (err) {
        console.error('[DB] CA.get error:', err);
        return null;
      }
    },
    
    async set(id, data) {
      await fs().collection(CONFIG.COLLECTIONS.CAS).doc(id).set(data);
      CACHE.invalidate(`ca_${id}`);
      CACHE.invalidate('cas_all');
    },
    
    async update(id, data) {
      await fs().collection(CONFIG.COLLECTIONS.CAS).doc(id).update(data);
      CACHE.invalidate(`ca_${id}`);
      CACHE.invalidate('cas_all');
    },
    
    async delete(id) {
      await fs().collection(CONFIG.COLLECTIONS.CAS).doc(id).delete();
      CACHE.invalidate(`ca_${id}`);
      CACHE.invalidate('cas_all');
    }
  };
  
  // ==================== UNIQUE ID OPERATIONS ====================
  
  const UID = {
    async getAll() {
      const cacheKey = 'uids_all';
      const cached = CACHE.get(cacheKey, 'UIDS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.UIDS).limit(100).get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'UIDS');
        return result;
      } catch (err) {
        console.error('[DB] UID.getAll error:', err);
        return [];
      }
    },
    
    async get(id) {
      const cacheKey = `uid_${id}`;
      const cached = CACHE.get(cacheKey, 'UIDS');
      if (cached !== null) return cached;
      
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.UIDS).doc(id).get();
        const result = doc.exists ? { id: doc.id, ...doc.data() } : null;
        CACHE.set(cacheKey, result, 'UIDS');
        return result;
      } catch (err) {
        console.error('[DB] UID.get error:', err);
        return null;
      }
    },
    
    async set(id, data) {
      await fs().collection(CONFIG.COLLECTIONS.UIDS).doc(id).set(data);
      CACHE.invalidate(`uid_${id}`);
      CACHE.invalidate('uids_all');
    },
    
    async update(id, data) {
      await fs().collection(CONFIG.COLLECTIONS.UIDS).doc(id).update(data);
      CACHE.invalidate(`uid_${id}`);
      CACHE.invalidate('uids_all');
    },
    
    async delete(id) {
      await fs().collection(CONFIG.COLLECTIONS.UIDS).doc(id).delete();
      CACHE.invalidate(`uid_${id}`);
      CACHE.invalidate('uids_all');
    }
  };
  
  // ==================== BACKUP OPERATIONS ====================
  
  const BACKUP = {
    async save(backupId, data) {
      await fs().collection(CONFIG.COLLECTIONS.BACKUPS).doc(backupId).set(data);
      CACHE.invalidate('backups_all');
    },
    
    async get(backupId) {
      const cacheKey = `backup_${backupId}`;
      const cached = CACHE.get(cacheKey, 'BACKUPS');
      if (cached !== null) return cached;
      
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.BACKUPS).doc(backupId).get();
        const result = doc.exists ? { id: doc.id, ...doc.data() } : null;
        CACHE.set(cacheKey, result, 'BACKUPS');
        return result;
      } catch (err) {
        console.error('[DB] BACKUP.get error:', err);
        return null;
      }
    },
    
    async getAll() {
      const cacheKey = 'backups_all';
      const cached = CACHE.get(cacheKey, 'BACKUPS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.BACKUPS)
          .orderBy('createdAt', 'desc')
          .limit(30)
          .get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'BACKUPS');
        return result;
      } catch (err) {
        console.error('[DB] BACKUP.getAll error:', err);
        return [];
      }
    },
    
    async delete(backupId) {
      await fs().collection(CONFIG.COLLECTIONS.BACKUPS).doc(backupId).delete();
      CACHE.invalidate(`backup_${backupId}`);
      CACHE.invalidate('backups_all');
    }
  };
  
  // ==================== SESSION OPERATIONS ====================
  
  const SESSION = {
    async get(sessionId) {
      const cacheKey = `session_${sessionId}`;
      const cached = CACHE.get(cacheKey, 'SESSIONS');
      if (cached !== null) return cached;
      
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.SESSIONS).doc(sessionId).get();
        const result = doc.exists ? { id: doc.id, ...doc.data() } : null;
        CACHE.set(cacheKey, result, 'SESSIONS');
        return result;
      } catch (err) {
        console.error('[DB] SESSION.get error:', err);
        return null;
      }
    },
    
    async set(sessionId, data) {
      await fs().collection(CONFIG.COLLECTIONS.SESSIONS).doc(sessionId).set(data, { merge: true });
      CACHE.invalidate(`session_${sessionId}`);
      CACHE.invalidate('sessions_all');
      CACHE.invalidate('active_sessions');
    },
    
    async getAll(limit = 50) {
      const cacheKey = 'sessions_all';
      const cached = CACHE.get(cacheKey, 'SESSIONS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.SESSIONS)
          .orderBy('createdAt', 'desc')
          .limit(limit)
          .get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'SESSIONS');
        return result;
      } catch (err) {
        console.error('[DB] SESSION.getAll error:', err);
        return [];
      }
    },
    
    async byLec(lecId, limit = 30) {
      const cacheKey = `sessions_lec_${lecId}`;
      const cached = CACHE.get(cacheKey, 'SESSIONS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.SESSIONS)
          .where('lecFbId', '==', lecId)
          .orderBy('createdAt', 'desc')
          .limit(limit)
          .get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'SESSIONS');
        return result;
      } catch (err) {
        console.error('[DB] SESSION.byLec error:', err);
        return [];
      }
    },
    
    async update(sessionId, data) {
      await fs().collection(CONFIG.COLLECTIONS.SESSIONS).doc(sessionId).update(data);
      CACHE.invalidate(`session_${sessionId}`);
      CACHE.invalidate('sessions_all');
    },
    
    async addSid(sessionId, studentId) {
      await fs().collection(CONFIG.COLLECTIONS.SESSIONS).doc(sessionId).collection('sids').doc(studentId).set({ timestamp: Date.now() });
    },
    
    async hasSid(sessionId, studentId) {
      const doc = await fs().collection(CONFIG.COLLECTIONS.SESSIONS).doc(sessionId).collection('sids').doc(studentId).get();
      return doc.exists;
    },
    
    async addDevice(sessionId, deviceId) {
      const sanitizedId = String(deviceId).replace(/[.#$[\]/]/g, '_');
      await fs().collection(CONFIG.COLLECTIONS.SESSIONS).doc(sessionId).collection('devs').doc(sanitizedId).set({ timestamp: Date.now() });
    },
    
    async pushRecord(sessionId, record) {
      const recordId = `${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      await fs().collection(CONFIG.COLLECTIONS.SESSIONS).doc(sessionId).collection('records').doc(recordId).set(record);
      await fs().collection(CONFIG.COLLECTIONS.SESSIONS).doc(sessionId).update({
        totalCheckins: firebase.firestore.FieldValue.increment(1)
      });
      CACHE.invalidate(`session_${sessionId}`);
      return recordId;
    }
  };
  
  // ==================== ENROLLMENT OPERATIONS ====================
  
  const ENROLLMENT = {
    async getAll() {
      const cacheKey = 'enrollments_all';
      const cached = CACHE.get(cacheKey, 'ENROLLMENTS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.ENROLLMENTS).limit(100).get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'ENROLLMENTS');
        return result;
      } catch (err) {
        console.error('[DB] ENROLLMENT.getAll error:', err);
        return [];
      }
    },
    
    async getStudentEnrollments(studentId) {
      const cacheKey = `enrollments_student_${studentId}`;
      const cached = CACHE.get(cacheKey, 'ENROLLMENTS');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.ENROLLMENTS)
          .where('studentId', '==', studentId)
          .limit(50)
          .get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'ENROLLMENTS');
        return result;
      } catch (err) {
        console.error('[DB] ENROLLMENT.getStudentEnrollments error:', err);
        return [];
      }
    }
  };
  
  // ==================== COURSE OPERATIONS ====================
  
  const COURSE = {
    async getAllForLecturer(lecId) {
      const cacheKey = `courses_lec_${lecId}`;
      const cached = CACHE.get(cacheKey, 'COURSES');
      if (cached !== null) return cached;
      
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.COURSES)
          .where('lecId', '==', lecId)
          .limit(50)
          .get();
        const result = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        CACHE.set(cacheKey, result, 'COURSES');
        return result;
      } catch (err) {
        console.error('[DB] COURSE.getAllForLecturer error:', err);
        return [];
      }
    },
    
    async get(lecId, courseCode, year, semester) {
      const courseId = `${lecId}_${courseCode}_${year}_${semester}`;
      const cacheKey = `course_${courseId}`;
      const cached = CACHE.get(cacheKey, 'COURSES');
      if (cached !== null) return cached;
      
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.COURSES).doc(courseId).get();
        const result = doc.exists ? { id: doc.id, ...doc.data() } : null;
        CACHE.set(cacheKey, result, 'COURSES');
        return result;
      } catch (err) {
        console.error('[DB] COURSE.get error:', err);
        return null;
      }
    }
  };
  
  // ==================== DEVICE REGISTRATION OPERATIONS ====================
  
  const DEVICE_REGISTRATION = {
    async registerDevice(studentId, deviceFingerprint, deviceInfo = {}) {
      try {
        const sanitizedFingerprint = String(deviceFingerprint).replace(/[.#$[\]/]/g, '_');
        const deviceData = {
          deviceFingerprint: deviceFingerprint,
          registeredAt: Date.now(),
          lastUsed: Date.now(),
          userAgent: deviceInfo.userAgent || navigator.userAgent,
          deviceName: deviceInfo.deviceName || navigator.platform || 'Unknown',
          isPrimary: true
        };
        
        const existingDevice = await fs().collection(CONFIG.COLLECTIONS.STUDENTS)
          .doc(studentId)
          .collection('devices')
          .doc(sanitizedFingerprint)
          .get();
        
        if (!existingDevice.exists) {
          await fs().collection(CONFIG.COLLECTIONS.STUDENTS)
            .doc(studentId)
            .collection('devices')
            .doc(sanitizedFingerprint)
            .set(deviceData);
        }
        
        await fs().collection(CONFIG.COLLECTIONS.STUDENTS)
          .doc(studentId)
          .update({
            primaryDeviceFingerprint: sanitizedFingerprint,
            lastDeviceCheck: Date.now()
          });
        
        CACHE.invalidate(`student_${studentId}`);
        return true;
      } catch (err) {
        console.error('[DB] DEVICE_REGISTRATION.registerDevice error:', err);
        return false;
      }
    },
    
    async getDevice(studentId, deviceFingerprint) {
      try {
        const sanitizedFingerprint = String(deviceFingerprint).replace(/[.#$[\]/]/g, '_');
        const doc = await fs().collection(CONFIG.COLLECTIONS.STUDENTS)
          .doc(studentId)
          .collection('devices')
          .doc(sanitizedFingerprint)
          .get();
        return doc.exists ? { id: doc.id, ...doc.data() } : null;
      } catch (err) {
        console.error('[DB] DEVICE_REGISTRATION.getDevice error:', err);
        return null;
      }
    },
    
    async getAllDevices(studentId) {
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.STUDENTS)
          .doc(studentId)
          .collection('devices')
          .get();
        return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      } catch (err) {
        console.error('[DB] DEVICE_REGISTRATION.getAllDevices error:', err);
        return [];
      }
    },
    
    async unregisterDevice(studentId, deviceFingerprint) {
      try {
        const sanitizedFingerprint = String(deviceFingerprint).replace(/[.#$[\]/]/g, '_');
        await fs().collection(CONFIG.COLLECTIONS.STUDENTS)
          .doc(studentId)
          .collection('devices')
          .doc(sanitizedFingerprint)
          .delete();
        CACHE.invalidate(`student_${studentId}`);
        return true;
      } catch (err) {
        console.error('[DB] DEVICE_REGISTRATION.unregisterDevice error:', err);
        return false;
      }
    },
    
    async updateDeviceLastUsed(studentId, deviceFingerprint) {
      try {
        const sanitizedFingerprint = String(deviceFingerprint).replace(/[.#$[\]/]/g, '_');
        await fs().collection(CONFIG.COLLECTIONS.STUDENTS)
          .doc(studentId)
          .collection('devices')
          .doc(sanitizedFingerprint)
          .update({ lastUsed: Date.now() });
        return true;
      } catch (err) {
        console.error('[DB] DEVICE_REGISTRATION.updateDeviceLastUsed error:', err);
        return false;
      }
    }
  };
  
  // ==================== BIOMETRIC RESET OPERATIONS ====================
  
  const BIOMETRIC_RESET = {
    async get(token) {
      try {
        const doc = await fs().collection(CONFIG.COLLECTIONS.BIOMETRIC_RESETS).doc(token).get();
        return doc.exists ? { id: doc.id, ...doc.data() } : null;
      } catch (err) {
        console.error('[DB] BIOMETRIC_RESET.get error:', err);
        return null;
      }
    },
    
    async set(token, data) {
      await fs().collection(CONFIG.COLLECTIONS.BIOMETRIC_RESETS).doc(token).set(data);
    },
    
    async update(token, data) {
      await fs().collection(CONFIG.COLLECTIONS.BIOMETRIC_RESETS).doc(token).update(data);
    }
  };
  
  // ==================== NOTIFICATION OPERATIONS ====================
  
  const NOTIFICATION = {
    async getForUser(role, userId, limit = 30) {
      try {
        const snapshot = await fs().collection(CONFIG.COLLECTIONS.NOTIFICATIONS)
          .doc(role)
          .collection(userId)
          .orderBy('timestamp', 'desc')
          .limit(limit)
          .get();
        return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      } catch (err) {
        console.error('[DB] NOTIFICATION.getForUser error:', err);
        return [];
      }
    },
    
    async add(role, userId, notification) {
      const notificationId = `${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      await fs().collection(CONFIG.COLLECTIONS.NOTIFICATIONS)
        .doc(role)
        .collection(userId)
        .doc(notificationId)
        .set({
          ...notification,
          id: notificationId,
          createdAt: Date.now()
        });
      return notificationId;
    },
    
    async markAsRead(role, userId, notificationId) {
      await fs().collection(CONFIG.COLLECTIONS.NOTIFICATIONS)
        .doc(role)
        .collection(userId)
        .doc(notificationId)
        .update({ read: true, readAt: Date.now() });
    }
  };
  
  // ==================== CACHE MANAGEMENT ====================
  
  function clearCache() {
    CACHE.clear();
  }
  
  function getCacheStats() {
    return {
      size: CACHE.data.size,
      keys: Array.from(CACHE.data.keys()).slice(0, 10)
    };
  }
  
  console.log('[DB] Initializing with collections:', CONFIG.COLLECTIONS);
  
  return {
    get,
    set,
    update,
    remove,
    listen,
    STUDENTS,
    LEC,
    TA,
    CA,
    UID,
    BACKUP,
    SESSION,
    ENROLLMENT,
    COURSE,
    DEVICE_REGISTRATION,
    BIOMETRIC_RESET,
    NOTIFICATION,
    clearCache,
    getCacheStats,
    CACHE
  };
})();

window.DB = DB;
console.log('[DB] Firestore layer loaded with aggressive caching and quota protection');
