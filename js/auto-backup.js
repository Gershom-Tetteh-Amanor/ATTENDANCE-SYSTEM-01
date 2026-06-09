/* auto-backup.js — Professional Automatic Backup System */
'use strict';

const AUTO_BACKUP = (() => {
  
  // ============================================
  // CONFIGURATION
  // ============================================
  const CONFIG = {
    BACKUP_INTERVAL: 60 * 60 * 1000,  // 1 hour
    BACKUP_ID: 'system_backup'
  };
  
  // ============================================
  // STATE
  // ============================================
  let backupTimer = null;
  let isRunning = false;
  let isBackupInProgress = false;
  
  // ============================================
  // CREATE BACKUP (Overwrites existing)
  // ============================================
  
  async function createBackup(isManual = false) {
    if (isBackupInProgress) {
      console.log('[AUTO_BACKUP] Backup already in progress');
      return null;
    }
    
    isBackupInProgress = true;
    const backupType = isManual ? 'Manual' : 'Auto';
    console.log(`[AUTO_BACKUP] ${backupType} backup started...`);
    const startTime = performance.now();
    
    try {
      const user = await AUTH.getSession();
      if (!user) return null;
      
      const isSuperAdmin = user?.role === 'superAdmin';
      const isCoAdmin = user?.role === 'coAdmin';
      
      if (!isSuperAdmin && !isCoAdmin) return null;
      
      let data = {};
      
      if (isSuperAdmin) {
        const [sessions, students, lecturers, tas, cas, enrollments] = await Promise.all([
          DB.SESSION.getAll().catch(() => []),
          DB.STUDENTS.getAll().catch(() => []),
          DB.LEC.getAll().catch(() => []),
          DB.TA.getAll().catch(() => []),
          DB.CA.getAll().catch(() => []),
          DB.ENROLLMENT.getAll().catch(() => [])
        ]);
        
        data = {
          backupId: CONFIG.BACKUP_ID,
          backupType: backupType,
          createdAt: Date.now(),
          createdAtHuman: new Date().toLocaleString(),
          createdBy: user?.name || user?.email,
          role: 'superAdmin',
          stats: {
            sessions: sessions.length,
            students: students.length,
            lecturers: lecturers.length,
            tas: tas.length,
            coAdmins: cas.length,
            enrollments: enrollments.length,
            total: sessions.length + students.length + lecturers.length + tas.length + cas.length + enrollments.length
          },
          sessions, students, lecturers, tas, coAdmins: cas, enrollments
        };
        
      } else if (isCoAdmin && user.department) {
        const allLecturers = await DB.LEC.getAll().catch(() => []);
        const deptLecturers = allLecturers.filter(l => l.department === user.department);
        const deptLecturerIds = deptLecturers.map(l => l.id);
        
        const allSessions = await DB.SESSION.getAll().catch(() => []);
        const deptSessions = allSessions.filter(s => deptLecturerIds.includes(s.lecFbId));
        
        const allEnrollments = await DB.ENROLLMENT.getAll().catch(() => []);
        const deptEnrollments = allEnrollments.filter(e => deptLecturerIds.includes(e.lecId));
        
        data = {
          backupId: CONFIG.BACKUP_ID,
          backupType: backupType,
          createdAt: Date.now(),
          createdAtHuman: new Date().toLocaleString(),
          createdBy: user?.name || user?.email,
          role: 'coAdmin',
          department: user.department,
          stats: {
            lecturers: deptLecturers.length,
            sessions: deptSessions.length,
            enrollments: deptEnrollments.length,
            total: deptLecturers.length + deptSessions.length + deptEnrollments.length
          },
          lecturers: deptLecturers,
          sessions: deptSessions,
          enrollments: deptEnrollments
        };
      } else {
        return null;
      }
      
      await DB.BACKUP.save(CONFIG.BACKUP_ID, data);
      
      localStorage.setItem('backup_last_time', Date.now().toString());
      localStorage.setItem('backup_last_time_human', new Date().toLocaleString());
      localStorage.setItem('backup_last_records', data.stats?.total || 0);
      localStorage.setItem('backup_last_type', backupType);
      
      console.log(`[AUTO_BACKUP] ${backupType} backup completed: ${data.stats?.total} records`);
      return data;
      
    } catch (err) {
      console.error('[AUTO_BACKUP] Backup failed:', err);
      return null;
    } finally {
      isBackupInProgress = false;
    }
  }
  
  // ============================================
  // GET BACKUP INFO
  // ============================================
  
  async function getBackupInfo() {
    const backup = await DB.BACKUP.get(CONFIG.BACKUP_ID);
    return {
      exists: !!backup,
      lastBackup: backup?.createdAtHuman || localStorage.getItem('backup_last_time_human') || 'Never',
      records: backup?.stats?.total || parseInt(localStorage.getItem('backup_last_records') || '0'),
      type: backup?.backupType || localStorage.getItem('backup_last_type') || '—'
    };
  }
  
  // ============================================
  // AUTO BACKUP SCHEDULER
  // ============================================
  
  function startAutoBackup() {
    if (isRunning) return;
    console.log('[AUTO_BACKUP] Auto backup started (hourly)');
    isRunning = true;
    
    setTimeout(() => createBackup(false), 5000);
    backupTimer = setInterval(() => createBackup(false), CONFIG.BACKUP_INTERVAL);
  }
  
  // ============================================
  // MANUAL BACKUP
  // ============================================
  
  async function manualBackup() {
    const result = await createBackup(true);
    if (result) {
      await MODAL.success('Backup Complete', `Backup created with ${result.stats?.total.toLocaleString()} records.`);
    } else {
      await MODAL.error('Backup Failed', 'Please try again.');
    }
    return result;
  }
  
  // ============================================
  // SHOW BACKUP STATUS (PROFESSIONAL MODAL)
  // ============================================
  
  async function showBackupStatus() {
    const user = await AUTH.getSession();
    const isAdmin = user?.role === 'superAdmin' || user?.role === 'coAdmin';
    
    if (!isAdmin) {
      await MODAL.alert('Access Denied', 'Administrators only.', { icon: '🔒' });
      return;
    }
    
    const info = await getBackupInfo();
    
    // Calculate next backup time (top of next hour)
    const now = new Date();
    const nextBackup = new Date(now);
    nextBackup.setHours(now.getHours() + 1, 0, 0, 0);
    const nextBackupHuman = nextBackup.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    const html = `
      <div style="min-width: 400px;">
        <table style="width: 100%; border-collapse: collapse; margin: 10px 0;">
          <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 10px 0;"><strong>Last Backup</strong></td>
            <td style="padding: 10px 0; text-align: right;">${info.lastBackup}</td>
          </tr>
          <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 10px 0;"><strong>Records</strong></td>
            <td style="padding: 10px 0; text-align: right;">${info.records.toLocaleString()}</td>
          </tr>
          <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 10px 0;"><strong>Type</strong></td>
            <td style="padding: 10px 0; text-align: right;">${info.type}</td>
          </tr>
          <tr>
            <td style="padding: 10px 0;"><strong>Next Auto</strong></td>
            <td style="padding: 10px 0; text-align: right;">${nextBackupHuman}</td>
          </tr>
        </table>
        
        <div style="display: flex; gap: 12px; margin-top: 20px;">
          <button class="btn btn-ug" onclick="AUTO_BACKUP.manualBackup()" style="flex: 1;">📀 Backup Now</button>
          <button class="btn btn-secondary" onclick="AUTO_BACKUP.downloadBackup()" style="flex: 1;">📥 Download</button>
        </div>
      </div>
    `;
    
    await MODAL.alert('System Backup', html, { icon: '💾', btnLabel: 'Close', width: '450px' });
  }
  
  // ============================================
  // DOWNLOAD BACKUP
  // ============================================
  
  async function downloadBackup() {
    const backup = await DB.BACKUP.get(CONFIG.BACKUP_ID);
    if (!backup) {
      await MODAL.alert('No Backup', 'Create a backup first.');
      return;
    }
    
    const filename = `UG_Backup_${new Date(backup.createdAt).toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    
    await MODAL.success('Downloaded', `Backup saved as ${filename}`);
  }
  
  // ============================================
  // INITIALIZATION
  // ============================================
  
  let initialized = false;
  
  async function init() {
    if (initialized) return;
    const user = await AUTH.getSession();
    if (user?.role === 'superAdmin' || user?.role === 'coAdmin') {
      const backup = await DB.BACKUP.get(CONFIG.BACKUP_ID);
      if (!backup) await createBackup(false);
      startAutoBackup();
    }
    initialized = true;
  }
  
  // ============================================
  // EXPORTS
  // ============================================
  
  return {
    init,
    manualBackup,
    showBackupStatus,
    downloadBackup,
    getBackupInfo
  };
})();

window.AUTO_BACKUP = AUTO_BACKUP;
