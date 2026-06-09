/* student-core.js — Core utilities for Student Dashboard */
'use strict';

const STUDENT_CORE = (() => {
  
  const state = {
    currentStudent: null,
    enrolledCourses: [],
    currentSelectedYear: null,
    currentSelectedSemester: null,
    currentMessageCourse: null,
    availableYears: [],
    isLoading: false,
    timetable: [],           // Initialize as empty array
    personalStudyTimes: [],  // Initialize as empty array
    currentFilterCourseKey: null,
    currentFilterLecturer: null,
    currentHistoryPage: 1,
    itemsPerPage: 15,
    audioContext: null,
    refreshInterval: null,
    notificationCheckInterval: null,
    upcomingCheckInterval: null,
    activeSessionListener: null,
    isPreloading: false
  };
  
  // Cache system
  const cache = {
    sessions: null,
    lecturers: new Map(),
    lastCacheTime: 0,
    cacheDuration: 30000,
    pendingPromises: new Map()
  };
  
  // Rate limiters
  const rateLimiters = {
    sessions: { maxRequests: 30, timeWindow: 60000, requests: [] },
    filters: { maxRequests: 40, timeWindow: 60000, requests: [] },
    exports: { maxRequests: 5, timeWindow: 60000, requests: [] }
  };
  
  // ==================== HELPER FUNCTIONS ====================
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  function formatTime(timestamp) {
    if (!timestamp) return 'Just now';
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return minutes + ' min ago';
    if (hours < 24) return hours + ' hour' + (hours > 1 ? 's' : '') + ' ago';
    return days + ' day' + (days > 1 ? 's' : '') + ' ago';
  }
  
  function timeToMinutes(timeStr) {
    if (!timeStr) return 0;
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 60 + minutes;
  }
  
  function formatTime24(timeStr) {
    if (!timeStr) return '—';
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours.toString().padStart(2, '0') + ':' + minutes.toString().padStart(2, '0');
  }
  
  function formatTime12(timeStr) {
    if (!timeStr) return '—';
    const [hours, minutes] = timeStr.split(':').map(Number);
    const ampm = hours < 12 ? 'AM' : 'PM';
    const displayHour = hours === 0 ? 12 : (hours > 12 ? hours - 12 : hours);
    return displayHour + ':' + minutes.toString().padStart(2, '0') + ' ' + ampm;
  }
  
  function getCurrentDay() {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[new Date().getDay()];
  }
  
  function doTimesOverlap(start1, end1, start2, end2) {
    if (!start1 || !end1 || !start2 || !end2) return false;
    const start1Min = timeToMinutes(start1);
    const end1Min = timeToMinutes(end1);
    const start2Min = timeToMinutes(start2);
    const end2Min = timeToMinutes(end2);
    return (start1Min < end2Min && start2Min < end1Min);
  }
  
  function getCourseKey(courseCode, lecId) {
    return courseCode + '_' + lecId;
  }
  
  // ==================== YEAR UTILITIES ====================
  
  function getAvailableYears() {
    const currentYear = new Date().getFullYear();
    const startYear = 2020;
    const years = [];
    for (let year = startYear; year <= currentYear + 1; year++) {
      years.push(year);
    }
    return years;
  }
  
  function getAcademicYearRange() {
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth();
    const academicYear = currentMonth >= 7 ? currentYear : currentYear - 1;
    return {
      startYear: academicYear,
      endYear: academicYear + 1,
      display: academicYear + '/' + (academicYear + 1)
    };
  }
  
  function getCurrentSemester() {
    const currentMonth = new Date().getMonth();
    if (currentMonth >= 7 && currentMonth <= 11) {
      return 1;
    } else if (currentMonth >= 0 && currentMonth <= 4) {
      return 2;
    }
    return 1;
  }
  
  function getCurrentAcademicPeriod() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    
    let academicYear = year;
    let semester = 1;
    
    if (month >= 7) {
      academicYear = year;
      semester = 1;
    } else if (month >= 0 && month <= 4) {
      academicYear = year - 1;
      semester = 2;
    } else {
      academicYear = year;
      semester = 1;
    }
    
    return { year: academicYear, semester: semester };
  }
  
  function getDefaultYear() {
    const period = getCurrentAcademicPeriod();
    return period.year;
  }
  
  function getDefaultSemester() {
    const period = getCurrentAcademicPeriod();
    return period.semester;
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
          select.appendChild(option);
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
        console.log('[STUDENT_CORE] New year detected, refreshing year dropdowns');
        refreshYearDropdowns();
      }
    }, 60 * 60 * 1000);
  }
  
  // ==================== TIMETABLE FIRESTORE LOADERS ====================
  
  async function loadTimetableFromFirestore() {
    if (!state.currentStudent) return false;
    
    try {
      const docId = `${state.currentStudent.studentId}_${state.currentSelectedYear}_${state.currentSelectedSemester}`;
      const sanitizedDocId = docId.replace(/[.#$[\]/]/g, '_');
      
      const doc = await firebase.firestore()
        .collection('user_timetables')
        .doc(sanitizedDocId)
        .get();
      
      if (doc.exists && doc.data().timetable) {
        const cloudData = doc.data();
        if (Array.isArray(cloudData.timetable) && cloudData.timetable.length > 0) {
          state.timetable = cloudData.timetable;
          const key = 'timetable_' + state.currentStudent.studentId + '_' + state.currentSelectedYear + '_' + state.currentSelectedSemester;
          localStorage.setItem(key, JSON.stringify(state.timetable));
          console.log('[STUDENT_CORE] Loaded timetable from Firestore:', state.timetable.length, 'entries');
          return true;
        }
      }
    } catch(e) {
      console.error('[STUDENT_CORE] Error loading timetable from Firestore:', e);
    }
    return false;
  }
  
  async function loadStudyTimesFromFirestore() {
    if (!state.currentStudent) return false;
    
    try {
      const docId = `${state.currentStudent.studentId}_study_${state.currentSelectedYear}_${state.currentSelectedSemester}`;
      const sanitizedDocId = docId.replace(/[.#$[\]/]/g, '_');
      
      const doc = await firebase.firestore()
        .collection('user_study_times')
        .doc(sanitizedDocId)
        .get();
      
      if (doc.exists && doc.data().studyTimes) {
        const cloudData = doc.data();
        if (Array.isArray(cloudData.studyTimes) && cloudData.studyTimes.length > 0) {
          state.personalStudyTimes = cloudData.studyTimes;
          const key = 'personal_study_' + state.currentStudent.studentId + '_' + state.currentSelectedYear + '_' + state.currentSelectedSemester;
          localStorage.setItem(key, JSON.stringify(state.personalStudyTimes));
          console.log('[STUDENT_CORE] Loaded study times from Firestore:', state.personalStudyTimes.length, 'entries');
          return true;
        }
      }
    } catch(e) {
      console.error('[STUDENT_CORE] Error loading study times from Firestore:', e);
    }
    return false;
  }
  
  // ==================== TIMETABLE STORAGE ====================
  
  function restoreTimetableFromStorage() {
    if (!state.currentStudent) return false;
    
    const key = 'timetable_' + state.currentStudent.studentId + '_' + state.currentSelectedYear + '_' + state.currentSelectedSemester;
    const saved = localStorage.getItem(key);
    if (saved) {
      try {
        const loadedTimetable = JSON.parse(saved);
        if (Array.isArray(loadedTimetable)) {
          state.timetable = loadedTimetable;
          console.log('[STUDENT_CORE] Restored timetable from localStorage:', state.timetable.length, 'entries for period', state.currentSelectedYear, state.currentSelectedSemester);
          return true;
        }
      } catch(e) {
        console.error('[STUDENT_CORE] Failed to restore timetable:', e);
      }
    }
    
    // Also try to load from Firestore directly
    loadTimetableFromFirestore().catch(e => console.warn('[STUDENT_CORE] Could not load timetable from Firestore:', e));
    
    if (!state.timetable) state.timetable = [];
    return false;
  }
  
  function restoreStudyTimesFromStorage() {
    if (!state.currentStudent) return false;
    
    const key = 'personal_study_' + state.currentStudent.studentId + '_' + state.currentSelectedYear + '_' + state.currentSelectedSemester;
    const saved = localStorage.getItem(key);
    if (saved) {
      try {
        const loadedStudyTimes = JSON.parse(saved);
        if (Array.isArray(loadedStudyTimes)) {
          state.personalStudyTimes = loadedStudyTimes;
          console.log('[STUDENT_CORE] Restored study times from localStorage:', state.personalStudyTimes.length, 'entries');
          return true;
        }
      } catch(e) {
        console.error('[STUDENT_CORE] Failed to restore study times:', e);
      }
    }
    
    // Also try to load from Firestore directly
    loadStudyTimesFromFirestore().catch(e => console.warn('[STUDENT_CORE] Could not load study times from Firestore:', e));
    
    if (!state.personalStudyTimes) state.personalStudyTimes = [];
    return false;
  }
  
  // ==================== ATTENDANCE UTILITIES ====================
  
  function getGlobalMinAttendance() {
    const saved = localStorage.getItem('global_min_attendance_percentage');
    if (saved && !isNaN(parseInt(saved))) {
      return parseInt(saved);
    }
    return 75;
  }
  
  function getRiskLevel(percentage) {
    const minAttendance = getGlobalMinAttendance();
    if (percentage >= 80) {
      return { level: 'good', text: 'Good Standing', color: 'var(--teal)', icon: '<i class="fas fa-check-circle"></i>' };
    }
    if (percentage >= minAttendance) {
      return { level: 'warning', text: 'Needs Attention', color: 'var(--amber)', icon: '<i class="fas fa-exclamation-triangle"></i>' };
    }
    return { level: 'critical', text: 'At Risk', color: 'var(--danger)', icon: '<i class="fas fa-times-circle"></i>' };
  }
  
  // ==================== STUDENT DATA MANAGEMENT ====================
  
  async function getCurrentStudent() {
    if (state.currentStudent) {
      return state.currentStudent;
    }
    
    try {
      const session = await AUTH.getSession();
      if (session && session.role === 'student') {
        state.currentStudent = session;
        return session;
      }
    } catch (err) {
      console.error('[STUDENT_CORE] Error getting session:', err);
    }
    
    return null;
  }
  
  // IMPORTANT: This function must exist for student-overview.js to work
  function getCurrentStudentSync() {
    return state.currentStudent;
  }
  
  function setCurrentStudent(student) {
    console.log('[STUDENT_CORE] Setting current student:', student?.studentId, student?.name);
    state.currentStudent = student;
    if (student) {
      localStorage.setItem(CONFIG.KEYS.USER_SESSION, JSON.stringify({ ...student, role: 'student' }));
    }
  }
  
  function getEnrolledCourses() {
    return state.enrolledCourses;
  }
  
  function setEnrolledCourses(courses) {
    state.enrolledCourses = courses;
  }
  
  function getState() {
    return state;
  }
  
  function getCache() {
    return cache;
  }
  
  function getRateLimiters() {
    return rateLimiters;
  }
  
  // ==================== LOAD STUDENT DATA ====================
  
  async function loadStudentData() {
    const currentStudent = await getCurrentStudent();
    if (!currentStudent) {
      console.log('[STUDENT_CORE] No student logged in');
      return [];
    }
    
    const year = state.currentSelectedYear || getDefaultYear();
    const semester = state.currentSelectedSemester || getDefaultSemester();
    
    state.currentSelectedYear = year;
    state.currentSelectedSemester = semester;
    state.availableYears = getAvailableYears();
    
    console.log('[STUDENT_CORE] Loading student data for:', currentStudent.studentId, year, semester);
    
    try {
      const enrollmentsSnapshot = await firebase.firestore()
        .collection('enrollments')
        .where('studentId', '==', currentStudent.studentId)
        .where('year', '==', year)
        .where('semester', '==', semester)
        .get();
      
      const enrolledCourses = [];
      for (const doc of enrollmentsSnapshot.docs) {
        const enrollment = doc.data();
        
        let lecturerName = '—';
        if (enrollment.lecId) {
          try {
            const lecturerDoc = await firebase.firestore().collection('lecs').doc(enrollment.lecId).get();
            if (lecturerDoc.exists) {
              lecturerName = lecturerDoc.data().name || '—';
            }
          } catch (err) {
            console.warn('[STUDENT_CORE] Could not fetch lecturer:', err);
          }
        }
        
        enrolledCourses.push({
          courseCode: enrollment.courseCode,
          courseName: enrollment.courseName || enrollment.courseCode,
          lecId: enrollment.lecId,
          lecturerName: lecturerName,
          year: enrollment.year,
          semester: enrollment.semester,
          enrolledAt: enrollment.enrolledAt,
          active: enrollment.active !== false
        });
      }
      
      state.enrolledCourses = enrolledCourses;
      console.log('[STUDENT_CORE] Enrolled courses:', enrolledCourses.length);
      
      updateSidebarInfo(currentStudent);
      
      return enrolledCourses;
      
    } catch (err) {
      console.error('[STUDENT_CORE] Error loading student data:', err);
      return [];
    }
  }
  
  async function refreshStudentData() {
    state.currentStudent = null;
    state.enrolledCourses = [];
    await getCurrentStudent();
    await loadStudentData();
  }
  
  // ==================== UI HELPERS ====================
  
  function updateSidebarInfo(student) {
    const sidebarName = document.getElementById('student-sidebar-name');
    const sidebarId = document.getElementById('student-sidebar-id');
    const userName = document.getElementById('student-dash-name');
    const userAvatar = document.getElementById('student-avatar');
    
    if (sidebarName && student) {
      sidebarName.innerHTML = '<i class="fas fa-user-graduate"></i> ' + escapeHtml(student.name || 'Student');
    }
    if (sidebarId && student) {
      sidebarId.innerHTML = 'ID: ' + escapeHtml(student.studentId || '—');
    }
    if (userName && student) {
      userName.textContent = student.name || 'Student';
    }
    if (userAvatar) {
      userAvatar.innerHTML = '<i class="fas fa-user-graduate"></i>';
    }
  }
  
  function showLoadingIndicator() {
    const container = document.getElementById('overview-view');
    if (container) {
      container.innerHTML = `
        <div class="dashboard-loading" style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 400px;">
          <div class="loading-spinner" style="width: 50px; height: 50px; border: 4px solid var(--surface2); border-top-color: var(--ug); border-radius: 50%; animation: spin 0.8s linear infinite;"></div>
          <div class="loading-text" style="margin-top: 15px; color: var(--text3);"><i class="fas fa-spinner fa-pulse"></i> Loading your dashboard...</div>
        </div>
      `;
    }
  }
  
  function hideLoadingIndicator() {
    // Will be replaced by actual content
  }
  
  // ==================== PRELOAD & CLEANUP ====================
  
  async function preloadStudentData() {
    if (state.isPreloading) return;
    state.isPreloading = true;
    
    console.log('[STUDENT_CORE] Preloading data...');
    const startTime = performance.now();
    
    const studentId = state.currentStudent?.studentId;
    if (!studentId) {
      state.isPreloading = false;
      return;
    }
    
    const promises = [
      DB.SESSION.getAll().catch(e => console.warn('Session preload failed:', e)),
      DB.ENROLLMENT.getStudentEnrollments(studentId).catch(e => console.warn('Enrollment preload failed:', e))
    ];
    
    await Promise.allSettled(promises);
    console.log('[STUDENT_CORE] Preload completed in', performance.now() - startTime, 'ms');
    state.isPreloading = false;
  }
  
  function stopAllTimers() {
    if (state.refreshInterval) clearInterval(state.refreshInterval);
    if (state.notificationCheckInterval) clearInterval(state.notificationCheckInterval);
    if (state.upcomingCheckInterval) clearInterval(state.upcomingCheckInterval);
    if (state.activeSessionListener) { 
      state.activeSessionListener(); 
      state.activeSessionListener = null; 
    }
  }
  
  function logout() { 
    stopAllTimers(); 
    AUTH.clearSession(); 
    APP.goTo('landing'); 
  }
  
  // ==================== DEVICE FINGERPRINTING ====================
  
  async function generateDeviceFingerprint() {
    console.log('[STUDENT_CORE] Generating device fingerprint');
    
    const components = [
      navigator.userAgent,
      navigator.language,
      screen.width + 'x' + screen.height + 'x' + screen.colorDepth,
      new Date().getTimezoneOffset(),
      navigator.hardwareConcurrency || 0,
      navigator.deviceMemory || 0,
      navigator.platform || ''
    ];
    
    const str = components.join('|||');
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    const fingerprint = Math.abs(hash).toString(16);
    
    console.log('[STUDENT_CORE] Device fingerprint generated');
    return fingerprint;
  }
  
  function sanitizeFirebaseKey(key) {
    if (!key) return 'unknown_device';
    let sanitized = String(key).replace(/[.#$[\]/]/g, '_');
    if (sanitized.length === 0) sanitized = 'device_' + Date.now();
    if (!isNaN(parseInt(sanitized[0]))) sanitized = 'd_' + sanitized;
    return sanitized;
  }
  
  // ==================== INITIALIZATION ====================
  
  async function init() {
    console.log('[STUDENT_CORE] Initializing...');
    
    try {
      const student = await getCurrentStudent();
      if (!student) {
        console.log('[STUDENT_CORE] No student found');
        return false;
      }
      
      if (!state.currentSelectedYear) {
        state.currentSelectedYear = getDefaultYear();
      }
      if (!state.currentSelectedSemester) {
        state.currentSelectedSemester = getDefaultSemester();
      }
      
      state.availableYears = getAvailableYears();
      
      // Initialize empty arrays if not already
      if (!state.timetable) state.timetable = [];
      if (!state.personalStudyTimes) state.personalStudyTimes = [];
      
      await loadStudentData();
      
      // Restore timetable and study times from storage
      restoreTimetableFromStorage();
      restoreStudyTimesFromStorage();
      
      startYearAutoRefresh();
      
      console.log('[STUDENT_CORE] Initialized for student:', student.studentId);
      return true;
    } catch (err) {
      console.error('[STUDENT_CORE] Init error:', err);
      return false;
    }
  }
  
  // ==================== EXPORTS ====================
  
  return {
    // State
    state,
    cache,
    rateLimiters,
    
    // Student data
    getCurrentStudent,
    getCurrentStudentSync,
    setCurrentStudent,
    getEnrolledCourses,
    setEnrolledCourses,
    getState,
    getCache,
    getRateLimiters,
    loadStudentData,
    refreshStudentData,
    
    // Year utilities
    getAvailableYears,
    getAcademicYearRange,
    getCurrentSemester,
    getCurrentAcademicPeriod,
    getDefaultYear,
    getDefaultSemester,
    refreshYearDropdowns,
    startYearAutoRefresh,
    
    // Time utilities
    timeToMinutes,
    formatTime24,
    formatTime12,
    getCurrentDay,
    doTimesOverlap,
    getCourseKey,
    formatTime,
    
    // Attendance utilities
    getGlobalMinAttendance,
    getRiskLevel,
    
    // Device fingerprinting
    generateDeviceFingerprint,
    sanitizeFirebaseKey,
    
    // UI helpers
    showLoadingIndicator,
    hideLoadingIndicator,
    updateSidebarInfo,
    escapeHtml,
    
    // Timetable storage (core functions)
    restoreTimetableFromStorage,
    restoreStudyTimesFromStorage,
    loadTimetableFromFirestore,
    loadStudyTimesFromFirestore,
    
    // Preload & cleanup
    preloadStudentData,
    stopAllTimers,
    logout,
    
    // Init
    init
  };
})();

window.STUDENT_CORE = STUDENT_CORE;
console.log('[STUDENT_CORE] Module loaded with timetable Firestore support');
