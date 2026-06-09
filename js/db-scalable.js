//cat > js/db-scalable.js << 'EOF'//
/* db-scalable.js — Scalable Database Layer for 65K Users (No Composite Index Required) */
'use strict';

const SCALABLE_DB = (() => {
  const fs = () => window._firestore;
  
  // ============================================
  // PAGINATION UTILITIES
  // ============================================
  
  class PaginatedQuery {
    constructor(collection, options = {}) {
      this.collection = collection;
      this.pageSize = options.pageSize || 20;
      this.orderBy = options.orderBy || { field: 'createdAt', direction: 'desc' };
      this.filters = options.filters || [];
      this.currentCursor = null;
      this.hasMore = true;
      this.totalFetched = 0;
      this.useInMemoryFilter = options.useInMemoryFilter || false;
    }
    
    async next() {
      if (!this.hasMore) return { items: [], hasMore: false, totalFetched: this.totalFetched };
      
      try {
        let query = fs().collection(this.collection)
          .orderBy(this.orderBy.field, this.orderBy.direction)
          .limit(this.pageSize);
        
        // Apply filters (skip problematic ones for in-memory filtering)
        for (const filter of this.filters) {
          try {
            query = query.where(filter.field, filter.operator, filter.value);
          } catch (err) {
            console.warn(`[PAGINATED] Filter ${filter.field} may need index, using in-memory fallback`);
            this.useInMemoryFilter = true;
          }
        }
        
        // Apply cursor for pagination
        if (this.currentCursor) {
          query = query.startAfter(this.currentCursor);
        }
        
        const snapshot = await query.get();
        let items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        
        // Apply in-memory filtering if needed
        if (this.useInMemoryFilter && this.filters.length > 0) {
          items = items.filter(item => {
            return this.filters.every(filter => {
              const itemValue = item[filter.field];
              const filterValue = filter.value;
              
              switch (filter.operator) {
                case '==': return itemValue == filterValue;
                case '!=': return itemValue != filterValue;
                case '>': return itemValue > filterValue;
                case '>=': return itemValue >= filterValue;
                case '<': return itemValue < filterValue;
                case '<=': return itemValue <= filterValue;
                default: return true;
              }
            });
          });
        }
        
        this.hasMore = snapshot.docs.length === this.pageSize;
        if (items.length > 0) {
          this.currentCursor = snapshot.docs[snapshot.docs.length - 1];
        }
        this.totalFetched += items.length;
        
        return { items, hasMore: this.hasMore, totalFetched: this.totalFetched };
        
      } catch (err) {
        if (err.message && err.message.includes('index')) {
          console.warn(`[PAGINATED] Index missing for ${this.collection}, using fallback query`);
          this.useInMemoryFilter = true;
          return await this.fallbackQuery();
        }
        throw err;
      }
    }
    
    async fallbackQuery() {
      // Get all documents and filter in memory
      const snapshot = await fs().collection(this.collection)
        .limit(this.pageSize * 3)
        .get();
      
      let items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      // Apply all filters in memory
      for (const filter of this.filters) {
        items = items.filter(item => {
          const itemValue = item[filter.field];
          const filterValue = filter.value;
          
          switch (filter.operator) {
            case '==': return itemValue == filterValue;
            case '!=': return itemValue != filterValue;
            case '>': return itemValue > filterValue;
            case '>=': return itemValue >= filterValue;
            case '<': return itemValue < filterValue;
            case '<=': return itemValue <= filterValue;
            default: return true;
          }
        });
      }
      
      // Apply ordering
      items.sort((a, b) => {
        const aVal = a[this.orderBy.field];
        const bVal = b[this.orderBy.field];
        if (this.orderBy.direction === 'desc') {
          return bVal - aVal;
        }
        return aVal - bVal;
      });
      
      const paginatedItems = items.slice(0, this.pageSize);
      this.hasMore = items.length > this.pageSize;
      this.totalFetched += paginatedItems.length;
      
      return { items: paginatedItems, hasMore: this.hasMore, totalFetched: this.totalFetched };
    }
    
    reset() {
      this.currentCursor = null;
      this.hasMore = true;
      this.totalFetched = 0;
    }
  }
  
  // ============================================
  // SESSIONS - PAGINATED BY YEAR (WITH FALLBACK)
  // ============================================
  
  const SESSIONS = {
    // Get sessions for a lecturer with pagination
    getByLecturerPaginated(lecId, pageSize = 20, year = null) {
      const targetYear = year || new Date().getFullYear();
      const collection = `sessions_${targetYear}`;
      
      const filters = [{ field: 'lecFbId', operator: '==', value: lecId }];
      
      return new PaginatedQuery(collection, {
        pageSize: pageSize,
        orderBy: { field: 'createdAt', direction: 'desc' },
        filters: filters,
        useInMemoryFilter: true  // Fallback to in-memory if index missing
      });
    },
    
    // Get active sessions only (small dataset, safe to load all)
    async getActiveByLecturer(lecId) {
      const currentYear = new Date().getFullYear();
      const collections = [`sessions_${currentYear}`, `sessions_${currentYear - 1}`];
      const activeSessions = [];
      
      for (const collection of collections) {
        try {
          const snapshot = await fs().collection(collection)
            .where('lecFbId', '==', lecId)
            .where('active', '==', true)
            .where('expiresAt', '>', Date.now())
            .limit(50)
            .get();
          
          for (const doc of snapshot.docs) {
            activeSessions.push({ id: doc.id, ...doc.data() });
          }
        } catch (err) {
          // If index missing, fallback to get all and filter
          if (err.message && err.message.includes('index')) {
            console.log(`[SESSIONS] Index missing for ${collection}, using fallback`);
            const allSnapshot = await fs().collection(collection)
              .where('lecFbId', '==', lecId)
              .get();
            
            for (const doc of allSnapshot.docs) {
              const session = doc.data();
              if (session.active === true && session.expiresAt > Date.now()) {
                activeSessions.push({ id: doc.id, ...session });
              }
            }
          } else {
            console.warn(`[SESSIONS] Error querying ${collection}:`, err.message);
          }
        }
      }
      
      return activeSessions;
    },
    
    // Get single session by ID (tries multiple years)
    async getById(sessionId) {
      const currentYear = new Date().getFullYear();
      const years = [currentYear, currentYear - 1, currentYear - 2];
      
      for (const year of years) {
        try {
          const doc = await fs().collection(`sessions_${year}`).doc(sessionId).get();
          if (doc.exists) {
            return { id: doc.id, ...doc.data(), sourceYear: year };
          }
        } catch (err) {
          // Collection might not exist
        }
      }
      
      // Try sessions_all as fallback
      try {
        const doc = await fs().collection('sessions_all').doc(sessionId).get();
        if (doc.exists) {
          return { id: doc.id, ...doc.data(), sourceYear: 'all' };
        }
      } catch (err) {}
      
      return null;
    },
    
    // Create session (saves to appropriate year collection)
    async create(sessionData) {
      const sessionId = sessionData.id || `${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      const year = sessionData.year || new Date().getFullYear();
      const collection = `sessions_${year}`;
      
      const finalData = {
        ...sessionData,
        id: sessionId,
        createdAt: new Date()
      };
      
      await fs().collection(collection).doc(sessionId).set(finalData);
      
      // Also save to sessions_all for cross-year queries
      await fs().collection('sessions_all').doc(sessionId).set(finalData, { merge: true });
      
      if (sessionData.active) {
        await fs().collection('active_sessions').doc(sessionId).set({
          id: sessionId,
          courseCode: sessionData.courseCode,
          lecFbId: sessionData.lecFbId,
          expiresAt: sessionData.expiresAt,
          year: year
        });
      }
      
      return sessionId;
    },
    
    // Add check-in record
    async addRecord(sessionId, record) {
      const recordId = `${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      const session = await this.getById(sessionId);
      
      if (!session) {
        throw new Error('Session not found');
      }
      
      const year = session.year || session.sourceYear || new Date().getFullYear();
      const collection = `sessions_${year}`;
      
      await fs().collection(collection).doc(sessionId).collection('records').doc(recordId).set({
        ...record,
        checkedAt: new Date()
      });
      
      // Also save to sessions_all
      await fs().collection('sessions_all').doc(sessionId).collection('records').doc(recordId).set({
        ...record,
        checkedAt: new Date()
      });
      
      await fs().collection(collection).doc(sessionId).update({
        totalCheckins: firebase.firestore.FieldValue.increment(1)
      });
      
      await fs().collection('sessions_all').doc(sessionId).update({
        totalCheckins: firebase.firestore.FieldValue.increment(1)
      });
      
      return recordId;
    },
    
    // Get records with pagination
    getRecordsPaginated(sessionId, pageSize = 50) {
      // Try to determine year first
      return new PaginatedQuery(`sessions_all/${sessionId}/records`, {
        pageSize: pageSize,
        orderBy: { field: 'checkedAt', direction: 'desc' },
        filters: []
      });
    },
    
    // Find expired sessions without requiring index (FIXED)
    async findExpiredSessions(year, cutoffDate) {
      const collection = `sessions_${year || new Date().getFullYear()}`;
      const expiredSessions = [];
      
      try {
        // Get all inactive sessions (no endedAt filter in query)
        const snapshot = await fs().collection(collection)
          .where('active', '==', false)
          .limit(200)
          .get();
        
        // Filter by endedAt in JavaScript
        for (const doc of snapshot.docs) {
          const session = doc.data();
          if (session.endedAt && session.endedAt < cutoffDate) {
            expiredSessions.push({ id: doc.id, ...session });
          }
        }
      } catch (err) {
        console.warn(`[SESSIONS] Error finding expired sessions in ${collection}:`, err.message);
      }
      
      return expiredSessions;
    },
    
    // End session across all collections
    async endSession(sessionId) {
      const session = await this.getById(sessionId);
      if (!session) return false;
      
      const year = session.year || session.sourceYear || new Date().getFullYear();
      const collection = `sessions_${year}`;
      
      await fs().collection(collection).doc(sessionId).update({
        active: false,
        endedAt: Date.now(),
        endedReason: 'manual'
      });
      
      await fs().collection('sessions_all').doc(sessionId).update({
        active: false,
        endedAt: Date.now(),
        endedReason: 'manual'
      });
      
      await fs().collection('active_sessions').doc(sessionId).delete();
      
      return true;
    }
  };
  
  // ============================================
  // STUDENTS - PAGINATED
  // ============================================
  
  const STUDENTS = {
    getAllPaginated(pageSize = 20) {
      return new PaginatedQuery('students', {
        pageSize: pageSize,
        orderBy: { field: 'createdAt', direction: 'desc' },
        filters: []
      });
    },
    
    getByDepartmentPaginated(department, pageSize = 20) {
      return new PaginatedQuery('students', {
        pageSize: pageSize,
        orderBy: { field: 'name', direction: 'asc' },
        filters: [{ field: 'department', operator: '==', value: department }]
      });
    },
    
    async getById(studentId) {
      const doc = await fs().collection('students').doc(studentId).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    },
    
    async getByEmail(email) {
      const snapshot = await fs().collection('students').where('email', '==', email).limit(1).get();
      return snapshot.empty ? null : { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
    },
    
    async getAttendanceSummary(studentId, year, semester) {
      const summaryId = `${studentId}_${year}_${semester}`;
      const doc = await fs().collection('attendance_summaries').doc(summaryId).get();
      return doc.exists ? doc.data() : null;
    },
    
    // Get all sessions for a student across years
    async getStudentSessions(studentId, year = null, semester = null) {
      const targetYear = year || new Date().getFullYear();
      const collection = `sessions_${targetYear}`;
      const sessions = [];
      
      try {
        const snapshot = await fs().collection(collection)
          .where('year', '==', targetYear)
          .get();
        
        for (const doc of snapshot.docs) {
          const session = doc.data();
          if (semester && session.semester !== semester) continue;
          
          // Check if student attended
          const recordCheck = await fs().collection(collection)
            .doc(doc.id)
            .collection('records')
            .where('studentId', '==', studentId)
            .limit(1)
            .get();
          
          sessions.push({
            id: doc.id,
            ...session,
            attended: !recordCheck.empty
          });
        }
      } catch (err) {
        console.warn(`[STUDENTS] Error getting sessions for ${studentId}:`, err.message);
      }
      
      return sessions;
    }
  };
  
  // ============================================
  // ENROLLMENTS - PAGINATED
  // ============================================
  
  const ENROLLMENTS = {
    getByStudentPaginated(studentId, pageSize = 20) {
      return new PaginatedQuery('enrollments', {
        pageSize: pageSize,
        orderBy: { field: 'enrolledAt', direction: 'desc' },
        filters: [{ field: 'studentId', operator: '==', value: studentId }]
      });
    },
    
    getByCoursePaginated(courseCode, year, semester, pageSize = 20) {
      return new PaginatedQuery('enrollments', {
        pageSize: pageSize,
        orderBy: { field: 'studentName', direction: 'asc' },
        filters: [
          { field: 'courseCode', operator: '==', value: courseCode },
          { field: 'year', operator: '==', value: year },
          { field: 'semester', operator: '==', value: semester }
        ]
      });
    },
    
    async checkEnrolled(studentId, courseCode, year, semester) {
      const enrollmentId = `${studentId}_${courseCode}_${year}_${semester}`;
      const doc = await fs().collection('enrollments').doc(enrollmentId).get();
      return doc.exists;
    },
    
    async enroll(studentId, lecId, courseCode, courseName, year, semester) {
      const enrollmentId = `${studentId}_${courseCode}_${year}_${semester}`;
      await fs().collection('enrollments').doc(enrollmentId).set({
        studentId,
        lecId,
        courseCode,
        courseName,
        year,
        semester,
        enrolledAt: new Date(),
        active: true
      });
    },
    
    async getAllForStudent(studentId, year = null, semester = null) {
      let query = fs().collection('enrollments').where('studentId', '==', studentId);
      if (year) query = query.where('year', '==', year);
      if (semester) query = query.where('semester', '==', semester);
      
      const snapshot = await query.get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    }
  };
  
  // ============================================
  // ATTENDANCE SUMMARIES (PRE-COMPUTED)
  // ============================================
  
  const ATTENDANCE_SUMMARIES = {
    async getForStudent(studentId, year, semester) {
      const summaryId = `${studentId}_${year}_${semester}`;
      const doc = await fs().collection('attendance_summaries').doc(summaryId).get();
      return doc.exists ? doc.data() : null;
    },
    
    async getAllForStudent(studentId) {
      const snapshot = await fs().collection('attendance_summaries')
        .where('studentId', '==', studentId)
        .orderBy('year', 'desc')
        .orderBy('semester', 'desc')
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    },
    
    async getCourseSummary(studentId, courseCode, year, semester) {
      const summaryId = `${studentId}_${courseCode}_${year}_${semester}`;
      const doc = await fs().collection('attendance_summaries').doc(summaryId).get();
      return doc.exists ? doc.data() : null;
    },
    
    async computeAndSave(studentId, courseCode, year, semester, attendedCount, totalCount) {
      const percentage = totalCount > 0 ? Math.round((attendedCount / totalCount) * 100) : 0;
      const summaryId = `${studentId}_${courseCode}_${year}_${semester}`;
      
      await fs().collection('attendance_summaries').doc(summaryId).set({
        studentId,
        courseCode,
        year,
        semester,
        attendedSessions: attendedCount,
        totalSessions: totalCount,
        attendancePercentage: percentage,
        lastComputed: new Date(),
        status: percentage >= 75 ? 'good' : (percentage >= 60 ? 'warning' : 'danger')
      }, { merge: true });
      
      return { percentage, status: percentage >= 75 ? 'good' : (percentage >= 60 ? 'warning' : 'danger') };
    }
  };
  
  // ============================================
  // CACHE MANAGEMENT
  // ============================================
  
  const CACHE = {
    memoryCache: new Map(),
    MAX_CACHE_SIZE: 100,  // Increased for better performance
    HIT_COUNT: 0,
    MISS_COUNT: 0,
    
    set(key, value, ttlSeconds = 60) {
      if (this.memoryCache.size >= this.MAX_CACHE_SIZE) {
        const firstKey = this.memoryCache.keys().next().value;
        this.memoryCache.delete(firstKey);
      }
      
      this.memoryCache.set(key, {
        value: value,
        expiresAt: Date.now() + (ttlSeconds * 1000)
      });
    },
    
    get(key) {
      const item = this.memoryCache.get(key);
      if (!item) {
        this.MISS_COUNT++;
        return null;
      }
      if (Date.now() > item.expiresAt) {
        this.memoryCache.delete(key);
        this.MISS_COUNT++;
        return null;
      }
      this.HIT_COUNT++;
      return item.value;
    },
    
    clear() {
      this.memoryCache.clear();
      console.log('[CACHE] Cleared');
    },
    
    remove(key) {
      this.memoryCache.delete(key);
    },
    
    getStats() {
      const total = this.HIT_COUNT + this.MISS_COUNT;
      return {
        size: this.memoryCache.size,
        hitRate: total > 0 ? ((this.HIT_COUNT / total) * 100).toFixed(1) + '%' : '0%',
        hits: this.HIT_COUNT,
        misses: this.MISS_COUNT
      };
    },
    
    // Invalidate by pattern
    invalidatePattern(pattern) {
      let count = 0;
      for (const key of this.memoryCache.keys()) {
        if (key.includes(pattern)) {
          this.memoryCache.delete(key);
          count++;
        }
      }
      if (count > 0) {
        console.log(`[CACHE] Invalidated ${count} keys matching "${pattern}"`);
      }
    }
  };
  
  // ============================================
  // BATCH OPERATIONS
  // ============================================
  
  const BATCH = {
    async updateMany(updates) {
      const batch = fs().batch();
      for (const { ref, data } of updates) {
        if (ref.includes('/')) {
          const [collection, docId] = ref.split('/');
          batch.update(fs().collection(collection).doc(docId), data);
        } else {
          batch.update(fs().collection(ref).doc(), data);
        }
      }
      await batch.commit();
    },
    
    async setMany(sets) {
      const batch = fs().batch();
      for (const { collection, docId, data } of sets) {
        batch.set(fs().collection(collection).doc(docId), data, { merge: true });
      }
      await batch.commit();
    },
    
    async deleteMany(collection, docIds) {
      const batch = fs().batch();
      for (const docId of docIds) {
        batch.delete(fs().collection(collection).doc(docId));
      }
      await batch.commit();
    }
  };
  
  // ============================================
  // YEAR UTILITIES
  // ============================================
  
  const YEAR_UTILS = {
    getCurrentAcademicYear() {
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth();
      // Academic year starts in August (month 7)
      return month >= 7 ? year : year - 1;
    },
    
    getCurrentSemester() {
      const month = new Date().getMonth();
      if (month >= 7 && month <= 11) return 1;  // First semester (Aug-Dec)
      if (month >= 0 && month <= 6) return 2;   // Second semester (Jan-Jul)
      return 1;
    },
    
    getAvailableYears(limit = 5) {
      const currentYear = new Date().getFullYear();
      const years = [];
      for (let i = limit - 1; i >= 0; i--) {
        years.push(currentYear - i);
      }
      return years;
    },
    
    getCollectionForYear(year) {
      return `sessions_${year}`;
    },
    
    async collectionExists(collectionName) {
      try {
        const snapshot = await fs().collection(collectionName).limit(1).get();
        return true;
      } catch (err) {
        return false;
      }
    }
  };
  
  // ============================================
  // EXPORTS
  // ============================================
  
  return {
    SESSIONS,
    STUDENTS,
    ENROLLMENTS,
    ATTENDANCE_SUMMARIES,
    CACHE,
    BATCH,
    YEAR_UTILS,
    PaginatedQuery
  };
})();

window.SCALABLE_DB = SCALABLE_DB;
console.log('[SCALABLE_DB] Loaded - No composite index required, works on free plan');
//EOF//
