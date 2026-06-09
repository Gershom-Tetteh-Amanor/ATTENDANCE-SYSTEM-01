/* app.js — Bootstrap and routing with scalable database support for 65K users */
'use strict';

// Check if APP already exists to prevent duplicate declaration
if (typeof window.APP === 'undefined') {

const APP = (() => {
  let bootCompleted = false;
  let retryCount = 0;
  const MAX_RETRIES = 30;
  
  function goTo(view) {
    console.log('[APP] Navigating to view:', view);
    
    // Save current view for refresh recovery
    if (view !== 'stu-checkin' && view !== 'biometric-reset') {
      sessionStorage.setItem('current_view', view);
    }
    
    // Hide TA invite handler if visible
    const inviteHandler = document.getElementById('ta-invite-handler');
    if (inviteHandler) {
      inviteHandler.style.display = 'none';
    }
    
    // Hide all views
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    
    // Show the requested view
    const el = document.getElementById('view-' + view);
    if (el) {
      el.classList.add('active');
    } else {
      document.getElementById('view-landing')?.classList.add('active');
      view = 'landing';
    }
    
    window.scrollTo(0, 0);
    
    // Refresh admin login page when showing it
    if (view === 'admin-login') {
      setTimeout(() => _refreshAdminLogin(), 50);
    }
  }
  
  function goToLanding() {
    console.log('[APP] Going to landing page');
    
    const inviteHandler = document.getElementById('ta-invite-handler');
    if (inviteHandler) {
      inviteHandler.style.display = 'none';
    }
    
    sessionStorage.removeItem('pending_ta_invite');
    sessionStorage.removeItem('prevent_invite_redirect');
    localStorage.removeItem('ta_invite_processed');
    sessionStorage.setItem('current_view', 'landing');
    
    const newUrl = window.location.pathname;
    window.history.replaceState({}, document.title, newUrl);
    
    document.querySelectorAll('.view').forEach(view => {
      view.classList.remove('active');
      view.style.display = 'none';
    });
    
    const landingView = document.getElementById('view-landing');
    if (landingView) {
      landingView.classList.add('active');
      landingView.style.display = 'flex';
    }
    
    if (typeof AUTH !== 'undefined' && AUTH.clearSession) {
      AUTH.clearSession();
    }
  }

  async function _refreshAdminLogin() {
    console.log('[APP] Refreshing admin login page...');
    
    // Wait for Firestore to be ready
    let attempts = 0;
    while (typeof firebase === 'undefined' || !firebase.firestore || !firebase.firestore().collection) {
      console.log('[APP] Waiting for Firestore...');
      await new Promise(resolve => setTimeout(resolve, 100));
      attempts++;
      if (attempts > 50) break;
    }
    
    const setup = document.getElementById('al-setup');
    const login = document.getElementById('al-login');
    const title = document.getElementById('al-title');
    const sub = document.getElementById('al-sub');
    
    if (!setup || !login) {
      console.log('[APP] Admin form elements not found, retrying...');
      setTimeout(() => _refreshAdminLogin(), 200);
      return;
    }
    
    try {
      let adminExists = false;
      try {
        const adminDoc = await firebase.firestore().collection('users').doc('superadmin').get();
        adminExists = adminDoc.exists;
        console.log('[APP] Admin exists:', adminExists);
      } catch (err) {
        console.log('[APP] Admin document not found (expected for first-time setup)');
        adminExists = false;
      }
      
      if (adminExists) {
        setup.style.display = 'none';
        login.style.display = 'block';
        if (title) title.textContent = 'Admin Portal';
        if (sub) sub.textContent = 'Sign in with your admin credentials';
        console.log('[APP] Showing admin login form');
      } else {
        setup.style.display = 'block';
        login.style.display = 'none';
        if (title) title.textContent = 'Create Admin Account';
        if (sub) sub.textContent = 'First-time setup — this form only appears once.';
        console.log('[APP] Showing admin setup form');
      }
    } catch (err) {
      console.error('[APP] Error checking admin:', err.message);
      setup.style.display = 'block';
      login.style.display = 'none';
      if (title) title.textContent = 'Create Admin Account';
      if (sub) sub.textContent = 'First-time setup — Create your administrator account.';
    }
  }

  function toggleSidebar() {
    console.log('[APP] toggleSidebar called');
    
    const activeView = document.querySelector('.view.active');
    if (!activeView) return;
    
    let sidebar = activeView.querySelector('.dashboard-grid .sidebar');
    if (!sidebar) {
      sidebar = document.querySelector('.dashboard-grid .sidebar');
    }
    
    if (!sidebar) return;
    
    const overlay = document.querySelector('.sidebar-overlay');
    
    sidebar.classList.toggle('open');
    
    if (overlay) {
      overlay.classList.toggle('open');
    }
    
    localStorage.setItem('sidebar_open', sidebar.classList.contains('open'));
  }

  function closeSidebar() {
    console.log('[APP] closeSidebar called');
    
    const activeView = document.querySelector('.view.active');
    if (!activeView) return;
    
    let sidebar = activeView.querySelector('.dashboard-grid .sidebar');
    if (!sidebar) {
      sidebar = document.querySelector('.dashboard-grid .sidebar');
    }
    
    if (sidebar) {
      sidebar.classList.remove('open');
    }
    
    const overlay = document.querySelector('.sidebar-overlay');
    if (overlay) {
      overlay.classList.remove('open');
    }
    
    localStorage.setItem('sidebar_open', false);
  }

  function createOverlay() {
    if (!document.querySelector('.sidebar-overlay')) {
      const overlay = document.createElement('div');
      overlay.className = 'sidebar-overlay';
      overlay.style.cssText = 'position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(0,0,0,0.5); z-index:999; display:none; cursor:pointer;';
      overlay.onclick = function() {
        console.log('[APP] Overlay clicked - closing sidebar');
        const sidebar = document.querySelector('.dashboard-grid .sidebar');
        const overlayEl = document.querySelector('.sidebar-overlay');
        if (sidebar) sidebar.classList.remove('open');
        if (overlayEl) overlayEl.classList.remove('open');
        localStorage.setItem('sidebar_open', false);
      };
      document.body.appendChild(overlay);
      console.log('[APP] Overlay created');
    }
  }

  function restoreSidebarState() {
    const isOpen = localStorage.getItem('sidebar_open') === 'true';
    
    if (window.innerWidth > 768) return;
    
    const activeView = document.querySelector('.view.active');
    if (!activeView) return;
    
    let sidebar = activeView.querySelector('.dashboard-grid .sidebar');
    if (!sidebar) {
      sidebar = document.querySelector('.dashboard-grid .sidebar');
    }
    
    if (sidebar && isOpen) {
      sidebar.classList.add('open');
      const overlay = document.querySelector('.sidebar-overlay');
      if (overlay) overlay.classList.add('open');
    }
  }

  function setupMobileFeatures() {
    createOverlay();
    restoreSidebarState();
    
    const mainContent = document.querySelector('.dashboard-grid .main-content');
    if (mainContent) {
      mainContent.addEventListener('click', () => {
        if (window.innerWidth <= 768) {
          closeSidebar();
        }
      });
    }
    
    window.addEventListener('resize', () => {
      if (window.innerWidth > 768) {
        closeSidebar();
      }
    });
  }

  function isDashboardPage() {
    const currentView = document.querySelector('.view.active');
    if (!currentView) return false;
    
    const dashboardViews = ['view-lecturer', 'view-sadmin', 'view-cadmin', 'view-student-dashboard'];
    return dashboardViews.some(id => currentView.id === id);
  }

  function cleanupNotifications() {
    if (typeof NOTIFICATIONS !== 'undefined' && NOTIFICATIONS.cleanup) {
      NOTIFICATIONS.cleanup();
      console.log('[APP] Notifications cleaned up');
    }
  }

  async function initNotificationsSafely(user) {
    if (!isDashboardPage()) {
      console.log('[APP] Skipping notifications on non-dashboard page');
      return;
    }
    
    if (typeof NOTIFICATIONS !== 'undefined' && NOTIFICATIONS.init) {
      try {
        await NOTIFICATIONS.init(user);
        NOTIFICATIONS.requestPermission();
        console.log('[APP] Notifications initialized for:', user.role);
      } catch (err) {
        console.warn('[APP] Notification init failed:', err);
      }
    }
  }

  function createNotificationBellSafely() {
    if (!isDashboardPage()) {
      console.log('[APP] Skipping notification bell on non-dashboard page');
      return;
    }
    
    if (document.querySelector('.notification-wrapper')) return;
    
    const topbar = document.querySelector('.topbar');
    if (!topbar) return;
    
    let topbarRight = topbar.querySelector('.topbar-right');
    if (!topbarRight) {
      topbarRight = document.createElement('div');
      topbarRight.className = 'topbar-right';
      
      const themeBtn = topbar.querySelector('.theme-btn');
      const tbBtns = topbar.querySelectorAll('.tb-btn');
      const userInfo = topbar.querySelector('.user-info');
      
      if (userInfo) topbarRight.appendChild(userInfo);
      if (themeBtn) topbarRight.appendChild(themeBtn);
      tbBtns.forEach(btn => {
        if (btn !== themeBtn && !btn.closest('.topbar-right')) {
          topbarRight.appendChild(btn);
        }
      });
      
      topbar.appendChild(topbarRight);
    }
    
    const bellContainer = document.createElement('div');
    bellContainer.className = 'notification-wrapper';
    
    const bellBtn = document.createElement('button');
    bellBtn.className = 'notification-bell';
    bellBtn.innerHTML = '<i class="fas fa-bell"></i>';
    bellBtn.style.cssText = 'font-size:20px; background:none; border:none; cursor:pointer; padding:8px; border-radius:50%; transition:background 0.2s; position:relative; color:#fff;';
    bellBtn.onclick = (e) => {
      e.stopPropagation();
      if (typeof NOTIFICATIONS !== 'undefined' && NOTIFICATIONS.togglePanel) {
        NOTIFICATIONS.togglePanel();
      }
    };
    
    const badge = document.createElement('span');
    badge.className = 'notification-badge';
    badge.style.cssText = 'position:absolute; top:-2px; right:-5px; background:#d42b2b; color:white; font-size:10px; font-weight:bold; padding:2px 6px; border-radius:20px; min-width:18px; text-align:center; display:none;';
    
    bellContainer.appendChild(bellBtn);
    bellContainer.appendChild(badge);
    
    const userInfo = topbarRight.querySelector('.user-info');
    const themeBtn = topbarRight.querySelector('.theme-btn');
    
    if (userInfo && userInfo.nextSibling) {
      topbarRight.insertBefore(bellContainer, userInfo.nextSibling);
    } else if (themeBtn) {
      topbarRight.insertBefore(bellContainer, themeBtn);
    } else {
      topbarRight.appendChild(bellContainer);
    }
  }

  function setupGlobalClickHandler() {
    document.addEventListener('click', function(event) {
      const panel = document.querySelector('.notification-panel');
      const bell = document.querySelector('.notification-bell');
      const wrapper = document.querySelector('.notification-wrapper');
      
      if (panel && panel.classList.contains('open')) {
        const isClickInsidePanel = panel.contains(event.target);
        const isClickOnBell = bell && bell.contains(event.target);
        const isClickInWrapper = wrapper && wrapper.contains(event.target);
        
        if (!isClickInsidePanel && !isClickOnBell && !isClickInWrapper) {
          console.log('[APP] Click outside notification panel - closing');
          if (typeof NOTIFICATIONS !== 'undefined' && NOTIFICATIONS.closePanel) {
            NOTIFICATIONS.closePanel();
          } else {
            panel.classList.remove('open');
          }
        }
      }
    });
  }

  // ==================== START SCALABLE SERVICES ====================
  
  function startScalableServices() {
    if (typeof DATA_PARTITION !== 'undefined' && DATA_PARTITION.startAutoCleanup) {
      DATA_PARTITION.startAutoCleanup(24);
      console.log('[APP] Auto-cleanup service started (24h interval)');
    }
    
    if (typeof TASK_SCHEDULER !== 'undefined') {
      const user = firebase.auth().currentUser;
      if (user) {
        user.getIdTokenResult().then((idTokenResult) => {
          if (idTokenResult.claims.role === 'superAdmin') {
            TASK_SCHEDULER.start();
            console.log('[APP] Task scheduler started for admin user');
          } else {
            console.log('[APP] Task scheduler skipped - not admin');
          }
        }).catch(() => {
          console.log('[APP] Task scheduler skipped - could not verify role');
        });
      }
    }
    
    if (typeof SCALABLE_DB !== 'undefined') {
      console.log('[APP] Scalable database layer ready');
    }
    
    if (typeof DATA_PARTITION !== 'undefined') {
      console.log('[APP] Data partitioning layer ready');
    }
    
    if (typeof VirtualList !== 'undefined') {
      console.log('[APP] Virtual list component ready');
    }
    
    if (typeof CACHE_MANAGER !== 'undefined') {
      console.log('[APP] Cache manager ready');
    }
  }

  // ==================== INITIALIZE DEPARTMENTS ====================
  
  async function initDepartments() {
    if (typeof DEPARTMENTS !== 'undefined' && DEPARTMENTS.init) {
      try {
        await DEPARTMENTS.init();
        console.log('[APP] Departments initialized');
      } catch (err) {
        console.warn('[APP] Departments init failed:', err);
      }
    } else {
      console.log('[APP] DEPARTMENTS module not available');
    }
  }

  function clearStaleSession() {
    localStorage.removeItem(CONFIG.KEYS.USER_SESSION);
    sessionStorage.removeItem('current_view');
    sessionStorage.removeItem('selected_course_code');
    sessionStorage.removeItem('selected_course_name');
    sessionStorage.removeItem('starting_course_code');
    sessionStorage.removeItem('starting_course_name');
    sessionStorage.removeItem('active_lecturer_id');
    sessionStorage.removeItem('active_lecturer_name');
    sessionStorage.removeItem('active_lecturer_email');
    sessionStorage.removeItem('active_lecturer_dept');
    sessionStorage.removeItem('admin_exists');
    sessionStorage.removeItem('admin_created');
    sessionStorage.removeItem('prevent_invite_redirect');
    sessionStorage.removeItem('pending_ta_invite');
    
    if (typeof STUDENT_CORE !== 'undefined' && STUDENT_CORE.state) {
      STUDENT_CORE.state.currentStudent = null;
      STUDENT_CORE.state.enrolledCourses = [];
    }
    
    console.log('[APP] Stale session cleared');
  }

  // ==================== ACTIVATE FUNCTIONS ====================
  
  async function activateAdmin(user) {
    console.log('[APP] Activating admin:', user.role);
    
    cleanupNotifications();
    
    sessionStorage.setItem('admin_exists', 'true');
    
    if (user.role === 'superAdmin') {
      const el = document.getElementById('sadm-name-tb'); 
      if (el) el.textContent = user.name || 'Administrator';
      
      const sidebarName = document.querySelector('#view-sadmin .sidebar-header h3');
      const sidebarRole = document.querySelector('#view-sadmin .sidebar-header p');
      const userAvatar = document.querySelector('#view-sadmin .user-avatar');
      if (sidebarName) sidebarName.textContent = user.name || 'System Admin';
      if (sidebarRole) sidebarRole.textContent = 'Administrator';
      if (userAvatar) userAvatar.innerHTML = '<i class="fas fa-shield-alt"></i>';
      
      goTo('sadmin');
      
      setTimeout(() => {
        createNotificationBellSafely();
        initNotificationsSafely({ ...user, role: 'superAdmin', id: 'superadmin' });
        setupMobileFeatures();
      }, 100);
      
      if (typeof USER_ACCOUNT !== 'undefined') {
        USER_ACCOUNT.init().catch(console.warn);
      }
      
      try { 
        const cas = await firebase.firestore().collection('cas').get();
        const dot = document.getElementById('cadm-dot'); 
        if (dot) dot.style.display = cas.docs.some(doc => doc.data().status === 'pending') ? 'inline-block' : 'none'; 
      } catch {}
      
      if (typeof SADM !== 'undefined' && SADM.tab) {
        SADM.tab('ids');
      }
    } else if (user.role === 'coAdmin') {
      const el = document.getElementById('cadm-tb-name'); 
      if (el) el.textContent = user.name || 'Co-Admin';
      
      const sidebarName = document.querySelector('#view-cadmin .sidebar-header h3');
      const sidebarDept = document.querySelector('#view-cadmin .sidebar-header p');
      const userAvatar = document.querySelector('#view-cadmin .user-avatar');
      if (sidebarName) sidebarName.textContent = user.name || 'Co-Admin';
      if (sidebarDept) sidebarDept.textContent = user.department || 'Department';
      if (userAvatar) userAvatar.innerHTML = '<i class="fas fa-user-tie"></i>';
      
      goTo('cadmin');
      
      setTimeout(() => {
        createNotificationBellSafely();
        initNotificationsSafely({ ...user, role: 'coAdmin', id: user.id });
        setupMobileFeatures();
      }, 100);
      
      if (typeof USER_ACCOUNT !== 'undefined') {
        USER_ACCOUNT.init().catch(console.warn);
      }
      
      if (typeof CADM !== 'undefined' && CADM.tab) {
        CADM.tab('ids');
      }
    }
  }

  async function activateLecturer(user) {
    console.log('[APP] Activating lecturer/TA:', user.role);
    
    cleanupNotifications();
    
    const isTA = user.role === 'ta';
    const tbName = document.getElementById('lec-tb-name');
    const tbTitle = document.getElementById('lec-tb-title');
    const lecAvatar = document.getElementById('lec-avatar');
    const sidebarName = document.getElementById('sidebar-name');
    const sidebarDept = document.getElementById('sidebar-dept');
    
    if (tbName) tbName.textContent = user.name || user.email;
    
    // For TA, show which lecturer they are working with
    if (isTA) {
      const activeLecturerName = user.activeLecturerName || sessionStorage.getItem('active_lecturer_name') || user.activeLecturer?.name || 'Lecturer';
      if (tbTitle) tbTitle.innerHTML = `<i class="fas fa-users"></i> Teaching Assistant - Working with ${activeLecturerName}`;
      if (sidebarName) sidebarName.textContent = `${user.name || 'TA'} → ${activeLecturerName}`;
      if (sidebarDept) sidebarDept.textContent = user.activeLecturer?.department || sessionStorage.getItem('active_lecturer_dept') || user.department || '';
    } else {
      if (tbTitle) tbTitle.innerHTML = '<i class="fas fa-book-open"></i> My Courses';
      if (sidebarName) sidebarName.textContent = user.name || 'Lecturer';
      if (sidebarDept) sidebarDept.textContent = user.department || '';
    }
    
    if (lecAvatar) lecAvatar.innerHTML = isTA ? '<i class="fas fa-users"></i>' : '<i class="fas fa-chalkboard-user"></i>';
    
    const taTabNav = document.getElementById('ta-tab-nav');
    if (taTabNav) {
      taTabNav.style.display = isTA ? 'none' : 'flex';
    }
    
    goTo('lecturer');
    
    if (typeof USER_ACCOUNT !== 'undefined') {
      USER_ACCOUNT.init().catch(console.warn);
    }
    
    setTimeout(() => {
      createNotificationBellSafely();
      initNotificationsSafely({ ...user, role: user.role, id: user.id });
      setupMobileFeatures();
    }, 100);
    
    if (typeof LEC !== 'undefined') {
      if (LEC.resetForm) LEC.resetForm();
      if (LEC.loadDashboardStats) LEC.loadDashboardStats();
      if (LEC.switchTab) LEC.switchTab('mycourses');
    } else {
      let attempts = 0;
      const maxAttempts = 20;
      const checkLEC = setInterval(() => {
        attempts++;
        if (typeof LEC !== 'undefined') {
          clearInterval(checkLEC);
          if (LEC.resetForm) LEC.resetForm();
          if (LEC.loadDashboardStats) LEC.loadDashboardStats();
          if (LEC.switchTab) LEC.switchTab('mycourses');
        } else if (attempts >= maxAttempts) {
          clearInterval(checkLEC);
          console.error('[APP] LEC failed to load');
        }
      }, 100);
    }
  }

  async function activateStudent(user) {
    console.log('[APP] Activating student:', user.name);
    
    cleanupNotifications();
    
    const nameEl = document.getElementById('student-dash-name');
    const avatarEl = document.getElementById('student-avatar');
    const titleEl = document.getElementById('student-dash-title');
    
    if (nameEl) nameEl.textContent = user.name || user.email;
    if (avatarEl) avatarEl.innerHTML = '<i class="fas fa-user-graduate"></i>';
    if (titleEl) titleEl.innerHTML = '<i class="fas fa-chart-line"></i> Student Dashboard';
    
    goTo('student-dashboard');
    
    if (typeof USER_ACCOUNT !== 'undefined') {
      USER_ACCOUNT.init().catch(console.warn);
    }
    
    setTimeout(() => {
      createNotificationBellSafely();
      initNotificationsSafely({ ...user, role: 'student', id: user.studentId });
      setupMobileFeatures();
    }, 100);
    
    if (typeof STUDENT_DASH !== 'undefined' && STUDENT_DASH.init) {
      STUDENT_DASH.init();
    } else {
      let attempts = 0;
      const maxAttempts = 20;
      const checkStudent = setInterval(() => {
        attempts++;
        if (typeof STUDENT_DASH !== 'undefined' && STUDENT_DASH.init) {
          clearInterval(checkStudent);
          STUDENT_DASH.init();
        } else if (attempts >= maxAttempts) {
          clearInterval(checkStudent);
          console.error('[APP] STUDENT_DASH failed to load');
        }
      }, 100);
    }
  }

  // ==================== SESSION RESTORATION ====================
  
  async function restoreSession() {
    if (typeof AUTH === 'undefined') {
      console.log('[APP] Waiting for AUTH module...');
      setTimeout(() => restoreSession(), 200);
      return false;
    }
    
    const urlParams = new URLSearchParams(window.location.search);
    const inviteParam = urlParams.get('invite');
    
    let hasInvite = !!inviteParam;
    if (!hasInvite && window.location.hash === '#ta-signup') {
      const hashParams = new URLSearchParams(window.location.hash.split('?')[1]);
      hasInvite = !!hashParams.get('invite');
    }
    
    if (hasInvite) {
      console.log('[APP] On TA invite page - skipping auto session restore');
      return false;
    }
    
    const resetParam = urlParams.get('reset');
    if (resetParam) {
      console.log('[APP] On reset page - skipping auto session restore');
      return false;
    }
    
    const savedView = sessionStorage.getItem('current_view');
    console.log('[APP] Saved view before restore:', savedView);
    
    try {
      const firebaseUser = await AUTH.getCurrentFirebaseUser();
      if (!firebaseUser) {
        console.log('[APP] No Firebase user found');
        if (savedView && savedView !== 'landing' && savedView !== 'student-dashboard') {
          console.log('[APP] Attempting to restore saved view:', savedView);
          goTo(savedView);
          return true;
        }
        goTo('landing');
        return false;
      }
      
      console.log('[APP] Firebase user found:', firebaseUser.email);
      
      const user = await AUTH.getSession();
      if (!user) {
        console.log('[APP] No session data found');
        if (savedView && savedView !== 'landing') {
          goTo(savedView);
          return true;
        }
        goTo('landing');
        return false;
      }
      
      console.log('[APP] User role detected:', user.role);
      
      // If saved view exists and matches user role, restore it
      if (savedView && savedView !== 'landing') {
        const validViews = {
          'superAdmin': ['sadmin', 'admin-login'],
          'coAdmin': ['cadmin', 'admin-login'],
          'lecturer': ['lecturer', 'lec-login'],
          'ta': ['lecturer', 'ta-login'],
          'student': ['student-dashboard', 'student-login']
        };
        
        const allowedViews = validViews[user.role] || [];
        if (allowedViews.includes(savedView)) {
          console.log('[APP] Restoring saved view:', savedView);
          goTo(savedView);
          
          if (savedView === 'sadmin') {
            const savedTab = sessionStorage.getItem('sadmin_current_tab');
            if (savedTab && typeof SADM !== 'undefined' && SADM.tab) {
              setTimeout(() => {
                console.log('[APP] Restoring admin tab:', savedTab);
                SADM.tab(savedTab);
              }, 500);
            }
          }
          if (savedView === 'cadmin') {
            const savedTab = sessionStorage.getItem('cadmin_current_tab');
            if (savedTab && typeof CADM !== 'undefined' && CADM.tab) {
              setTimeout(() => {
                console.log('[APP] Restoring co-admin tab:', savedTab);
                CADM.tab(savedTab);
              }, 500);
            }
          }
          return true;
        }
      }
      
      // Default role-based navigation
      if (user.role === 'ta' && hasInvite) {
        console.log('[APP] TA with invite - showing invite page');
        goTo('ta-signup');
        setTimeout(async () => {
          if (typeof AUTH !== 'undefined' && AUTH.checkTAInviteOnLoad) {
            await AUTH.checkTAInviteOnLoad();
          }
        }, 100);
        return true;
      }
      
      if (user.role === 'superAdmin' || user.role === 'coAdmin') {
        await activateAdmin(user);
        return true;
      }
      if (user.role === 'lecturer' || user.role === 'ta') {
        await activateLecturer(user);
        return true;
      }
      if (user.role === 'student') {
        await activateStudent(user);
        return true;
      }
      
      return false;
    } catch (e) { 
      console.warn('[APP] Session restore error:', e);
      
      if (savedView && savedView !== 'landing') {
        goTo(savedView);
        return true;
      }
      goTo('landing');
      return false;
    }
  }

  // ==================== QR CODE & HASH HANDLING ====================
  
  async function handleQRCode() {
    try {
      const params = new URLSearchParams(location.search);
      const ci = params.get('ci');
      
      if (ci && typeof STU !== 'undefined') {
        console.log('[APP] QR code detected, showing check-in');
        goTo('stu-checkin');
        await STU.init(ci);
        
        const newUrl = window.location.pathname + window.location.hash;
        window.history.replaceState({}, document.title, newUrl);
        return true;
      }
    } catch (e) { 
      console.warn('QR param check error:', e);
    }
    return false;
  }

  async function handleHashRoutes() {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const resetParam = urlParams.get('reset');
      
      if (resetParam) {
        console.log('[APP] Reset parameter detected, showing biometric reset page');
        goTo('biometric-reset');
        if (typeof RESET !== 'undefined' && RESET.init) {
          await RESET.init();
        }
        return true;
      }
      
      if (location.hash === '#ta-signup') { 
        return false;
      }
      
      if (location.hash === '#lec-signup') { 
        goTo('lec-signup'); 
        return true;
      }
    } catch (e) { 
      console.warn('Hash check error:', e);
    }
    return false;
  }

  function setupSidebarNavigationClose() {
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', () => {
        if (window.innerWidth <= 768) {
          setTimeout(() => {
            closeSidebar();
          }, 150);
        }
      });
    });
  }

  // ==================== BOOT APPLICATION ====================
  
  async function boot() {
    if (bootCompleted) {
      console.log('[APP] Already booted, skipping');
      return;
    }
    
    console.log('[APP] Booting application...');
    const startTime = performance.now();
    
    if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) {
      retryCount++;
      if (retryCount > MAX_RETRIES) {
        console.error('[APP] Firebase failed to load after', MAX_RETRIES, 'attempts');
        const errorDiv = document.getElementById('load-error');
        if (errorDiv) errorDiv.style.display = 'block';
        return;
      }
      console.log(`[APP] Waiting for Firebase... (attempt ${retryCount}/${MAX_RETRIES})`);
      setTimeout(() => boot(), 500);
      return;
    }
    
    console.log('[APP] Firebase detected, continuing boot...');
    
    if (typeof THEME !== 'undefined' && THEME.init) {
      THEME.init();
    }
    
    createOverlay();
    setupGlobalClickHandler();
    setupSidebarNavigationClose();
    
    await initDepartments();
    
    startScalableServices();
    
    const urlParams = new URLSearchParams(window.location.search);
    const inviteParam = urlParams.get('invite');
    
    if (inviteParam) {
      console.log('[APP] TA invite detected - showing invite page regardless of session');
      
      sessionStorage.removeItem('prevent_invite_redirect');
      localStorage.removeItem('ta_invite_processed');
      
      document.querySelectorAll('.view').forEach(view => {
        view.classList.remove('active');
        view.style.display = 'none';
      });
      
      const inviteHandler = document.getElementById('ta-invite-handler');
      if (inviteHandler) {
        inviteHandler.style.display = 'block';
      }
      
      setTimeout(async () => {
        if (typeof AUTH !== 'undefined' && AUTH.checkTAInviteOnLoad) {
          await AUTH.checkTAInviteOnLoad();
        }
      }, 100);
      
      bootCompleted = true;
      return;
    }
    
    if (window.location.hash === '#ta-signup') {
      const hashParams = new URLSearchParams(window.location.hash.split('?')[1]);
      const hashInvite = hashParams.get('invite');
      if (hashInvite) {
        console.log('[APP] On TA signup page with invite in hash');
        
        document.querySelectorAll('.view').forEach(view => {
          view.classList.remove('active');
          view.style.display = 'none';
        });
        
        const inviteHandler = document.getElementById('ta-invite-handler');
        if (inviteHandler) {
          inviteHandler.style.display = 'block';
        }
        
        setTimeout(async () => {
          if (typeof AUTH !== 'undefined' && AUTH.checkTAInviteOnLoad) {
            await AUTH.checkTAInviteOnLoad();
          }
        }, 100);
        
        bootCompleted = true;
        return;
      }
    }
    
    const resetParam = urlParams.get('reset');
    if (resetParam) {
      console.log('[APP] Reset parameter detected, showing biometric reset page');
      goTo('biometric-reset');
      if (typeof RESET !== 'undefined' && RESET.init) {
        await RESET.init();
      }
      bootCompleted = true;
      return;
    }
    
    const qrHandled = await handleQRCode();
    if (qrHandled) {
      bootCompleted = true;
      return;
    }
    
    const hashHandled = await handleHashRoutes();
    if (hashHandled) {
      bootCompleted = true;
      return;
    }
    
    await new Promise(resolve => setTimeout(resolve, 500));
    
    const sessionRestored = await restoreSession();
    if (sessionRestored) {
      setTimeout(() => {
        setupSidebarNavigationClose();
      }, 500);
      bootCompleted = true;
      console.log(`[APP] Boot completed in ${performance.now() - startTime}ms`);
      return;
    }
    
    console.log('[APP] No valid session, showing landing');
    goTo('landing');
    bootCompleted = true;
    console.log(`[APP] Boot completed in ${performance.now() - startTime}ms`);
  }

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      console.log('[APP] Page restored from bfcache - NOT reloading');
    }
  });

  window.addEventListener('popstate', () => {
    console.log('[APP] Popstate event, re-checking routes');
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('reset')) {
      goTo('biometric-reset');
      if (typeof RESET !== 'undefined' && RESET.init) {
        RESET.init();
      }
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { 
      boot().catch(e => {
        console.error('[APP] Boot error:', e);
        goTo('landing');
      });
    });
  } else {
    boot().catch(e => {
      console.error('[APP] Boot error:', e);
      goTo('landing');
    });
  }

  window.APP = { 
    goTo, 
    goToLanding,
    activateAdmin, 
    activateLecturer, 
    activateStudent, 
    _refreshAdminLogin,
    toggleSidebar,
    closeSidebar,
    setupMobileFeatures
  };
})();

} // End of if statement checking for existing APP
