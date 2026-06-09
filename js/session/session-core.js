/* session-core.js — Core utilities and state for Lecturer/TA Dashboard with Firestore */
'use strict';

const SESSION_CORE = (() => {
  const state = {
    session: null,
    locOn: true,
    lecLat: null,
    lecLng: null,
    locAcquired: false,
    tickTimer: null,
    unsubRec: null,
    unsubBlk: null,
    currentViewYear: null,
    currentViewSemester: null,
    currentViewCourse: null,
    refreshInterval: null,
    currentReportData: null,
    activeSessionsRefresh: null,
    currentSessionRecords: null,
    currentSessionData: null,
    currentRecordsCourseCode: null,
    currentRecordsYear: null,
    currentRecordsSemester: null,
    selectedReportCourse: null,
    selectedReportYear: null,
    selectedReportSemester: null,
    courseSessionsCache: [],
    lecturerNames: new Map(),
    currentAllSessionsData: null,
    isPreloading: false
  };

  // Cache configuration
  const CACHE_CONFIG = {
    LECTURER_CACHE_TTL: 300000, // 5 minutes
    SESSIONS_CACHE_TTL: 60000,  // 1 minute
    COURSES_CACHE_TTL: 300000   // 5 minutes
  };

  function getAvailableYears() {
    const currentYear = new Date().getFullYear();
    const startYear = 2020;
    const endYear = currentYear + 1;
    const years = [];
    for (let year = startYear; year <= endYear; year++) {
      years.push(year);
    }
    return years;
  }

  // ==================== FIXED ACADEMIC YEAR FUNCTIONS ====================
  
  function getAcademicYearRange() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    
    let academicYear = year;
    
    // January - May (months 0-4): Second semester of previous academic year
    if (month >= 0 && month <= 4) {
      academicYear = year - 1;
    }
    // June - December (months 5-11): First semester of current academic year
    else {
      academicYear = year;
    }
    
    return {
      startYear: academicYear,
      endYear: academicYear + 1,
      display: `${academicYear}/${academicYear + 1}`
    };
  }

  function getCurrentSemester() {
    const month = new Date().getMonth();
    // January - May (months 0-4): Second Semester
    if (month >= 0 && month <= 4) {
      return 2;
    }
    // June - December (months 5-11): First Semester
    return 1;
  }

  function getDefaultYear() {
    const { startYear } = getAcademicYearRange();
    return startYear;
  }

  function getDefaultSemester() {
    return getCurrentSemester();
  }

  function refreshYearDropdowns() {
    const newYears = getAvailableYears();
    const yearSelectors = document.querySelectorAll('select[id$="-year"], select[class*="year"]');
    
    yearSelectors.forEach(select => {
      const currentValue = select.value;
      const currentOptions = Array.from(select.options).map(opt => opt.value);
      
      newYears.forEach(year => {
        const yearStr = year.toString();
        if (!currentOptions.includes(yearStr)) {
          const option = document.createElement('option');
          option.value = yearStr;
          option.textContent = yearStr;
          let inserted = false;
          for (let i = 0; i < select.options.length; i++) {
            const optYear = parseInt(select.options[i].value);
            if (!isNaN(optYear) && year < optYear) {
              select.insertBefore(option, select.options[i]);
              inserted = true;
              break;
            }
          }
          if (!inserted) {
            select.appendChild(option);
          }
        }
      });
      
      const oldestYear = newYears[0];
      Array.from(select.options).forEach(opt => {
        const year = parseInt(opt.value);
        if (!isNaN(year) && year < oldestYear && opt.value !== '') {
          opt.remove();
        }
      });
      
      if (currentValue && newYears.includes(parseInt(currentValue))) {
        select.value = currentValue;
      } else if (newYears.includes(getDefaultYear())) {
        select.value = getDefaultYear().toString();
      }
    });
  }

  function startYearAutoRefresh() {
    setInterval(() => {
      const newYears = getAvailableYears();
      const needsRefresh = newYears.includes(new Date().getFullYear() + 1);
      if (needsRefresh) {
        console.log('[SESSION] New year detected, refreshing year dropdowns');
        refreshYearDropdowns();
      }
    }, 24 * 60 * 60 * 1000);
  }

  async function getCurrentLecturerId() {
    const user = firebase.auth().currentUser;
    if (!user) {
      console.error('[SESSION] No user logged in');
      return null;
    }

    // Lecturers always resolve from their own lecs document - never from localStorage
    const lecSnapshot = await firebase.firestore().collection('lecs').where('email', '==', user.email).limit(1).get();
    if (!lecSnapshot.empty) {
      return lecSnapshot.docs[0].id;
    }

    // TAs: their "lecturer ID" is the active lecturer they are operating under
    const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', user.email).limit(1).get();
    if (!taSnapshot.empty) {
      const ta = { id: taSnapshot.docs[0].id, ...taSnapshot.docs[0].data() };
      // sessionStorage is set fresh on every login/switch - prefer it over localStorage
      const activeLecturerId = sessionStorage.getItem('active_lecturer_id') || localStorage.getItem('active_lecturer_id');
      if (activeLecturerId) {
        return activeLecturerId;
      }
      // Fallback: first non-ended lecturer
      const endedTenures = ta.endedTenures || {};
      const fallback = (ta.lecturers || []).find(id => !endedTenures[id]);
      if (fallback) return fallback;
    }

    return user.uid;
  }

  async function getCurrentUser() {
    const user = firebase.auth().currentUser;
    if (!user) return null;
    
    const lecSnapshot = await firebase.firestore().collection('lecs').where('email', '==', user.email).limit(1).get();
    if (!lecSnapshot.empty) {
      const lecturer = { id: lecSnapshot.docs[0].id, ...lecSnapshot.docs[0].data() };
      return { ...lecturer, role: 'lecturer' };
    }
    
    const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', user.email).limit(1).get();
    if (!taSnapshot.empty) {
      const ta = { id: taSnapshot.docs[0].id, ...taSnapshot.docs[0].data() };
      const activeLecturerId = localStorage.getItem('active_lecturer_id') || sessionStorage.getItem('active_lecturer_id');
      let activeLecturer = null;
      let activeLecturerName = localStorage.getItem('active_lecturer_name') || sessionStorage.getItem('active_lecturer_name');
      
      if (activeLecturerId) {
        try {
          const lecturerDoc = await firebase.firestore().collection('lecs').doc(activeLecturerId).get();
          if (lecturerDoc.exists) {
            activeLecturer = lecturerDoc.data();
            activeLecturerName = activeLecturer.name;
          }
        } catch (err) {
          console.warn('[CORE] Could not fetch active lecturer:', err);
        }
      }
      
      return { 
        ...ta, 
        role: 'ta', 
        activeLecturerId, 
        activeLecturer,
        activeLecturerName,
        department: activeLecturer?.department || ta.department
      };
    }
    
    return { email: user.email, id: user.uid, name: user.displayName, role: 'unknown' };
  }

  // ==================== OPTIMIZED LECTURER NAME CACHING ====================
  
  function getCachedLecturerName() {
    const cachedName = localStorage.getItem('active_lecturer_name');
    const cachedTimestamp = localStorage.getItem('active_lecturer_timestamp');
    const cacheAge = cachedTimestamp ? Date.now() - parseInt(cachedTimestamp) : Infinity;
    
    if (cachedName && cacheAge < CACHE_CONFIG.LECTURER_CACHE_TTL) {
      console.log('[CORE] Using cached lecturer name (age: ' + Math.round(cacheAge/1000) + 's)');
      return cachedName;
    }
    return null;
  }
  
  function updateCachedLecturerName(lecturerId, lecturerName, lecturerDept) {
    localStorage.setItem('active_lecturer_id', lecturerId);
    localStorage.setItem('active_lecturer_name', lecturerName);
    localStorage.setItem('active_lecturer_dept', lecturerDept || '');
    localStorage.setItem('active_lecturer_timestamp', Date.now().toString());
    console.log('[CORE] Updated lecturer cache:', lecturerName);
  }
  
  async function fetchLecturerNameFromFirestore(lecturerId) {
    try {
      const lecturerDoc = await firebase.firestore().collection('lecs').doc(lecturerId).get();
      if (lecturerDoc.exists) {
        const lecturer = lecturerDoc.data();
        updateCachedLecturerName(lecturerId, lecturer.name, lecturer.department);
        return lecturer.name;
      }
    } catch (err) {
      console.warn('[CORE] Firestore fetch failed:', err);
    }
    return null;
  }
  
  async function getCurrentLecturerName() {
    const user = firebase.auth().currentUser;
    if (!user) return 'Lecturer';
    
    const cachedName = getCachedLecturerName();
    if (cachedName) {
      return cachedName;
    }
    
    console.log('[CORE] Cache stale or missing, fetching from Firestore...');
    
    try {
      const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', user.email).limit(1).get();
      if (taSnapshot.empty) {
        return 'Your Lecturer';
      }
      
      const ta = taSnapshot.docs[0].data();
      const endedTenures = ta.endedTenures || {};
      
      let activeLecturerId = localStorage.getItem('active_lecturer_id');
      
      if (activeLecturerId && endedTenures[activeLecturerId]) {
        activeLecturerId = null;
        localStorage.removeItem('active_lecturer_id');
        localStorage.removeItem('active_lecturer_name');
        localStorage.removeItem('active_lecturer_timestamp');
      }
      
      if (!activeLecturerId && ta.lecturers && ta.lecturers.length > 0) {
        activeLecturerId = ta.lecturers.find(id => !endedTenures[id]) || ta.lecturers[0];
      }
      
      if (activeLecturerId) {
        const lecturerName = await fetchLecturerNameFromFirestore(activeLecturerId);
        if (lecturerName) {
          return lecturerName;
        }
      }
      
      if (ta.name) {
        return ta.name;
      }
      
    } catch (err) {
      console.warn('[CORE] Error fetching lecturer:', err);
      const staleName = localStorage.getItem('active_lecturer_name');
      if (staleName) {
        console.log('[CORE] Firestore failed, using stale cache');
        return staleName;
      }
    }
    
    return 'Your Lecturer';
  }

  function getGlobalMinAttendance() {
    const saved = localStorage.getItem('global_min_attendance_percentage');
    if (saved && !isNaN(parseInt(saved))) {
      return parseInt(saved);
    }
    return 75;
  }
  
  async function fetchGlobalMinAttendance() {
    try {
      const minDoc = await firebase.firestore().collection('settings').doc('minAttendance').get();
      if (minDoc.exists) {
        const value = minDoc.data().value;
        if (value && !isNaN(parseInt(value))) {
          const minValue = parseInt(value);
          localStorage.setItem('global_min_attendance_percentage', minValue);
          return minValue;
        }
      }
    } catch(e) {
      console.warn('[SESSION] Error fetching global min attendance:', e);
    }
    
    const saved = localStorage.getItem('global_min_attendance_percentage');
    if (saved && !isNaN(parseInt(saved))) {
      return parseInt(saved);
    }
    return 75;
  }
  
  async function refreshGlobalMinAttendance() {
    return await fetchGlobalMinAttendance();
  }

  async function updateTAHeader() {
    const user = firebase.auth().currentUser;
    if (!user) return;
    
    const isTA = localStorage.getItem('active_lecturer_name') || 
                 sessionStorage.getItem('active_lecturer_name') ||
                 (await getCurrentUser())?.role === 'ta';
    
    if (isTA) {
      let lecturerName = getCachedLecturerName();
      if (!lecturerName) {
        lecturerName = await getCurrentLecturerName();
      }
      
      const lecturerDept = localStorage.getItem('active_lecturer_dept') || '';
      const userName = user.displayName || user.email?.split('@')[0] || 'TA';
      
      console.log('[CORE] Updating TA header with:', lecturerName);
      
      const headerTitle = document.getElementById('lec-tb-title');
      const sidebarName = document.getElementById('sidebar-name');
      const sidebarDept = document.getElementById('sidebar-dept');
      const headerName = document.getElementById('lec-tb-name');
      const lecAvatar = document.getElementById('lec-avatar');
      
      if (headerTitle) headerTitle.innerHTML = '<i class="fas fa-users"></i> Teaching Assistant - Working with ' + lecturerName;
      if (sidebarName) sidebarName.textContent = userName + ' → ' + lecturerName;
      if (sidebarDept && lecturerDept) sidebarDept.textContent = lecturerDept;
      if (headerName) headerName.textContent = userName + ' → ' + lecturerName;
      if (lecAvatar) lecAvatar.innerHTML = '<i class="fas fa-users"></i>';
      
      await addLecturerSwitchButton();
    }
  }
  
  async function addLecturerSwitchButton() {
    const user = await getCurrentUser();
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

  async function fetchLecturerName(lecId) {
    if (state.lecturerNames.has(lecId)) {
      return state.lecturerNames.get(lecId);
    }
    try {
      const lecturerDoc = await firebase.firestore().collection('lecs').doc(lecId).get();
      const lecturer = lecturerDoc.data();
      if (lecturer && lecturer.name) {
        state.lecturerNames.set(lecId, lecturer.name);
        return lecturer.name;
      }
    } catch (e) {
      console.warn('[SESSION] Could not fetch lecturer name:', lecId);
    }
    return 'Unknown Lecturer';
  }

  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function getAcademicPeriod(date = new Date()) {
    const year = date.getFullYear();
    const month = date.getMonth();
    let semester;
    if (month >= 7) semester = 1;
    else if (month >= 0 && month <= 6) semester = 2;
    else semester = 1;
    return { year, semester };
  }

  function getAttendanceCategory(percentage) {
    const minAttendance = getGlobalMinAttendance();
    if (percentage >= 80) return { level: 'excellent', text: 'Excellent', color: 'var(--teal)', icon: '<i class="fas fa-award"></i>' };
    if (percentage >= minAttendance) return { level: 'good', text: 'Good Standing', color: 'var(--teal)', icon: '<i class="fas fa-check-circle"></i>' };
    if (percentage >= 60) return { level: 'atRisk', text: 'At Risk', color: '#e67e22', icon: '<i class="fas fa-exclamation-triangle"></i>' };
    return { level: 'critical', text: 'Critical', color: 'var(--danger)', icon: '<i class="fas fa-times-circle"></i>' };
  }

  function stopTimers() {
    if (state.activeSessionsRefresh) clearInterval(state.activeSessionsRefresh);
    if (state.unsubRec) { state.unsubRec(); state.unsubRec = null; }
    if (state.unsubBlk) { state.unsubBlk(); state.unsubBlk = null; }
    if (state.tickTimer) { clearInterval(state.tickTimer); state.tickTimer = null; }
    if (state.refreshInterval) { clearInterval(state.refreshInterval); state.refreshInterval = null; }
    if (state.unsubActiveSessions) { state.unsubActiveSessions(); state.unsubActiveSessions = null; }
  }

  // Start a real-time listener for active_sessions for this lecturer/TA.
  // This keeps the session tab live: when a student checks in the count updates instantly.
  async function startActiveSessionsListener() {
    if (state.unsubActiveSessions) return; // already listening
    const myId = await getCurrentLecturerId();
    if (!myId) return;
    state.unsubActiveSessions = firebase.firestore()
      .collection('active_sessions')
      .where('lecFbId', '==', myId)
      .onSnapshot(snapshot => {
        console.log('[CORE] active_sessions updated, docs:', snapshot.size);
        // Let session-sessions module re-render if it is currently visible
        if (typeof SESSION_SESSIONS !== 'undefined' && SESSION_SESSIONS.clearCache) {
          SESSION_SESSIONS.clearCache();
        }
        const activeTab = document.querySelector('#view-lecturer .nav-item.active');
        if (activeTab && activeTab.getAttribute('data-tab') === 'session') {
          if (typeof SESSION_SESSIONS !== 'undefined') SESSION_SESSIONS.loadActiveSessions();
        }
      }, err => {
        console.warn('[CORE] active_sessions listener error:', err.message);
      });
    console.log('[CORE] Started real-time active_sessions listener for:', myId);
  }

  function resetForm() {
    console.log('[SESSION] resetForm called');
    state.locOn = true;
    state.locAcquired = false;
    state.lecLat = state.lecLng = null;
    state.session = null;
    stopTimers();
  }

  async function preloadDashboardData() {
    if (state.isPreloading) return;
    state.isPreloading = true;
    
    console.log('[SESSION] Preloading dashboard data...');
    const startTime = performance.now();
    
    const myId = await getCurrentLecturerId();
    if (!myId) {
      state.isPreloading = false;
      return;
    }
    
    const promises = [
      firebase.firestore().collection('courses').where('lecId', '==', myId).limit(20).get(),
      firebase.firestore().collection('sessions_all').where('lecFbId', '==', myId).limit(50).get()
    ];
    
    await Promise.allSettled(promises);
    console.log(`[SESSION] Dashboard preload completed in ${performance.now() - startTime}ms`);
    state.isPreloading = false;

    // Start real-time listener for active sessions so dashboard stays live
    startActiveSessionsListener().catch(e => console.warn('[CORE] active_sessions listener failed:', e));
  }

  async function switchTab(tabName) {
    console.log('[SESSION] Switching to tab:', tabName);
    
    document.querySelectorAll('#view-lecturer .nav-item').forEach(item => {
      item.classList.remove('active');
      if (item.getAttribute('data-tab') === tabName) {
        item.classList.add('active');
      }
    });
    
    document.querySelectorAll('#view-lecturer .tab-content').forEach(content => {
      content.style.display = 'none';
    });
    
    const activeContent = document.getElementById(`${tabName}-view`);
    if (activeContent) {
      activeContent.style.display = 'block';
    }
    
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
    
    await updateTAHeader();
    
    setTimeout(async () => {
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
          await loadBiometricTab();
        }
      } catch (err) {
        console.error('[SESSION] Tab load error:', err);
      }
    }, 10);
  }

  async function loadBiometricTab() {
    const container = document.getElementById('biometric-reset-content');
    if (!container) return;
    
    container.innerHTML = `
      <div class="inner-panel" style="margin-bottom: 20px;">
        <h3><i class="fas fa-fingerprint"></i> Student Passkey Reset</h3>
        <p class="sub">When a student gets a new device, you can reset their passkey and unregister their old device.</p>
        <div style="display: flex; gap: 12px; flex-wrap: wrap;">
          <button class="btn btn-ug" id="reset-passkey-btn" style="width: auto; padding: 10px 20px;"><i class="fas fa-sync-alt"></i> Reset Passkey</button>
          <button class="btn btn-secondary" id="manage-devices-btn" style="width: auto; padding: 10px 20px;"><i class="fas fa-list"></i> View Devices</button>
        </div>
      </div>
      <div class="inner-panel">
        <h3><i class="fas fa-info-circle"></i> Instructions</h3>
        <ul style="margin-left: 20px; color: var(--text3); font-size: 13px; line-height: 1.8;">
          <li><i class="fas fa-link"></i> Each student's passkey is bound to their specific device</li>
          <li><i class="fas fa-mobile-alt"></i> When a student gets a new device, their old passkey won't work</li>
          <li><i class="fas fa-key"></i> Click "Reset Passkey" and enter the student's ID to send a reset link</li>
          <li><i class="fas fa-ban"></i> After reset, the old device cannot be used for check-ins</li>
        </ul>
      </div>
      <div class="inner-panel">
        <h3><i class="fas fa-history"></i> Recent Reset Requests</h3>
        <div id="recent-resets-list"><div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading...</div></div>
      </div>
    `;
    
    const resetBtn = document.getElementById('reset-passkey-btn');
    const manageBtn = document.getElementById('manage-devices-btn');
    
    if (resetBtn) resetBtn.onclick = () => showPasskeyResetUI();
    if (manageBtn) manageBtn.onclick = () => showDeviceManagementUI();
    
    await loadRecentResets();
  }

  async function loadRecentResets() {
    const container = document.getElementById('recent-resets-list');
    if (!container) return;
    
    try {
      const myId = await getCurrentLecturerId();
      if (!myId) {
        container.innerHTML = '<div class="no-rec">Unable to load reset history</div>';
        return;
      }
      
      const resetsSnapshot = await firebase.firestore().collection('biometricResets')
        .where('lecturerId', '==', myId)
        .orderBy('createdAt', 'desc')
        .limit(10)
        .get();
      
      const recentResets = resetsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      if (recentResets.length === 0) {
        container.innerHTML = '<div class="no-rec">No recent reset requests</div>';
        return;
      }
      
      let html = '<div style="font-size: 13px;">';
      for (const reset of recentResets) {
        const date = new Date(reset.createdAt).toLocaleString();
        const status = reset.used ? 'Used' : (reset.expiresAt < Date.now() ? 'Expired' : 'Pending');
        html += `
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px; border-bottom: 1px solid var(--border); flex-wrap: wrap; gap: 8px;">
            <div>
              <strong>${escapeHtml(reset.studentName)}</strong><br>
              <span style="font-size: 11px; color: var(--text3);">ID: ${escapeHtml(reset.studentId)}</span>
            </div>
            <div style="font-size: 11px;">
              <span>${date}</span><br>
              <span class="pill ${reset.used ? 'pill-teal' : (reset.expiresAt < Date.now() ? 'pill-gray' : 'pill-amber')}">${status}</span>
            </div>
          </div>
        `;
      }
      html += '</div>';
      container.innerHTML = html;
    } catch(err) {
      console.error('Load recent resets error:', err);
      container.innerHTML = '<div class="no-rec">Error loading reset history</div>';
    }
  }

  async function showPasskeyResetUI() {
    const studentId = await MODAL.prompt(
      'Reset Student Passkey',
      'Enter the Student ID of the student who needs to reset their passkey:',
      { icon: '<i class="fas fa-fingerprint"></i>', placeholder: 'e.g., 10967696', confirmLabel: 'Continue' }
    );
    if (!studentId) return;
    
    const studentDoc = await firebase.firestore().collection('students').doc(studentId.toUpperCase()).get();
    const student = studentDoc.data();
    if (!student) {
      await MODAL.error('Student Not Found', `No student found with ID: ${studentId}`);
      return;
    }
    
    const confirmReset = await MODAL.confirm(
      'Confirm Passkey Reset',
      `Reset passkey for:<br/><br/>
       <strong>${escapeHtml(student.name)}</strong><br/>
       ID: ${escapeHtml(student.studentId)}<br/>
       Email: ${escapeHtml(student.email)}<br/><br/>
       This will erase their current passkey and unregister their device.`,
      { confirmLabel: 'Send Reset Link', confirmCls: 'btn-warning' }
    );
    if (!confirmReset) return;
    
    try {
      const myId = await getCurrentLecturerId();
      const user = await getCurrentUser();
      const token = Math.random().toString(36).substring(2, 34);
      const resetLink = `${CONFIG.SITE_URL}?reset=${token}`;
      
      await firebase.firestore().collection('students').doc(student.studentId).update({
        webAuthnCredentialId: null,
        webAuthnData: null,
        lastBiometricReset: Date.now(),
        biometricResetReason: 'device_change'
      });
      
      await firebase.firestore().collection('biometricResets').doc(token).set({
        token: token,
        studentId: student.studentId,
        studentName: student.name,
        studentEmail: student.email,
        lecturerId: myId,
        lecturerName: user?.name || 'Lecturer',
        reason: 'device_change_reset',
        createdAt: Date.now(),
        expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
        used: false
      });
      
      await MODAL.alert('Passkey Reset Link', 
        `<div style="text-align: center;">
           <div class="strip-amber" style="margin-bottom: 15px;">Share this link with the student:</div>
           <div style="background: var(--surface2); padding: 15px; border-radius: 8px; margin: 10px 0; word-break: break-all;">
             <a href="${resetLink}" target="_blank">${resetLink}</a>
           </div>
           <p style="font-size: 12px; margin-top: 10px;">This link expires in 7 days.</p>
         </div>`,
        { icon: '<i class="fas fa-link"></i>', btnLabel: 'OK' }
      );
      await loadRecentResets();
    } catch(err) {
      await MODAL.error('Error', err.message);
    }
  }

  async function showDeviceManagementUI() {
    const studentId = await MODAL.prompt(
      'Manage Student Devices',
      'Enter Student ID to view passkey status:',
      { icon: '<i class="fas fa-mobile-alt"></i>', placeholder: 'e.g., 10967696', confirmLabel: 'Search' }
    );
    if (!studentId) return;
    
    const studentDoc = await firebase.firestore().collection('students').doc(studentId.toUpperCase()).get();
    const student = studentDoc.data();
    if (!student) {
      await MODAL.error('Student Not Found', `No student found with ID: ${studentId}`);
      return;
    }
    
    const hasPasskey = !!(student.webAuthnCredentialId);
    const lastUse = student.lastBiometricUse ? new Date(student.lastBiometricUse).toLocaleString() : 'Never';
    const lastReset = student.lastBiometricReset ? new Date(student.lastBiometricReset).toLocaleString() : 'Never';
    const deviceCount = student.devices ? Object.keys(student.devices).length : 0;
    
    await MODAL.alert(
      `Student: ${escapeHtml(student.name)}`,
      `<div style="text-align: left;">
         <p><strong>ID:</strong> ${escapeHtml(student.studentId)}</p>
         <p><strong>Email:</strong> ${escapeHtml(student.email)}</p>
         <hr style="margin: 10px 0;">
         <p><strong>Passkey Status:</strong> ${hasPasskey ? 'Registered' : 'Not Registered'}</p>
         <p><strong>Registered Devices:</strong> ${deviceCount}</p>
         <p><strong>Last Passkey Use:</strong> ${lastUse}</p>
         <p><strong>Last Passkey Reset:</strong> ${lastReset}</p>
       </div>`,
      { icon: '<i class="fas fa-mobile-alt"></i>', btnLabel: 'Close' }
    );
  }

  function clearLecturerCache() {
    localStorage.removeItem('active_lecturer_id');
    localStorage.removeItem('active_lecturer_name');
    localStorage.removeItem('active_lecturer_dept');
    localStorage.removeItem('active_lecturer_timestamp');
    sessionStorage.removeItem('active_lecturer_id');
    sessionStorage.removeItem('active_lecturer_name');
    console.log('[CORE] Lecturer cache cleared');
  }

  startYearAutoRefresh();

  return {
    state,
    getCurrentLecturerId,
    getCurrentUser,
    getCurrentLecturerName,
    getGlobalMinAttendance,
    fetchGlobalMinAttendance,
    refreshGlobalMinAttendance,
    fetchLecturerName,
    updateTAHeader,
    addLecturerSwitchButton,
    preloadDashboardData,
    escapeHtml,
    getAcademicPeriod,
    getAttendanceCategory,
    getAvailableYears,
    getAcademicYearRange,
    getCurrentSemester,
    getDefaultYear,
    getDefaultSemester,
    refreshYearDropdowns,
    stopTimers,
    resetForm,
    switchTab,
    loadBiometricTab,
    showPasskeyResetUI,
    showDeviceManagementUI,
    loadRecentResets,
    clearLecturerCache,
    CACHE_CONFIG,
    getCachedLecturerName,
    updateCachedLecturerName,
    startActiveSessionsListener
  };
})();

window.SESSION_CORE = SESSION_CORE;
console.log('[SESSION_CORE] Firestore module loaded with fixed academic year logic');
