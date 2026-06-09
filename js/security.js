/* security.js — Comprehensive security utilities */
'use strict';

const SECURITY = (() => {
  
  // ==================== PASSWORD HASHING ====================
  
  // SHA-256 hashing (modern, secure)
  async function sha256(message) {
    const encoder = new TextEncoder();
    const data = encoder.encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  // PBKDF2 key derivation (more secure, slower - good for passwords)
  async function pbkdf2(password, salt, iterations = 100000) {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    
    const hashBuffer = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: encoder.encode(salt),
        iterations: iterations,
        hash: 'SHA-256'
      },
      keyMaterial,
      256
    );
    
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  // Generate random salt
  function generateSalt(length = 16) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return Array.from(array).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  // Hash password with salt (recommended for production)
  async function hashPassword(password, salt = null) {
    const useSalt = salt || generateSalt();
    const hash = await pbkdf2(password, useSalt);
    return { hash, salt: useSalt };
  }
  
  // Verify password
  async function verifyPassword(password, storedHash, storedSalt) {
    const { hash } = await hashPassword(password, storedSalt);
    return hash === storedHash;
  }
  
  // Legacy FNV-1a hash for backward compatibility
  function legacyHashPw(pw) {
    let h1 = 0x811c9dc5, h2 = 0x6b3a9559;
    for (let i = 0; i < pw.length; i++) {
      const c = pw.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= c;
      h2 = Math.imul(h2, 0x00000193) >>> 0;
    }
    for (let i = pw.length - 1; i >= 0; i--) {
      const c = pw.charCodeAt(i);
      h1 ^= (c << 5) ^ h2;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (c << 3) ^ h1;
      h2 = Math.imul(h2, 0x00000193) >>> 0;
    }
    return (h1 >>> 0).toString(16).padStart(8, '0') + 
           (h2 >>> 0).toString(16).padStart(8, '0');
  }
  
  // ==================== TOKEN MANAGEMENT ====================
  
  // Generate secure random token
  function generateToken(length = 32) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return Array.from(array).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  // JWT-like token (simplified for client-side)
  function createSignedToken(payload, secret, expiryHours = 24) {
    const header = { alg: 'HS256', typ: 'JWT' };
    const expiresAt = Date.now() + (expiryHours * 60 * 60 * 1000);
    const data = { ...payload, exp: expiresAt };
    
    const encodedHeader = btoa(JSON.stringify(header));
    const encodedPayload = btoa(JSON.stringify(data));
    const signature = simpleHash(encodedHeader + '.' + encodedPayload + secret);
    
    return `${encodedHeader}.${encodedPayload}.${signature}`;
  }
  
  function verifySignedToken(token, secret) {
    try {
      const [encodedHeader, encodedPayload, signature] = token.split('.');
      const expectedSignature = simpleHash(encodedHeader + '.' + encodedPayload + secret);
      
      if (signature !== expectedSignature) return null;
      
      const payload = JSON.parse(atob(encodedPayload));
      if (payload.exp && payload.exp < Date.now()) return null;
      
      return payload;
    } catch {
      return null;
    }
  }
  
  function simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash).toString(16);
  }
  
  // ==================== INPUT VALIDATION & SANITIZATION ====================
  
  // Sanitize HTML to prevent XSS
  function sanitizeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/javascript:/gi, 'blocked:')
      .replace(/on\w+=/gi, 'blocked=');
  }
  
  // Validate email format
  function isValidEmail(email) {
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    return emailRegex.test(email);
  }
  
  // Validate student ID (UG format: 7-10 digits)
  function isValidStudentId(id) {
    return /^[0-9]{7,10}$/.test(id);
  }
  
  // Validate password strength
  function isStrongPassword(password) {
    const minLength = 8;
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumbers = /\d/.test(password);
    const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(password);
    
    return {
      valid: password.length >= minLength && hasUpperCase && hasLowerCase && hasNumbers,
      length: password.length >= minLength,
      hasUpperCase: hasUpperCase,
      hasLowerCase: hasLowerCase,
      hasNumbers: hasNumbers,
      hasSpecialChar: hasSpecialChar,
      message: password.length < minLength ? 'Password must be at least 8 characters' :
               (!hasUpperCase ? 'Password must contain at least one uppercase letter' :
               (!hasLowerCase ? 'Password must contain at least one lowercase letter' :
               (!hasNumbers ? 'Password must contain at least one number' :
               'Password is strong')))
    };
  }
  
  // Validate UG email domain
  function isValidUGEmail(email) {
    const ugDomains = ['@st.ug.edu.gh', '@ug.edu.gh'];
    return ugDomains.some(domain => email.toLowerCase().endsWith(domain));
  }
  
  // ==================== CSRF PROTECTION ====================
  
  class CSRFToken {
    constructor() {
      this.token = null;
      this.expiry = null;
    }
    
    generate() {
      this.token = generateToken(32);
      this.expiry = Date.now() + 3600000; // 1 hour
      sessionStorage.setItem('csrf_token', this.token);
      sessionStorage.setItem('csrf_expiry', this.expiry);
      return this.token;
    }
    
    validate(token) {
      const storedToken = sessionStorage.getItem('csrf_token');
      const expiry = parseInt(sessionStorage.getItem('csrf_expiry') || '0');
      
      if (!storedToken || !token || expiry < Date.now()) {
        return false;
      }
      
      return storedToken === token;
    }
    
    refresh() {
      return this.generate();
    }
  }
  
  // ==================== RATE LIMITING (Enhanced) ====================
  
  class EnhancedRateLimiter {
    constructor(maxRequests = 20, timeWindow = 60000) {
      this.maxRequests = maxRequests;
      this.timeWindow = timeWindow;
      this.requests = new Map();
    }
    
    canMakeRequest(userId) {
      const now = Date.now();
      const userRequests = this.requests.get(userId) || [];
      const recentRequests = userRequests.filter(t => now - t < this.timeWindow);
      
      if (recentRequests.length < this.maxRequests) {
        recentRequests.push(now);
        this.requests.set(userId, recentRequests);
        return true;
      }
      
      return false;
    }
    
    getRemainingRequests(userId) {
      const now = Date.now();
      const userRequests = this.requests.get(userId) || [];
      const recentRequests = userRequests.filter(t => now - t < this.timeWindow);
      return Math.max(0, this.maxRequests - recentRequests.length);
    }
    
    reset(userId) {
      this.requests.delete(userId);
    }
  }
  
  // ==================== SESSION MANAGEMENT (Enhanced) ====================
  
  class SecureSession {
    constructor() {
      this.sessionKey = 'secure_session';
    }
    
    createSession(userData, expiresInHours = 24) {
      const sessionId = generateToken(32);
      const expiresAt = Date.now() + (expiresInHours * 60 * 60 * 1000);
      
      const session = {
        id: sessionId,
        user: {
          id: userData.id,
          email: userData.email,
          role: userData.role,
          name: userData.name
        },
        createdAt: Date.now(),
        expiresAt: expiresAt,
        fingerprint: this._getFingerprint()
      };
      
      const encrypted = this._encrypt(JSON.stringify(session));
      sessionStorage.setItem(this.sessionKey, encrypted);
      localStorage.setItem('session_expiry', expiresAt);
      
      return sessionId;
    }
    
    getSession() {
      try {
        const encrypted = sessionStorage.getItem(this.sessionKey);
        if (!encrypted) return null;
        
        const decrypted = this._decrypt(encrypted);
        const session = JSON.parse(decrypted);
        
        if (session.expiresAt < Date.now()) {
          this.destroySession();
          return null;
        }
        
        if (session.fingerprint !== this._getFingerprint()) {
          this.destroySession();
          return null;
        }
        
        return session;
      } catch {
        return null;
      }
    }
    
    destroySession() {
      sessionStorage.removeItem(this.sessionKey);
      localStorage.removeItem('session_expiry');
    }
    
    _getFingerprint() {
      const components = [
        navigator.userAgent,
        navigator.language,
        screen.width + 'x' + screen.height,
        screen.colorDepth
      ];
      return simpleHash(components.join('|'));
    }
    
    _encrypt(data) {
      return btoa(data);
    }
    
    _decrypt(data) {
      return atob(data);
    }
  }
  
  // ==================== AUDIT LOGGING ====================
  
  class AuditLogger {
    constructor() {
      this.logs = [];
    }
    
    async log(action, userId, details, severity = 'info') {
      const logEntry = {
        timestamp: Date.now(),
        action: action,
        userId: userId,
        details: details,
        severity: severity,
        userAgent: navigator.userAgent,
        url: window.location.href
      };
      
      console.log('[AUDIT]', logEntry);
      this.logs.push(logEntry);
      
      try {
        await DB.set(`audit_logs/${Date.now()}_${userId}`, logEntry);
      } catch(e) {
        console.warn('Audit log storage failed:', e);
      }
      
      return logEntry;
    }
    
    async getLogs(userId = null, limit = 100) {
      let logs = [...this.logs];
      if (userId) {
        logs = logs.filter(l => l.userId === userId);
      }
      return logs.slice(-limit);
    }
  }
  
  // ==================== EXPORTS ====================
  
  return {
    sha256,
    pbkdf2,
    generateSalt,
    hashPassword,
    verifyPassword,
    legacyHashPw,
    generateToken,
    createSignedToken,
    verifySignedToken,
    sanitizeHtml,
    isValidEmail,
    isValidStudentId,
    isStrongPassword,
    isValidUGEmail,
    CSRFToken,
    EnhancedRateLimiter,
    SecureSession,
    AuditLogger
  };
})();

window.SECURITY = SECURITY;
console.log('[SECURITY] Module loaded');
