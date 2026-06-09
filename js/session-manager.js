/* session-manager.js — Secure Session Management */
'use strict';

const SESSION_MANAGER = (() => {
  let inactivityTimer = null;
  let warningTimer = null;
  const INACTIVITY_LIMIT = 30 * 60 * 1000;  // 30 minutes
  const WARNING_TIME = 60 * 1000;  // 1 minute before logout
  
  function resetInactivityTimer() {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    if (warningTimer) clearTimeout(warningTimer);
    
    inactivityTimer = setTimeout(showWarning, INACTIVITY_LIMIT - WARNING_TIME);
  }
  
  async function showWarning() {
    const extend = await MODAL.confirm(
      'Session Timeout Warning',
      '<div style="text-align: center;">' +
        '<div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-clock" style="color: var(--amber);"></i></div>' +
        '<p><strong>Your session will expire in 1 minute due to inactivity.</strong></p>' +
        '<p>Click "Stay Logged In" to continue.</p>' +
      '</div>',
      { confirmLabel: 'Stay Logged In', cancelLabel: 'Logout', confirmCls: 'btn-ug' }
    );
    
    if (extend) {
      resetInactivityTimer();
      await logActivity();
    } else {
      await logout();
    }
  }
  
  async function logout() {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    if (warningTimer) clearTimeout(warningTimer);
    
    await firebase.auth().signOut();
    localStorage.removeItem(CONFIG.KEYS.USER_SESSION);
    sessionStorage.clear();
    window.location.href = '/';
  }
  
  async function logActivity() {
    const user = firebase.auth().currentUser;
    if (user) {
      await firebase.firestore()
        .collection('users')
        .doc(user.uid)
        .collection('sessions')
        .doc('current')
        .set({ lastActivityAt: Date.now() }, { merge: true });
    }
  }
  
  function setupActivityListeners() {
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach(event => {
      document.addEventListener(event, () => {
        if (firebase.auth().currentUser) {
          resetInactivityTimer();
          logActivity();
        }
      });
    });
  }
  
  function init() {
    if (firebase.auth().currentUser) {
      resetInactivityTimer();
      setupActivityListeners();
      console.log('[SESSION] Session manager initialized');
    }
  }
  
  // Listen for auth state changes
  firebase.auth().onAuthStateChanged((user) => {
    if (user) {
      init();
    } else {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      if (warningTimer) clearTimeout(warningTimer);
    }
  });
  
  return { init, logout, resetInactivityTimer };
})();

window.SESSION_MANAGER = SESSION_MANAGER;
