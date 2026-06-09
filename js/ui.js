/* ui.js — DOM helpers, shared utilities, security, and performance optimizations */
'use strict';

const UI = (() => {
  const Q = id => document.getElementById(id);

  function setAlert(id, msg, type='err') { 
    const el=Q(id); 
    if(!el)return; 
    el.innerHTML=sanitizeHtml(msg); 
    el.className=`alert alert-${type} show`; 
  }
  
  const clrAlert = id => { 
    const el=Q(id); 
    if(el) el.className='alert'; 
  };

  function btnLoad(id, loading, label) {
    const b=Q(id); 
    if(!b)return; 
    b.disabled=loading;
    if(loading){
      b.dataset.orig=b.textContent;
      b.innerHTML='<span class="spin"></span>Please wait…';
    } else {
      b.textContent=label||b.dataset.orig||'Submit';
    }
  }

  function tgEye(inputId, btn) { 
    const el = Q(inputId); 
    if(!el) return; 
    const isPassword = el.type === 'password';
    el.type = isPassword ? 'text' : 'password'; 
    
    if (isPassword) {
      btn.innerHTML = '<i class="fas fa-eye-slash"></i>';
    } else {
      btn.innerHTML = '<i class="fas fa-eye"></i>';
    }
  }

  function fillDeptSelect(selId) {
    const sel = Q(selId);
    if (!sel) return;
    
    // Use dynamic departments if available
    if (typeof DEPARTMENTS !== 'undefined' && DEPARTMENTS.populateDepartmentSelect) {
      DEPARTMENTS.populateDepartmentSelect(selId, '', true);
    } else {
      sel.innerHTML = '<option value="">Select department…</option>';
      console.warn('[UI] DEPARTMENTS module not available');
    }
  }

  function fmtDur(m) { 
    if(m<60) return `${m} min`; 
    const h=Math.floor(m/60),r=m%60; 
    return r?`${h}h ${r}min`:`${h}h`; 
  }
  
  const todayStr = () => new Date().toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
  const nowTime  = () => new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const pad      = n  => String(n).padStart(2,'0');
  
  // ==================== ENHANCED HTML SANITIZATION ====================
  
  function sanitizeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;')
      .replace(/\//g, '&#x2F;')
      .replace(/javascript:/gi, 'blocked:')
      .replace(/on\w+=/gi, 'blocked=');
  }
  
  // Alias for compatibility
  const esc = sanitizeHtml;
  
  // ==================== INPUT VALIDATION ====================
  
  function isValidEmail(email) {
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    return emailRegex.test(email);
  }
  
  function isValidStudentId(id) {
    return /^[0-9]{7,10}$/.test(id);
  }
  
  function isValidCourseCode(code) {
    return /^[A-Z]{2,6}[0-9]{1,4}[A-Z]?$/i.test(code);
  }
  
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
  
  function isValidUGEmail(email) {
    const ugDomains = ['@st.ug.edu.gh', '@ug.edu.gh'];
    return ugDomains.some(domain => email.toLowerCase().endsWith(domain));
  }
  
  // ==================== SECURE TOKEN GENERATION ====================
  
  function generateSalt(length = 16) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return Array.from(array).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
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
  
  async function hashPwSecure(password, salt = null) {
    const useSalt = salt || generateSalt();
    const hash = await pbkdf2(password, useSalt);
    return `${useSalt}:${hash}`;
  }
  
  async function verifyPassword(password, storedHashWithSalt) {
    if (!storedHashWithSalt || !storedHashWithSalt.includes(':')) {
      return false;
    }
    const [salt, storedHash] = storedHashWithSalt.split(':');
    const { hash } = await hashPwSecure(password, salt);
    return hash === storedHash;
  }
  
  async function hashPw(password) {
    // Always use secure hashing - no legacy fallback
    return await hashPwSecure(password);
  }

  function makeToken(len=32) { 
    const b = crypto.getRandomValues(new Uint8Array(len)); 
    return Array.from(b).map(x => x.toString(16).padStart(2,'0')).join(''); 
  }
  
  function makeCode() { 
    const C='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const b = crypto.getRandomValues(new Uint8Array(6)); 
    return Array.from(b).map(x => C[x % C.length]).join(''); 
  }
  
  function makeLecUID() { 
    const C='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const b = crypto.getRandomValues(new Uint8Array(10)); 
    return 'LEC-' + Array.from(b).map(x => C[x % 32]).join(''); 
  }

  // ==================== SECURE FIREBASE KEY SANITIZATION ====================
  
  function sanitizeFirebaseKey(key) {
    if (!key) return 'unknown';
    return String(key)
      .replace(/[.#$[\]/]/g, '_')
      .replace(/[^\w\-_]/g, '')
      .slice(0, 100);
  }

  function haversine(lat1,lng1,lat2,lng2) {
    const R=6371000;
    const dLt=(lat2-lat1)*Math.PI/180;
    const dLg=(lng2-lng1)*Math.PI/180;
    const a=Math.sin(dLt/2)**2+Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLg/2)**2;
    return Math.round(R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a)));
  }

  function dlCSV(rows, filename) {
    const csv=rows.map(r=>r.map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n');
    const a=document.createElement('a'); 
    a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.download=filename.replace(/[^a-zA-Z0-9_-]/g,'_')+'.csv'; 
    a.click(); 
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }

  const isLecEmail = e => e.endsWith('.ug.edu.gh') || e.endsWith('@ug.edu.gh');
  const isTAEmail  = e => e.endsWith('@st.ug.edu.gh');

  // ==================== BASE64 ENCODING/DECODING ====================
  
  const b64e = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
  const b64d = s => { 
    s=s.replace(/-/g,'+').replace(/_/g,'/'); 
    while(s.length%4)s+='='; 
    return decodeURIComponent(escape(atob(s))); 
  };

  // ==================== PERFORMANCE UTILITIES ====================
  
  function debounce(func, wait, immediate = false) {
    let timeout;
    return function executedFunction(...args) {
      const context = this;
      const later = () => {
        timeout = null;
        if (!immediate) func.apply(context, args);
      };
      const callNow = immediate && !timeout;
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
      if (callNow) func.apply(context, args);
    };
  }
  
  function throttle(func, limit) {
    let inThrottle;
    return function(...args) {
      if (!inThrottle) {
        func.apply(this, args);
        inThrottle = true;
        setTimeout(() => inThrottle = false, limit);
      }
    };
  }
  
  class RateLimiter {
    constructor(maxRequests = 20, timeWindow = 60000) {
      this.maxRequests = maxRequests;
      this.timeWindow = timeWindow;
      this.requests = [];
    }
    
    canMakeRequest() {
      const now = Date.now();
      this.requests = this.requests.filter(timestamp => now - timestamp < this.timeWindow);
      if (this.requests.length < this.maxRequests) {
        this.requests.push(now);
        return true;
      }
      return false;
    }
    
    async execute(fn, fallbackValue = null) {
      if (this.canMakeRequest()) {
        return await fn();
      }
      console.warn('[RateLimiter] Rate limit exceeded');
      return fallbackValue;
    }
    
    reset() {
      this.requests = [];
    }
  }
  
  const rateLimiters = {
    search: new RateLimiter(10, 60000),
    export: new RateLimiter(5, 60000),
    filter: new RateLimiter(30, 60000),
    checkin: new RateLimiter(3, 60000)
  };
  
  // ==================== SKELETON LOADERS ====================
  
  function showSkeleton(container, type = 'card', count = 3) {
    if (!container) return;
    
    const skeletons = {
      card: `
        <div class="skeleton-card" style="background: var(--surface); border-radius: 16px; padding: 20px; border: 1px solid var(--border);">
          <div class="skeleton" style="height: 20px; width: 60%; margin-bottom: 12px;"></div>
          <div class="skeleton" style="height: 14px; width: 40%; margin-bottom: 8px;"></div>
          <div class="skeleton" style="height: 14px; width: 80%;"></div>
        </div>
      `,
      table: `
        <div class="skeleton-table" style="width: 100%;">
          <div class="skeleton" style="height: 40px; width: 100%; margin-bottom: 8px;"></div>
          ${Array(5).fill().map(() => `<div class="skeleton" style="height: 30px; width: 100%; margin-bottom: 4px;"></div>`).join('')}
        </div>
      `,
      list: `
        <div class="skeleton-list">
          ${Array(count).fill().map(() => `
            <div style="display: flex; gap: 12px; padding: 12px; border-bottom: 1px solid var(--border);">
              <div class="skeleton" style="width: 40px; height: 40px; border-radius: 50%;"></div>
              <div style="flex: 1;">
                <div class="skeleton" style="height: 16px; width: 60%; margin-bottom: 8px;"></div>
                <div class="skeleton" style="height: 12px; width: 80%;"></div>
              </div>
            </div>
          `).join('')}
        </div>
      `,
      stats: `
        <div class="stats-grid" style="margin-bottom: 20px;">
          ${Array(4).fill().map(() => `
            <div class="stat-card">
              <div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div>
              <div class="skeleton" style="height: 12px; width: 70%; margin: 8px auto 0;"></div>
            </div>
          `).join('')}
        </div>
      `
    };
    
    const skeletonHtml = skeletons[type] || skeletons.card;
    container.innerHTML = `<div class="skeleton-wrapper">${Array(count).fill(skeletonHtml).join('')}</div>`;
  }
  
  function hideSkeleton(container) {
    if (container && container.classList) {
      container.classList.add('skeleton-hidden');
    }
  }
  
  // ==================== TOAST NOTIFICATIONS ====================
  
  function showToast(message, type = 'info', duration = 3000) {
    const existingToast = document.querySelector('.toast-notification');
    if (existingToast) existingToast.remove();
    
    const toast = document.createElement('div');
    toast.className = `toast-notification toast-${type}`;
    toast.innerHTML = `
      <div class="toast-content">
        <span class="toast-icon">${type === 'success' ? '✓' : (type === 'error' ? '✗' : 'ℹ')}</span>
        <span class="toast-message">${sanitizeHtml(message)}</span>
      </div>
    `;
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      z-index: 10000;
      background: var(--surface);
      border-radius: 8px;
      padding: 12px 16px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
      border-left: 4px solid ${type === 'success' ? 'var(--teal)' : (type === 'error' ? 'var(--danger)' : 'var(--ug)')};
      animation: slideInRight 0.3s ease;
      max-width: 350px;
    `;
    
    document.body.appendChild(toast);
    
    setTimeout(() => {
      toast.style.animation = 'slideOutRight 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }
  
  // ==================== STYLE INJECTION ====================
  
  function addGlobalStyles() {
    if (document.getElementById('global-ui-styles')) return;
    
    const style = document.createElement('style');
    style.id = 'global-ui-styles';
    style.textContent = `
      @keyframes slideInRight {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
      }
      @keyframes slideOutRight {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(100%); opacity: 0; }
      }
      @keyframes skeleton-loading {
        0% { background-position: 200% 0; }
        100% { background-position: -200% 0; }
      }
      .skeleton {
        background: linear-gradient(90deg, var(--surface2) 25%, var(--surface) 50%, var(--surface2) 75%);
        background-size: 200% 100%;
        animation: skeleton-loading 1.5s infinite;
        border-radius: 4px;
      }
      [data-theme="dark"] .skeleton {
        background: linear-gradient(90deg, #2a2a2a 25%, #3a3a3a 50%, #2a2a2a 75%);
        background-size: 200% 100%;
      }
      .skeleton-wrapper {
        opacity: 1;
        transition: opacity 0.3s ease;
      }
      .skeleton-hidden {
        opacity: 0;
      }
      .toast-notification {
        font-family: system-ui, -apple-system, sans-serif;
      }
      .toast-content {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .toast-icon {
        font-size: 14px;
      }
      .toast-message {
        font-size: 13px;
        color: var(--text);
      }
      
      /* Password Requirements Styles */
      .password-requirements {
        transition: all 0.2s ease;
        border-left: 3px solid var(--ug);
      }
      
      .password-requirements div {
        transition: all 0.2s ease;
      }
      
      .password-requirements i.fa-check-circle {
        font-size: 12px;
      }
      
      .password-strength {
        font-size: 11px;
      }
      
      .password-strength .strength-bar {
        transition: width 0.3s ease;
      }
      
      /* Password match status */
      #password-match-status,
      #ls-password-match-status,
      #ta-password-match-status {
        font-size: 11px;
        margin-top: 5px;
      }
      
      /* Input focus states */
      .fi:focus {
        border-color: var(--ug);
        box-shadow: 0 0 0 3px rgba(0, 48, 135, 0.1);
      }
      
      .fi.valid {
        border-color: var(--teal);
      }
      
      .fi.invalid {
        border-color: var(--danger);
      }
    `;
    document.head.appendChild(style);
  }
  
  // ==================== HAMBURGER MENU ====================
  
  let sidebarOpen = true;
  
  function initHamburger() {
    addGlobalStyles();
    
    if (!document.querySelector('.hamburger-btn')) {
      const topbar = document.querySelector('.topbar');
      if (topbar) {
        const hamburger = document.createElement('button');
        hamburger.className = 'hamburger-btn';
        hamburger.innerHTML = '☰';
        hamburger.onclick = toggleSidebar;
        const logoContainer = topbar.querySelector('.topbar-logo-container');
        if (logoContainer) {
          topbar.insertBefore(hamburger, logoContainer.nextSibling);
        } else {
          topbar.insertBefore(hamburger, topbar.firstChild);
        }
      }
    }
    
    addResponsiveStyles();
  }
  
  function toggleSidebar() {
    const sidebar = document.querySelector('.dashboard-grid .sidebar');
    const mainContent = document.querySelector('.dashboard-grid .main-content');
    const hamburger = document.querySelector('.hamburger-btn');
    
    if (sidebar) {
      sidebarOpen = !sidebarOpen;
      
      if (sidebarOpen) {
        sidebar.style.display = 'block';
        if (mainContent) mainContent.style.marginLeft = '0';
        if (hamburger) hamburger.innerHTML = '☰';
      } else {
        sidebar.style.display = 'none';
        if (mainContent) mainContent.style.marginLeft = '0';
        if (hamburger) hamburger.innerHTML = '☰';
      }
      
      localStorage.setItem('sidebar_open', sidebarOpen);
    }
  }
  
  function restoreSidebarState() {
    const saved = localStorage.getItem('sidebar_open');
    if (saved !== null) {
      sidebarOpen = saved === 'true';
      const sidebar = document.querySelector('.dashboard-grid .sidebar');
      const hamburger = document.querySelector('.hamburger-btn');
      
      if (sidebar && !sidebarOpen) {
        sidebar.style.display = 'none';
        if (hamburger) hamburger.innerHTML = '☰';
      }
    }
  }
  
  function addResponsiveStyles() {
    if (document.getElementById('responsive-styles')) return;
    
    const style = document.createElement('style');
    style.id = 'responsive-styles';
    style.textContent = `
      .hamburger-btn {
        display: none;
        background: none;
        border: none;
        font-size: 24px;
        cursor: pointer;
        color: white;
        padding: 8px 12px;
        border-radius: 8px;
        transition: background 0.2s;
      }
      .hamburger-btn:hover {
        background: rgba(255,255,255,0.15);
      }
      @media (max-width: 768px) {
        .hamburger-btn {
          display: block;
        }
        .dashboard-grid {
          grid-template-columns: 1fr !important;
        }
        .dashboard-grid .sidebar {
          position: fixed;
          left: 0;
          top: 60px;
          width: 280px;
          height: calc(100vh - 60px);
          z-index: 1000;
          transform: translateX(-100%);
          transition: transform 0.3s ease;
          display: block !important;
        }
        .dashboard-grid .sidebar.open {
          transform: translateX(0);
        }
        .dashboard-grid .main-content {
          width: 100%;
          padding: 16px;
        }
        .stats-grid {
          grid-template-columns: repeat(2, 1fr) !important;
          gap: 12px !important;
        }
        .courses-grid {
          grid-template-columns: 1fr !important;
        }
      }
    `;
    document.head.appendChild(style);
  }
  
  // ==================== EXPORTS ====================
  
  return { 
    Q, setAlert, clrAlert, btnLoad, tgEye, fillDeptSelect, fmtDur, todayStr, nowTime, pad,
    sanitizeHtml, esc,
    isValidEmail, isValidStudentId, isValidCourseCode, isStrongPassword, isValidUGEmail,
    generateSalt, pbkdf2, hashPwSecure, verifyPassword, hashPw,
    makeToken, makeCode, makeLecUID,
    sanitizeFirebaseKey,
    haversine, dlCSV, isLecEmail, isTAEmail,
    b64e, b64d,
    debounce, throttle, rateLimiters, showSkeleton, hideSkeleton, showToast,
    initHamburger, toggleSidebar, restoreSidebarState
  };
})();

window.UI = UI;
console.log('[UI] Secured module loaded with dynamic department support');
