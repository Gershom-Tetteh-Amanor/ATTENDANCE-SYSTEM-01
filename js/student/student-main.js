/* student-main.js — Optimized Main Controller for Student Dashboard (Announcements & Messages Removed) */
'use strict';

const STUDENT_MAIN = (() => {
  const core = () => window.STUDENT_CORE;
  const location = () => window.STUDENT_LOCATION;
  
  let isInitialized = false;
  let activeTab = 'overview';
  let tabContentCache = new Map();
  let refreshInterval = null;
  let dataUpdateListeners = new Map();
  
  // Track last data fetch times (only overview, calendar, history)
  let lastDataFetch = {
    overview: 0,
    calendar: 0,
    history: 0
  };
  
  const DATA_STALE_TIME = 30000; // 30 seconds
  
  // Get base path dynamically
  const getBasePath = () => {
    const pathname = window.location.pathname;
    if (pathname !== '/' && !pathname.endsWith('/index.html')) {
      const match = pathname.match(/^(.+?)(\/index\.html|\/)$/);
      if (match && match[1]) {
        return match[1] + '/';
      }
    }
    return '/';
  };
  
  // ==================== CACHED DATA FETCHING ====================
  
  async function getCachedOrFetch(key, fetcher, ttl = 30000) {
    if (typeof GLOBAL_CACHE !== 'undefined' && GLOBAL_CACHE.getOrFetch) {
      return await GLOBAL_CACHE.getOrFetch(key, fetcher, { ttl });
    }
    return await fetcher();
  }
  
  async function loadStudentDataCached() {
    const student = core().getCurrentStudentSync();
    if (!student) return null;
    
    const cacheKey = `student_data_${student.studentId}`;
    return await getCachedOrFetch(cacheKey, async () => {
      return await core().loadStudentData();
    }, 60000);
  }
  
  async function getEnrolledCoursesCached() {
    const student = core().getCurrentStudentSync();
    if (!student) return [];
    
    const cacheKey = `enrolled_courses_${student.studentId}_${core().state.currentSelectedYear}_${core().state.currentSelectedSemester}`;
    return await getCachedOrFetch(cacheKey, async () => {
      return core().getEnrolledCourses();
    }, 300000);
  }
  
  // ==================== SKELETON LOADER ====================
  
  function showSkeletonLoader(container, type = 'overview') {
    if (!container) return;
    
    const skeletons = {
      overview: `
        <div class="stats-grid" style="margin-bottom: 20px;">
          ${Array(4).fill().map(() => `
            <div class="stat-card">
              <div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div>
              <div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div>
            </div>
          `).join('')}
        </div>
        <div class="skeleton" style="height: 300px; margin-bottom: 20px;"></div>
        <div class="skeleton" style="height: 200px;"></div>
      `,
      calendar: `
        <div class="filter-bar"><div class="skeleton" style="height: 40px; width: 200px;"></div></div>
        <div class="skeleton" style="height: 500px;"></div>
      `,
      history: `
        <div class="filter-bar">${Array(3).fill().map(() => '<div class="skeleton" style="height: 40px; width: 150px;"></div>').join('')}</div>
        <div class="skeleton" style="height: 400px;"></div>
      `
    };
    
    container.innerHTML = skeletons[type] || skeletons.overview;
  }
  
  // ==================== TAB SWITCHING WITH CACHING ====================
  
  async function switchTab(tabName, skipCache = false) {
    console.log('[STUDENT] Switching to tab:', tabName);
    activeTab = tabName;
    
    // Update navigation active state
    document.querySelectorAll('#view-student-dashboard .nav-item').forEach(item => {
      item.classList.remove('active');
      if (item.getAttribute('data-tab') === tabName) item.classList.add('active');
    });
    
    // Update content visibility
    document.querySelectorAll('#view-student-dashboard .tab-content').forEach(content => {
      content.style.display = 'none';
    });
    
    const activeContent = document.getElementById(`${tabName}-view`);
    if (activeContent) activeContent.style.display = 'block';
    
    // Update title
    const titles = { 
      overview: 'Dashboard', 
      calendar: 'Schedule', 
      history: 'History'
    };
    const tbTitle = document.getElementById('student-dash-title');
    if (tbTitle && titles[tabName]) {
      const iconMap = {
        overview: 'fa-chart-line',
        calendar: 'fa-calendar-alt',
        history: 'fa-history'
      };
      tbTitle.innerHTML = `<i class="fas ${iconMap[tabName]}"></i> ${titles[tabName]}`;
    }
    
    // Check if we have cached content and it's not stale
    const now = Date.now();
    const isStale = (now - (lastDataFetch[tabName] || 0)) > DATA_STALE_TIME;
    
    if (!skipCache && tabContentCache.has(tabName) && !isStale) {
      console.log('[STUDENT] Using cached content for', tabName);
      const container = document.getElementById(`${tabName}-view`);
      if (container && tabContentCache.has(tabName)) {
        container.innerHTML = tabContentCache.get(tabName);
        if ((now - (lastDataFetch[tabName] || 0)) > DATA_STALE_TIME / 2) {
          setTimeout(() => refreshTabInBackground(tabName), 100);
        }
        return;
      }
    }
    
    // Show skeleton loader
    const container = document.getElementById(`${tabName}-view`);
    if (container) {
      showSkeletonLoader(container, tabName);
    }
    
    // Load content in background
    await loadTabContent(tabName, container);
    
    // Close sidebar on mobile
    if (window.innerWidth <= 768) closeSidebar();
  }
  
  async function loadTabContent(tabName, container) {
    try {
      if (tabName === 'overview') {
        if (window.STUDENT_OVERVIEW && window.STUDENT_OVERVIEW.renderOverview) {
          await window.STUDENT_OVERVIEW.renderOverview();
        }
      } else if (tabName === 'calendar') {
        if (window.STUDENT_CALENDAR && window.STUDENT_CALENDAR.loadCalendarView) {
          await window.STUDENT_CALENDAR.loadCalendarView();
        }
      } else if (tabName === 'history') {
        if (window.STUDENT_HISTORY && window.STUDENT_HISTORY.loadHistoryView) {
          await window.STUDENT_HISTORY.loadHistoryView();
        }
      }
      
      // Cache the content after a short delay
      setTimeout(() => {
        const updatedContainer = document.getElementById(`${tabName}-view`);
        if (updatedContainer && updatedContainer.innerHTML && !updatedContainer.innerHTML.includes('skeleton') && !updatedContainer.innerHTML.includes('loading')) {
          tabContentCache.set(tabName, updatedContainer.innerHTML);
          lastDataFetch[tabName] = Date.now();
        }
      }, 500);
      
    } catch(err) {
      console.error(`[STUDENT] Error loading ${tabName}:`, err);
      if (container && !container.innerHTML.includes('no-rec')) {
        container.innerHTML = `<div class="no-rec">Error loading content. Please refresh.</div>`;
      }
    }
  }
  
  async function refreshTabInBackground(tabName) {
    console.log('[STUDENT] Background refresh for', tabName);
    const container = document.getElementById(`${tabName}-view`);
    if (!container) return;
    
    const currentContent = container.innerHTML;
    
    try {
      if (tabName === 'overview' && window.STUDENT_OVERVIEW && window.STUDENT_OVERVIEW.renderOverview) {
        await window.STUDENT_OVERVIEW.renderOverview();
      } else if (tabName === 'calendar' && window.STUDENT_CALENDAR && window.STUDENT_CALENDAR.loadCalendarView) {
        await window.STUDENT_CALENDAR.loadCalendarView();
      } else if (tabName === 'history' && window.STUDENT_HISTORY && window.STUDENT_HISTORY.loadHistoryView) {
        await window.STUDENT_HISTORY.loadHistoryView();
      }
      
      if (container.innerHTML && container.innerHTML !== currentContent && !container.innerHTML.includes('skeleton')) {
        tabContentCache.set(tabName, container.innerHTML);
        lastDataFetch[tabName] = Date.now();
      }
      
    } catch(err) {
      console.warn('[STUDENT] Background refresh failed:', err);
      if (currentContent) container.innerHTML = currentContent;
    }
  }
  
  // ==================== AUTO REFRESH ====================
  
  function startAutoRefresh() {
    if (refreshInterval) clearInterval(refreshInterval);
    
    refreshInterval = setInterval(async () => {
      if (activeTab && document.visibilityState === 'visible') {
        console.log('[STUDENT] Auto-refresh for', activeTab);
        await refreshTabInBackground(activeTab);
      }
    }, 600000); // 10 minutes
  }
  
  function stopAutoRefresh() {
    if (refreshInterval) {
      clearInterval(refreshInterval);
      refreshInterval = null;
    }
  }
  
  // ==================== BIOMETRIC VERIFICATION ====================
  
  async function checkBiometricAvailability() {
    if (!window.PublicKeyCredential) {
      return { available: false, reason: 'WebAuthn not supported' };
    }
    try {
      const isAvailable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      return { available: isAvailable, reason: isAvailable ? null : 'No biometric authenticator found' };
    } catch (err) {
      return { available: false, reason: err.message };
    }
  }

  async function performBiometricVerification(student) {
    console.log('[STUDENT_MAIN] Performing biometric verification');
    
    const bioAvailable = await checkBiometricAvailability();
    if (!bioAvailable.available) {
      console.warn('[STUDENT_MAIN] WebAuthn not supported');
      return true;
    }
    
    if (!student.webAuthnCredentialId) {
      console.log('[STUDENT_MAIN] No biometric registered');
      
      const shouldRegister = await MODAL.confirm(
        'Biometric Registration Required',
        '<div style="text-align: center;"><div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-fingerprint" style="color: var(--ug);"></i></div><p><strong>Biometric Verification Required</strong></p><p>Your account does not have biometric (fingerprint/FaceID) registered.</p><p>You need to register your biometric to check in securely.</p><p class="note" style="margin-top: 15px;">This uses your device\'s fingerprint sensor or face recognition.</p></div>',
        { confirmLabel: 'Register Now', cancelLabel: 'Cancel', confirmCls: 'btn-ug' }
      );
      
      if (shouldRegister) {
        return await registerStudentBiometric(student);
      }
      return false;
    }
    
    try {
      const credentialId = Uint8Array.from(atob(student.webAuthnCredentialId), c => c.charCodeAt(0));
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: challenge,
          allowCredentials: [{ id: credentialId, type: "public-key", transports: ["internal"] }],
          userVerification: "required",
          timeout: 60000
        }
      });
      
      if (assertion) {
        await DB.STUDENTS.update(student.studentId, {
          lastBiometricUse: Date.now(),
          lastVerificationMethod: 'webauthn'
        });
        return true;
      }
      return false;
      
    } catch (err) {
      console.error('[STUDENT_MAIN] Biometric verification error:', err);
      
      if (err.name === 'NotAllowedError') {
        await MODAL.alert('Verification Cancelled', 'You cancelled the biometric prompt.');
      } else {
        await MODAL.alert('Verification Failed', err.message || 'Could not verify biometric.');
      }
      return false;
    }
  }

  async function registerStudentBiometric(student) {
    console.log('[STUDENT_MAIN] Registering biometric for student:', student.studentId);
    
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge: challenge,
          rp: { name: "UG QR Attendance System", id: window.location.hostname },
          user: {
            id: new TextEncoder().encode(student.email || student.studentId),
            name: student.email || student.studentId,
            displayName: student.name
          },
          pubKeyCredParams: [
            { alg: -7, type: "public-key" },
            { alg: -257, type: "public-key" }
          ],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            userVerification: "required",
            residentKey: "required"
          },
          timeout: 60000,
          attestation: "none"
        }
      });
      
      const credentialId = btoa(String.fromCharCode(...new Uint8Array(credential.rawId)));
      const clientDataJSON = btoa(String.fromCharCode(...new Uint8Array(credential.response.clientDataJSON)));
      const attestationObjectB64 = btoa(String.fromCharCode(...new Uint8Array(credential.response.attestationObject)));
      
      const deviceFingerprint = await core().generateDeviceFingerprint();
      const sanitizedFingerprint = core().sanitizeFirebaseKey(deviceFingerprint);
      
      await DB.STUDENTS.update(student.studentId, {
        webAuthnCredentialId: credentialId,
        webAuthnData: { credentialId, clientDataJSON, attestationObject: attestationObjectB64 },
        biometricRegistered: true,
        biometricRegisteredAt: Date.now(),
        primaryDeviceFingerprint: sanitizedFingerprint,
        lastDeviceCheck: Date.now()
      });
      
      student.webAuthnCredentialId = credentialId;
      student.biometricRegistered = true;
      
      await MODAL.success('Biometric Registered', 'Your biometric has been registered successfully!');
      return true;
      
    } catch (err) {
      console.error('[STUDENT_MAIN] Biometric registration error:', err);
      await MODAL.error('Registration Failed', err.message || 'Could not register biometric.');
      return false;
    }
  }

  // ==================== DIRECT CHECK-IN ====================
  
  async function directCheckIn(sessionId) {
    console.log('[STUDENT_MAIN] Direct check-in for session:', sessionId);
    
    const session = await DB.SESSION.get(sessionId);
    if (!session || !session.active || Date.now() > session.expiresAt) {
      await MODAL.error('Error', 'Session not available or has expired.');
      return;
    }
    
    const student = core().getCurrentStudentSync();
    if (!student) {
      await MODAL.error('Error', 'Student not found. Please log in again.');
      return;
    }
    
    const biometricVerified = await performBiometricVerification(student);
    
    if (!biometricVerified) {
      await MODAL.error(
        'Biometric Required',
        'Please use fingerprint or face recognition to verify your identity.\n\nThis is required for secure check-in.'
      );
      return;
    }
    
    const payload = btoa(JSON.stringify({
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
      sonicRequired: session.sonicRequired || false
    })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    
    sessionStorage.setItem('biometric_verified', 'true');
    sessionStorage.setItem('biometric_verified_at', Date.now());
    
    window.location.href = getBasePath() + '?ci=' + payload;
  }
  
  async function checkInFromTimetable(courseCode, lecId) {
    console.log('[STUDENT_MAIN] Check-in from timetable for:', courseCode);
    
    const allActiveSessions = await DB.SESSION.getAll();
    const activeSession = allActiveSessions.find(s => 
      s.courseCode === courseCode && s.lecFbId === lecId && s.active === true
    );
    
    if (!activeSession) {
      await MODAL.alert('No Active Session', 'No active session found for ' + courseCode + '.');
      return;
    }
    
    await directCheckIn(activeSession.id);
  }
  
  async function showActiveSessionLocation(sessionId) {
    const session = await DB.SESSION.get(sessionId);
    if (!session) {
      await MODAL.alert('Error', 'Session not found.');
      return;
    }
    
    if (session.lat && session.lng) {
      await location().showLocationDirections(
        session.lat, 
        session.lng, 
        session.lecturer || 'Lecturer', 
        session.courseCode
      );
    } else {
      await MODAL.alert('Location Not Available', 'No location data available for this session.');
    }
  }
  
  async function showClassLocation(courseCode, lecId) {
    const allActiveSessions = await DB.SESSION.getAll();
    const activeSession = allActiveSessions.find(s => 
      s.courseCode === courseCode && s.lecFbId === lecId && s.active === true
    );
    
    if (activeSession && activeSession.lat && activeSession.lng) {
      await location().showLocationDirections(
        activeSession.lat, 
        activeSession.lng, 
        activeSession.lecturer || 'Lecturer', 
        courseCode
      );
    } else {
      await MODAL.alert('Location Not Available', 'No location data available for ' + courseCode + '.');
    }
  }
  
  // ==================== SIDEBAR FUNCTIONS ====================
  
  function toggleSidebar() {
    const sidebar = document.querySelector('#view-student-dashboard .dashboard-grid .sidebar');
    const overlay = document.querySelector('.sidebar-overlay');
    
    if (!sidebar) return;
    
    if (sidebar.classList.contains('open')) {
      sidebar.classList.remove('open');
      if (overlay) overlay.classList.remove('open');
      localStorage.setItem('student_sidebar_open', 'false');
    } else {
      sidebar.classList.add('open');
      if (overlay) overlay.classList.add('open');
      localStorage.setItem('student_sidebar_open', 'true');
    }
  }
  
  function closeSidebar() {
    const sidebar = document.querySelector('#view-student-dashboard .dashboard-grid .sidebar');
    const overlay = document.querySelector('.sidebar-overlay');
    
    if (sidebar) sidebar.classList.remove('open');
    if (overlay) overlay.classList.remove('open');
    localStorage.setItem('student_sidebar_open', 'false');
  }
  
  function createOverlay() {
    if (!document.querySelector('.sidebar-overlay')) {
      const overlay = document.createElement('div');
      overlay.className = 'sidebar-overlay';
      overlay.style.cssText = 'position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(0,0,0,0.5); z-index:1000; display:none; cursor:pointer;';
      overlay.onclick = closeSidebar;
      document.body.appendChild(overlay);
    }
  }
  
  // ==================== SETUP EVENT LISTENERS ====================
  
  function setupAllEventListeners() {
    createOverlay();
    
    // Setup hamburger menu
    const topbar = document.querySelector('#view-student-dashboard .topbar');
    if (topbar && !topbar.querySelector('.hamburger-btn')) {
      const hamburger = document.createElement('button');
      hamburger.className = 'hamburger-btn';
      hamburger.innerHTML = '<i class="fas fa-bars"></i>';
      hamburger.onclick = toggleSidebar;
      const logoContainer = topbar.querySelector('.topbar-logo-container');
      if (logoContainer) {
        topbar.insertBefore(hamburger, logoContainer);
      } else {
        topbar.insertBefore(hamburger, topbar.firstChild);
      }
    }
    
    // Setup theme toggle
    const themeBtn = document.querySelector('#view-student-dashboard .theme-btn');
    if (themeBtn && typeof THEME !== 'undefined') {
      themeBtn.onclick = () => THEME.toggle();
    }
    
    // Setup sign out button
    const logoutBtn = document.querySelector('#view-student-dashboard .tb-btn');
    if (logoutBtn) {
      logoutBtn.onclick = function(e) {
        e.preventDefault();
        logout();
        return false;
      };
    }
    
    // Setup navigation items (only overview, calendar, history)
    const validTabs = ['overview', 'calendar', 'history'];
    document.querySelectorAll('#view-student-dashboard .nav-item').forEach(item => {
      const tabName = item.getAttribute('data-tab');
      if (tabName && validTabs.includes(tabName)) {
        item.onclick = (e) => {
          e.preventDefault();
          STUDENT_MAIN.switchTab(tabName);
          if (window.innerWidth <= 768) closeSidebar();
        };
      }
    });
    
    // Setup notification bell (keep for attendance notifications)
    const bell = document.querySelector('#view-student-dashboard .notification-bell');
    if (bell && typeof NOTIFICATIONS !== 'undefined') {
      bell.onclick = () => NOTIFICATIONS.togglePanel();
    }
    
    // Close sidebar on resize
    window.addEventListener('resize', () => {
      if (window.innerWidth > 768) closeSidebar();
    });
    
    // Close sidebar when clicking main content
    const mainContent = document.querySelector('#view-student-dashboard .dashboard-grid .main-content');
    if (mainContent) {
      mainContent.addEventListener('click', () => {
        if (window.innerWidth <= 768) closeSidebar();
      });
    }
    
    // Restore sidebar state
    if (window.innerWidth <= 768 && localStorage.getItem('student_sidebar_open') === 'true') {
      const sidebar = document.querySelector('#view-student-dashboard .dashboard-grid .sidebar');
      const overlay = document.querySelector('.sidebar-overlay');
      if (sidebar) sidebar.classList.add('open');
      if (overlay) overlay.classList.add('open');
    }
  }
  
  // ==================== LOGOUT ====================
  
  function logout() {
    console.log('[STUDENT_MAIN] Logout called');
    
    stopAutoRefresh();
    
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch(e) {
      console.warn('[STUDENT_MAIN] Storage clear error:', e);
    }
    
    if (typeof firebase !== 'undefined' && firebase.auth) {
      firebase.auth().signOut().then(function() {
        console.log('[STUDENT_MAIN] Firebase sign out complete');
        window.location.href = getBasePath();
      }).catch(function(err) {
        console.warn('[STUDENT_MAIN] Firebase sign out error:', err);
        window.location.href = getBasePath();
      });
    } else {
      window.location.href = getBasePath();
    }
  }
  
  // ==================== INITIALIZATION ====================
  
  async function init() {
    if (isInitialized) {
      console.log('[STUDENT] Already initialized');
      return;
    }
    
    console.log('[STUDENT] ========== INITIALIZING STUDENT DASHBOARD ==========');
    const startTime = performance.now();
    
    if (typeof STUDENT_CORE === 'undefined') {
      console.log('[STUDENT] Waiting for STUDENT_CORE...');
      setTimeout(() => init(), 100);
      return;
    }
    
    const coreInitialized = await STUDENT_CORE.init();
    if (!coreInitialized) {
      console.log('[STUDENT] Core initialization failed');
      window.location.href = getBasePath();
      return;
    }
    
    const student = core().getCurrentStudentSync();
    if (!student) {
      console.log('[STUDENT] No student found, redirecting to landing');
      window.location.href = getBasePath();
      return;
    }
    
    // Update UI immediately
    updateUIWithStudentInfo(student);
    
    // Setup event listeners
    setupAllEventListeners();
    
    // Start auto-refresh
    startAutoRefresh();
    
    // Load overview tab
    await switchTab('overview');
    
    isInitialized = true;
    console.log(`[STUDENT] ========== INITIALIZATION COMPLETE in ${performance.now() - startTime}ms ==========`);
  }
  
  function updateUIWithStudentInfo(student) {
    const sidebarName = document.getElementById('student-sidebar-name');
    const sidebarId = document.getElementById('student-sidebar-id');
    const userName = document.getElementById('student-dash-name');
    const userAvatar = document.getElementById('student-avatar');
    const title = document.getElementById('student-dash-title');
    
    if (sidebarName) sidebarName.innerHTML = '<i class="fas fa-user-graduate"></i> ' + (student.name || 'Student');
    if (sidebarId) sidebarId.innerHTML = '<i class="fas fa-id-card"></i> ID: ' + student.studentId;
    if (userName) userName.textContent = student.name || student.email;
    if (userAvatar) userAvatar.innerHTML = '<i class="fas fa-user-graduate"></i>';
    if (title) title.innerHTML = '<i class="fas fa-chart-line"></i> Student Dashboard';
  }
  
  // ==================== PUBLIC API ====================
  
  return {
    init,
    switchTab,
    toggleSidebar,
    closeSidebar,
    directCheckIn,
    performBiometricVerification,
    registerStudentBiometric,
    checkInFromTimetable,
    showActiveSessionLocation,
    showClassLocation,
    logout,
    stopAutoRefresh
  };
})();

