/* session-sessions.js — Session Management with Firestore (Fixed QR) */
'use strict';

const SESSION_SESSIONS = (() => {
  const core = () => window.SESSION_CORE;
  
  const DEFAULT_RADIUS = 30;
  const MIN_RADIUS = 10;
  const MAX_RADIUS = 100;
  const GPS_TIMEOUT_MS = 20000;
  const GPS_MAX_ATTEMPTS = 5;
  const GPS_REQUIRED_ACCURACY = 100;
  
  let activeSessionsCache = [];
  let lastActiveFetch = 0;
  const ACTIVE_CACHE_TTL = 10000;
  
  const ACCURACY_BUFFER = {
    EXCELLENT: { maxAccuracy: 15, multiplier: 0.8 },
    GOOD: { maxAccuracy: 30, multiplier: 1.0 },
    FAIR: { maxAccuracy: 60, multiplier: 1.5 },
    POOR: { maxAccuracy: 100, multiplier: 2.0 },
    VERY_POOR: { maxAccuracy: 200, multiplier: 3.0 }
  };
  
  function getBufferMultiplier(accuracy) {
    for (const [level, config] of Object.entries(ACCURACY_BUFFER)) {
      if (accuracy <= config.maxAccuracy) {
        return config.multiplier;
      }
    }
    return ACCURACY_BUFFER.VERY_POOR.multiplier;
  }
  
  function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  }
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  async function getEffectiveLecturerId() {
    const user = firebase.auth().currentUser;
    if (!user) return null;
    
    const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', user.email).limit(1).get();
    
    if (!taSnapshot.empty) {
      const activeLecturerId = sessionStorage.getItem('active_lecturer_id');
      if (activeLecturerId) {
        return activeLecturerId;
      }
      
      const ta = taSnapshot.docs[0].data();
      const lecturers = ta.lecturers || [];
      const endedTenures = ta.endedTenures || {};
      
      for (const lecId of lecturers) {
        if (!endedTenures[lecId]) {
          return lecId;
        }
      }
    }
    
    return user.uid;
  }
  
  async function getLecturerLocation() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation not supported'));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: GPS_TIMEOUT_MS,
        maximumAge: 0
      });
    });
  }
  
  async function getLecturerLocationWithRetry() {
    console.log('[SESSION] Getting lecturer location');
    
    let attempts = 0;
    let bestAccuracy = Infinity;
    let bestPosition = null;
    
    while (attempts < GPS_MAX_ATTEMPTS) {
      attempts++;
      console.log('[SESSION] GPS attempt ' + attempts + '/' + GPS_MAX_ATTEMPTS);
      
      try {
        const position = await getLecturerLocation();
        const accuracy = position.coords.accuracy;
        
        console.log('[SESSION] GPS accuracy: ' + accuracy.toFixed(1) + 'm');
        
        if (accuracy < bestAccuracy) {
          bestAccuracy = accuracy;
          bestPosition = position;
        }
        
        if (accuracy <= GPS_REQUIRED_ACCURACY) {
          console.log('[SESSION] GPS accuracy acceptable');
          return { success: true, position, accuracy };
        }
        
        if (attempts < GPS_MAX_ATTEMPTS) {
          await new Promise(r => setTimeout(r, 3000));
        }
        
      } catch (err) {
        console.warn('[SESSION] GPS attempt ' + attempts + ' failed:', err.message);
        if (attempts < GPS_MAX_ATTEMPTS) {
          await new Promise(r => setTimeout(r, 3000));
        }
      }
    }
    
    if (bestPosition && bestAccuracy <= GPS_REQUIRED_ACCURACY) {
      console.log('[SESSION] Using best accuracy: ' + bestAccuracy.toFixed(1) + 'm');
      return { success: true, position: bestPosition, accuracy: bestAccuracy };
    }
    
    return { 
      success: false, 
      accuracy: bestAccuracy,
      message: 'Could not get acceptable GPS accuracy. Best: ' + bestAccuracy.toFixed(1) + 'm. Required: <=100m.'
    };
  }
  
  async function getStartLocation() {
    const btn = document.getElementById('start-get-loc-btn');
    const startBtn = document.getElementById('start-gen-btn');
    const statusIcon = document.getElementById('gps-status-icon');
    const statusText = document.getElementById('gps-status-text');
    const accuracyEl = document.getElementById('gps-accuracy');
    const effectiveEl = document.getElementById('gps-effective');
    const radiusSlider = document.getElementById('start-radius');
    
    if (!btn) return;
    
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> Acquiring GPS...';
    
    if (statusText) statusText.innerHTML = 'Acquiring GPS signal...';
    if (statusIcon) {
      statusIcon.innerHTML = '<i class="fas fa-spinner fa-pulse"></i>';
      statusIcon.classList.remove('acquired');
    }
    
    try {
      const result = await getLecturerLocationWithRetry();
      
      if (result.success) {
        const lat = result.position.coords.latitude;
        const lng = result.position.coords.longitude;
        const accuracy = result.accuracy;
        const radius = radiusSlider ? parseInt(radiusSlider.value) : DEFAULT_RADIUS;
        const multiplier = getBufferMultiplier(accuracy);
        const buffer = accuracy * multiplier;
        const effectiveRadius = radius + buffer;
        
        window._currentLecturerLat = lat;
        window._currentLecturerLng = lng;
        window._currentLecturerAccuracy = accuracy;
        
        if (statusIcon) {
          statusIcon.innerHTML = '<i class="fas fa-check-circle"></i>';
          statusIcon.classList.add('acquired');
        }
        if (statusText) statusText.innerHTML = 'Location acquired';
        if (accuracyEl) {
          let qualityText = accuracy <= 15 ? 'Excellent' : (accuracy <= 30 ? 'Good' : (accuracy <= 60 ? 'Fair' : (accuracy <= 100 ? 'Poor' : 'Very Poor')));
          accuracyEl.innerHTML = 'Accuracy: +/-' + Math.round(accuracy) + 'm (' + qualityText + ')';
        }
        if (effectiveEl) {
          effectiveEl.innerHTML = 'Buffer: ' + Math.round(buffer) + 'm<br>';
          effectiveEl.innerHTML += 'Effective Check-in Radius: ' + Math.round(effectiveRadius) + 'm';
        }
        
        if (startBtn) {
          startBtn.disabled = false;
          startBtn.style.opacity = '1';
          startBtn.title = '';
        }
        
        btn.innerHTML = '<i class="fas fa-sync-alt"></i> Refresh Location';
        btn.disabled = false;
        
        const coordsSpan = document.getElementById('location-coords');
        if (coordsSpan) {
          coordsSpan.innerHTML = '<small>Your location: ' + lat.toFixed(6) + ', ' + lng.toFixed(6) + '</small>';
          coordsSpan.style.display = 'block';
        }
        
        const radiusHint = document.getElementById('radius-hint');
        if (radiusHint) {
          radiusHint.innerHTML = '<i class="fas fa-map-marker-alt"></i> With current GPS accuracy (+/-' + Math.round(accuracy) + 'm), effective check-in radius: ' + Math.round(effectiveRadius) + 'm';
        }
        
      } else {
        if (statusIcon) statusIcon.innerHTML = '<i class="fas fa-exclamation-triangle"></i>';
        if (statusText) statusText.innerHTML = 'GPS acquisition failed';
        if (accuracyEl) accuracyEl.innerHTML = 'Error: ' + (result.message || 'Could not get location');
        
        btn.innerHTML = '<i class="fas fa-sync-alt"></i> Try Again';
        btn.disabled = false;
        
        if (startBtn) {
          startBtn.disabled = true;
          startBtn.style.opacity = '0.5';
          startBtn.title = 'Please acquire GPS location first';
        }
      }
    } catch (err) {
      console.error('GPS error:', err);
      if (statusIcon) statusIcon.innerHTML = '<i class="fas fa-exclamation-triangle"></i>';
      if (statusText) statusText.innerHTML = 'GPS error';
      if (accuracyEl) accuracyEl.innerHTML = 'Error: ' + err.message;
      
      btn.innerHTML = '<i class="fas fa-sync-alt"></i> Try Again';
      btn.disabled = false;
      
      if (startBtn) {
        startBtn.disabled = true;
        startBtn.style.opacity = '0.5';
      }
    }
  }
  
  function addSessionStartStyles() {
    if (document.getElementById('session-start-styles')) return;
    
    const style = document.createElement('style');
    style.id = 'session-start-styles';
    style.textContent = `
      .session-start-card { background: var(--surface); border-radius: 24px; box-shadow: 0 20px 40px rgba(0,0,0,0.1); padding: 28px; border: 1px solid var(--border); }
      .session-card-header { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 2px solid var(--ug); }
      .session-card-header i { font-size: 28px; color: var(--ug); }
      .session-card-header h2 { margin: 0; font-size: 22px; color: var(--ug); }
      .session-section { background: var(--surface2); border-radius: 16px; padding: 20px; margin-bottom: 20px; border: 1px solid var(--border); }
      .session-section-header { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 600; color: var(--ug); margin-bottom: 16px; }
      .course-info-box { text-align: center; padding: 16px; background: linear-gradient(135deg, var(--ug), #001f5c); border-radius: 12px; color: white; }
      .course-code-large { font-size: 24px; font-weight: 700; letter-spacing: 1px; }
      .course-name-large { font-size: 16px; margin: 8px 0; opacity: 0.95; }
      .radio-group { display: flex; gap: 20px; margin-bottom: 16px; flex-wrap: wrap; }
      .radio-option { flex: 1; display: flex; align-items: center; gap: 12px; padding: 16px; background: var(--surface); border-radius: 12px; cursor: pointer; transition: all 0.2s; border: 2px solid transparent; }
      .radio-option:hover { transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
      .radio-option input { display: none; }
      .radio-option .radio-custom { width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--border); position: relative; }
      .radio-option input:checked + .radio-custom { border-color: var(--teal); }
      .radio-option input:checked + .radio-custom::after { content: ''; width: 10px; height: 10px; background: var(--teal); border-radius: 50%; position: absolute; top: 3px; left: 3px; }
      .radio-content { flex: 1; }
      .radio-content strong { display: block; font-size: 14px; }
      .radio-content small { font-size: 11px; color: var(--text3); }
      .recommended-badge { display: inline-block; background: var(--teal); color: white; font-size: 9px; padding: 2px 6px; border-radius: 10px; margin-left: 8px; }
      .security-note { font-size: 12px; padding: 10px 12px; border-radius: 8px; background: var(--surface); margin-top: 8px; }
      .secure-note { background: var(--teal-s); color: var(--teal); border-left: 3px solid var(--teal); }
      .standard-note { background: var(--amber-s); color: var(--amber-t); border-left: 3px solid var(--amber); }
      .session-two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 0; }
      .modern-slider { width: 100%; height: 4px; -webkit-appearance: none; background: var(--border); border-radius: 2px; outline: none; }
      .modern-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; background: var(--ug); border-radius: 50%; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,0.2); }
      .slider-labels { display: flex; justify-content: space-between; margin-top: 8px; font-size: 11px; color: var(--text3); }
      .slider-value { font-weight: 600; color: var(--ug); }
      .radius-hint { font-size: 11px; color: var(--text3); margin-top: 8px; padding: 6px 10px; background: var(--surface); border-radius: 6px; }
      .gps-status-panel { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
      .gps-status-icon { width: 48px; height: 48px; background: var(--surface); border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 24px; color: var(--amber); }
      .gps-status-icon.acquired { color: var(--teal); }
      .gps-status-info { flex: 1; }
      .gps-status-text { font-weight: 600; font-size: 14px; }
      .gps-accuracy, .gps-effective { font-size: 11px; color: var(--text3); }
      .btn-gps { background: var(--ug); color: white; border: none; padding: 10px 20px; border-radius: 8px; cursor: pointer; font-size: 13px; transition: all 0.2s; }
      .btn-gps:hover { background: var(--ug-d); transform: translateY(-1px); }
      .btn-gps:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }
      .action-buttons { display: flex; gap: 16px; justify-content: flex-end; }
      .action-buttons .btn { padding: 12px 28px; width: auto; font-size: 14px; }
      @media (max-width: 640px) { .session-start-card { padding: 16px; } .session-two-col { grid-template-columns: 1fr; gap: 16px; } .radio-group { flex-direction: column; } .gps-status-panel { flex-direction: column; text-align: center; } .action-buttons { flex-direction: column; } .action-buttons .btn { width: 100%; } }
    `;
    document.head.appendChild(style);
  }
  
  async function generateAndStartSession() {
    console.log('[SESSION] generateAndStartSession STARTED');
    
    const genBtn = document.getElementById('start-gen-btn');
    if (!genBtn) {
      console.error('[SESSION] Start button not found');
      await MODAL.error('Error', 'Start button not found. Please refresh the page.');
      return;
    }
    
    genBtn.disabled = true;
    genBtn.innerHTML = '<span class="spin"></span> Processing...';
    
    try {
      const courseCode = sessionStorage.getItem('starting_course_code');
      const courseName = sessionStorage.getItem('starting_course_name');
      const courseYear = parseInt(sessionStorage.getItem('starting_course_year'));
      const courseSemester = parseInt(sessionStorage.getItem('starting_course_semester'));
      
      if (!courseCode) {
        throw new Error('No course selected. Please go back and select a course.');
      }
      
      const durSlider = document.getElementById('start-dur');
      const radiusSlider = document.getElementById('start-radius');
      const mins = durSlider ? parseInt(durSlider.value) : 60;
      let radius = radiusSlider ? parseInt(radiusSlider.value) : DEFAULT_RADIUS;
      
      const standardRadio = document.querySelector('input[name="session-type"][value="standard"]');
      const useSonic = !(standardRadio && standardRadio.checked);
      const useGPS = true;
      
      const lecLat = window._currentLecturerLat;
      const lecLng = window._currentLecturerLng;
      const lecturerAccuracy = window._currentLecturerAccuracy || 50;
      
      if (!lecLat || !lecLng) {
        throw new Error('Location not acquired. Please click "Get Current Location" first and wait for GPS.');
      }
      
      const user = firebase.auth().currentUser;
      if (!user) throw new Error('You must be logged in to start a session');
      
      const effectiveLecId = await getEffectiveLecturerId();
      console.log('[SESSION] Effective Lecturer ID for session:', effectiveLecId);
      
      let lecturerDoc = await firebase.firestore().collection('lecs').doc(effectiveLecId).get();
      let lecturerDepartment = 'Unknown';
      let lecturerName = user.displayName || 'Lecturer';
      
      if (!lecturerDoc.exists) {
        await firebase.firestore().collection('lecs').doc(effectiveLecId).set({
          id: effectiveLecId,
          name: lecturerName,
          email: user.email,
          department: 'Computer Science',
          status: 'active',
          createdAt: Date.now()
        });
        lecturerDoc = await firebase.firestore().collection('lecs').doc(effectiveLecId).get();
      }
      
      const lecturer = lecturerDoc.data();
      lecturerName = lecturer.name || lecturerName;
      lecturerDepartment = lecturer.department || 'Unknown';
      
      const coursesSnapshot = await firebase.firestore().collection('courses')
        .where('lecId', '==', effectiveLecId)
        .where('code', '==', courseCode)
        .where('year', '==', courseYear)
        .where('semester', '==', courseSemester)
        .limit(1)
        .get();
      
      if (coursesSnapshot.empty) {
        const courseId = effectiveLecId + '_' + courseCode + '_' + courseYear + '_' + courseSemester;
        await firebase.firestore().collection('courses').doc(courseId).set({
          code: courseCode,
          name: courseName,
          year: courseYear,
          semester: courseSemester,
          lecId: effectiveLecId,
          active: true,
          createdAt: Date.now()
        });
      }
      
      const activeSessionsSnapshot = await firebase.firestore().collection('active_sessions')
        .where('lecFbId', '==', effectiveLecId)
        .get();
      
      for (const doc of activeSessionsSnapshot.docs) {
        const session = doc.data();
        if (session.courseCode === courseCode && session.expiresAt > Date.now()) {
          throw new Error('A session for ' + courseCode + ' is already active. End it first.');
        }
      }
      
      const sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
      const token = 'tok_' + Math.random().toString(36).substring(2, 22) + Math.random().toString(36).substring(2, 10);
      const now = new Date();
      const dateStr = now.toLocaleDateString('en-GB', {day:'2-digit', month:'short', year:'numeric'});
      const expiresAt = Date.now() + mins * 60000;
      
      if (useSonic && typeof SONIC_VERIFICATION !== 'undefined') {
        genBtn.innerHTML = '<span class="spin"></span> Starting ultrasonic...';
        await SONIC_VERIFICATION.startBroadcast(sessionId);
      }
      
      const multiplier = getBufferMultiplier(lecturerAccuracy);
      const buffer = lecturerAccuracy * multiplier;
      const effectiveRadius = radius + buffer;
      
      const sessionData = {
        id: sessionId,
        token: token,
        courseCode: courseCode,
        courseName: courseName,
        lecturer: lecturerName,
        lecFbId: effectiveLecId,
        originalCreatorId: user.uid,
        creatorRole: user.role || 'lecturer',
        department: lecturerDepartment,
        date: dateStr,
        expiresAt: expiresAt,
        durationMins: mins,
        radius: radius,
        lecturerAccuracy: lecturerAccuracy,
        lat: lecLat,
        lng: lecLng,
        locEnabled: useGPS,
        sonicRequired: useSonic,
        active: true,
        createdAt: Date.now(),
        year: courseYear,
        semester: courseSemester,
        totalCheckins: 0,
        mode: useSonic ? 'enhanced' : 'standard',
        effectiveRadius: Math.round(effectiveRadius),
        buffer: Math.round(buffer)
      };
      
      await Promise.all([
        firebase.firestore().collection('sessions_all').doc(sessionId).set(sessionData),
        firebase.firestore().collection('sessions_' + courseYear).doc(sessionId).set(sessionData),
        firebase.firestore().collection('active_sessions').doc(sessionId).set({
          id: sessionId,
          lecFbId: effectiveLecId,
          expiresAt: expiresAt,
          courseCode: courseCode,
          year: courseYear
        })
      ]);
      
      sessionStorage.removeItem('starting_course_code');
      sessionStorage.removeItem('starting_course_name');
      sessionStorage.removeItem('starting_course_year');
      sessionStorage.removeItem('starting_course_semester');
      
      const qrPayload = btoa(JSON.stringify({
        id: sessionId,
        token: token,
        code: courseCode,
        course: courseName,
        date: dateStr,
        expiresAt: expiresAt,
        lat: lecLat,
        lng: lecLng,
        radius: radius,
        locEnabled: useGPS,
        sonicRequired: useSonic,
        effectiveRadius: Math.round(effectiveRadius)
      })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
      
      const qrUrl = window.location.origin + window.location.pathname + '?ci=' + qrPayload;
      
      let successMessage = 'Session for ' + courseCode + ' has started!\n\n';
      successMessage += 'Your Location: ' + lecLat.toFixed(6) + ', ' + lecLng.toFixed(6) + '\n';
      successMessage += 'GPS Accuracy: +/- ' + lecturerAccuracy.toFixed(1) + 'm\n';
      successMessage += 'Check-in Radius: ' + radius + 'm\n';
      successMessage += 'Dynamic Buffer: ' + Math.round(buffer) + 'm\n';
      successMessage += 'Effective Check-in Radius: ' + Math.round(effectiveRadius) + 'm\n\n';
      
      if (useSonic) {
        successMessage += 'SECURITY MODE: ENHANCED\n';
        successMessage += 'Students must pass ALL THREE:\n';
        successMessage += '  \u2022 GPS Location Check\n';
        successMessage += '  \u2022 Ultrasonic Proximity Check\n';
        successMessage += '  \u2022 Biometric Verification\n\n';
        successMessage += 'Keep your phone speaker facing the students for ultrasonic to work.';
      } else {
        successMessage += 'SECURITY MODE: STANDARD\n';
        successMessage += 'Students must pass:\n';
        successMessage += '  \u2022 GPS Location Check\n';
        successMessage += '  \u2022 Biometric Verification\n';
      }
      
      await MODAL.alert(
        'Session Started',
        '<div style="text-align: center;">' +
           '<div style="font-size: 48px; margin-bottom: 10px;"><i class="fas fa-check-circle"></i></div>' +
           '<p><strong>' + successMessage + '</strong></p>' +
           '<div id="session-qr-code" style="margin: 15px auto;"></div>' +
           '<p class="note">Session expires at ' + new Date(expiresAt).toLocaleTimeString() + '</p>' +
           '<button class="btn btn-secondary btn-sm" onclick="navigator.clipboard.writeText(\'' + qrUrl + '\')">Copy Link</button>' +
         '</div>',
        { icon: '', btnLabel: 'Close', width: '450px' }
      );
      
      setTimeout(() => {
        const qrContainer = document.getElementById('session-qr-code');
        if (qrContainer && typeof QRCode !== 'undefined') {
          qrContainer.innerHTML = '';
          qrContainer.style.textAlign = 'center';
          qrContainer.style.margin = '0 auto';
          qrContainer.style.padding = '10px';
          qrContainer.style.backgroundColor = '#ffffff';
          qrContainer.style.borderRadius = '8px';
          qrContainer.style.width = '220px';
          qrContainer.style.minHeight = '220px';
          
          new QRCode(qrContainer, {
            text: qrUrl,
            width: 200,
            height: 200,
            colorDark: '#000000',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.H
          });
        }
      }, 100);
      
      activeSessionsCache = [];
      await loadActiveSessions();
      
      const sessionTab = document.querySelector('[data-tab="session"]');
      if (sessionTab) {
        sessionTab.click();
      }
      
    } catch (err) {
      console.error('[SESSION] Error:', err);
      await MODAL.error('Error', err.message);
    } finally {
      genBtn.disabled = false;
      genBtn.innerHTML = '<i class="fas fa-play"></i> Start Session';
    }
  }
  
  async function showStartSessionPage(courseCode, courseName, year, semester) {
    sessionStorage.setItem('starting_course_code', courseCode);
    sessionStorage.setItem('starting_course_name', courseName);
    sessionStorage.setItem('starting_course_year', year);
    sessionStorage.setItem('starting_course_semester', semester);
    
    const container = document.getElementById('courses-grid-container');
    if (!container) return;
    
    addSessionStartStyles();
    
    container.innerHTML = `
      <div class="session-start-container" style="max-width: 650px; margin: 0 auto;">
        <button class="btn btn-outline btn-sm" id="back-to-courses-btn" style="margin-bottom: 20px;">
          <i class="fas fa-arrow-left"></i> Back to Courses
        </button>
        
        <div class="session-start-card">
          <div class="session-card-header">
            <i class="fas fa-play-circle"></i>
            <h2>Start New Session</h2>
          </div>
          
          <div class="session-section">
            <div class="session-section-header">
              <i class="fas fa-book-open"></i>
              <span>Course Information</span>
            </div>
            <div class="course-info-box">
              <div class="course-code-large">${escapeHtml(courseCode)}</div>
              <div class="course-name-large">${escapeHtml(courseName)}</div>
              <div class="course-period">
                <i class="fas fa-calendar-alt"></i> ${year} - ${semester === 1 ? 'First Semester' : 'Second Semester'}
              </div>
            </div>
          </div>
          
          <div class="session-section">
            <div class="session-section-header">
              <i class="fas fa-shield-alt"></i>
              <span>Session Security Level</span>
            </div>
            <div class="radio-group">
              <label class="radio-option secure-option">
                <input type="radio" name="session-type" value="enhanced" checked>
                <span class="radio-custom"></span>
                <div class="radio-content">
                  <strong>Enhanced Mode</strong>
                  <small>GPS + Ultrasonic + Biometric</small>
                  <span class="recommended-badge">Recommended (Default)</span>
                </div>
              </label>
              <label class="radio-option standard-option">
                <input type="radio" name="session-type" value="standard">
                <span class="radio-custom"></span>
                <div class="radio-content">
                  <strong>Standard Mode</strong>
                  <small>GPS + Biometric only</small>
                </div>
              </label>
            </div>
            <div class="security-note secure-note" id="security-note">
              <i class="fas fa-shield-alt"></i> Enhanced Mode (Default): Students must pass GPS + Ultrasonic + Biometric verification. Highest security.
            </div>
          </div>
          
          <div class="session-two-col">
            <div class="session-section">
              <div class="session-section-header">
                <i class="fas fa-hourglass-half"></i>
                <span>Session Duration</span>
              </div>
              <div class="slider-container">
                <input type="range" id="start-dur" min="5" max="180" value="60" step="5" class="modern-slider">
                <div class="slider-labels">
                  <span>5 min</span>
                  <span class="slider-value" id="start-dur-val">60</span>
                  <span>180 min</span>
                </div>
              </div>
            </div>
            
            <div class="session-section">
              <div class="session-section-header">
                <i class="fas fa-expand-alt"></i>
                <span>Check-in Radius</span>
              </div>
              <div class="slider-container">
                <input type="range" id="start-radius" min="10" max="100" value="30" step="5" class="modern-slider">
                <div class="slider-labels">
                  <span>10 m</span>
                  <span class="slider-value" id="start-rad-val">30</span>
                  <span>100 m</span>
                </div>
              </div>
              <div class="radius-hint" id="radius-hint">
                <i class="fas fa-map-marker-alt"></i> The actual check-in radius will be adjusted based on your GPS accuracy
              </div>
            </div>
          </div>
          
          <div class="session-section">
            <div class="session-section-header">
              <i class="fas fa-map-marker-alt"></i>
              <span>GPS Location</span>
            </div>
            <div class="gps-status-panel" id="gps-status-panel">
              <div class="gps-status-icon" id="gps-status-icon">
                <i class="fas fa-map-pin"></i>
              </div>
              <div class="gps-status-info">
                <div class="gps-status-text" id="gps-status-text">Location not acquired</div>
                <div class="gps-accuracy" id="gps-accuracy">Accuracy: —</div>
                <div class="gps-effective" id="gps-effective">Effective Range: —</div>
              </div>
              <button class="btn-gps" id="start-get-loc-btn">
                <i class="fas fa-location-dot"></i> Get Current Location
              </button>
            </div>
            <div id="location-coords" style="display: none;"></div>
          </div>
          
          <div class="action-buttons">
            <button class="btn btn-secondary" id="cancel-session-btn">
              <i class="fas fa-times"></i> Cancel
            </button>
            <button class="btn btn-ug" id="start-gen-btn" disabled style="opacity: 0.5;">
              <i class="fas fa-play"></i> Start Session
            </button>
          </div>
        </div>
      </div>
    `;
    
    const backBtn = document.getElementById('back-to-courses-btn');
    if (backBtn) {
      const newBackBtn = backBtn.cloneNode(true);
      backBtn.parentNode.replaceChild(newBackBtn, backBtn);
      newBackBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof SESSION_COURSES !== 'undefined' && SESSION_COURSES.viewCoursesGrid) {
          SESSION_COURSES.viewCoursesGrid();
        }
      };
    }
    
    const cancelBtn = document.getElementById('cancel-session-btn');
    if (cancelBtn) {
      const newCancelBtn = cancelBtn.cloneNode(true);
      cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);
      newCancelBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof SESSION_COURSES !== 'undefined' && SESSION_COURSES.viewCoursesGrid) {
          SESSION_COURSES.viewCoursesGrid();
        }
      };
    }
    
    const durSlider = document.getElementById('start-dur');
    const durVal = document.getElementById('start-dur-val');
    if (durSlider && durVal) {
      durSlider.oninput = () => { durVal.textContent = durSlider.value; };
    }
    
    const radSlider = document.getElementById('start-radius');
    const radVal = document.getElementById('start-rad-val');
    if (radSlider && radVal) {
      radSlider.oninput = () => { radVal.textContent = radSlider.value; };
    }
    
    const enhancedRadio = document.querySelector('input[name="session-type"][value="enhanced"]');
    const standardRadio = document.querySelector('input[name="session-type"][value="standard"]');
    const securityNote = document.getElementById('security-note');
    
    if (enhancedRadio && standardRadio && securityNote) {
      enhancedRadio.onchange = () => {
        securityNote.innerHTML = '<i class="fas fa-shield-alt"></i> Enhanced Mode: Students must pass GPS + Ultrasonic + Biometric verification. Highest security.';
        securityNote.className = 'security-note secure-note';
      };
      standardRadio.onchange = () => {
        securityNote.innerHTML = '<i class="fas fa-info-circle"></i> Standard Mode: GPS + Biometric only. Ultrasonic verification disabled.';
        securityNote.className = 'security-note standard-note';
      };
    }
    
    const getLocBtn = document.getElementById('start-get-loc-btn');
    if (getLocBtn) {
      const newGetLocBtn = getLocBtn.cloneNode(true);
      getLocBtn.parentNode.replaceChild(newGetLocBtn, getLocBtn);
      newGetLocBtn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        newGetLocBtn.disabled = true;
        newGetLocBtn.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> Getting GPS...';
        await getStartLocation();
        newGetLocBtn.disabled = false;
        newGetLocBtn.innerHTML = '<i class="fas fa-location-dot"></i> Refresh Location';
      };
    }
    
    const startBtn = document.getElementById('start-gen-btn');
    if (startBtn) {
      const newStartBtn = startBtn.cloneNode(true);
      startBtn.parentNode.replaceChild(newStartBtn, startBtn);
      newStartBtn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        console.log('[SESSION] Start button clicked');
        newStartBtn.disabled = true;
        newStartBtn.innerHTML = '<span class="spin"></span> Starting session...';
        await generateAndStartSession();
      };
    }
    
    if (window._currentLecturerLat && window._currentLecturerLng) {
      const startBtnElem = document.getElementById('start-gen-btn');
      if (startBtnElem) {
        startBtnElem.disabled = false;
        startBtnElem.style.opacity = '1';
      }
      const statusIcon = document.getElementById('gps-status-icon');
      const statusText = document.getElementById('gps-status-text');
      if (statusIcon) {
        statusIcon.innerHTML = '<i class="fas fa-check-circle"></i>';
        statusIcon.classList.add('acquired');
      }
      if (statusText) statusText.innerHTML = 'Location ready';
      
      const accuracy = window._currentLecturerAccuracy;
      const radius = radSlider ? parseInt(radSlider.value) : DEFAULT_RADIUS;
      const multiplier = getBufferMultiplier(accuracy);
      const buffer = accuracy * multiplier;
      const effectiveRadius = radius + buffer;
      
      const accuracyEl = document.getElementById('gps-accuracy');
      const effectiveEl = document.getElementById('gps-effective');
      if (accuracyEl) {
        let qualityText = accuracy <= 15 ? 'Excellent' : (accuracy <= 30 ? 'Good' : (accuracy <= 60 ? 'Fair' : (accuracy <= 100 ? 'Poor' : 'Very Poor')));
        accuracyEl.innerHTML = 'Accuracy: +/-' + Math.round(accuracy) + 'm (' + qualityText + ')';
      }
      if (effectiveEl) {
        effectiveEl.innerHTML = 'Buffer: ' + Math.round(buffer) + 'm<br>';
        effectiveEl.innerHTML += 'Effective Check-in Radius: ' + Math.round(effectiveRadius) + 'm';
      }
      
      const radiusHint = document.getElementById('radius-hint');
      if (radiusHint) {
        radiusHint.innerHTML = '<i class="fas fa-map-marker-alt"></i> With current GPS accuracy (+/-' + Math.round(accuracy) + 'm), effective check-in radius: ' + Math.round(effectiveRadius) + 'm';
      }
      
      const coordsSpan = document.getElementById('location-coords');
      if (coordsSpan) {
        coordsSpan.innerHTML = '<small>Your location: ' + window._currentLecturerLat.toFixed(6) + ', ' + window._currentLecturerLng.toFixed(6) + '</small>';
        coordsSpan.style.display = 'block';
      }
    }
  }
  
  // Persistent real-time listener for active_sessions — started once, stays alive
  let activeSessionsUnsubscribe = null;

  async function loadActiveSessions() {
    console.log('[SESSION] loadActiveSessions called');
    const container = document.getElementById('active-sessions-list');
    if (!container) return;

    const user = firebase.auth().currentUser;
    if (!user) {
      container.innerHTML = '<div class="att-empty">Please log in</div>';
      return;
    }

    // Show spinner only on first load (no existing cache)
    if (activeSessionsCache.length === 0) {
      container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading active sessions...</div>';
    }

    // Only start one listener — avoid duplicate listeners on tab revisit
    if (activeSessionsUnsubscribe) return;

    try {
      const myId = await getEffectiveLecturerId();
      if (!myId) {
        container.innerHTML = '<div class="att-empty">Could not resolve your account. Please log out and back in.</div>';
        return;
      }

      // Cancel old polling interval if it exists from a previous session
      if (window._activeSessionsInterval) {
        clearInterval(window._activeSessionsInterval);
        window._activeSessionsInterval = null;
      }

      // Real-time listener: fires immediately and on every change
      activeSessionsUnsubscribe = firebase.firestore().collection('active_sessions')
        .where('lecFbId', '==', myId)
        .onSnapshot(async snapshot => {
          const activeSessions = [];
          for (const doc of snapshot.docs) {
            const sessionData = doc.data();
            try {
              const fullSession = await firebase.firestore().collection('sessions_all').doc(sessionData.id || doc.id).get();
              if (fullSession.exists && fullSession.data().active === true) {
                activeSessions.push({ id: fullSession.id, ...fullSession.data() });
              }
            } catch (e) {
              console.warn('[SESSION] Could not fetch session details:', e.message);
            }
          }
          activeSessionsCache = activeSessions;
          lastActiveFetch = Date.now();
          renderActiveSessions(activeSessions);
          console.log('[SESSION] active_sessions snapshot updated, count:', activeSessions.length);
        }, err => {
          console.warn('[SESSION] active_sessions listener error:', err.message);
          activeSessionsUnsubscribe = null; // allow retry
        });

      console.log('[SESSION] Real-time active_sessions listener started for:', myId);

    } catch(err) {
      console.error('[SESSION] Load active sessions error:', err);
      container.innerHTML = '<div class="att-empty">Error: ' + escapeHtml(err.message) + '</div>';
    }
  }
  
  function renderActiveSessions(sessions) {
    const container = document.getElementById('active-sessions-list');
    if (!container) return;
    
    if (sessions.length === 0) {
      container.innerHTML = '<div class="att-empty">No active sessions. Go to "My Courses" to start a session.</div>';
      return;
    }
    
    let html = '<div class="courses-grid" style="grid-template-columns: repeat(auto-fill, minmax(380px, 1fr)); gap: 20px;">';
    
    for (const session of sessions) {
      const timeRemaining = Math.max(0, session.expiresAt - Date.now());
      const minutesLeft = Math.floor(timeRemaining / 60000);
      const secondsLeft = Math.floor((timeRemaining % 60000) / 1000);
      
      if (timeRemaining <= 0) {
        firebase.firestore().collection('sessions_all').doc(session.id).update({ active: false, endedAt: Date.now(), endedReason: 'timeout' });
        firebase.firestore().collection('active_sessions').doc(session.id).delete();
        continue;
      }
      
      const lecturerAccuracy = session.lecturerAccuracy || 50;
      const multiplier = getBufferMultiplier(lecturerAccuracy);
      const buffer = lecturerAccuracy * multiplier;
      const effectiveRadius = (session.radius || 30) + buffer;
      const isEnhancedMode = session.sonicRequired !== false;
      
      const gpsQualityClass = lecturerAccuracy <= 15 ? 'teal' : (lecturerAccuracy <= 30 ? 'teal' : (lecturerAccuracy <= 60 ? 'amber' : 'danger'));
      const gpsQualityText = lecturerAccuracy <= 15 ? 'Excellent' : (lecturerAccuracy <= 30 ? 'Good' : (lecturerAccuracy <= 60 ? 'Fair' : 'Poor'));
      
      const modeBadge = isEnhancedMode 
        ? '<span class="badge" style="background: var(--teal);"><i class="fas fa-shield-alt"></i> Enhanced</span>'
        : '<span class="badge" style="background: var(--amber);"><i class="fas fa-shield-alt"></i> Standard</span>';
      
      const qrPayload = btoa(JSON.stringify({ 
        id: session.id, 
        token: session.token, 
        code: session.courseCode, 
        course: session.courseName, 
        date: session.date, 
        expiresAt: session.expiresAt,
        lat: session.lat, 
        lng: session.lng, 
        radius: session.radius,
        locEnabled: session.locEnabled,
        sonicRequired: isEnhancedMode,
        effectiveRadius: Math.round(effectiveRadius)
      })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
      
      const qrUrl = window.location.origin + window.location.pathname + '?ci=' + qrPayload;
      const escapedUrl = qrUrl.replace(/'/g, "\\'");
      const sessionIdSafe = session.id.replace(/'/g, "\\'");
      
      html += `
        <div class="course-card" style="border-left: 4px solid #1d9e75;" data-session-id="${escapeHtml(session.id)}">
          <div class="course-header">
            <span class="course-code"><i class="fas fa-book"></i> ${escapeHtml(session.courseCode)}</span>
            <span class="badge" style="background:#1d9e75;">ACTIVE</span>
            ${modeBadge}
          </div>
          <div class="course-name">${escapeHtml(session.courseName || session.courseCode)}</div>
          <div class="course-stats">
            <span><i class="fas fa-calendar-alt"></i> ${escapeHtml(session.date)}</span>
            <span><i class="fas fa-hourglass-half"></i> ${minutesLeft}m ${secondsLeft}s left</span>
            <span><i class="fas fa-users"></i> ${session.totalCheckins || 0} checked in</span>
          </div>
          <div class="course-stats" style="margin-top: 8px; background: var(--surface2); padding: 8px; border-radius: 6px;">
            <span><i class="fas fa-map-marker-alt"></i> GPS: +/-${Math.round(lecturerAccuracy)}m <span style="color: var(--${gpsQualityClass});">(${gpsQualityText})</span></span>
            <span><i class="fas fa-bullseye"></i> Effective Radius: ${Math.round(effectiveRadius)}m</span>
            ${isEnhancedMode ? '<span><i class="fas fa-waveform"></i> Sonic: ON</span>' : '<span><i class="fas fa-waveform"></i> Sonic: OFF</span>'}
          </div>
          <div id="qr-${session.id}" style="text-align:center; margin:15px auto; padding:10px; background:#ffffff; border-radius:8px; width:220px; min-height:220px;"></div>
          <div class="course-buttons" style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button class="btn btn-secondary btn-sm" onclick="downloadSessionQR('${sessionIdSafe}')"><i class="fas fa-download"></i> Download QR</button>
            <button class="btn btn-outline btn-sm" onclick="copyToClipboard('${escapedUrl}')"><i class="fas fa-copy"></i> Copy Link</button>
            <button class="btn btn-danger btn-sm" onclick="endSessionById('${sessionIdSafe}')"><i class="fas fa-stop"></i> End Session</button>
          </div>
        </div>
      `;
      
      setTimeout(() => {
        const qrContainer = document.getElementById('qr-' + session.id);
        if (qrContainer && typeof QRCode !== 'undefined') {
          qrContainer.innerHTML = '';
          try {
            new QRCode(qrContainer, {
              text: qrUrl,
              width: 200,
              height: 200,
              colorDark: '#000000',
              colorLight: '#ffffff',
              correctLevel: QRCode.CorrectLevel.H
            });
          } catch(e) {
            console.error('[SESSION] QR generation error:', e);
            qrContainer.innerHTML = '<div style="color:red; text-align:center; padding:20px;">QR Error</div>';
          }
        }
      }, 100);
    }
    html += '</div>';
    container.innerHTML = html;
  }
  
  async function refreshActiveSessions() {
    try {
      const user = firebase.auth().currentUser;
      if (!user) return;
      
      const myId = await getEffectiveLecturerId();
      
      const activeSessionsSnapshot = await firebase.firestore().collection('active_sessions')
        .where('lecFbId', '==', myId)
        .get();
      
      let needsRefresh = false;
      
      for (const doc of activeSessionsSnapshot.docs) {
        const sessionData = doc.data();
        if (sessionData.expiresAt <= Date.now()) {
          await firebase.firestore().collection('sessions_all').doc(sessionData.id).update({ 
            active: false, 
            endedAt: Date.now(), 
            endedReason: 'timeout' 
          });
          await doc.ref.delete();
          needsRefresh = true;
        }
      }
      
      if (needsRefresh) {
        activeSessionsCache = [];
        await loadActiveSessions();
      } else {
        const activeSessions = [];
        for (const doc of activeSessionsSnapshot.docs) {
          const sessionData = doc.data();
          const fullSessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionData.id).get();
          if (fullSessionDoc.exists && fullSessionDoc.data().active === true) {
            activeSessions.push({ id: fullSessionDoc.id, ...fullSessionDoc.data() });
          }
        }
        activeSessionsCache = activeSessions;
        lastActiveFetch = Date.now();
        renderActiveSessions(activeSessions);
      }
      
    } catch(e) { 
      console.warn('[SESSION] Refresh error:', e); 
    }
  }
  
  async function endSessionById(sessionId) {
    if (typeof SONIC_VERIFICATION !== 'undefined') {
      SONIC_VERIFICATION.stopBroadcast(sessionId);
    }
    
    const confirmed = await MODAL.confirm('End Session', 'End this session? All records will be saved.', { 
      confirmLabel: 'Yes, End Session', 
      confirmCls: 'btn-danger' 
    });
    if (!confirmed) return;
    
    try {
      await firebase.firestore().collection('sessions_all').doc(sessionId).update({ 
        active: false, 
        endedAt: Date.now(), 
        endedReason: 'manual' 
      });
      
      const session = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
      const year = session.data()?.year || new Date().getFullYear();
      await firebase.firestore().collection('sessions_' + year).doc(sessionId).update({ 
        active: false, 
        endedAt: Date.now(), 
        endedReason: 'manual' 
      });
      
      await firebase.firestore().collection('active_sessions').doc(sessionId).delete();
      
      activeSessionsCache = [];
      await loadActiveSessions();
      await MODAL.success('Session Ended', 'The session has been ended successfully.');
      
    } catch(err) {
      console.error('[SESSION] End session error:', err);
      await MODAL.error('Error', err.message);
    }
  }
  
  function downloadSessionQR(sessionId) {
    const qrContainer = document.getElementById('qr-' + sessionId);
    const canvas = qrContainer?.querySelector('canvas');
    if (canvas) {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = 'QR_' + sessionId + '.png';
      a.click();
      MODAL.success('Downloaded', 'QR code image downloaded.');
    } else {
      MODAL.alert('QR not ready', 'Please wait for QR code to generate, then try again.');
    }
  }
  
  function copyToClipboard(text) {
    navigator.clipboard.writeText(text).then(() => {
      MODAL.success('Copied', 'Link copied to clipboard.');
    }).catch(() => {
      MODAL.alert('Copy Failed', 'Please copy the link manually.');
    });
  }
  
  return {
    loadActiveSessions,
    clearCache: () => {
      activeSessionsCache = [];
      lastActiveFetch = 0;
      if (activeSessionsUnsubscribe) { activeSessionsUnsubscribe(); activeSessionsUnsubscribe = null; }
      if (window._activeSessionsInterval) { clearInterval(window._activeSessionsInterval); window._activeSessionsInterval = null; }
    },
    endSessionById,
    downloadSessionQR,
    showStartSessionPage,
    getStartLocation,
    generateAndStartSession
  };
})();

window.SESSION_SESSIONS = SESSION_SESSIONS;
window.generateAndStartSession = SESSION_SESSIONS.generateAndStartSession;
window.getStartLocation = SESSION_SESSIONS.getStartLocation;
window.downloadSessionQR = SESSION_SESSIONS.downloadSessionQR;
window.endSessionById = SESSION_SESSIONS.endSessionById;
window.copyToClipboard = function(text) {
  navigator.clipboard.writeText(text);
};

console.log('[SESSION_SESSIONS] Module loaded with working QR generation');
