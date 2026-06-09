/* session-main.js — Main Aggregator for Lecturer Dashboard with Caching (Announcements Removed) */
'use strict';

const SESSION_MAIN = (() => {

  const core = () => window.SESSION_CORE;
  const getLecId = () => core().getCurrentLecturerId();
  const getUser = () => core().getCurrentUser();
  
  // Tab content caching
  let tabContentCache = new Map();
  let lastTabFetch = new Map();
  const TAB_CACHE_TTL = 60000; // 1 minute
  let currentTab = 'mycourses';
  let refreshInterval = null;

  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ==================== CACHED DATA FETCHING ====================
  
  async function getCachedOrFetch(key, fetcher, ttl = 60000) {
    if (typeof GLOBAL_CACHE !== 'undefined' && GLOBAL_CACHE.getOrFetch) {
      return await GLOBAL_CACHE.getOrFetch(key, fetcher, { ttl });
    }
    // Fallback
    return await fetcher();
  }

  // ==================== GET ALL SESSIONS FOR LECTURER ====================
  
  async function getAllSessionsForLecturer(lecId, year = null, semester = null) {
    const cacheKey = `lecturer_sessions_${lecId}_${year || 'all'}_${semester || 'all'}`;
    return await getCachedOrFetch(cacheKey, async () => {
      let allSessions = [];
      const seenIds = new Set();
      
      try {
        let query = firebase.firestore().collection('sessions_all').where('lecFbId', '==', lecId);
        if (year) query = query.where('year', '==', parseInt(year));
        if (semester) query = query.where('semester', '==', parseInt(semester));
        
        const snapshot = await query.get();
        for (const doc of snapshot.docs) {
          if (!seenIds.has(doc.id)) {
            seenIds.add(doc.id);
            allSessions.push({ id: doc.id, ...doc.data() });
          }
        }
      } catch (err) {
        console.log('[SESSION_MAIN] sessions_all error:', err.message);
      }
      
      const currentYear = new Date().getFullYear();
      const yearCollections = [];
      
      if (year) {
        yearCollections.push(`sessions_${year}`);
        if (year > 2020) yearCollections.push(`sessions_${year - 1}`);
      } else {
        for (let y = currentYear; y >= currentYear - 3; y--) {
          yearCollections.push(`sessions_${y}`);
        }
      }
      
      for (const collName of yearCollections) {
        try {
          let query = firebase.firestore().collection(collName).where('lecFbId', '==', lecId);
          if (year) query = query.where('year', '==', parseInt(year));
          if (semester) query = query.where('semester', '==', parseInt(semester));
          
          const snapshot = await query.get();
          for (const doc of snapshot.docs) {
            if (!seenIds.has(doc.id)) {
              seenIds.add(doc.id);
              allSessions.push({ id: doc.id, ...doc.data() });
            }
          }
        } catch (err) {
          // Collection may not exist
        }
      }
      
      return allSessions;
    }, 30000);
  }

  // ==================== GET CHECKED-IN STUDENTS FOR A COURSE ====================
  
  async function getCheckedInStudentsForCourse(lecId, courseCode, year, semester) {
    const cacheKey = `course_students_${lecId}_${courseCode}_${year}_${semester}`;
    return await getCachedOrFetch(cacheKey, async () => {
      const students = new Map();
      
      try {
        const allSessions = await getAllSessionsForLecturer(lecId, year, semester);
        const courseSessions = allSessions.filter(s => s.courseCode === courseCode);
        
        console.log(`[SESSION_MAIN] Found ${courseSessions.length} sessions for ${courseCode}`);
        
        for (const session of courseSessions) {
          let records = [];
          try {
            const recordsSnapshot = await firebase.firestore()
              .collection('sessions_all')
              .doc(session.id)
              .collection('records')
              .get();
            records = recordsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          } catch (err) {
            console.log(`[SESSION_MAIN] Could not get records from sessions_all for ${session.id}`);
          }
          
          if (records.length === 0 && session.year) {
            try {
              const recordsSnapshot = await firebase.firestore()
                .collection(`sessions_${session.year}`)
                .doc(session.id)
                .collection('records')
                .get();
              records = recordsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            } catch (err) {
              // Ignore
            }
          }
          
          for (const record of records) {
            const studentId = record.studentId;
            if (!studentId) continue;
            
            if (!students.has(studentId)) {
              let studentName = record.studentName || record.name || 'Unknown';
              let studentEmail = record.email || '';
              
              try {
                const studentDoc = await firebase.firestore().collection('students').doc(studentId).get();
                if (studentDoc.exists) {
                  const studentData = studentDoc.data();
                  studentName = studentData.name || studentName;
                  studentEmail = studentData.email || studentEmail;
                }
              } catch (err) {
                console.warn(`[SESSION_MAIN] Could not fetch student ${studentId}:`, err.message);
              }
              
              students.set(studentId, {
                id: studentId,
                name: studentName,
                email: studentEmail,
                checkins: []
              });
            }
            
            const student = students.get(studentId);
            student.checkins.push({
              sessionId: session.id,
              sessionDate: session.date,
              checkedAt: record.checkedAt,
              verificationMethod: record.verificationMethod || record.authMethod || 'Unknown'
            });
          }
        }
        
        console.log(`[SESSION_MAIN] Found ${students.size} unique students for ${courseCode}`);
        return Array.from(students.values());
        
      } catch (err) {
        console.error('[SESSION_MAIN] Error getting checked-in students:', err);
        return [];
      }
    }, 60000);
  }

  // ==================== GET STUDENT COUNT FOR A COURSE ====================
  
  async function getStudentCountForCourse(lecId, courseCode, year, semester) {
    const students = await getCheckedInStudentsForCourse(lecId, courseCode, year, semester);
    return students.length;
  }

  // ==================== TAB SWITCHING WITH CACHING ====================
  
  function switchTab(tabName) {
    console.log('[SESSION] Switching to tab:', tabName);
    currentTab = tabName;
    
    // Update navigation active state
    document.querySelectorAll('#view-lecturer .nav-item').forEach(item => {
      item.classList.remove('active');
      if (item.getAttribute('data-tab') === tabName) {
        item.classList.add('active');
      }
    });
    
    // Update content visibility
    document.querySelectorAll('#view-lecturer .tab-content').forEach(content => {
      content.style.display = 'none';
    });
    
    const activeContent = document.getElementById(`${tabName}-view`);
    if (activeContent) {
      activeContent.style.display = 'block';
    }
    
    // Update title
    const tbTitle = document.getElementById('lec-tb-title');
    const titles = {
      mycourses: '<i class="fas fa-book-open"></i> My Courses',
      session: '<i class="fas fa-play-circle"></i> Active Sessions',
      records: '<i class="fas fa-clipboard-list"></i> Attendance Records',
      reports: '<i class="fas fa-chart-bar"></i> Reports',
      courses: '<i class="fas fa-book"></i> Course Management',
      tas: '<i class="fas fa-users"></i> Teaching Assistants',
      biometric: '<i class="fas fa-fingerprint"></i> Passkey Reset'
    };
    if (tbTitle && titles[tabName]) {
      tbTitle.innerHTML = titles[tabName];
    }
    
    // Check if we have cached content
    const now = Date.now();
    const lastFetch = lastTabFetch.get(tabName) || 0;
    const isStale = (now - lastFetch) > TAB_CACHE_TTL;
    
    if (tabContentCache.has(tabName) && !isStale) {
      console.log('[SESSION] Using cached content for', tabName);
      const container = document.getElementById(`${tabName}-view`);
      if (container) {
        container.innerHTML = tabContentCache.get(tabName);
        // Refresh in background if getting stale
        if ((now - lastFetch) > TAB_CACHE_TTL / 2) {
          setTimeout(() => refreshTabInBackground(tabName), 100);
        }
        return;
      }
    }
    
    // Load tab content
    loadTabContent(tabName);
  }
  
  async function loadTabContent(tabName) {
    try {
      if (tabName === 'mycourses') {
        if (typeof SESSION_COURSES !== 'undefined') {
          await SESSION_COURSES.loadDashboardStats();
          await SESSION_COURSES.loadMyCoursesGrid();
        }
      } else if (tabName === 'session') {
        if (typeof SESSION_SESSIONS !== 'undefined') {
          await SESSION_SESSIONS.loadActiveSessions();
        }
      } else if (tabName === 'records') {
        if (typeof SESSION_ATTENDANCE !== 'undefined') {
          await SESSION_ATTENDANCE.loadRecords();
        }
      } else if (tabName === 'reports') {
        if (typeof SESSION_REPORTS !== 'undefined') {
          await SESSION_REPORTS.loadReports();
        }
      } else if (tabName === 'courses') {
        if (typeof SESSION_COURSES !== 'undefined') {
          await SESSION_COURSES.loadCourses();
        }
      } else if (tabName === 'tas') {
        if (typeof SESSION_ATTENDANCE !== 'undefined') {
          await SESSION_ATTENDANCE.loadTAs();
        }
      } else if (tabName === 'biometric') {
        if (typeof SESSION_CORE !== 'undefined') {
          await SESSION_CORE.loadBiometricTab();
        }
      }
      
      // Cache the content after a short delay
      setTimeout(() => {
        const container = document.getElementById(`${tabName}-view`);
        if (container && container.innerHTML && !container.innerHTML.includes('skeleton')) {
          tabContentCache.set(tabName, container.innerHTML);
          lastTabFetch.set(tabName, Date.now());
        }
      }, 500);
      
    } catch(err) {
      console.error('[SESSION] Tab load error:', err);
    }
    
    await updateTAHeader();
  }
  
  async function refreshTabInBackground(tabName) {
    console.log('[SESSION] Background refresh for', tabName);
    
    try {
      if (tabName === 'mycourses') {
        if (typeof SESSION_COURSES !== 'undefined') {
          await SESSION_COURSES.loadDashboardStats();
          await SESSION_COURSES.loadMyCoursesGrid();
        }
      } else if (tabName === 'session') {
        if (typeof SESSION_SESSIONS !== 'undefined') {
          await SESSION_SESSIONS.loadActiveSessions();
        }
      } else if (tabName === 'records') {
        if (typeof SESSION_ATTENDANCE !== 'undefined') {
          await SESSION_ATTENDANCE.loadRecords();
        }
      }
      
      const container = document.getElementById(`${tabName}-view`);
      if (container && container.innerHTML && !container.innerHTML.includes('skeleton')) {
        tabContentCache.set(tabName, container.innerHTML);
        lastTabFetch.set(tabName, Date.now());
      }
      
    } catch(err) {
      console.warn('[SESSION] Background refresh failed:', err);
    }
  }
  
  async function updateTAHeader() {
    const user = await core().getCurrentUser();
    if (user?.role === 'ta') {
      const lecturerName = await core().getCurrentLecturerName();
      const lecturerDept = user.activeLecturer?.department || '';
      
      const headerTitle = document.getElementById('lec-tb-title');
      const sidebarName = document.getElementById('sidebar-name');
      const sidebarDept = document.getElementById('sidebar-dept');
      const headerName = document.getElementById('lec-tb-name');
      const lecAvatar = document.getElementById('lec-avatar');
      
      if (headerTitle) headerTitle.innerHTML = '<i class="fas fa-users"></i> Teaching Assistant - Working with ' + lecturerName;
      if (sidebarName) sidebarName.textContent = (user.name || 'TA') + ' -> ' + lecturerName;
      if (sidebarDept) sidebarDept.textContent = lecturerDept || user.department || '';
      if (headerName) headerName.textContent = (user.name || user.email) + ' -> ' + lecturerName;
      if (lecAvatar) lecAvatar.innerHTML = '<i class="fas fa-users"></i>';
      
      await addLecturerSwitchButton();
    }
  }
  
  async function addLecturerSwitchButton() {
    const user = await core().getCurrentUser();
    if (user?.role !== 'ta') return;
    
    if (document.getElementById('ta-switch-btn')) return;
    
    const taDoc = await firebase.firestore().collection('tas').doc(user.id).get();
    const ta = taDoc.data();
    if (!ta) return;
    
    const activeLecturers = (ta.lecturers || []).filter(lecId => {
      const endedTenures = ta.endedTenures || {};
      return !endedTenures[lecId];
    });
    
    if (activeLecturers.length <= 1) return;
    
    const topbar = document.querySelector('.topbar');
    if (!topbar) return;
    
    const switchBtn = document.createElement('button');
    switchBtn.id = 'ta-switch-btn';
    switchBtn.className = 'btn btn-outline btn-sm';
    switchBtn.innerHTML = '<i class="fas fa-exchange-alt"></i> Switch Lecturer';
    switchBtn.style.cssText = 'margin-left: 10px; padding: 6px 12px; font-size: 12px; background: var(--surface2); border: 1px solid var(--border); border-radius: 6px; cursor: pointer;';
    switchBtn.onclick = async () => {
      if (typeof AUTH !== 'undefined' && AUTH.switchLecturer) {
        await AUTH.switchLecturer();
      }
    };
    
    const rightSection = topbar.querySelector('.topbar-right');
    if (rightSection) {
      rightSection.insertBefore(switchBtn, rightSection.firstChild);
    } else {
      topbar.appendChild(switchBtn);
    }
  }
  
  // ==================== START AUTO REFRESH ====================
  
  function startAutoRefresh() {
    if (refreshInterval) clearInterval(refreshInterval);
    
    refreshInterval = setInterval(() => {
      if (currentTab) {
        refreshTabInBackground(currentTab);
      }
    }, 60000); // Refresh every minute
  }
  
  function stopAutoRefresh() {
    if (refreshInterval) {
      clearInterval(refreshInterval);
      refreshInterval = null;
    }
  }
  
  function resetForm() {
    if (typeof SESSION_CORE !== 'undefined' && SESSION_CORE.resetForm) {
      SESSION_CORE.resetForm();
    }
  }
  
  function stopTimers() {
    if (typeof SESSION_CORE !== 'undefined' && SESSION_CORE.stopTimers) {
      SESSION_CORE.stopTimers();
    }
    stopAutoRefresh();
  }

  // ==================== EXPORTS ====================

  return {
    getAllSessionsForLecturer,
    getCheckedInStudentsForCourse,
    debugCourseCheckins: () => {},
    loadReceivedAnnouncements: () => {},
    filterReceivedAnnouncements: () => {},
    filterSentAnnouncements: () => {},
    switchAnnouncementViewTab: () => {},
    populateSentCourseDropdown: () => {},
    switchTab,
    startAutoRefresh,
    stopAutoRefresh,
    resetForm,
    stopTimers,
    updateTAHeader
  };
})();

