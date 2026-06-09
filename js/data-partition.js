//cat > js/data-partition.js << 'EOF'//
/* data-partition.js — Data Partitioning & Archival for 65K Users */
'use strict';

const DATA_PARTITION = (() => {
  const fs = () => window._firestore;
  
  // ============================================
  // CONFIGURATION
  // ============================================
  
  const CONFIG = {
    // How long to keep sessions in active collection (days)
    ACTIVE_SESSIONS_RETENTION_DAYS: 30,
    
    // Shard sessions by academic year
    CURRENT_YEAR: new Date().getFullYear(),
    
    // Batch size for archival operations
    ARCHIVAL_BATCH_SIZE: 100,
    
    // Collections
    COLLECTIONS: {
      SESSIONS_ACTIVE: 'sessions_active',
      SESSIONS_ARCHIVE: (year) => `sessions_archive_${year}`,
      ATTENDANCE_SUMMARIES: 'attendance_summaries',
      STUDENT_ATTENDANCE: 'student_attendance'
    }
  };
  
  // ============================================
  // SESSION SHARDING
  // ============================================
  
  class SessionShard {
    constructor(sessionId, year) {
      this.sessionId = sessionId;
      this.year = year || new Date().getFullYear();
      this.collection = `sessions_${this.year}`;
    }
    
    async save(sessionData) {
      const docRef = fs().collection(this.collection).doc(this.sessionId);
      await docRef.set({
        ...sessionData,
        shardedAt: new Date(),
        year: this.year
      });
      return docRef;
    }
    
    async get() {
      const doc = await fs().collection(this.collection).doc(this.sessionId).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    }
    
    async update(data) {
      await fs().collection(this.collection).doc(this.sessionId).update(data);
    }
    
    async delete() {
      await fs().collection(this.collection).doc(this.sessionId).delete();
    }
    
    async addRecord(record) {
      const recordId = `${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      await fs().collection(this.collection)
        .doc(this.sessionId)
        .collection('records')
        .doc(recordId)
        .set({
          ...record,
          checkedAt: new Date()
        });
      
      await fs().collection(this.collection).doc(this.sessionId).update({
        totalCheckins: firebase.firestore.FieldValue.increment(1),
        lastCheckinAt: new Date()
      });
      
      return recordId;
    }
    
    async getRecords(limit = 100) {
      const snapshot = await fs().collection(this.collection)
        .doc(this.sessionId)
        .collection('records')
        .orderBy('checkedAt', 'desc')
        .limit(limit)
        .get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    }
  }
  
  // ============================================
  // SESSION FACTORY - Routes to correct shard
  // ============================================
  
  const SessionFactory = {
    async getSession(sessionId, year = null) {
      if (!year) {
        // Try current year first
        const currentYear = new Date().getFullYear();
        let shard = new SessionShard(sessionId, currentYear);
        let session = await shard.get();
        if (session) return session;
        
        // Try previous years
        for (let y = currentYear - 1; y >= 2024; y--) {
          shard = new SessionShard(sessionId, y);
          session = await shard.get();
          if (session) return { ...session, archivedYear: y };
        }
        return null;
      }
      
      const shard = new SessionShard(sessionId, year);
      return await shard.get();
    },
    
    createSession(sessionId, sessionData) {
      const year = sessionData.year || new Date().getFullYear();
      const shard = new SessionShard(sessionId, year);
      return shard.save(sessionData);
    },
    
    getSessionsByYear(year, limit = 100) {
      const collection = `sessions_${year}`;
      return fs().collection(collection)
        .orderBy('createdAt', 'desc')
        .limit(limit)
        .get();
    },
    
    getSessionsByLecturer(lecId, year, limit = 50) {
      const collection = `sessions_${year}`;
      return fs().collection(collection)
        .where('lecFbId', '==', lecId)
        .orderBy('createdAt', 'desc')
        .limit(limit)
        .get();
    }
  };
  
  // ============================================
  // ARCHIVAL SYSTEM - FIXED: No composite index required
  // ============================================
  
  const ArchivalSystem = {
    // Check for sessions to archive - FIXED: removed endedAt from query
    async findExpiredSessions() {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - CONFIG.ACTIVE_SESSIONS_RETENTION_DAYS);
      
      const currentYear = new Date().getFullYear();
      const collections = [`sessions_${currentYear}`];
      
      // Also check previous year
      if (currentYear > 2024) {
        collections.push(`sessions_${currentYear - 1}`);
      }
      
      // Also check sessions_all if it exists
      collections.push('sessions_all');
      
      const expiredSessions = [];
      
      for (const collection of collections) {
        try {
          // Check if collection exists (ignore if not)
          let snapshot;
          try {
            // FIXED: Only filter by active, NOT by endedAt (avoids composite index)
            snapshot = await fs().collection(collection)
              .where('active', '==', false)
              .limit(100)
              .get();
          } catch (err) {
            // Collection might not exist, skip silently
            if (err.message.includes('does not exist') || err.code === 'not-found') {
              continue;
            }
            throw err;
          }
          
          for (const doc of snapshot.docs) {
            const sessionData = doc.data();
            // Filter by endedAt in JavaScript instead of Firestore query
            if (sessionData.endedAt && sessionData.endedAt < cutoffDate) {
              expiredSessions.push({
                id: doc.id,
                data: sessionData,
                sourceCollection: collection
              });
            }
          }
        } catch (err) {
          // Skip collections that don't exist or have permission issues
          if (err.message && (err.message.includes('does not exist') || err.message.includes('permission'))) {
            continue;
          }
          console.warn(`[ARCHIVAL] Error checking ${collection}:`, err.message);
        }
      }
      
      console.log(`[ARCHIVAL] Found ${expiredSessions.length} expired sessions`);
      return expiredSessions;
    },
    
    // Archive a single session
    async archiveSession(session) {
      // Determine archive year from endedAt or createdAt
      let archiveYear;
      if (session.data.endedAt) {
        archiveYear = new Date(session.data.endedAt).getFullYear();
      } else if (session.data.createdAt) {
        archiveYear = new Date(session.data.createdAt).getFullYear();
      } else {
        archiveYear = new Date().getFullYear();
      }
      
      const archiveCollection = `sessions_archive_${archiveYear}`;
      const archiveId = `${session.id}_${Date.now()}`;
      
      try {
        // Copy to archive
        await fs().collection(archiveCollection).doc(archiveId).set({
          ...session.data,
          archivedAt: new Date(),
          originalId: session.id,
          archiveReason: 'auto_expiry',
          originalCollection: session.sourceCollection
        });
        
        // Copy all records to archive
        const recordsSnapshot = await fs().collection(session.sourceCollection)
          .doc(session.id)
          .collection('records')
          .get();
        
        const batch = fs().batch();
        for (const recordDoc of recordsSnapshot.docs) {
          const archiveRecordRef = fs().collection(archiveCollection)
            .doc(archiveId)
            .collection('records')
            .doc(recordDoc.id);
          batch.set(archiveRecordRef, recordDoc.data());
        }
        await batch.commit();
        
        // Delete from active collection
        await fs().collection(session.sourceCollection).doc(session.id).delete();
        
        // Delete from active_sessions if present
        const activeRef = fs().collection('active_sessions').doc(session.id);
        const activeDoc = await activeRef.get();
        if (activeDoc.exists) {
          await activeRef.delete();
        }
        
        console.log(`[ARCHIVAL] Archived session ${session.id} to ${archiveCollection}`);
        return { archived: true, archiveId, archiveYear };
        
      } catch (err) {
        console.error(`[ARCHIVAL] Failed to archive ${session.id}:`, err.message);
        return { archived: false, error: err.message };
      }
    },
    
    // Run full archival process
    async runArchival() {
      console.log('[ARCHIVAL] Starting archival process...');
      const startTime = Date.now();
      
      const expiredSessions = await this.findExpiredSessions();
      
      if (expiredSessions.length === 0) {
        console.log('[ARCHIVAL] No expired sessions found');
        return { archived: 0, message: 'No expired sessions', duration: Date.now() - startTime };
      }
      
      let archivedCount = 0;
      let failedCount = 0;
      
      for (const session of expiredSessions) {
        const result = await this.archiveSession(session);
        if (result.archived) {
          archivedCount++;
        } else {
          failedCount++;
        }
        
        if (archivedCount % 10 === 0 && archivedCount > 0) {
          console.log(`[ARCHIVAL] Archived ${archivedCount}/${expiredSessions.length} sessions`);
        }
      }
      
      console.log(`[ARCHIVAL] Completed. Archived ${archivedCount} sessions, ${failedCount} failed, in ${Date.now() - startTime}ms`);
      return { archived: archivedCount, total: expiredSessions.length, failed: failedCount, duration: Date.now() - startTime };
    }
  };
  
  // ============================================
  // ATTENDANCE SUMMARIES (Pre-computed)
  // ============================================
  
  const AttendanceSummarizer = {
    // Compute attendance for a student in a course
    async computeStudentCourseAttendance(studentId, courseCode, year, semester) {
      const sessionShards = [`sessions_${year}`];
      if (year > 2024) sessionShards.push(`sessions_${year - 1}`);
      
      let totalSessions = 0;
      let attendedSessions = 0;
      
      for (const shard of sessionShards) {
        try {
          const sessionsSnapshot = await fs().collection(shard)
            .where('courseCode', '==', courseCode)
            .where('year', '==', year)
            .where('semester', '==', semester)
            .get();
          
          for (const sessionDoc of sessionsSnapshot.docs) {
            totalSessions++;
            const recordsSnapshot = await fs().collection(shard)
              .doc(sessionDoc.id)
              .collection('records')
              .where('studentId', '==', studentId)
              .limit(1)
              .get();
            
            if (!recordsSnapshot.empty) attendedSessions++;
          }
        } catch (err) {
          // Collection might not exist
          console.warn(`[ATTENDANCE] Could not query ${shard}:`, err.message);
        }
      }
      
      const percentage = totalSessions > 0 ? Math.round((attendedSessions / totalSessions) * 100) : 0;
      
      const summary = {
        studentId,
        courseCode,
        year,
        semester,
        totalSessions,
        attendedSessions,
        percentage,
        lastComputed: new Date()
      };
      
      const summaryId = `${studentId}_${courseCode}_${year}_${semester}`;
      await fs().collection(CONFIG.COLLECTIONS.ATTENDANCE_SUMMARIES).doc(summaryId).set(summary, { merge: true });
      
      return summary;
    },
    
    // Get student's attendance summary (cached)
    async getStudentAttendance(studentId, year, semester) {
      const summaryId = `${studentId}_${year}_${semester}`;
      const doc = await fs().collection(CONFIG.COLLECTIONS.STUDENT_ATTENDANCE).doc(summaryId).get();
      
      if (doc.exists && this.isSummaryFresh(doc.data())) {
        return doc.data();
      }
      
      // Compute fresh summary
      return await this.computeStudentYearAttendance(studentId, year, semester);
    },
    
    async computeStudentYearAttendance(studentId, year, semester) {
      const enrollmentsSnapshot = await fs().collection('enrollments')
        .where('studentId', '==', studentId)
        .where('year', '==', year)
        .where('semester', '==', semester)
        .get();
      
      const courseSummaries = [];
      for (const enrollmentDoc of enrollmentsSnapshot.docs) {
        const enrollment = enrollmentDoc.data();
        const summary = await this.computeStudentCourseAttendance(
          studentId,
          enrollment.courseCode,
          year,
          semester
        );
        courseSummaries.push(summary);
      }
      
      const totalSessions = courseSummaries.reduce((sum, c) => sum + c.totalSessions, 0);
      const totalAttended = courseSummaries.reduce((sum, c) => sum + c.attendedSessions, 0);
      const overallPercentage = totalSessions > 0 ? Math.round((totalAttended / totalSessions) * 100) : 0;
      
      const yearSummary = {
        studentId,
        year,
        semester,
        courses: courseSummaries,
        totalSessions,
        totalAttended,
        overallPercentage,
        lastComputed: new Date()
      };
      
      await fs().collection(CONFIG.COLLECTIONS.STUDENT_ATTENDANCE).doc(`${studentId}_${year}_${semester}`).set(yearSummary, { merge: true });
      
      return yearSummary;
    },
    
    isSummaryFresh(summary) {
      const oneDay = 24 * 60 * 60 * 1000;
      return summary && (new Date() - new Date(summary.lastComputed)) < oneDay;
    }
  };
  
  // ============================================
  // YEARLY DATA CLEANUP
  // ============================================
  
  const YearlyCleanup = {
    // Get storage usage by year
    async getStorageByYear() {
      const currentYear = new Date().getFullYear();
      const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1];
      const stats = {};
      
      for (const year of years) {
        const collection = `sessions_${year}`;
        try {
          const snapshot = await fs().collection(collection).get();
          let totalDocs = 0;
          let totalRecords = 0;
          
          for (const doc of snapshot.docs) {
            totalDocs++;
            const recordsSnapshot = await fs().collection(collection).doc(doc.id).collection('records').get();
            totalRecords += recordsSnapshot.size;
          }
          
          stats[year] = { sessions: totalDocs, records: totalRecords };
        } catch (err) {
          stats[year] = { sessions: 0, records: 0, error: err.message };
        }
      }
      
      return stats;
    },
    
    // Archive entire year (run at end of academic year)
    async archiveYear(year) {
      const sourceCollection = `sessions_${year}`;
      const archiveCollection = `sessions_archive_${year}`;
      
      try {
        const sessionsSnapshot = await fs().collection(sourceCollection).get();
        const batch = fs().batch();
        let batchCount = 0;
        let archivedCount = 0;
        
        for (const doc of sessionsSnapshot.docs) {
          const archiveId = `${doc.id}_archived`;
          batch.set(fs().collection(archiveCollection).doc(archiveId), {
            ...doc.data(),
            archivedAt: new Date(),
            originalId: doc.id,
            archiveReason: 'year_end_archival'
          });
          
          batchCount++;
          archivedCount++;
          
          if (batchCount >= 500) {
            await batch.commit();
            batchCount = 0;
          }
        }
        
        if (batchCount > 0) {
          await batch.commit();
        }
        
        console.log(`[CLEANUP] Archived ${archivedCount} sessions from ${year}`);
        return { archived: archivedCount, year };
        
      } catch (err) {
        console.error(`[CLEANUP] Failed to archive ${year}:`, err.message);
        return { archived: 0, year, error: err.message };
      }
    }
  };
  
  // ============================================
  // AUTO-CLEANUP SCHEDULER
  // ============================================
  
  let cleanupInterval = null;
  
  function startAutoCleanup(intervalHours = 24) {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
  }
  
  // Calculate time until next 2 AM
  const now = new Date();
  const nextRun = new Date();
  nextRun.setHours(2, 0, 0, 0); // 2 AM
  if (nextRun <= now) {
    nextRun.setDate(nextRun.getDate() + 1);
  }
  
  const delay = nextRun - now;
  
  setTimeout(() => {
    ArchivalSystem.runArchival().catch(err => {
      console.warn('[CLEANUP] Archival failed:', err.message);
    });
    
    // Then run every 24 hours
    cleanupInterval = setInterval(() => {
      ArchivalSystem.runArchival().catch(err => {
        console.warn('[CLEANUP] Archival failed:', err.message);
      });
    }, 24 * 60 * 60 * 1000);
  }, delay);
}
    
    // Then run on schedule
    cleanupInterval = setInterval(() => {
      ArchivalSystem.runArchival().catch(err => {
        console.warn('[CLEANUP] Scheduled archival failed:', err.message);
      });
    }, intervalHours * 60 * 60 * 1000);
    
    console.log(`[CLEANUP] Auto-cleanup scheduled every ${intervalHours} hours`);
  }
  
  function stopAutoCleanup() {
    if (cleanupInterval) {
      clearInterval(cleanupInterval);
      cleanupInterval = null;
      console.log('[CLEANUP] Auto-cleanup stopped');
    }
  }
  
  // ============================================
  // EXPORTS
  // ============================================
  
  return {
    SessionShard,
    SessionFactory,
    ArchivalSystem,
    AttendanceSummarizer,
    YearlyCleanup,
    startAutoCleanup,
    stopAutoCleanup,
    CONFIG
  };
})();

window.DATA_PARTITION = DATA_PARTITION;
console.log('[DATA_PARTITION] Loaded - Data partitioning active (no composite index required)');
//EOF//
