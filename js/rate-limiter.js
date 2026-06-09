/* rate-limiter.js — Advanced Rate Limiting System
   Prevents abuse, protects database, and ensures fair usage
*/

'use strict';

const RATE_LIMITER = (() => {
  
  // ============================================
  // CONFIGURATION - Adjust based on your needs
  // ============================================
  const CONFIG = {
    // Time windows in milliseconds
    WINDOWS: {
      SHORT: 60000,      // 1 minute
      MEDIUM: 300000,    // 5 minutes
      LONG: 3600000,     // 1 hour
      DAY: 86400000      // 24 hours
    },
    
    // Rate limits per operation type
    LIMITS: {
      // Authentication
      LOGIN_ATTEMPTS: { max: 5, window: 'MEDIUM' },
      PASSWORD_RESET: { max: 3, window: 'LONG' },
      
      // Lecturer/TA operations
      SESSION_START: { max: 10, window: 'SHORT' },
      MANUAL_CHECKIN: { max: 30, window: 'SHORT' },
      BULK_UPLOAD: { max: 5, window: 'MEDIUM' },
      
      // Exports
      EXPORT_EXCEL: { max: 10, window: 'SHORT' },
      EXPORT_PDF: { max: 5, window: 'SHORT' },
      
      // Reports
      GENERATE_REPORT: { max: 20, window: 'SHORT' },
      
      // Messages & Announcements
      SEND_MESSAGE: { max: 30, window: 'SHORT' },
      SEND_ANNOUNCEMENT: { max: 5, window: 'MEDIUM' },
      
      // Student operations
      STUDENT_CHECKIN: { max: 3, window: 'SHORT' },
      STUDENT_SIGNUP: { max: 3, window: 'LONG' }
    }
  };
  
  // ============================================
  // STORAGE - In-memory with LRU cache
  // ============================================
  class RateLimitStore {
    constructor() {
      this.store = new Map();
      this.maxSize = 10000;
    }
    
    getKey(type, identifier) {
      return `${type}:${identifier}`;
    }
    
    get(key) {
      const entry = this.store.get(key);
      if (!entry) return null;
      
      const now = Date.now();
      const validEntries = entry.filter(e => e.expiresAt > now);
      
      if (validEntries.length === 0) {
        this.store.delete(key);
        return null;
      }
      
      this.store.set(key, validEntries);
      return validEntries;
    }
    
    add(key, value, ttl) {
      const existing = this.store.get(key) || [];
      existing.push({
        value,
        expiresAt: Date.now() + ttl
      });
      
      const now = Date.now();
      const valid = existing.filter(e => e.expiresAt > now);
      
      if (this.store.size >= this.maxSize) {
        const oldestKey = this.store.keys().next().value;
        this.store.delete(oldestKey);
      }
      
      this.store.set(key, valid);
    }
    
    clear(key) {
      this.store.delete(key);
    }
    
    clearAll() {
      this.store.clear();
    }
    
    getStats() {
      return {
        size: this.store.size,
        keys: Array.from(this.store.keys()).slice(0, 10)
      };
    }
  }
  
  const store = new RateLimitStore();
  
  // ============================================
  // HELPER FUNCTIONS
  // ============================================
  function getWindowMs(windowName) {
    return CONFIG.WINDOWS[windowName] || CONFIG.WINDOWS.SHORT;
  }
  
  function getLimitConfig(operation) {
    return CONFIG.LIMITS[operation] || { max: 10, window: 'SHORT' };
  }
  
  function getUserIdentifier(user) {
    if (!user) return 'anonymous';
    if (user.studentId) return `student:${user.studentId}`;
    if (user.id) return `${user.role || 'user'}:${user.id}`;
    if (user.email) return `email:${user.email}`;
    return 'anonymous';
  }
  
  // ============================================
  // MAIN RATE LIMITING FUNCTIONS
  // ============================================
  async function checkLimit(operation, user = null, customLimit = null) {
    const limitConfig = customLimit || getLimitConfig(operation);
    const maxAttempts = limitConfig.max;
    const windowMs = getWindowMs(limitConfig.window);
    
    let identifier = getUserIdentifier(user);
    const key = store.getKey(operation, identifier);
    const attempts = store.get(key) || [];
    const currentCount = attempts.length;
    
    const remaining = Math.max(0, maxAttempts - currentCount);
    const resetTime = attempts.length > 0 ? attempts[0].expiresAt : Date.now() + windowMs;
    
    return {
      allowed: currentCount < maxAttempts,
      remaining: remaining,
      limit: maxAttempts,
      resetAt: resetTime,
      retryAfter: Math.ceil((resetTime - Date.now()) / 1000)
    };
  }
  
  async function recordAttempt(operation, user = null, customLimit = null) {
    const limitConfig = customLimit || getLimitConfig(operation);
    const windowMs = getWindowMs(limitConfig.window);
    
    let identifier = getUserIdentifier(user);
    const key = store.getKey(operation, identifier);
    store.add(key, Date.now(), windowMs);
    
    return await checkLimit(operation, user, customLimit);
  }
  
  async function wrapWithRateLimit(operation, fn, user, options = {}) {
    const { silent = false, customLimit = null } = options;
    
    const check = await checkLimit(operation, user, customLimit);
    
    if (!check.allowed) {
      const error = new Error(`Rate limit exceeded. Please wait ${check.retryAfter} seconds.`);
      error.code = 'RATE_LIMIT_EXCEEDED';
      error.retryAfter = check.retryAfter;
      
      if (!silent) {
        console.warn(`[RATE_LIMIT] ${operation} exceeded for:`, getUserIdentifier(user));
      }
      
      throw error;
    }
    
    try {
      const result = await fn();
      await recordAttempt(operation, user, customLimit);
      return result;
    } catch (err) {
      if (!err.message?.includes('Rate limit')) {
        await recordAttempt(operation, user, customLimit);
      }
      throw err;
    }
  }
  
  // ============================================
  // UI COMPONENTS
  // ============================================
  function showRateLimitWarning(operation, retryAfter) {
    const toast = document.createElement('div');
    toast.className = 'rate-limit-warning';
    toast.innerHTML = `
      <div style="background: var(--danger); color: white; padding: 12px 20px; border-radius: 8px; position: fixed; bottom: 20px; right: 20px; z-index: 10000; animation: slideIn 0.3s ease; box-shadow: 0 4px 12px rgba(0,0,0,0.2);">
        <strong>⚠️ Too Many Attempts</strong><br>
        Please wait <span id="countdown">${retryAfter}</span> seconds before trying again.
      </div>
    `;
    document.body.appendChild(toast);
    
    let seconds = retryAfter;
    const countdownEl = toast.querySelector('#countdown');
    const interval = setInterval(() => {
      seconds--;
      if (countdownEl) countdownEl.textContent = seconds;
      if (seconds <= 0) {
        clearInterval(interval);
        toast.remove();
      }
    }, 1000);
    
    setTimeout(() => {
      clearInterval(interval);
      toast.remove();
    }, retryAfter * 1000);
  }
  
  // ============================================
  // OPERATION-SPECIFIC CHECKS
  // ============================================
  const checkLogin = (user) => checkLimit('LOGIN_ATTEMPTS', user);
  const checkPasswordReset = (user) => checkLimit('PASSWORD_RESET', user);
  const checkSessionStart = (user) => checkLimit('SESSION_START', user);
  const checkManualCheckin = (user) => checkLimit('MANUAL_CHECKIN', user);
  const checkBulkUpload = (user) => checkLimit('BULK_UPLOAD', user);
  const checkExport = (user) => checkLimit('EXPORT_EXCEL', user);
  const checkReport = (user) => checkLimit('GENERATE_REPORT', user);
  const checkMessage = (user) => checkLimit('SEND_MESSAGE', user);
  const checkAnnouncement = (user) => checkLimit('SEND_ANNOUNCEMENT', user);
  const checkStudentCheckin = (user) => checkLimit('STUDENT_CHECKIN', user);
  
  // Record functions
  const recordLoginAttempt = (user) => recordAttempt('LOGIN_ATTEMPTS', user);
  const recordExport = (user) => recordAttempt('EXPORT_EXCEL', user);
  
  // Cleanup
  function startCleanup() {
    setInterval(() => {
      const stats = store.getStats();
      if (stats.size > 100) {
        console.log('[RATE_LIMIT] Store size:', stats.size);
      }
    }, 60000);
  }
  
  // Add CSS
  const style = document.createElement('style');
  style.textContent = `
    @keyframes slideIn {
      from { transform: translateX(100%); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
    .rate-limit-warning { pointer-events: none; }
  `;
  document.head.appendChild(style);
  
  startCleanup();
  
  // ============================================
  // EXPORTS
  // ============================================
  return {
    checkLimit,
    recordAttempt,
    wrapWithRateLimit,
    checkLogin,
    checkPasswordReset,
    checkSessionStart,
    checkManualCheckin,
    checkBulkUpload,
    checkExport,
    checkReport,
    checkMessage,
    checkAnnouncement,
    checkStudentCheckin,
    recordLoginAttempt,
    recordExport,
    showRateLimitWarning,
    getStats: () => store.getStats(),
    clearAll: () => store.clearAll(),
    CONFIG
  };
})();

window.RATE_LIMITER = RATE_LIMITER;
console.log('[RATE_LIMITER] Module loaded');
