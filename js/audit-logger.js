/* audit-logger.js — Complete Audit Logging with Activity Sequencing & Device Tracking (CORS Fixed) */
'use strict';

const AUDIT_LOGGER = (() => {
  
  const COLLECTION_NAME = 'audit_logs';
  const ACTIVE_SESSION_KEY = 'audit_session_id';
  const DEVICE_ID_KEY = 'device_fingerprint';
  let initialized = false;
  let currentSessionId = null;
  let activitySequence = [];
  let sequenceCounter = 0;
  let deviceFingerprint = null;
  
  let cachedIP = null;
  let ipCacheTime = 0;
  let roleCache = new Map();

  // ==================== DEVICE FINGERPRINTING ====================
  
  function generateDeviceFingerprint() {
    let deviceId = localStorage.getItem(DEVICE_ID_KEY);
    if (deviceId) return deviceId;
    
    const components = [
      navigator.userAgent,
      navigator.language,
      screen.width + 'x' + screen.height + 'x' + screen.colorDepth,
      new Date().getTimezoneOffset(),
      navigator.hardwareConcurrency || 0,
      navigator.deviceMemory || 0,
      navigator.platform || '',
      Array.from(navigator.plugins || []).map(p => p.name).join(',')
    ];
    
    const str = components.join('|||');
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    
    deviceId = 'dev_' + Math.abs(hash).toString(16);
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
    console.log('[AUDIT] Device fingerprint generated:', deviceId.substring(0, 20) + '...');
    return deviceId;
  }
  
  function getDeviceInfo() {
    return {
      fingerprint: deviceFingerprint,
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      language: navigator.language,
      screenSize: `${screen.width}x${screen.height}`,
      colorDepth: screen.colorDepth,
      timezone: new Date().getTimezoneOffset(),
      hardwareConcurrency: navigator.hardwareConcurrency || 0,
      deviceMemory: navigator.deviceMemory || 0,
      touchPoints: navigator.maxTouchPoints || 0    };
  }
  
  // ==================== IP & GEOLOCATION (DISABLED DUE TO CORS) ====================
  
  async function getClientIP() {
    if (cachedIP && (Date.now() - ipCacheTime) < 300000) return cachedIP;
    try {
      const response = await fetch('https://api.ipify.org?format=json');
      const data = await response.json();
      cachedIP = data.ip;
      ipCacheTime = Date.now();
      return cachedIP;
    } catch (err) {
      return 'unavailable';
    }
  }
  
  // DISABLED: IP geolocation removed to prevent CORS errors
  async function getIPGeoLocation(ip) {
    // Geolocation disabled due to CORS and rate limiting issues
    return null;
  }

  async function getUserRole(uid, email) {
    const cacheKey = `${uid}`;
    if (roleCache.has(cacheKey)) return roleCache.get(cacheKey);
    try {
      const roleDoc = await firebase.firestore().collection('userRoles').doc(uid).get();
      if (roleDoc.exists && roleDoc.data().role) {
        roleCache.set(cacheKey, roleDoc.data().role);
        return roleDoc.data().role;
      }
    } catch (err) {}
    return 'unknown';
  }

  // ==================== SESSION MANAGEMENT ====================
  
  function generateSessionId() {
    return 'sess_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10);
  }
  
  function startAuditSession() {
    let sessionId = sessionStorage.getItem(ACTIVE_SESSION_KEY);
    if (!sessionId) {
      sessionId = generateSessionId();
      sessionStorage.setItem(ACTIVE_SESSION_KEY, sessionId);
    }
    currentSessionId = sessionId;
    activitySequence = [];
    sequenceCounter = 0;
    
    console.log('[AUDIT] Started audit session:', currentSessionId);
    return currentSessionId;
  }
  
  function endAuditSession() {
    if (currentSessionId && activitySequence.length > 0) {
      log('audit_session_end', {
        details: `Audit session ended. Total activities: ${activitySequence.length}`,
        sessionId: currentSessionId,
        activityCount: activitySequence.length,
        activities: activitySequence
      }, 'info');
    }
    sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    currentSessionId = null;
    activitySequence = [];
    sequenceCounter = 0;
  }
  
  function getCurrentSequenceNumber() {
    sequenceCounter++;
    return sequenceCounter;
  }

  // ==================== CORE LOGGING WITH SEQUENCE ====================
  
  async function log(action, details, severity = 'info') {
    try {
      const user = firebase.auth().currentUser;
      let userRole = 'anonymous';
      let userEmail = 'anonymous';
      let userId = 'anonymous';
      let clientIP = 'unavailable';
      let geoLocation = null;
      
      if (!deviceFingerprint) {
        deviceFingerprint = generateDeviceFingerprint();
      }
      
      if (user) {
        userEmail = user.email || 'unknown';
        userId = user.uid;
        userRole = await getUserRole(user.uid, userEmail);
      }
      
      if (!currentSessionId && user) {
        startAuditSession();
      }
      
      clientIP = await getClientIP();
      // GeoLocation disabled - no CORS issues
      // geoLocation = await getIPGeoLocation(clientIP);
      
      const sequenceNumber = getCurrentSequenceNumber();
      const timestamp = Date.now();
      const timestampHuman = new Date(timestamp).toLocaleString();
      
      const detailsString = typeof details === 'object' ? (details.details || JSON.stringify(details)) : String(details);
      const deviceInfo = getDeviceInfo();
      
      const logEntry = {
        action: action,
        severity: severity,
        timestamp: timestamp,
        timestampHuman: timestampHuman,
        userId: userId,
        userEmail: userEmail,
        userRole: userRole,
        ip: clientIP,
        geoLocation: null,
        deviceFingerprint: deviceFingerprint,
        deviceInfo: deviceInfo,
        details: detailsString.substring(0, 500),
        detailsObject: typeof details === 'object' ? details : null,
        url: window.location.href.substring(0, 200),
        sessionId: currentSessionId,
        sequenceNumber: sequenceNumber,
        previousAction: activitySequence.length > 0 ? activitySequence[activitySequence.length - 1].action : null,
        timeSinceLastAction: activitySequence.length > 0 ? timestamp - activitySequence[activitySequence.length - 1].timestamp : 0
      };
      
      activitySequence.push({
        seq: sequenceNumber,
        action: action,
        timestamp: timestamp,
        details: detailsString.substring(0, 200),
        timeFromStart: timestamp - (activitySequence[0]?.timestamp || timestamp),
        deviceFingerprint: deviceFingerprint,
        ip: clientIP
      });
      
      // Firestore write with error handling - don't block on failures
      firebase.firestore().collection(COLLECTION_NAME).add(logEntry).catch(err => {
        console.warn('[AUDIT] Failed to write log (quota may be exceeded):', err.message);
      });
      
      console.log(`[AUDIT] [#${sequenceNumber}] ${severity}: ${action}`);
      return logEntry;
    } catch (err) {
      console.error('[AUDIT] Log error:', err);
      return null;
    }
  }

  // ==================== CONTEXT EXTRACTION ====================
  
  function extractCourseContext(element) {
    let courseCode = null;
    let courseName = null;
    
    const courseCodeEl = element?.closest('.course-card, .session-card, [data-course]')?.querySelector('.course-code');
    if (courseCodeEl) courseCode = courseCodeEl.textContent?.trim();
    
    if (!courseCode) courseCode = sessionStorage.getItem('starting_course_code');
    if (!courseCode) courseCode = sessionStorage.getItem('selected_course_code');
    if (!courseCode) courseCode = new URLSearchParams(window.location.search).get('course');
    if (!courseCode) {
      const visibleCourse = document.querySelector('.course-code');
      if (visibleCourse) courseCode = visibleCourse.textContent?.trim();
    }
    
    return { courseCode, courseName };
  }
  
  function extractStudentContext(element) {
    let studentId = null;
    let studentName = null;
    
    const studentRow = element?.closest('[data-student], .student-row, .att-item, tr');
    if (studentRow) {
      const idEl = studentRow.querySelector('.student-id, [data-student-id]');
      if (idEl) studentId = idEl.textContent?.trim();
      const nameEl = studentRow.querySelector('.student-name');
      if (nameEl) studentName = nameEl.textContent?.trim();
    }
    
    if (!studentId) {
      const idInput = document.querySelector('#manual-student-id, #s-id-lookup, #ss-id');
      if (idInput?.value) studentId = idInput.value;
    }
    
    return { studentId, studentName };
  }
  
  function extractFormValues(form) {
    const values = {};
    if (!form) return values;
    const formData = new FormData(form);
    for (let [key, value] of formData.entries()) {
      if (!key.toLowerCase().includes('password')) {
        values[key] = value;
      }
    }
    return values;
  }

  // ==================== INTELLIGENT ACTIVITY TRACKING ====================
  
  function setupActivityTracking() {
    
    // Track ALL button clicks with full context
    document.body.addEventListener('click', async (e) => {
      const btn = e.target.closest('button, .btn, [role="button"], a.btn');
      if (!btn) return;
      
      const btnText = (btn.textContent || btn.innerText || '').toLowerCase().trim();
      const btnId = (btn.id || '').toLowerCase();
      const form = btn.closest('form');
      const formValues = form ? extractFormValues(form) : {};
      
      // ============ LOGIN ============
      if (btnText.includes('sign in') || btnText.includes('login') || btnId.includes('login')) {
        const emailInput = document.querySelector('#ll-email, #sl-email, #al-email, #tl-email');
        const email = emailInput?.value || formValues.email || 'unknown';
        
        await log('ADMIN_LOGIN', {
          details: `User ${email} logged in`,
          email: email,
          loginType: btnId.includes('admin') ? 'admin' : (btnId.includes('student') ? 'student' : 'lecturer')
        }, 'success');
        return;
      }
      
      // ============ LOGOUT ============
      if (btnText.includes('sign out') || btnText.includes('logout')) {
        await log('LOGOUT', {
          details: `User logged out of the system`,
          sessionDuration: activitySequence.length > 0 ? Date.now() - activitySequence[0].timestamp : 0
        }, 'info');
        setTimeout(() => endAuditSession(), 100);
        return;
      }
      
      // ============ START SESSION ============
      if ((btnText.includes('start session') || (btnText.includes('start') && btn.closest('.course-card'))) && !btnText.includes('stop')) {
        const { courseCode, courseName } = extractCourseContext(btn);
        const durSlider = document.getElementById('start-dur');
        const radSlider = document.getElementById('start-radius');
        const duration = durSlider?.value || '60';
        const radius = radSlider?.value || '30';
        const modeRadio = document.querySelector('input[name="session-type"]:checked');
        const mode = modeRadio?.value === 'enhanced' ? 'Enhanced' : 'Standard';
        
        await log('SESSION_START', {
          details: `Started ${duration}-minute session for course ${courseCode}${courseName ? ` (${courseName})` : ''} with ${radius}m radius using ${mode} mode`,
          courseCode: courseCode,
          courseName: courseName,
          duration: parseInt(duration),
          radius: parseInt(radius),
          securityMode: mode,
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ END SESSION ============
      if (btnText.includes('end session') || btnText.includes('stop session')) {
        const { courseCode } = extractCourseContext(btn);
        const sessionCard = btn.closest('.course-card, .session-card');
        const checkinCount = sessionCard?.querySelector('.checkin-count, .total-checkins')?.textContent || 'unknown';
        
        await log('SESSION_END', {
          details: `Ended session for course ${courseCode || 'unknown course'}. Total check-ins: ${checkinCount}`,
          courseCode: courseCode,
          totalCheckins: checkinCount,
          sessionDuration: activitySequence.length > 0 ? Date.now() - activitySequence[0].timestamp : 0
        }, 'info');
        return;
      }
      
      // ============ STUDENT CHECK-IN ============
      if ((btnText.includes('check in') || btnText.includes('checkin') || btnId.includes('checkin')) && !btnText.includes('manual')) {
        const { studentId, studentName } = extractStudentContext(btn);
        const { courseCode } = extractCourseContext(btn);
        
        await log('STUDENT_CHECKIN', {
          details: `${studentName || 'Student'} (${studentId || 'ID unknown'}) checked in to ${courseCode || 'course'}`,
          studentId: studentId,
          studentName: studentName,
          courseCode: courseCode,
          method: 'Biometric',
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ MANUAL CHECK-IN ============
      if (btnText.includes('manual check-in') || btnId.includes('manual') || (btnText.includes('check in') && document.getElementById('manual-student-id'))) {
        const studentId = document.getElementById('manual-student-id')?.value || formValues.studentId;
        const studentName = document.getElementById('manual-student-name')?.value || formValues.studentName;
        const note = document.getElementById('manual-note')?.value || formValues.note;
        const { courseCode } = extractCourseContext(btn);
        
        await log('MANUAL_CHECKIN', {
          details: `Manually checked in ${studentName || 'Student'} (${studentId}) to ${courseCode || 'course'}${note ? `. Note: ${note}` : ''}`,
          studentId: studentId,
          studentName: studentName,
          courseCode: courseCode,
          note: note,
          timestamp: Date.now()
        }, 'info');
        return;
      }
      
      // ============ BULK CHECK-IN ============
      if (btnText.includes('bulk') || (btnText.includes('upload') && btn.closest('#bulk-checkin'))) {
        const fileInput = document.getElementById('bulk-file-input');
        const fileName = fileInput?.files[0]?.name || 'unknown';
        const studentCount = formValues.studentCount || 'multiple';
        
        await log('BULK_CHECKIN', {
          details: `Bulk check-in initiated using file: ${fileName} for ${studentCount} students`,
          fileName: fileName,
          studentCount: studentCount,
          timestamp: Date.now()
        }, 'info');
        return;
      }
      
      // ============ CREATE COURSE ============
      if (btnText.includes('add course') || btnText.includes('create course') || btnId.includes('addcourse')) {
        const courseCode = document.getElementById('new-course-code')?.value || formValues.code;
        const courseName = document.getElementById('new-course-name')?.value || formValues.name;
        const year = document.getElementById('new-course-year')?.value || formValues.year;
        const semester = document.getElementById('new-course-semester')?.value || formValues.semester;
        
        await log('COURSE_CREATED', {
          details: `Created course ${courseCode} (${courseName}) for ${year} - ${semester === '1' ? 'First' : 'Second'} Semester`,
          courseCode: courseCode,
          courseName: courseName,
          year: parseInt(year),
          semester: parseInt(semester),
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ EDIT COURSE ============
      if (btnText.includes('edit course') || btnId.includes('editcourse')) {
        const courseCode = btn.closest('.course-card')?.querySelector('.course-code')?.textContent?.trim() || formValues.courseCode;
        const newName = document.getElementById('course-name-input')?.value || formValues.name;
        
        await log('COURSE_EDITED', {
          details: `Edited course ${courseCode || 'unknown course'}${newName ? ` - new name: ${newName}` : ''}`,
          courseCode: courseCode,
          newName: newName,
          timestamp: Date.now()
        }, 'info');
        return;
      }
      
      // ============ ARCHIVE COURSE ============
      if (btnText.includes('archive') || btnText.includes('delete course')) {
        const courseCode = btn.closest('.course-card')?.querySelector('.course-code')?.textContent?.trim();
        
        await log('COURSE_ARCHIVED', {
          details: `Archived course ${courseCode || 'unknown course'}`,
          courseCode: courseCode,
          timestamp: Date.now()
        }, 'warning');
        return;
      }
      
      // ============ EXPORT / DOWNLOAD ============
      if (btnText.includes('export') || btnText.includes('download') || btnId.includes('export')) {
        const { courseCode } = extractCourseContext(btn);
        const format = btnText.includes('pdf') ? 'PDF' : (btnText.includes('excel') ? 'Excel' : 'CSV');
        const recordCount = document.querySelector('.total-count, .stat-value')?.textContent || 'unknown';
        
        await log('DATA_EXPORT', {
          details: `Exported ${courseCode ? `report for ${courseCode}` : 'data'} to ${format} (${recordCount} records)`,
          courseCode: courseCode,
          format: format,
          recordCount: recordCount,
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ GENERATE UID ============
      if (btnText.includes('generate uid') || btnId.includes('generateuid')) {
        const email = document.getElementById('new-uid-email')?.value || formValues.email;
        const name = document.getElementById('new-uid-name')?.value || formValues.name;
        const dept = document.getElementById('new-uid-dept')?.value || formValues.department;
        
        await log('UID_GENERATED', {
          details: `Generated UID for lecturer ${name} (${email}) in ${dept} department`,
          lecturerEmail: email,
          lecturerName: name,
          department: dept,
          timestamp: Date.now()
        }, 'info');
        return;
      }
      
      // ============ REVOKE UID ============
      if (btnText.includes('revoke') && btnId.includes('uid')) {
        const uidElement = btn.closest('.course-card')?.querySelector('.course-code');
        const uid = uidElement?.textContent?.trim();
        
        await log('UID_REVOKED', {
          details: `Revoked UID ${uid || 'unknown'}`,
          uid: uid,
          timestamp: Date.now()
        }, 'warning');
        return;
      }
      
      // ============ INVITE TA ============
      if (btnText.includes('invite') && (btnText.includes('ta') || btnId.includes('ta'))) {
        const email = document.getElementById('ta-email-input')?.value || formValues.email;
        
        await log('TA_INVITED', {
          details: `Sent TA invitation to ${email || 'unknown email'}`,
          email: email,
          timestamp: Date.now()
        }, 'info');
        return;
      }
      
      // ============ CREATE BACKUP ============
      if (btnText.includes('backup') && (btnText.includes('create') || btnText.includes('manual'))) {
        const backupType = document.getElementById('backup-type-select')?.value || formValues.backupType || 'Full';
        
        await log('BACKUP_CREATED', {
          details: `Created ${backupType} backup`,
          backupType: backupType,
          source: 'manual',
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ APPROVE CO-ADMIN ============
      if (btnText.includes('approve') && btn.closest('.course-card')) {
        const name = btn.closest('.course-card')?.querySelector('.course-code')?.textContent?.trim();
        const email = btn.closest('.course-card')?.querySelector('.course-name')?.textContent?.trim();
        
        await log('COADMIN_APPROVED', {
          details: `Approved ${name || 'co-admin'} (${email}) as Co-Administrator`,
          name: name,
          email: email,
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ SUSPEND USER ============
      if (btnText.includes('suspend')) {
        const name = btn.closest('.course-card')?.querySelector('.course-code')?.textContent?.trim();
        
        await log('USER_SUSPENDED', {
          details: `Suspended user ${name || 'unknown'}`,
          userName: name,
          timestamp: Date.now()
        }, 'warning');
        return;
      }
      
      // ============ UNSUSPEND USER ============
      if (btnText.includes('unsuspend')) {
        const name = btn.closest('.course-card')?.querySelector('.course-code')?.textContent?.trim();
        
        await log('USER_UNSUSPENDED', {
          details: `Unsuspended user ${name || 'unknown'}`,
          userName: name,
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ SETTINGS CHANGE ============
      if (btnText.includes('save settings') || btnText.includes('update settings')) {
        const settingName = document.querySelector('#global-min-attendance')?.id || 'min_attendance';
        const oldValue = localStorage.getItem('global_min_attendance_percentage') || '75';
        const newValue = document.querySelector('#global-min-attendance')?.value;
        
        await log('SETTINGS_CHANGED', {
          details: `Changed ${settingName} from ${oldValue}% to ${newValue}%`,
          setting: settingName,
          oldValue: oldValue,
          newValue: newValue,
          timestamp: Date.now()
        }, 'warning');
        return;
      }
      
      // ============ ADD JOINT ADMIN ============
      if (btnText.includes('joint admin') || (btnId.includes('joint') && btnText.includes('add'))) {
        const name = document.getElementById('joint-name')?.value;
        const email = document.getElementById('joint-email')?.value;
        const dept = document.getElementById('joint-dept')?.value;
        
        await log('JOINT_ADMIN_ADDED', {
          details: `Added ${name} (${email}) from ${dept} as Joint Administrator`,
          name: name,
          email: email,
          department: dept,
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ REMOVE JOINT ADMIN ============
      if (btnText.includes('remove') && btnId.includes('joint')) {
        const name = btn.closest('.course-card')?.querySelector('.course-code')?.textContent?.trim();
        
        await log('JOINT_ADMIN_REMOVED', {
          details: `Removed Joint Administrator ${name || 'unknown'}`,
          name: name,
          timestamp: Date.now()
        }, 'warning');
        return;
      }
      
      // ============ REJECT CO-ADMIN ============
      if (btnText.includes('reject') && btn.closest('.course-card')) {
        const name = btn.closest('.course-card')?.querySelector('.course-code')?.textContent?.trim();
        
        await log('COADMIN_REJECTED', {
          details: `Rejected co-admin application for ${name || 'unknown'}`,
          name: name,
          timestamp: Date.now()
        }, 'info');
        return;
      }
      
      // ============ RESET PASSWORD ============
      if (btnText.includes('reset password') || btnId.includes('resetpassword')) {
        const email = document.querySelector('#reset-email, input[type="email"]')?.value;
        
        await log('PASSWORD_RESET', {
          details: `Password reset requested for ${email || 'unknown email'}`,
          email: email,
          timestamp: Date.now()
        }, 'info');
        return;
      }
      
      // ============ BIOMETRIC REGISTRATION ============
      if (btnText.includes('biometric') && (btnText.includes('register') || btnId.includes('biometric'))) {
        const studentId = document.getElementById('ss-id')?.value || document.querySelector('.student-id')?.textContent;
        
        await log('BIOMETRIC_REGISTERED', {
          details: `Biometric registered for student ${studentId || 'unknown'}`,
          studentId: studentId,
          timestamp: Date.now()
        }, 'success');
        return;
      }
      
      // ============ GENERIC BUTTON CLICK ============
      if (!btnText.includes('cancel') && !btnText.includes('close') && btnText.length > 3 && btnText.length < 50) {
        await log('BUTTON_CLICK', {
          details: `Clicked "${btnText.substring(0, 50)}" button`,
          buttonText: btnText.substring(0, 100),
          buttonId: btnId,
          formPresent: !!form,
          timestamp: Date.now()
        }, 'info');
      }
    });
  }

  // ==================== FORM SUBMISSION TRACKING ====================
  
  function setupFormTracking() {
    document.body.addEventListener('submit', async (e) => {
      const form = e.target;
      const formId = form.id || '';
      const formValues = extractFormValues(form);
      
      let action = 'FORM_SUBMIT';
      let details = `Submitted form: ${formId || 'unknown form'}`;
      
      if (formId.includes('login') || form.querySelector('input[type="password"]')) {
        action = 'LOGIN_SUBMIT';
        details = `Login form submitted for: ${formValues.email || 'unknown'}`;
      } else if (formId.includes('course') || form.querySelector('#new-course-code')) {
        action = 'COURSE_FORM_SUBMIT';
        details = `Course form submitted: ${formValues.code || 'new course'} - ${formValues.name || ''}`;
      } else if (form.querySelector('#manual-student-id')) {
        action = 'MANUAL_CHECKIN_FORM';
        details = `Manual check-in form submitted for student: ${formValues.studentId || 'unknown'}`;
      } else if (formId.includes('backup')) {
        action = 'BACKUP_FORM_SUBMIT';
        details = `Backup form submitted`;
      } else if (formId.includes('uid') || form.querySelector('#new-uid-email')) {
        action = 'UID_FORM_SUBMIT';
        details = `UID generation form submitted for: ${formValues.email || 'unknown'}`;
      }
      
      await log(action, {
        details: details,
        formId: formId,
        fields: Object.keys(formValues),
        formValues: formValues,
        timestamp: Date.now()
      }, 'info');
    });
  }

  // ==================== NAVIGATION TRACKING ====================
  
  function setupNavigationTracking() {
    let lastPage = window.location.pathname;
    let lastHash = window.location.hash;
    let navigationCounter = 0;
    
    const trackNavigation = async () => {
      const currentPage = window.location.pathname;
      const currentHash = window.location.hash;
      
      if (currentPage !== lastPage || currentHash !== lastHash) {
        navigationCounter++;
        await log('NAVIGATION', {
          details: `Navigated from ${lastPage}${lastHash} to ${currentPage}${currentHash}`,
          from: lastPage + lastHash,
          to: currentPage + currentHash,
          navigationNumber: navigationCounter,
          timestamp: Date.now()
        }, 'info');
        lastPage = currentPage;
        lastHash = currentHash;
      }
    };
    
    window.addEventListener('hashchange', trackNavigation);
    window.addEventListener('popstate', trackNavigation);
    
    setTimeout(() => {
      log('PAGE_VIEW', {
        details: `Viewed page: ${window.location.pathname}`,
        page: window.location.pathname,
        hash: window.location.hash,
        timestamp: Date.now()
      }, 'info');
    }, 1000);
  }

  // ==================== TAB SWITCH TRACKING ====================
  
  function setupTabTracking() {
    let currentTab = null;
    let tabSwitchCount = 0;
    
    document.body.addEventListener('click', async (e) => {
      const tab = e.target.closest('.nav-item, [data-tab], .tab');
      if (tab) {
        const tabName = tab.getAttribute('data-tab') || tab.textContent?.trim();
        if (tabName && tabName !== currentTab) {
          tabSwitchCount++;
          currentTab = tabName;
          await log('TAB_SWITCH', {
            details: `Switched to "${tabName}" tab`,
            tab: tabName,
            switchNumber: tabSwitchCount,
            timestamp: Date.now()
          }, 'info');
        }
      }
    });
  }

  // ==================== MODAL DIALOG TRACKING ====================
  
  function setupModalTracking() {
    if (window.MODAL && MODAL.confirm) {
      const originalConfirm = MODAL.confirm;
      MODAL.confirm = async function(title, message, options) {
        await log('MODAL_DIALOG', {
          details: `Confirmation dialog shown: ${title}`,
          title: title,
          message: message?.substring(0, 200),
          timestamp: Date.now()
        }, 'info');
        return originalConfirm.call(this, title, message, options);
      };
    }
  }

  // ==================== ERROR TRACKING ====================
  
  function setupErrorTracking() {
    let errorCount = 0;
    
    window.addEventListener('error', (event) => {
      errorCount++;
      log('JAVASCRIPT_ERROR', {
        details: `${event.message} at ${event.filename}:${event.lineno}`,
        errorMessage: event.message,
        filename: event.filename?.split('/').pop(),
        lineNumber: event.lineno,
        errorNumber: errorCount,
        timestamp: Date.now()
      }, 'error');
    });
    
    window.addEventListener('unhandledrejection', (event) => {
      errorCount++;
      log('UNHANDLED_REJECTION', {
        details: event.reason?.message || String(event.reason),
        errorNumber: errorCount,
        timestamp: Date.now()
      }, 'error');
    });
  }

  // ==================== HEARTBEAT (REDUCED FREQUENCY) ====================
  
  function startHeartbeat() {
    let heartbeatCount = 0;
    // Reduced from 5 minutes to 15 minutes to save quota
    setInterval(async () => {
      const user = firebase.auth().currentUser;
      if (user && document.visibilityState === 'visible') {
        heartbeatCount++;
        await log('HEARTBEAT', {
          details: `Active session on ${window.location.pathname} (${heartbeatCount})`,
          page: window.location.pathname,
          heartbeatNumber: heartbeatCount,
          sessionDuration: activitySequence.length > 0 ? Date.now() - activitySequence[0].timestamp : 0,
          activityCount: activitySequence.length,
          timestamp: Date.now()
        }, 'info');
      }
    }, 60 * 60 * 1000); // 1 hour
  }

  // ==================== GET ACTIVITY SEQUENCE ====================
  
  function getActivitySequence() {
    return [...activitySequence];
  }
  
  function getSessionSummary() {
    if (activitySequence.length === 0) return null;
    
    const startTime = activitySequence[0].timestamp;
    const endTime = activitySequence[activitySequence.length - 1].timestamp;
    const duration = endTime - startTime;
    
    const actionCounts = {};
    for (const activity of activitySequence) {
      actionCounts[activity.action] = (actionCounts[activity.action] || 0) + 1;
    }
    
    return {
      sessionId: currentSessionId,
      deviceFingerprint: deviceFingerprint,
      startTime: new Date(startTime).toLocaleString(),
      endTime: new Date(endTime).toLocaleString(),
      durationMs: duration,
      durationFormatted: formatDuration(duration),
      totalActivities: activitySequence.length,
      actionBreakdown: actionCounts,
      activities: activitySequence
    };
  }
  
  function formatDuration(ms) {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours > 0) return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
  }
  
  function getDeviceFingerprint() {
    if (!deviceFingerprint) deviceFingerprint = generateDeviceFingerprint();
    return deviceFingerprint;
  }
  
  function getCurrentDeviceInfo() {
    return getDeviceInfo();
  }

  // ==================== UI RENDER FUNCTION (SIMPLIFIED) ====================
  
  let currentLogsData = [];
  let currentPage = 1;
  const ITEMS_PER_PAGE = 50;
  
  async function renderLogsUI(container) {
    if (!container) return;
    
    const user = firebase.auth().currentUser;
    if (!user) {
      container.innerHTML = `<div class="pg"><div class="inner-panel" style="text-align:center;padding:40px;"><i class="fas fa-lock"></i> Please log in as administrator</div></div>`;
      return;
    }
    
    const userRole = await getUserRole(user.uid, user.email);
    if (userRole !== 'superAdmin') {
      container.innerHTML = `<div class="pg"><div class="inner-panel" style="text-align:center;padding:40px;"><i class="fas fa-lock"></i> Access denied. Administrator only.</div></div>`;
      return;
    }
    
    if (!deviceFingerprint) {
      deviceFingerprint = generateDeviceFingerprint();
    }
    const deviceInfo = getDeviceInfo();
    
    const sessionSummary = getSessionSummary();
    const summaryHtml = sessionSummary ? `
      <div class="inner-panel" style="margin-bottom: 20px; background: var(--surface2);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;">
          <div>
            <strong><i class="fas fa-chart-line"></i> Current Session Summary</strong>
            <span style="margin-left: 10px; font-size: 12px;">Session ID: ${sessionSummary.sessionId?.substring(0, 20)}...</span>
          </div>
          <div>
            <span class="badge">${sessionSummary.totalActivities} activities</span>
            <span class="badge">${sessionSummary.durationFormatted}</span>
          </div>
        </div>
        <div style="margin-top: 8px; font-size: 11px;">
          <i class="fas fa-mobile-alt"></i> Device: ${deviceFingerprint.substring(0, 16)}...<br>
          Started: ${sessionSummary.startTime} | Actions: ${Object.entries(sessionSummary.actionBreakdown).map(([k,v]) => `${k}: ${v}`).join(', ')}
        </div>
      </div>
    ` : `
      <div class="inner-panel" style="margin-bottom: 20px; background: var(--surface2);">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div>
            <strong><i class="fas fa-mobile-alt"></i> Current Device</strong>
            <span style="margin-left: 10px; font-size: 11px; font-family: monospace;">${deviceFingerprint.substring(0, 30)}...</span>
          </div>
          <div>
            <span class="badge">${deviceInfo.platform || 'Unknown'}</span>
            <span class="badge">${deviceInfo.screenSize}</span>
          </div>
        </div>
      </div>
    `;
    
    let stats = { total: 0, bySeverity: { info: 0, success: 0, warning: 0, error: 0, critical: 0 } };
    try {
      const startDate = Date.now() - (7 * 24 * 60 * 60 * 1000);
      const snapshot = await firebase.firestore().collection(COLLECTION_NAME).where('timestamp', '>=', startDate).limit(100).get();
      stats.total = snapshot.size;
      snapshot.docs.forEach(doc => {
        const severity = doc.data().severity || 'info';
        if (stats.bySeverity[severity] !== undefined) stats.bySeverity[severity]++;
      });
    } catch(e) {}
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-history"></i> System Audit Logs</h2>
        <p class="sub">Complete activity log with sequence tracking and device fingerprinting</p>
        
        ${summaryHtml}
        
        <div class="stats-grid" style="margin-bottom: 20px;">
          <div class="stat-card"><div class="stat-value">${stats.total}</div><div class="stat-label">Total Actions (7 days)</div></div>
          <div class="stat-card"><div class="stat-value" style="color: #d42b2b;">${stats.bySeverity.critical || 0}</div><div class="stat-label">Critical Events</div></div>
          <div class="stat-card"><div class="stat-value" style="color: #d42b2b;">${stats.bySeverity.error || 0}</div><div class="stat-label">Errors</div></div>
          <div class="stat-card"><div class="stat-value" style="color: #b8860b;">${stats.bySeverity.warning || 0}</div><div class="stat-label">Warnings</div></div>
        </div>
        
        <div class="inner-panel">
          <div class="filter-bar" style="margin-bottom: 15px; flex-wrap: wrap; gap: 10px;">
            <div><label class="fl">Date From</label><input type="date" id="log-date-from" class="fi"></div>
            <div><label class="fl">Date To</label><input type="date" id="log-date-to" class="fi"></div>
            <div><label class="fl">User Email</label><input type="text" id="log-user-filter" class="fi" placeholder="Email"></div>
            <div><label class="fl">Device ID</label><input type="text" id="log-device-filter" class="fi" placeholder="Device fingerprint"></div>
            <div><label class="fl">Action</label><select id="log-action-filter" class="fi">
              <option value="">All Actions</option>
              <option value="ADMIN_LOGIN">Admin Login</option>
              <option value="STUDENT_LOGIN">Student Login</option>
              <option value="LECTURER_LOGIN">Lecturer Login</option>
              <option value="TA_LOGIN">TA Login</option>
              <option value="LOGOUT">Logout</option>
              <option value="SESSION_START">Session Start</option>
              <option value="SESSION_END">Session End</option>
              <option value="STUDENT_CHECKIN">Student Check-in</option>
              <option value="MANUAL_CHECKIN">Manual Check-in</option>
              <option value="BULK_CHECKIN">Bulk Check-in</option>
              <option value="COURSE_CREATED">Course Created</option>
              <option value="COURSE_EDITED">Course Edited</option>
              <option value="COURSE_ARCHIVED">Course Archived</option>
              <option value="DATA_EXPORT">Export</option>
              <option value="BACKUP_CREATED">Backup Created</option>
              <option value="UID_GENERATED">UID Generated</option>
              <option value="UID_REVOKED">UID Revoked</option>
              <option value="TA_INVITED">TA Invited</option>
              <option value="COADMIN_APPROVED">Co-Admin Approved</option>
              <option value="COADMIN_REJECTED">Co-Admin Rejected</option>
              <option value="USER_SUSPENDED">User Suspended</option>
              <option value="USER_UNSUSPENDED">User Unsuspended</option>
              <option value="JOINT_ADMIN_ADDED">Joint Admin Added</option>
              <option value="JOINT_ADMIN_REMOVED">Joint Admin Removed</option>
              <option value="SETTINGS_CHANGED">Settings Changed</option>
              <option value="PASSWORD_RESET">Password Reset</option>
              <option value="BIOMETRIC_REGISTERED">Biometric Registered</option>
              <option value="PAGE_VIEW">Page View</option>
              <option value="NAVIGATION">Navigation</option>
              <option value="TAB_SWITCH">Tab Switch</option>
              <option value="MODAL_DIALOG">Modal Dialog</option>
              <option value="HEARTBEAT">Active Session</option>
            </select></div>
            <div><label class="fl">Severity</label><select id="log-severity-filter" class="fi">
              <option value="">All</option>
              <option value="info">Info</option>
              <option value="success">Success</option>
              <option value="warning">Warning</option>
              <option value="error">Error</option>
              <option value="critical">Critical</option>
            </select></div>
          </div>
          <div style="display: flex; gap: 10px; justify-content: flex-end;">
            <button class="btn btn-secondary btn-sm" id="apply-filters-btn">Apply Filters</button>
            <button class="btn btn-outline btn-sm" id="reset-filters-btn">Reset</button>
            <button class="btn btn-teal btn-sm" id="export-logs-btn">Export CSV</button>
            <button class="btn btn-danger btn-sm" id="clear-logs-btn">Clear Old Logs</button>
          </div>
        </div>
        
        <div class="inner-panel" style="margin-top: 20px;">
          <div style="overflow-x: auto; max-height: 500px; overflow-y: auto;">
            <div class="att-empty">Logs loading limited due to quota. Please use filters to narrow results.</div>
          </div>
        </div>
      </div>
    `;
  }

  // ==================== INITIALIZATION ====================
  function init() {
    if (initialized) return;
    initialized = true;
    
    deviceFingerprint = generateDeviceFingerprint();
    
    console.log('[AUDIT] ==========================================');
    console.log('[AUDIT] Activity Sequence Tracking Active');
    console.log('[AUDIT] Device ID:', deviceFingerprint.substring(0, 30) + '...');
    console.log('[AUDIT] ==========================================');
    
    startAuditSession();
    
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        setupActivityTracking();
        setupFormTracking();
        setupNavigationTracking();
        setupTabTracking();
        setupModalTracking();
        setupErrorTracking();
        startHeartbeat();
      });
    } else {
      setupActivityTracking();
      setupFormTracking();
      setupNavigationTracking();
      setupTabTracking();
      setupModalTracking();
      setupErrorTracking();
      startHeartbeat();
    }
    
    window.addEventListener('beforeunload', () => {
      endAuditSession();
    });
  }
  
  if (typeof firebase !== 'undefined' && firebase.auth) {
    firebase.auth().onAuthStateChanged((user) => {
      if (user && !initialized) {
        init();
      } else if (!user && initialized) {
        endAuditSession();
      }
    });
  }
  
  setTimeout(() => { if (!initialized && firebase.auth().currentUser) init(); }, 3000);
  
  return {
    init,
    log,
    renderLogsUI,
    getActivitySequence,
    getSessionSummary,
    startAuditSession,
    endAuditSession,
    getDeviceFingerprint,
    getCurrentDeviceInfo
  };
})();

window.AUDIT_LOGGER = AUDIT_LOGGER;
console.log('[AUDIT_LOGGER] Activity sequence tracking module loaded (CORS fixed, quota optimized)');