// ============================================
// CREATE GLOBAL STUDENT_DASH OBJECT
// ============================================

const STUDENT_DASH = {
  init: STUDENT_MAIN.init,
  switchTab: STUDENT_MAIN.switchTab,
  toggleSidebar: STUDENT_MAIN.toggleSidebar,
  closeSidebar: STUDENT_MAIN.closeSidebar,
  loadOverview: () => window.STUDENT_OVERVIEW?.renderOverview(),
  loadCalendarView: () => window.STUDENT_CALENDAR?.loadCalendarView(),
  loadHistoryView: () => window.STUDENT_HISTORY?.loadHistoryView(),
  directCheckIn: STUDENT_MAIN.directCheckIn,
  performBiometricVerification: STUDENT_MAIN.performBiometricVerification,
  registerStudentBiometric: STUDENT_MAIN.registerStudentBiometric,
  checkInFromTimetable: STUDENT_MAIN.checkInFromTimetable,
  showClassLocation: STUDENT_MAIN.showClassLocation,
  logout: STUDENT_MAIN.logout,
  refreshOverview: () => window.STUDENT_OVERVIEW?.refreshOverview(),
  refreshHistory: () => window.STUDENT_HISTORY?.refreshHistory()
};

window.STUDENT_DASH = STUDENT_DASH;
window.STUDENT_MAIN = STUDENT_MAIN;

window.studentSwitchTab = function(tabName) {
  if (STUDENT_DASH && STUDENT_DASH.switchTab) {
    STUDENT_DASH.switchTab(tabName);
  }
};

window.studentLogout = function() {
  if (STUDENT_DASH && STUDENT_DASH.logout) {
    STUDENT_DASH.logout();
  }
};

window.refreshStudentDashboard = function() {
  if (STUDENT_DASH && STUDENT_DASH.refreshOverview) {
    STUDENT_DASH.refreshOverview();
  }
};

console.log('[STUDENT-MAIN] Module loaded - Announcements and Messages removed');
