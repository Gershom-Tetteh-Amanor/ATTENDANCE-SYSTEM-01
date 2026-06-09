/* csrf.js — CSRF Protection */
'use strict';

const CSRF = (() => {
  let currentToken = null;
  
  function generateToken() {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    currentToken = btoa(String.fromCharCode(...array));
    sessionStorage.setItem('csrf_token', currentToken);
    return currentToken;
  }
  
  function getToken() {
    if (!currentToken) {
      currentToken = sessionStorage.getItem('csrf_token');
      if (!currentToken) {
        currentToken = generateToken();
      }
    }
    return currentToken;
  }
  
  function validateToken(token) {
    const storedToken = sessionStorage.getItem('csrf_token');
    if (!storedToken || !token) return false;
    
    // Constant-time comparison to prevent timing attacks
    if (storedToken.length !== token.length) return false;
    let result = 0;
    for (let i = 0; i < storedToken.length; i++) {
      result |= storedToken.charCodeAt(i) ^ token.charCodeAt(i);
    }
    return result === 0;
  }
  
  function addToRequests() {
    // Add CSRF token to all fetch requests
    const originalFetch = window.fetch;
    window.fetch = function(url, options = {}) {
      if (options.method && options.method !== 'GET') {
        options.headers = options.headers || {};
        options.headers['X-CSRF-Token'] = getToken();
      }
      return originalFetch.call(this, url, options);
    };
    
    // Also add to XMLHttpRequest
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function(method, url, async, user, password) {
      this._method = method;
      originalOpen.call(this, method, url, async !== false, user, password);
    };
    
    const originalSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
      if (this._method && this._method !== 'GET' && header.toLowerCase() === 'x-csrf-token') {
        originalSetRequestHeader.call(this, header, getToken());
        return;
      }
      originalSetRequestHeader.call(this, header, value);
    };
  }
  
  // Initialize on page load
  function init() {
    generateToken();
    addToRequests();
    console.log('[CSRF] Protection enabled');
  }
  
  return { init, getToken, validateToken, generateToken };
})();

window.CSRF = CSRF;
