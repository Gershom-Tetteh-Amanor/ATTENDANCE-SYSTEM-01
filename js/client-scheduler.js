//cat > js/client-scheduler.js << 'EOF'//
/* client-scheduler.js — Client-side task scheduler */
'use strict';

const TASK_SCHEDULER = (() => {
    
    let running = false;
    let lastRunDate = null;
    
    function shouldRunToday(taskName) {
        const lastRun = localStorage.getItem(`last_run_${taskName}`);
        if (!lastRun) return true;
        const lastRunDate = new Date(parseInt(lastRun));
        const today = new Date();
        return lastRunDate.getDate() !== today.getDate() ||
               lastRunDate.getMonth() !== today.getMonth() ||
               lastRunDate.getFullYear() !== today.getFullYear();
    }
    
    function markRun(taskName) {
        localStorage.setItem(`last_run_${taskName}`, Date.now().toString());
    }
    
    // ============================================
    // TASK 1: Archive old sessions (mark as archived)
    // ============================================
    
    async function archiveOldSessions() {
        if (!shouldRunToday('archive')) {
            console.log('[SCHEDULER] Archive already ran today, skipping');
            return { archived: 0, skipped: true };
        }
        
        console.log('[SCHEDULER] Running session archival...');
        
        try {
            const cutoffDate = new Date();
            cutoffDate.setDate(cutoffDate.getDate() - 30);
            
            const expiredSnapshot = await firebase.firestore().collection('sessions')
                .where('active', '==', false)
                .where('endedAt', '<', cutoffDate)
                .where('archived', '==', false)
                .limit(20)
                .get();
            
            let archivedCount = 0;
            
            for (const doc of expiredSnapshot.docs) {
                await doc.ref.update({
                    archived: true,
                    archivedAt: new Date(),
                    archivedBy: 'scheduler'
                });
                archivedCount++;
            }
            
            markRun('archive');
            console.log(`[SCHEDULER] Archived ${archivedCount} sessions`);
            return { archived: archivedCount };
            
        } catch (error) {
            // Silent fail - don't spam console
            if (error.code !== 'permission-denied') {
                console.warn('[SCHEDULER] Archive error:', error.message);
            }
            return { archived: 0, error: error.message };
        }
    }
    
    // ============================================
    // TASK 2: Clean up empty sessions
    // ============================================
    
    async function cleanupEmptySessions() {
        if (!shouldRunToday('cleanup')) {
            console.log('[SCHEDULER] Cleanup already ran today, skipping');
            return { deleted: 0, skipped: true };
        }
        
        console.log('[SCHEDULER] Running empty session cleanup...');
        
        try {
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
            
            const emptySessions = await firebase.firestore().collection('sessions')
                .where('totalCheckins', '==', 0)
                .where('createdAt', '<', sevenDaysAgo)
                .where('deleted', '==', false)
                .limit(20)
                .get();
            
            let deletedCount = 0;
            for (const doc of emptySessions.docs) {
                await doc.ref.update({
                    active: false,
                    deleted: true,
                    deletedAt: new Date(),
                    deletedReason: 'empty_session'
                });
                deletedCount++;
            }
            
            markRun('cleanup');
            console.log(`[SCHEDULER] Cleaned up ${deletedCount} empty sessions`);
            return { deleted: deletedCount };
            
        } catch (error) {
            if (error.code !== 'permission-denied') {
                console.warn('[SCHEDULER] Cleanup error:', error.message);
            }
            return { deleted: 0, error: error.message };
        }
    }
    
    // ============================================
    // TASK 3: Pre-compute attendance summaries
    // ============================================
    
    async function precomputeAttendanceSummaries() {
        if (!shouldRunToday('summaries')) {
            console.log('[SCHEDULER] Summaries already ran today, skipping');
            return { computed: 0, skipped: true };
        }
        
        console.log('[SCHEDULER] Running attendance summary precomputation...');
        
        try {
            const now = new Date();
            const year = now.getFullYear();
            const month = now.getMonth();
            const semester = month >= 7 ? 1 : 2;
            
            const activeStudents = await firebase.firestore().collection('students')
                .limit(30)
                .get();
            
            let computedCount = 0;
            
            for (const studentDoc of activeStudents.docs) {
                const studentId = studentDoc.id;
                
                const enrollments = await firebase.firestore().collection('enrollments')
                    .where('studentId', '==', studentId)
                    .where('year', '==', year)
                    .where('semester', '==', semester)
                    .get();
                
                for (const enrollmentDoc of enrollments.docs) {
                    const enrollment = enrollmentDoc.data();
                    const { courseCode, year, semester } = enrollment;
                    
                    const sessionsSnapshot = await firebase.firestore().collection('sessions')
                        .where('courseCode', '==', courseCode)
                        .where('year', '==', year)
                        .where('semester', '==', semester)
                        .get();
                    
                    let totalSessions = 0;
                    let attendedSessions = 0;
                    
                    for (const sessionDoc of sessionsSnapshot.docs) {
                        totalSessions++;
                        const recordsSnapshot = await sessionDoc.ref.collection('records')
                            .where('studentId', '==', studentId)
                            .limit(1)
                            .get();
                        
                        if (!recordsSnapshot.empty) attendedSessions++;
                    }
                    
                    const percentage = totalSessions > 0 ? Math.round((attendedSessions / totalSessions) * 100) : 0;
                    
                    const summaryId = `${studentId}_${courseCode}_${year}_${semester}`;
                    await firebase.firestore().collection('attendance_summaries').doc(summaryId).set({
                        studentId,
                        courseCode,
                        year,
                        semester,
                        totalSessions,
                        attendedSessions,
                        percentage,
                        lastComputed: new Date()
                    }, { merge: true });
                    
                    computedCount++;
                }
            }
            
            markRun('summaries');
            console.log(`[SCHEDULER] Computed ${computedCount} attendance summaries`);
            return { computed: computedCount };
            
        } catch (error) {
            if (error.code !== 'permission-denied') {
                console.warn('[SCHEDULER] Precomputation error:', error.message);
            }
            return { computed: 0, error: error.message };
        }
    }
    
    // ============================================
    // START SCHEDULER
    // ============================================
    
    async function start() {
        if (running) {
            console.log('[SCHEDULER] Already running');
            return;
        }
        
        running = true;
        console.log('[SCHEDULER] Starting task scheduler...');
        
        // Run tasks
        await archiveOldSessions();
        await cleanupEmptySessions();
        await precomputeAttendanceSummaries();
        
        // Set up interval to check for tasks hourly
        setInterval(async () => {
            await archiveOldSessions();
            await precomputeAttendanceSummaries();
        }, 60 * 60 * 1000);
        
        console.log('[SCHEDULER] Task scheduler running');
    }
    
    // ============================================
    // MANUAL TRIGGERS
    // ============================================
    
    async function manualArchive() {
        return await archiveOldSessions();
    }
    
    async function manualCleanup() {
        return await cleanupEmptySessions();
    }
    
    async function manualSummaries() {
        return await precomputeAttendanceSummaries();
    }
    
    // ============================================
    // EXPORTS
    // ============================================
    
    return {
        start,
        manualArchive,
        manualCleanup,
        manualSummaries,
        isRunning: () => running
    };
})();

window.TASK_SCHEDULER = TASK_SCHEDULER;
console.log('[TASK_SCHEDULER] Loaded');
//EOF//
