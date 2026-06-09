/* security-monitor.js — Security Event Monitoring */
'use strict';

const SECURITY_MONITOR = (() => {
  
  async function logSecurityEvent(eventType, details, severity = 'info') {
    try {
      const user = firebase.auth().currentUser;
      const event = {
        type: eventType,
        severity: severity,
        userId: user?.uid || 'anonymous',
        userEmail: user?.email || 'unknown',
        timestamp: Date.now(),
        userAgent: navigator.userAgent,
        url: window.location.href,
        ip: await getClientIP(),
        details: details
      };
      
      // Store in Firestore (only accessible by admins)
      await firebase.firestore()
        .collection('security_logs')
        .add(event);
      
      // Also log to console in development
      console.log(`[SECURITY] ${severity.toUpperCase()}: ${eventType}`, details);
    } catch (err) {
      console.warn('Failed to log security event:', err);
    }
  }
  
  async function getClientIP() {
    try {
      const response = await fetch('https://api.ipify.org?format=json');
      const data = await response.json();
      return data.ip;
    } catch {
      return 'unknown';
    }
  }
  
  function detectSuspiciousActivity() {
    // Detect rapid page refreshes
    let refreshCount = 0;
    const refreshWindow = 60000;  // 1 minute
    
    window.addEventListener('beforeunload', () => {
      const now = Date.now();
      const lastRefresh = sessionStorage.getItem('last_refresh_time');
      if (lastRefresh && (now - parseInt(lastRefresh)) < refreshWindow) {
        refreshCount++;
        if (refreshCount > 10) {
          logSecurityEvent('RAPID_REFRESH', { count: refreshCount, window: refreshWindow }, 'warning');
        }
      } else {
        refreshCount = 1;
      }
      sessionStorage.setItem('last_refresh_time', now);
    });
    
    // Detect console injection attempts
    const originalConsoleLog = console.log;
    console.log = function(...args) {
      const str = args.join(' ');
      if (str.includes('password') || str.includes('token') || str.includes('secret')) {
        logSecurityEvent('SENSITIVE_DATA_IN_CONSOLE', { log: str.substring(0, 100) }, 'warning');
      }
      originalConsoleLog.apply(console, args);
    };
  }
  
  function init() {
    detectSuspiciousActivity();
    console.log('[SECURITY_MONITOR] Active');
  }
  
  return { init, logSecurityEvent };
})();

window.SECURITY_MONITOR = SECURITY_MONITOR;