window.SESSION_MAIN = SESSION_MAIN;

// Make LEC global - NO ANNOUNCEMENT FUNCTIONS
window.LEC = {
  switchTab:            (...a) => SESSION_MAIN.switchTab(...a),
  resetForm:            (...a) => SESSION_MAIN.resetForm(...a),
  loadBiometricTab:     (...a) => SESSION_CORE.loadBiometricTab(...a),
  showPasskeyResetUI:   (...a) => SESSION_CORE.showPasskeyResetUI(...a),
  showDeviceManagementUI: (...a) => SESSION_CORE.showDeviceManagementUI(...a),
  stopTimers:           (...a) => SESSION_MAIN.stopTimers(...a),
  loadDashboardStats:   (...a) => SESSION_COURSES.loadDashboardStats(...a),
  loadMyCoursesGrid:    (...a) => SESSION_COURSES.loadMyCoursesGrid(...a),
  viewCoursesGrid:      (...a) => SESSION_COURSES.viewCoursesGrid(...a),
  loadCourses:          (...a) => SESSION_COURSES.loadCourses(...a),
  loadCoursesManagement:(...a) => SESSION_COURSES.loadCoursesManagement(...a),
  disableCourse:        (...a) => SESSION_COURSES.disableCourse(...a),
  enableCourse:         (...a) => SESSION_COURSES.enableCourse(...a),
  editCourse:           (...a) => SESSION_COURSES.editCourse(...a),
  showAddCourse:        (...a) => SESSION_COURSES.showAddCourse(...a),
  hideAddCourse:        (...a) => SESSION_COURSES.hideAddCourse(...a),
  addNewCourse:         (...a) => SESSION_COURSES.addNewCourse(...a),
  loadActiveSessions:   (...a) => SESSION_SESSIONS.loadActiveSessions(...a),
  endSessionById:       (...a) => SESSION_SESSIONS.endSessionById(...a),
  downloadSessionQR:    (...a) => SESSION_SESSIONS.downloadSessionQR(...a),
  showStartSessionPage: (...a) => SESSION_SESSIONS.showStartSessionPage(...a),
  getStartLocation:     (...a) => SESSION_SESSIONS.getStartLocation(...a),
  generateAndStartSession: (...a) => SESSION_SESSIONS.generateAndStartSession(...a),
  loadRecords:          (...a) => SESSION_ATTENDANCE.loadRecords(...a),
  loadSessionsForCourse: (...a) => SESSION_ATTENDANCE.loadAllSessions(...a),
  exportSingleSessionToExcel: (...a) => SESSION_ATTENDANCE.exportSingleSessionToExcel(...a),
  loadTAs:              (...a) => SESSION_ATTENDANCE.loadTAs(...a),
  refreshTAList:        (...a) => SESSION_ATTENDANCE.refreshTAList(...a),
  suspendTA:            (...a) => SESSION_ATTENDANCE.suspendTA(...a),
  unsuspendTA:          (...a) => SESSION_ATTENDANCE.unsuspendTA(...a),
  inviteTA:             (...a) => SESSION_ATTENDANCE.inviteTA(...a),
  endTenure:            (...a) => SESSION_ATTENDANCE.endTenure(...a),
  showManualCheckinModal: (...a) => SESSION_ATTENDANCE.showManualCheckinModal(...a),
  showBulkCheckinModal: (...a) => SESSION_ATTENDANCE.showBulkCheckinModal(...a),
  loadReports:          (...a) => SESSION_REPORTS.loadReports(...a),
  generateReport:       (...a) => SESSION_REPORTS.generateReport(...a),
  exportReportToExcel:  (...a) => SESSION_REPORTS.exportReportToExcel(...a)
};

window.LEC.tab = window.LEC.switchTab;

console.log('[SESSION-MAIN] Module loaded - Announcements completely removed');
