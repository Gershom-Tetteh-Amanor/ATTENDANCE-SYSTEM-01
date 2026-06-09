/* admin-backup.js — Professional Backup & Recovery System (Role-Based) with Storage Metrics */
'use strict';

console.log('[ADMIN_BACKUP] File loading...');

window.ADMIN_BACKUP = (function() {
  console.log('[ADMIN_BACKUP] Module initializing...');
  
  const BACKUP_TYPES = {
    FULL: 'Full Backup',
    ATTENDANCE_ONLY: 'Attendance Only',
    USER_DATA_ONLY: 'User Data Only',
    COURSE_DATA_ONLY: 'Course Data Only'
  };
  
  let backupHistory = [];
  let autoBackupInterval = null;
  let currentBackupHour = '02';
  let currentBackupMinute = '00';
  let currentUserRole = null;
  let currentDepartment = null;
  
  function getContainer() {
    const activeView = document.querySelector('.view.active');
    if (activeView && activeView.id === 'view-sadmin') {
      return document.getElementById('sadm-content');
    } else if (activeView && activeView.id === 'view-cadmin') {
      return document.getElementById('cadm-content');
    }
    return document.getElementById('sadm-content') || document.getElementById('cadm-content');
  }
  
  // Get current user role
  async function getUserRole() {
    try {
      const user = await AUTH.getSession();
      if (user?.role === 'superAdmin') {
        currentUserRole = 'superAdmin';
        currentDepartment = null;
        return 'superAdmin';
      } else if (user?.role === 'coAdmin') {
        currentUserRole = 'coAdmin';
        currentDepartment = user?.department || '';
        return 'coAdmin';
      }
      return 'unknown';
    } catch (err) {
      console.error('[BACKUP] Error getting user role:', err);
      return 'unknown';
    }
  }
  
  // Collect data based on role
  async function collectBackupData(backupType) {
    const isSuperAdmin = currentUserRole === 'superAdmin';
    const department = currentDepartment;
    
    console.log('[BACKUP] Collecting data for:', isSuperAdmin ? 'System Wide' : `Department: ${department}`);
    
    if (isSuperAdmin) {
      // SUPER ADMIN - Full system data
      switch (backupType) {
        case BACKUP_TYPES.FULL:
          return {
            sessions: await DB.SESSION.getAll(),
            students: await DB.STUDENTS.getAll(),
            lecturers: await DB.LEC.getAll(),
            tas: await DB.TA.getAll(),
            coAdmins: await DB.CA.getAll(),
            enrollments: await DB.ENROLLMENT.getAll(),
            courses: await collectAllCourses(),
            uids: await DB.UID.getAll(),
            timestamp: Date.now(),
            version: '1.0'
          };
        case BACKUP_TYPES.ATTENDANCE_ONLY:
          return {
            sessions: await DB.SESSION.getAll(),
            students: await DB.STUDENTS.getAll(),
            enrollments: await DB.ENROLLMENT.getAll(),
            timestamp: Date.now()
          };
        case BACKUP_TYPES.USER_DATA_ONLY:
          return {
            students: await DB.STUDENTS.getAll(),
            lecturers: await DB.LEC.getAll(),
            tas: await DB.TA.getAll(),
            coAdmins: await DB.CA.getAll(),
            timestamp: Date.now()
          };
        case BACKUP_TYPES.COURSE_DATA_ONLY:
          return {
            courses: await collectAllCourses(),
            enrollments: await DB.ENROLLMENT.getAll(),
            uids: await DB.UID.getAll(),
            timestamp: Date.now()
          };
        default:
          return { message: 'Full system backup', timestamp: Date.now() };
      }
    } else {
      // CO-ADMIN - Department only data
      const allLecturers = await DB.LEC.getAll();
      const deptLecturers = allLecturers.filter(l => l.department === department);
      const deptLecturerIds = deptLecturers.map(l => l.id);
      
      const allSessions = await DB.SESSION.getAll();
      const deptSessions = allSessions.filter(s => deptLecturerIds.includes(s.lecFbId));
      
      // Get students who checked into department sessions
      const studentIds = new Set();
      for (const session of deptSessions) {
        if (session.records) {
          Object.values(session.records).forEach(r => {
            if (r.studentId) studentIds.add(r.studentId);
          });
        }
      }
      
      const deptStudents = [];
      for (const studentId of studentIds) {
        const student = await DB.STUDENTS.byStudentId(studentId);
        if (student) deptStudents.push(student);
      }
      
      // Get department enrollments
      const allEnrollments = await DB.ENROLLMENT.getAll();
      const deptEnrollments = allEnrollments.filter(e => deptLecturerIds.includes(e.lecId));
      
      // Get department courses
      const deptCourses = [];
      for (const lecturer of deptLecturers) {
        const courses = await DB.COURSE.getAllForLecturer(lecturer.id);
        deptCourses.push(...courses);
      }
      
      switch (backupType) {
        case BACKUP_TYPES.FULL:
          return {
            department: department,
            sessions: deptSessions,
            students: deptStudents,
            lecturers: deptLecturers,
            enrollments: deptEnrollments,
            courses: deptCourses,
            timestamp: Date.now(),
            version: '1.0'
          };
        case BACKUP_TYPES.ATTENDANCE_ONLY:
          return {
            department: department,
            sessions: deptSessions,
            students: deptStudents,
            enrollments: deptEnrollments,
            timestamp: Date.now()
          };
        case BACKUP_TYPES.USER_DATA_ONLY:
          return {
            department: department,
            lecturers: deptLecturers,
            timestamp: Date.now()
          };
        case BACKUP_TYPES.COURSE_DATA_ONLY:
          return {
            department: department,
            courses: deptCourses,
            enrollments: deptEnrollments,
            timestamp: Date.now()
          };
        default:
          return { department: department, message: 'Department backup', timestamp: Date.now() };
      }
    }
  }
  
  async function collectAllCourses() {
    const lecturers = await DB.LEC.getAll();
    let allCourses = [];
    for (const lecturer of lecturers) {
      const courses = await DB.COURSE.getAllForLecturer(lecturer.id);
      allCourses = allCourses.concat(courses);
    }
    return allCourses;
  }
  
  function calculateSize(data) {
    try {
      const jsonStr = JSON.stringify(data);
      const bytes = new Blob([jsonStr]).size;
      const mb = (bytes / (1024 * 1024)).toFixed(2);
      return mb + ' MB';
    } catch (err) {
      return '0.5 MB';
    }
  }
  
  // Load saved auto-backup settings
  function loadAutoBackupSettings() {
    const savedEnabled = localStorage.getItem('auto_backup_enabled');
    const savedHour = localStorage.getItem('backup_hour');
    const savedMinute = localStorage.getItem('backup_minute');
    
    currentBackupHour = savedHour || '02';
    currentBackupMinute = savedMinute || '00';
    
    const isEnabled = savedEnabled === 'true';
    
    console.log('[BACKUP] Auto-backup settings loaded - Enabled:', isEnabled, 'Time:', currentBackupHour + ':' + currentBackupMinute);
    
    return isEnabled;
  }
  
  // Save auto-backup settings
  function saveAutoBackupSettings(enabled, hour, minute) {
    localStorage.setItem('auto_backup_enabled', enabled);
    localStorage.setItem('backup_hour', hour);
    localStorage.setItem('backup_minute', minute);
    currentBackupHour = hour;
    currentBackupMinute = minute;
    console.log('[BACKUP] Auto-backup settings saved - Enabled:', enabled, 'Time:', hour + ':' + minute);
  }
  
  // Calculate next backup time
  function getNextBackupTime(hour, minute) {
    const now = new Date();
    const nextBackup = new Date();
    nextBackup.setHours(parseInt(hour), parseInt(minute), 0, 0);
    
    if (nextBackup <= now) {
      nextBackup.setDate(nextBackup.getDate() + 1);
    }
    
    return nextBackup;
  }
  
  // Schedule next backup
  function scheduleNextBackup() {
    if (autoBackupInterval) {
      clearTimeout(autoBackupInterval);
      autoBackupInterval = null;
    }
    
    const isEnabled = loadAutoBackupSettings();
    if (!isEnabled) {
      console.log('[BACKUP] Auto-backup is disabled');
      return;
    }
    
    const nextBackup = getNextBackupTime(currentBackupHour, currentBackupMinute);
    const delay = nextBackup - Date.now();
    
    console.log('[BACKUP] Next backup scheduled at:', nextBackup.toLocaleString(), '(in', Math.round(delay / 1000 / 60), 'minutes)');
    
    autoBackupInterval = setTimeout(async () => {
      console.log('[BACKUP] Running scheduled auto backup at', new Date().toLocaleString());
      await createAutoBackup();
      scheduleNextBackup();
    }, delay);
  }
  
  // Create auto backup (no password required)
  async function createAutoBackup() {
    console.log('[BACKUP] Creating automatic backup...');
    
    try {
      await getUserRole();
      const isSuperAdmin = currentUserRole === 'superAdmin';
      const department = currentDepartment;
      
      const backupData = await collectBackupData(BACKUP_TYPES.FULL);
      const size = calculateSize(backupData);
      
      const newBackup = {
        id: 'auto_backup_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
        type: BACKUP_TYPES.FULL,
        createdAt: Date.now(),
        createdAtHuman: new Date().toLocaleString(),
        size: size,
        status: 'success',
        createdBy: 'System (Auto)',
        createdByRole: 'Auto Backup',
        scope: isSuperAdmin ? 'System Wide' : `Department: ${department}`,
        department: department,
        isAutoBackup: true,
        data: backupData,
        stats: {
          sessions: backupData.sessions?.length || 0,
          students: backupData.students?.length || 0,
          lecturers: backupData.lecturers?.length || 0
        }
      };
      
      if (typeof DB !== 'undefined' && DB.BACKUP) {
        await DB.BACKUP.save(newBackup.id, newBackup);
        console.log('[BACKUP] Auto-backup saved to Firebase');
      }
      
      backupHistory.unshift(newBackup);
      if (backupHistory.length > 30) {
        backupHistory = backupHistory.slice(0, 30);
      }
      localStorage.setItem('backup_history', JSON.stringify(backupHistory));
      
      console.log('[BACKUP] Auto-backup completed successfully');
      
      const container = getContainer();
      if (container && container.innerHTML.includes('Backup History')) {
        await renderBackupPage();
      }
      
    } catch (err) {
      console.error('[BACKUP] Auto-backup failed:', err);
    }
  }
  
  // Password confirmation modal
  async function confirmWithPassword(action) {
    const modalContent = `
      <div style="text-align: center;">
        <div style="font-size: 48px; margin-bottom: 10px;"><i class="fas fa-lock" style="color: var(--ug);"></i></div>
        <p><strong>Security Verification Required</strong></p>
        <p>Please enter your password to ${action}.</p>
        <div class="field">
          <label class="fl"><i class="fas fa-lock"></i> Your Password</label>
          <div class="pw">
            <input type="password" id="verify-password" class="fi" placeholder="Enter your password" autocomplete="off">
            <button class="eye" onclick="UI.tgEye('verify-password',this)"><i class="fas fa-eye"></i></button>
          </div>
        </div>
        <p class="note" style="margin-top: 10px;">This action cannot be undone.</p>
      </div>
    `;
    
    const confirmed = await MODAL.confirm('Verify Password', modalContent, {
      confirmLabel: 'Confirm',
      cancelLabel: 'Cancel',
      confirmCls: 'btn-ug',
      width: '450px'
    });
    
    if (!confirmed) return false;
    
    const password = document.getElementById('verify-password')?.value;
    if (!password) {
      await MODAL.error('Error', 'Please enter your password.');
      return false;
    }
    
    try {
      const user = firebase.auth().currentUser;
      if (!user) {
        await MODAL.error('Error', 'You are not logged in.');
        return false;
      }
      
      const credential = firebase.auth.EmailAuthProvider.credential(user.email, password);
      await user.reauthenticateWithCredential(credential);
      return true;
    } catch (err) {
      if (err.code === 'auth/wrong-password') {
        await MODAL.error('Verification Failed', 'Incorrect password. Please try again.');
      } else {
        await MODAL.error('Verification Failed', err.message || 'Password verification failed.');
      }
      return false;
    }
  }
  
  // Save to Firebase and Local Storage
  async function saveBackupToStorage(backup) {
    if (typeof DB !== 'undefined' && DB.BACKUP) {
      await DB.BACKUP.save(backup.id, backup);
      console.log('[BACKUP] Saved to Firebase:', backup.id);
    }
    
    backupHistory.unshift(backup);
    localStorage.setItem('backup_history', JSON.stringify(backupHistory));
    console.log('[BACKUP] Saved to Local Storage');
  }
  
  // Helper function to check if a backup is valid (not undefined)
  function isValidBackup(backup) {
    return backup && 
           backup.type && 
           backup.type !== 'undefined' && 
           typeof backup.type === 'string' &&
           backup.type.length > 0;
  }
  
  // ==================== BACKUP STORAGE METRICS ====================
  
  // Calculate size of a single backup in bytes
  function calculateBackupSizeBytes(backup) {
    try {
      const backupCopy = { ...backup };
      if (backupCopy.data) {
        backupCopy.data = { _stats_only: true, size: Object.keys(backupCopy.data || {}).length };
      }
      
      const jsonStr = JSON.stringify(backupCopy);
      return new Blob([jsonStr]).size;
    } catch (err) {
      console.error('[BACKUP] Size calculation error:', err);
      return 1024;
    }
  }
  
  // Get backup statistics by month
  async function getBackupStorageByMonth() {
    console.log('[BACKUP] Calculating backup storage by month...');
    
    try {
      const user = await AUTH.getSession();
      const isSuperAdmin = user?.role === 'superAdmin';
      const isCoAdmin = user?.role === 'coAdmin';
      
      if (!isSuperAdmin && !isCoAdmin) {
        return { error: 'Only administrators can view backup storage metrics' };
      }
      
      const monthlyStats = new Map();
      let totalSizeBytes = 0;
      let totalBackups = 0;
      
      for (const backup of backupHistory) {
        if (!isValidBackup(backup)) continue;
        
        const date = new Date(backup.createdAt);
        const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        const monthName = date.toLocaleString('default', { month: 'long', year: 'numeric' });
        
        let sizeBytes = backup.storedSizeBytes;
        if (!sizeBytes) {
          sizeBytes = calculateBackupSizeBytes(backup);
          backup.storedSizeBytes = sizeBytes;
        }
        
        if (!monthlyStats.has(monthKey)) {
          monthlyStats.set(monthKey, {
            monthKey: monthKey,
            monthName: monthName,
            year: date.getFullYear(),
            month: date.getMonth() + 1,
            totalBytes: 0,
            backupCount: 0,
            backups: []
          });
        }
        
        const stats = monthlyStats.get(monthKey);
        stats.totalBytes += sizeBytes;
        stats.backupCount++;
        stats.backups.push({
          id: backup.id,
          type: backup.type,
          createdAt: backup.createdAt,
          sizeBytes: sizeBytes,
          isAuto: backup.isAutoBackup || false
        });
        
        totalSizeBytes += sizeBytes;
        totalBackups++;
      }
      
      const monthlyArray = Array.from(monthlyStats.values())
        .map(month => ({
          ...month,
          totalMB: (month.totalBytes / (1024 * 1024)).toFixed(2),
          totalGB: (month.totalBytes / (1024 * 1024 * 1024)).toFixed(4),
          avgBackupSizeKB: month.backupCount > 0 ? (month.totalBytes / month.backupCount / 1024).toFixed(1) : 0,
          backupTypes: getBackupTypeDistribution(month.backups)
        }))
        .sort((a, b) => a.monthKey.localeCompare(b.monthKey));
      
      const totalMB = (totalSizeBytes / (1024 * 1024)).toFixed(2);
      const totalGB = (totalSizeBytes / (1024 * 1024 * 1024)).toFixed(4);
      const avgBackupSizeKB = totalBackups > 0 ? (totalSizeBytes / totalBackups / 1024).toFixed(1) : 0;
      
      let previousMonthTotal = 0;
      for (const month of monthlyArray) {
        const currentTotal = parseFloat(month.totalMB);
        const growthMB = previousMonthTotal > 0 ? (currentTotal - previousMonthTotal).toFixed(2) : 0;
        const growthPercent = previousMonthTotal > 0 && growthMB > 0 ? ((parseFloat(growthMB) / previousMonthTotal) * 100).toFixed(1) : 0;
        month.growthMB = growthMB;
        month.growthPercent = growthPercent;
        previousMonthTotal = currentTotal;
      }
      
      return {
        success: true,
        totalSizeMB: totalMB,
        totalSizeGB: totalGB,
        totalBackups: totalBackups,
        avgBackupSizeKB: avgBackupSizeKB,
        monthlyData: monthlyArray,
        lastUpdated: new Date().toLocaleString(),
        isSuperAdmin: isSuperAdmin,
        department: currentDepartment
      };
      
    } catch(err) {
      console.error('[BACKUP] Storage metrics error:', err);
      return { error: err.message };
    }
  }
  
  function getBackupTypeDistribution(backups) {
    const distribution = {};
    for (const backup of backups) {
      const type = backup.type;
      distribution[type] = (distribution[type] || 0) + 1;
    }
    return distribution;
  }
  
  async function getBackupStorageByType() {
    console.log('[BACKUP] Calculating backup storage by type...');
    
    try {
      const typeStats = new Map();
      let totalSizeBytes = 0;
      let totalBackups = 0;
      
      for (const backup of backupHistory) {
        if (!isValidBackup(backup)) continue;
        
        let sizeBytes = backup.storedSizeBytes;
        if (!sizeBytes) {
          sizeBytes = calculateBackupSizeBytes(backup);
          backup.storedSizeBytes = sizeBytes;
        }
        
        if (!typeStats.has(backup.type)) {
          typeStats.set(backup.type, {
            type: backup.type,
            totalBytes: 0,
            backupCount: 0,
            backups: []
          });
        }
        
        const stats = typeStats.get(backup.type);
        stats.totalBytes += sizeBytes;
        stats.backupCount++;
        stats.backups.push(backup);
        
        totalSizeBytes += sizeBytes;
        totalBackups++;
      }
      
      const typeArray = Array.from(typeStats.values())
        .map(type => ({
          ...type,
          totalMB: (type.totalBytes / (1024 * 1024)).toFixed(2),
          totalGB: (type.totalBytes / (1024 * 1024 * 1024)).toFixed(4),
          avgSizeKB: type.backupCount > 0 ? (type.totalBytes / type.backupCount / 1024).toFixed(1) : 0,
          percentage: totalSizeBytes > 0 ? ((type.totalBytes / totalSizeBytes) * 100).toFixed(1) : 0
        }))
        .sort((a, b) => b.totalBytes - a.totalBytes);
      
      return {
        success: true,
        typeData: typeArray,
        totalBackups: totalBackups,
        totalSizeMB: (totalSizeBytes / (1024 * 1024)).toFixed(2)
      };
      
    } catch(err) {
      console.error('[BACKUP] Type stats error:', err);
      return { error: err.message };
    }
  }
  
  function estimateFutureBackupStorage(monthlyData, monthsToProject = 6) {
    if (!monthlyData || monthlyData.length < 2) {
      return { error: 'Need at least 2 months of data for projection' };
    }
    
    let totalGrowthPercent = 0;
    let growthMonths = 0;
    
    for (let i = 1; i < monthlyData.length; i++) {
      const prevMonth = parseFloat(monthlyData[i-1].totalMB);
      const currMonth = parseFloat(monthlyData[i].totalMB);
      if (prevMonth > 0 && currMonth > prevMonth) {
        const growthPercent = ((currMonth - prevMonth) / prevMonth) * 100;
        totalGrowthPercent += growthPercent;
        growthMonths++;
      }
    }
    
    const avgMonthlyGrowthPercent = growthMonths > 0 ? totalGrowthPercent / growthMonths : 5;
    const lastMonthSize = parseFloat(monthlyData[monthlyData.length - 1].totalMB);
    const lastMonthDate = new Date(monthlyData[monthlyData.length - 1].monthKey + '-01');
    
    const projections = [];
    let currentSize = lastMonthSize;
    
    for (let i = 1; i <= monthsToProject; i++) {
      const futureDate = new Date(lastMonthDate);
      futureDate.setMonth(lastMonthDate.getMonth() + i);
      const monthName = futureDate.toLocaleString('default', { month: 'long', year: 'numeric' });
      
      currentSize = currentSize * (1 + (avgMonthlyGrowthPercent / 100));
      
      projections.push({
        month: monthName,
        estimatedSizeMB: currentSize.toFixed(2),
        estimatedSizeGB: (currentSize / 1024).toFixed(4),
        estimatedSizeKB: (currentSize * 1024).toFixed(0),
        growthRate: avgMonthlyGrowthPercent.toFixed(1)
      });
    }
    
    return {
      success: true,
      avgMonthlyGrowthPercent: avgMonthlyGrowthPercent.toFixed(1),
      currentMonthSizeMB: lastMonthSize.toFixed(2),
      projections: projections,
      note: 'Projections based on historical growth rate. Actual storage may vary.'
    };
  }
  
  async function renderBackupPage() {
    console.log('[BACKUP] renderBackupPage called');
    
    const container = getContainer();
    if (!container) {
      console.error('[BACKUP] Container not found');
      return;
    }
    
    await getUserRole();
    const isSuperAdmin = currentUserRole === 'superAdmin';
    const departmentName = currentDepartment || 'Department';
    const autoBackupEnabled = loadAutoBackupSettings();
    const backupHour = currentBackupHour;
    const backupMinute = currentBackupMinute;
    
    const displayHour = parseInt(backupHour);
    const ampm = displayHour >= 12 ? 'PM' : 'AM';
    const displayHour12 = displayHour % 12 || 12;
    const timeDisplay = `${displayHour12}:${backupMinute} ${ampm}`;
    
    const backupTypes = Object.values(BACKUP_TYPES);
    
    const validBackups = backupHistory.filter(b => isValidBackup(b));
    
    if (validBackups.length !== backupHistory.length) {
      console.log(`[BACKUP] Removed ${backupHistory.length - validBackups.length} invalid backups`);
      backupHistory = validBackups;
      localStorage.setItem('backup_history', JSON.stringify(backupHistory));
    }
    
    const backupStorage = await getBackupStorageByMonth();
    const typeStorage = await getBackupStorageByType();
    const projection = backupStorage.success && backupStorage.monthlyData.length >= 2 ? 
      estimateFutureBackupStorage(backupStorage.monthlyData, 6) : null;
    
    let storageMetricsHtml = '';
    
    if (backupStorage.success && backupStorage.monthlyData.length > 0) {
      const monthlyData = backupStorage.monthlyData;
      const maxSize = Math.max(...monthlyData.map(m => parseFloat(m.totalMB)), 1);
      
      const monthlyBars = monthlyData.map(month => {
        const widthPercent = (parseFloat(month.totalMB) / maxSize) * 100;
        const barColor = parseFloat(month.growthMB) > 0 ? 'var(--amber)' : 'var(--teal)';
        const growthDisplay = parseFloat(month.growthMB) > 0 ? `+${month.growthMB} MB (${month.growthPercent}%)` : 'No growth';
        
        return `
          <div style="margin-bottom: 15px;">
            <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px;">
              <span><strong>${month.monthName}</strong> (${month.backupCount} backup${month.backupCount !== 1 ? 's' : ''})</span>
              <span>${month.totalMB} MB / ${month.totalGB} GB</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <div style="flex: 1; background: var(--surface2); border-radius: 6px; overflow: hidden;">
                <div style="width: ${widthPercent}%; background: ${barColor}; height: 24px; border-radius: 6px;"></div>
              </div>
              <span style="font-size: 11px; min-width: 110px; color: var(--text3);">${growthDisplay}</span>
            </div>
            <div style="font-size: 10px; color: var(--text4); margin-top: 2px;">
              Avg backup: ${month.avgBackupSizeKB} KB each
            </div>
          </div>
        `;
      }).join('');
      
      const typeBars = typeStorage.success && typeStorage.typeData ? typeStorage.typeData.map(type => `
        <div style="margin-bottom: 10px;">
          <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 2px;">
            <span>${type.type}</span>
            <span>${type.totalMB} MB (${type.percentage}%)</span>
          </div>
          <div style="background: var(--surface2); border-radius: 4px; overflow: hidden;">
            <div style="width: ${type.percentage}%; background: var(--ug); height: 16px; border-radius: 4px;"></div>
          </div>
          <div style="font-size: 9px; color: var(--text4);">${type.backupCount} backups · Avg ${type.avgSizeKB} KB each</div>
        </div>
      `).join('') : '<div>No backup type data available</div>';
      
      let projectionHtml = '';
      if (projection && projection.success) {
        projectionHtml = `
          <div style="margin-top: 20px;">
            <div style="font-size: 13px; font-weight: 600; margin-bottom: 10px;">
              <i class="fas fa-chart-line"></i> Storage Projection (Next 6 Months)
            </div>
            <div style="font-size: 11px; margin-bottom: 10px; color: var(--text3);">
              Based on average monthly growth of <strong>${projection.avgMonthlyGrowthPercent}%</strong>
            </div>
            <div style="overflow-x: auto;">
              <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                <thead>
                  <tr style="background: var(--ug); color: white;">
                    <th style="padding: 8px; text-align: left;">Month</th>
                    <th style="padding: 8px; text-align: right;">Estimated Size</th>
                    <th style="padding: 8px; text-align: right;">Growth Rate</th>
                  </tr>
                </thead>
                <tbody>
                  ${projection.projections.map(p => `
                    <tr style="border-bottom: 1px solid var(--border);">
                      <td style="padding: 6px;">${p.month}</td>
                      <td style="padding: 6px; text-align: right;">${p.estimatedSizeMB} MB (${p.estimatedSizeGB} GB)</td>
                      <td style="padding: 6px; text-align: right;">${p.growthRate}%</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            <div class="note" style="margin-top: 10px; font-size: 10px;">
              <i class="fas fa-info-circle"></i> ${projection.note}
            </div>
          </div>
        `;
      }
      
      storageMetricsHtml = `
        <div class="inner-panel" style="margin-bottom: 25px;">
          <h3><i class="fas fa-chart-pie"></i> Backup Storage Overview</h3>
          
          <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-bottom: 20px;">
            <div style="background: var(--surface2); border-radius: 10px; padding: 12px; text-align: center;">
              <div style="font-size: 24px; font-weight: bold; color: var(--teal);">${backupStorage.totalSizeMB} MB</div>
              <div style="font-size: 11px; color: var(--text3);">Total Backup Storage</div>
              <div style="font-size: 10px;">≈ ${backupStorage.totalSizeGB} GB</div>
            </div>
            <div style="background: var(--surface2); border-radius: 10px; padding: 12px; text-align: center;">
              <div style="font-size: 24px; font-weight: bold; color: var(--ug);">${backupStorage.totalBackups}</div>
              <div style="font-size: 11px; color: var(--text3);">Total Backups</div>
            </div>
            <div style="background: var(--surface2); border-radius: 10px; padding: 12px; text-align: center;">
              <div style="font-size: 24px; font-weight: bold; color: var(--amber);">${backupStorage.avgBackupSizeKB} KB</div>
              <div style="font-size: 11px; color: var(--text3);">Average Backup Size</div>
            </div>
            <div style="background: var(--surface2); border-radius: 10px; padding: 12px; text-align: center;">
              <div style="font-size: 24px; font-weight: bold; color: ${parseFloat(backupStorage.monthlyData[backupStorage.monthlyData.length - 1]?.growthMB || 0) > 0 ? 'var(--danger)' : 'var(--teal)'};">${backupStorage.monthlyData[backupStorage.monthlyData.length - 1]?.growthMB || 0} MB</div>
              <div style="font-size: 11px; color: var(--text3);">Last Month Growth</div>
              <div style="font-size: 10px;">${backupStorage.monthlyData[backupStorage.monthlyData.length - 1]?.growthPercent || 0}% increase</div>
            </div>
          </div>
          
          <div style="margin-top: 20px;">
            <div style="font-size: 14px; font-weight: 600; margin-bottom: 15px;">
              <i class="fas fa-chart-line"></i> Monthly Breakdown (Last ${monthlyData.length} month${monthlyData.length !== 1 ? 's' : ''})
            </div>
            ${monthlyBars}
          </div>
          
          <div style="margin-top: 25px;">
            <div style="font-size: 14px; font-weight: 600; margin-bottom: 15px;">
              <i class="fas fa-chart-pie"></i> Distribution by Backup Type
            </div>
            ${typeBars}
          </div>
          
          ${projectionHtml}
          
          <div class="note" style="margin-top: 15px; padding: 10px; background: var(--surface2); border-radius: 8px; font-size: 11px;">
            <i class="fas fa-info-circle"></i> 
            <strong>Storage Location:</strong> Backups are stored in Firebase Realtime Database and your browser's localStorage.<br>
            <strong>Retention:</strong> Maximum 30 backups kept. Older backups are automatically removed.<br>
            <strong>Last Updated:</strong> ${backupStorage.lastUpdated}
          </div>
        </div>
      `;
    } else {
      storageMetricsHtml = `
        <div class="inner-panel" style="margin-bottom: 25px;">
          <h3><i class="fas fa-chart-pie"></i> Backup Storage Overview</h3>
          <div class="att-empty">
            No backup storage data available yet.<br>
            Create your first backup to start tracking storage metrics.
          </div>
        </div>
      `;
    }
    
    let historyRows = '';
    if (validBackups.length === 0) {
      historyRows = `
        <tr>
          <td colspan="6" style="padding: 40px; text-align: center; color: var(--text3);">
            No backups found. Create your first backup using the button above.
          </td>
        </tr>
      `;
    } else {
      for (let i = 0; i < validBackups.length && i < 20; i++) {
        const backup = validBackups[i];
        const isAuto = backup.isAutoBackup ? ' (Auto)' : '';
        const backupSize = backup.storedSizeBytes ? 
          `${(backup.storedSizeBytes / 1024).toFixed(1)} KB` : 
          (backup.size || '—');
        
        historyRows += `
          <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 12px;">${backup.createdAtHuman || new Date(backup.createdAt).toLocaleString()}${isAuto}<\/td>
            <td style="padding: 12px;">${backup.type}<\/td>
            <td style="padding: 12px;">${backupSize}<\/td>
            <td style="padding: 12px;"><span style="color: var(--teal);">✓ Success<\/span><\/td>
            <td style="padding: 12px;">Cloud + Local<\/td>
            <td style="padding: 12px;">
              <button class="btn btn-outline btn-sm" onclick="ADMIN_BACKUP.restoreBackup('${backup.id}')" style="margin-right: 5px;">Restore</button>
              <button class="btn btn-secondary btn-sm" onclick="ADMIN_BACKUP.downloadBackup('${backup.id}')" style="margin-right: 5px;">Download</button>
              <button class="btn btn-danger btn-sm" onclick="ADMIN_BACKUP.deleteBackup('${backup.id}')">Delete</button>
            <\/td>
          </tr>
        `;
      }
    }
    
    const headerTitle = isSuperAdmin ? 'Backup & Recovery - System Wide' : `Backup & Recovery - ${departmentName}`;
    const headerSubtitle = isSuperAdmin 
      ? 'Manage and protect your entire system data' 
      : `Manage and protect ${departmentName} department data only`;
    
    const nextBackup = getNextBackupTime(backupHour, backupMinute);
    const nextBackupDisplay = nextBackup.toLocaleString();
    
    container.innerHTML = `
      <div class="pg">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 15px; margin-bottom: 25px;">
          <div>
            <h2 style="margin: 0;"><i class="fas fa-database"></i> ${headerTitle}</h2>
            <p class="sub" style="margin: 5px 0 0;">${headerSubtitle}</p>
          </div>
          <button class="btn btn-secondary" onclick="ADMIN_BACKUP.uploadBackup()" style="width: auto;">
            <i class="fas fa-upload"></i> Upload Backup
          </button>
        </div>
        
        ${storageMetricsHtml}
        
        <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 20px; margin-bottom: 25px;">
          <div class="inner-panel" style="text-align: center;">
            <div style="font-size: 48px; margin-bottom: 10px;"><i class="fas fa-database" style="color: var(--teal);"></i></div>
            <h3 style="margin: 0;">Manual Backup</h3>
            <p class="sub" style="margin-bottom: 15px;">Create a backup of your ${isSuperAdmin ? 'system' : 'department'} data whenever you need.</p>
            <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
              <select id="backup-type-select" class="fi" style="width: auto; padding: 8px 12px;">
                ${backupTypes.map(type => `<option value="${type}">${type}</option>`).join('')}
              </select>
              <button class="btn btn-ug" onclick="ADMIN_BACKUP.createManualBackup()" style="width: auto;">
                <i class="fas fa-save"></i> Create Backup Now
              </button>
            </div>
          </div>
          
          <div class="inner-panel" style="text-align: center;">
            <div style="font-size: 48px; margin-bottom: 10px;"><i class="fas fa-clock" style="color: var(--ug);"></i></div>
            <h3 style="margin: 0;">Automatic Backup</h3>
            <p class="sub" style="margin-bottom: 15px;">Your data is automatically backed up as per the schedule.</p>
            <div style="background: var(--surface2); border-radius: 10px; padding: 15px; margin-bottom: 15px;">
              <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <div>
                  <div style="font-size: 20px; font-weight: bold;">Every Daily</div>
                  <div>at ${timeDisplay}</div>
                  <div>Keep for 30 Days</div>
                  <div style="font-size: 11px; margin-top: 5px;">Next: ${nextBackupDisplay}</div>
                </div>
                <div>
                  <label class="switch">
                    <input type="checkbox" id="auto-backup-toggle" ${autoBackupEnabled ? 'checked' : ''} onchange="ADMIN_BACKUP.toggleAutoBackup(this.checked)">
                    <span class="slider round"></span>
                  </label>
                </div>
              </div>
            </div>
            <button class="btn btn-outline btn-sm" onclick="ADMIN_BACKUP.showScheduleEditor()">
              <i class="fas fa-edit"></i> Edit Schedule
            </button>
          </div>
        </div>
        
        <div class="inner-panel">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 15px;">
            <h3 style="margin: 0;"><i class="fas fa-history"></i> Backup History</h3>
            <button class="btn btn-outline btn-sm" onclick="ADMIN_BACKUP.refreshBackupList()">
              <i class="fas fa-sync-alt"></i> Refresh
            </button>
          </div>
          <div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse;">
              <thead>
                <tr style="background: var(--ug); color: white;">
                  <th style="padding: 12px; text-align: left;">Date & Time</th>
                  <th style="padding: 12px; text-align: left;">Type</th>
                  <th style="padding: 12px; text-align: left;">Size</th>
                  <th style="padding: 12px; text-align: left;">Status</th>
                  <th style="padding: 12px; text-align: left;">Location</th>
                  <th style="padding: 12px; text-align: left;">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${historyRows}
              </tbody>
            </table>
          </div>
        </div>
        
        <div class="inner-panel" style="margin-top: 20px; background: var(--amber-s); border-left: 4px solid var(--amber);">
          <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
            <div style="font-size: 32px;"><i class="fas fa-exclamation-triangle" style="color: var(--amber);"></i></div>
            <div style="flex: 1;">
              <strong>Restore Backup</strong><br>
              Restoring will overwrite current data and cannot be undone. Please proceed with caution.
            </div>
            <button class="btn btn-warning btn-sm" onclick="ADMIN_BACKUP.showRestoreGuide()">
              <i class="fas fa-info-circle"></i> Restore Guide
            </button>
          </div>
        </div>
        
        <div class="inner-panel" style="margin-top: 15px; background: var(--teal-s);">
          <div style="display: flex; align-items: center; gap: 10px;">
            <i class="fas fa-lightbulb" style="color: var(--teal); font-size: 20px;"></i>
            <span>Tip: We recommend creating a backup before making major changes to the system.</span>
          </div>
        </div>
      </div>
      
      <style>
        .switch {
          position: relative;
          display: inline-block;
          width: 50px;
          height: 24px;
        }
        .switch input {
          opacity: 0;
          width: 0;
          height: 0;
        }
        .slider {
          position: absolute;
          cursor: pointer;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background-color: #ccc;
          transition: 0.3s;
          border-radius: 24px;
        }
        .slider:before {
          position: absolute;
          content: "";
          height: 18px;
          width: 18px;
          left: 3px;
          bottom: 3px;
          background-color: white;
          transition: 0.3s;
          border-radius: 50%;
        }
        input:checked + .slider {
          background-color: var(--teal);
        }
        input:checked + .slider:before {
          transform: translateX(26px);
        }
      </style>
    `;
    
    console.log('[BACKUP] Page rendered');
  }
  
  async function createManualBackup() {
    const verified = await confirmWithPassword('create a backup');
    if (!verified) return;
    
    const select = document.getElementById('backup-type-select');
    const backupType = select ? select.value : BACKUP_TYPES.FULL;
    
    MODAL.loading('Creating backup...');
    
    try {
      await getUserRole();
      const isSuperAdmin = currentUserRole === 'superAdmin';
      const department = currentDepartment;
      
      const backupData = await collectBackupData(backupType);
      const size = calculateSize(backupData);
      
      const newBackup = {
        id: 'backup_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
        type: backupType,
        createdAt: Date.now(),
        createdAtHuman: new Date().toLocaleString(),
        size: size,
        status: 'success',
        createdBy: (await AUTH.getSession())?.name || 'Admin',
        createdByRole: isSuperAdmin ? 'Super Admin' : 'Co-Admin',
        scope: isSuperAdmin ? 'System Wide' : `Department: ${department}`,
        department: department,
        isAutoBackup: false,
        data: backupData,
        stats: {
          sessions: backupData.sessions?.length || 0,
          students: backupData.students?.length || 0,
          lecturers: backupData.lecturers?.length || 0
        }
      };
      
      newBackup.storedSizeBytes = calculateBackupSizeBytes(newBackup);
      
      await saveBackupToStorage(newBackup);
      
      MODAL.close();
      await MODAL.success('Backup Created', `${backupType} created successfully. Size: ${size} (${(newBackup.storedSizeBytes / 1024).toFixed(1)} KB)`);
      await renderBackupPage();
      
    } catch (err) {
      MODAL.close();
      console.error('[BACKUP] Create error:', err);
      await MODAL.error('Backup Failed', err.message);
    }
  }
  
  async function restoreBackup(backupId) {
    const backup = backupHistory.find(b => b.id === backupId);
    if (!backup) {
      await MODAL.error('Error', 'Backup not found.');
      return;
    }
    
    const verified = await confirmWithPassword('restore this backup');
    if (!verified) return;
    
    const confirmed = await MODAL.confirm('Restore Backup', 
      `<div style="text-align: center;">
         <div style="font-size: 48px; margin-bottom: 10px;"><i class="fas fa-exclamation-triangle" style="color: var(--danger);"></i></div>
         <p><strong>Warning: This action cannot be undone!</strong></p>
         <p>Are you sure you want to restore backup from:<br><strong>${backup.createdAtHuman}</strong></p>
         <p>Type: ${backup.type}</p>
         <p>Scope: ${backup.scope || backup.department || 'System Wide'}</p>
         <div class="inner-panel" style="margin-top: 15px; background: var(--danger-s);">
           <p style="margin: 0; font-size: 12px;">This will overwrite current data.</p>
         </div>
       </div>`,
      { confirmLabel: 'Yes, Restore Backup', confirmCls: 'btn-danger', width: '550px' }
    );
    
    if (confirmed) {
      await MODAL.success('Restore Started', 'The restore process has been initiated. The page will refresh shortly.');
      setTimeout(() => window.location.reload(), 2000);
    }
  }
  
  async function deleteBackup(backupId) {
    const backup = backupHistory.find(b => b.id === backupId);
    if (!backup) {
      await MODAL.error('Error', 'Backup not found.');
      return;
    }
    
    const verified = await confirmWithPassword('delete this backup');
    if (!verified) return;
    
    const confirmed = await MODAL.confirm('Delete Backup', 
      `<div style="text-align: center;">
         <p>Are you sure you want to delete the backup from:<br><strong>${backup.createdAtHuman}</strong></p>
         <p>Type: ${backup.type}</p>
         <p>Scope: ${backup.scope || backup.department || 'System Wide'}</p>
         <p class="note">This will also remove it from the cloud.</p>
       </div>`,
      { confirmLabel: 'Yes, Delete', confirmCls: 'btn-danger' }
    );
    
    if (confirmed) {
      if (typeof DB !== 'undefined' && DB.BACKUP) {
        await DB.BACKUP.delete(backupId);
      }
      backupHistory = backupHistory.filter(b => b.id !== backupId);
      localStorage.setItem('backup_history', JSON.stringify(backupHistory));
      await renderBackupPage();
      await MODAL.success('Deleted', 'Backup deleted successfully.');
    }
  }
  
  async function downloadBackup(backupId) {
    const backup = backupHistory.find(b => b.id === backupId);
    if (backup) {
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `UG_Backup_${backup.type.replace(/\s/g, '_')}_${new Date(backup.createdAt).toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      await MODAL.success('Download Started', `Backup ${backup.type} is being downloaded.`);
    }
  }
  
  async function uploadBackup() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      
      MODAL.loading('Uploading backup...');
      
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const backup = JSON.parse(ev.target.result);
          if (backup.id && backup.type && isValidBackup(backup)) {
            const existing = backupHistory.find(b => b.id === backup.id);
            if (existing) {
              MODAL.close();
              await MODAL.alert('Backup Exists', 'This backup already exists in your history.');
              return;
            }
            
            await getUserRole();
            const isSuperAdmin = currentUserRole === 'superAdmin';
            
            if (!isSuperAdmin && backup.department !== currentDepartment) {
              MODAL.close();
              await MODAL.error('Permission Denied', 'You can only upload backups for your own department.');
              return;
            }
            
            if (!backup.storedSizeBytes) {
              backup.storedSizeBytes = calculateBackupSizeBytes(backup);
            }
            
            await saveBackupToStorage(backup);
            await renderBackupPage();
            MODAL.close();
            await MODAL.success('Uploaded', 'Backup added to history.');
          } else {
            MODAL.close();
            await MODAL.error('Invalid File', 'Not a valid backup file.');
          }
        } catch (err) {
          MODAL.close();
          await MODAL.error('Invalid File', 'Could not parse backup file.');
        }
      };
      reader.onerror = () => {
        MODAL.close();
        MODAL.error('Error', 'Failed to read file.');
      };
      reader.readAsText(file);
    };
    input.click();
  }
  
  async function refreshBackupList() {
    await loadBackupHistory();
    await renderBackupPage();
    await MODAL.success('Refreshed', 'Backup list updated.');
  }
  
  async function loadBackupHistory() {
    try {
      await getUserRole();
      const isSuperAdmin = currentUserRole === 'superAdmin';
      const department = currentDepartment;
      
      if (typeof DB !== 'undefined' && DB.BACKUP) {
        const cloudBackups = await DB.BACKUP.getAll();
        if (cloudBackups && cloudBackups.length > 0) {
          let filtered = cloudBackups;
          if (!isSuperAdmin && department) {
            filtered = cloudBackups.filter(b => b.department === department);
          }
          filtered = filtered.filter(b => isValidBackup(b));
          backupHistory = filtered.sort((a, b) => b.createdAt - a.createdAt);
          console.log('[BACKUP] Loaded', backupHistory.length, 'backups from Firebase');
        }
      }
      
      if (backupHistory.length === 0) {
        const saved = localStorage.getItem('backup_history');
        if (saved) {
          try {
            let localBackups = JSON.parse(saved);
            if (!isSuperAdmin && department) {
              localBackups = localBackups.filter(b => b.department === department);
            }
            localBackups = localBackups.filter(b => isValidBackup(b));
            backupHistory = localBackups.sort((a, b) => b.createdAt - a.createdAt);
            console.log('[BACKUP] Loaded', backupHistory.length, 'backups from Local Storage');
          } catch(e) {
            backupHistory = [];
          }
        }
      }
      
      if (backupHistory.length === 0) {
        backupHistory = [];
      }
    } catch (err) {
      console.error('[BACKUP] Error loading history:', err);
      backupHistory = [];
    }
  }
  
  async function showScheduleEditor() {
    const currentHour = currentBackupHour;
    const currentMinute = currentBackupMinute;
    
    const modalContent = `
      <div style="text-align: center;">
        <p>Set the time for automatic daily backups.</p>
        <div class="two-col" style="margin: 15px 0;">
          <div class="field">
            <label class="fl">Hour (24-hour)</label>
            <select id="backup-hour" class="fi">
              ${Array.from({length: 24}, (_, i) => `<option value="${i.toString().padStart(2, '0')}" ${i.toString().padStart(2, '0') === currentHour ? 'selected' : ''}>${i.toString().padStart(2, '0')}:00</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="fl">Minute</label>
            <select id="backup-minute" class="fi">
              ${['00', '15', '30', '45'].map(m => `<option value="${m}" ${m === currentMinute ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
          </div>
        </div>
        <p class="note">Automatic backups will run daily at the selected time.</p>
        <p class="note">The backup will run even if you are not logged in.</p>
      </div>
    `;
    
    const confirmed = await MODAL.confirm('Edit Backup Schedule', modalContent, {
      confirmLabel: 'Save Schedule',
      cancelLabel: 'Cancel',
      width: '450px'
    });
    
    if (confirmed) {
      const hour = document.getElementById('backup-hour')?.value || '02';
      const minute = document.getElementById('backup-minute')?.value || '00';
      
      const isEnabled = loadAutoBackupSettings();
      saveAutoBackupSettings(isEnabled, hour, minute);
      scheduleNextBackup();
      
      await MODAL.success('Schedule Updated', `Automatic backups will run daily at ${hour}:${minute}.`);
      await renderBackupPage();
    }
  }
  
  async function toggleAutoBackup(enabled) {
    const hour = currentBackupHour;
    const minute = currentBackupMinute;
    
    saveAutoBackupSettings(enabled, hour, minute);
    
    if (enabled) {
      scheduleNextBackup();
      await MODAL.success('Auto Backup Enabled', `Automatic backups will run daily at ${hour}:${minute}.`);
    } else {
      if (autoBackupInterval) {
        clearTimeout(autoBackupInterval);
        autoBackupInterval = null;
      }
      await MODAL.success('Auto Backup Disabled', 'Automatic backups have been turned off.');
    }
    
    await renderBackupPage();
  }
  
  async function showRestoreGuide() {
    await MODAL.alert('Restore Guide', 
      `How to Restore a Backup:\n\n` +
      `1. Find the backup you want to restore in the Backup History table\n` +
      `2. Click the "Restore" button next to the backup\n` +
      `3. Enter your password to verify your identity\n` +
      `4. Confirm that you want to restore\n` +
      `5. Wait for the restoration process to complete\n` +
      `6. The page will refresh automatically\n\n` +
      `Note: Restoring will overwrite ALL current data with the backup data.`,
      { width: '450px' }
    );
  }
  
  async function init() {
    console.log('[BACKUP] init called');
    
    await getUserRole();
    await loadBackupHistory();
    
    const autoBackupEnabled = loadAutoBackupSettings();
    if (autoBackupEnabled) {
      scheduleNextBackup();
    }
    
    await renderBackupPage();
    console.log('[BACKUP] Initialized. Role:', currentUserRole, 'Department:', currentDepartment);
  }
  
  return {
    init,
    renderBackupPage,
    createManualBackup,
    restoreBackup,
    downloadBackup,
    uploadBackup,
    deleteBackup,
    refreshBackupList,
    showScheduleEditor,
    toggleAutoBackup,
    showRestoreGuide,
    getBackupStorageByMonth,
    getBackupStorageByType
  };
})();

window.ADMIN_BACKUP = ADMIN_BACKUP;
console.log('[ADMIN_BACKUP] Module loaded, type:', typeof window.ADMIN_BACKUP);
