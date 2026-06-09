/* modal.js — Custom pop-up system with professional error handling */
'use strict';

const MODAL = (() => {
  const $ = id => document.getElementById(id);
  let _esc = null;
  let _previousFocus = null;

  function _show({ icon='', title='', msg='', actions=[], inp=false, placeholder='', defVal='', inpType='text', width='420px' }) {
    _previousFocus = document.activeElement;
    
    $('modal-icon').innerHTML = icon;
    $('modal-title').textContent = title;
    $('modal-msg').innerHTML = msg;
    $('modal-actions').innerHTML = '';
    
    const modalBox = document.querySelector('.modal-box');
    if (modalBox) modalBox.style.maxWidth = width;
    
    const el = $('modal-input');
    if (inp) { 
      el.type = inpType; 
      el.placeholder = placeholder; 
      el.value = defVal; 
      el.style.display = 'block'; 
      setTimeout(() => {
        el.focus();
        el.select();
      }, 80);
    } else { 
      el.style.display = 'none'; 
    }
    
    actions.forEach(({ label, cls, cb }) => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (cls || 'btn-secondary');
      btn.textContent = label;
      btn.onclick = () => {
        cb();
        close();
      };
      $('modal-actions').appendChild(btn);
    });
    
    const overlay = $('modal-overlay');
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
    
    overlay.onclick = e => { 
      if (e.target === overlay) close(); 
    };
    
    if (_esc) document.removeEventListener('keydown', _esc);
    _esc = e => { 
      if (e.key === 'Escape') close(); 
    };
    document.addEventListener('keydown', _esc);
    
    const firstFocusable = inp ? el : $('modal-actions').querySelector('button');
    if (firstFocusable) {
      setTimeout(() => firstFocusable.focus(), 100);
    }
  }

  function close() {
    const overlay = $('modal-overlay');
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
    
    if (_esc) { 
      document.removeEventListener('keydown', _esc); 
      _esc = null; 
    }
    
    if (_previousFocus && _previousFocus.focus) {
      setTimeout(() => {
        _previousFocus.focus();
        _previousFocus = null;
      }, 50);
    }
  }

  // Professional alert with Font Awesome icons - NO EMOJIS
  const alert = (title, msg='', { icon='<i class="fas fa-info-circle"></i>', btnLabel='OK', btnCls='btn-ug', width='420px' }={}) =>
    new Promise(res => _show({ icon, title, msg, width, actions:[{ label:btnLabel, cls:btnCls, cb:()=>{ res(); } }] }));

  // Success notification - professional checkmark icon
  const success = (title, msg='') => alert(title, msg, { icon:'<i class="fas fa-check-circle" style="color: var(--teal); font-size: 28px;"></i>', btnLabel:'Got it', btnCls:'btn-ug', width:'400px' });
  
  // Error notification - professional exclamation triangle
  const error = (title, msg='') => alert(title, msg, { icon:'<i class="fas fa-exclamation-triangle" style="color: var(--danger); font-size: 28px;"></i>', btnLabel:'OK', btnCls:'btn-danger', width:'400px' });
  
  // Warning notification
  const warning = (title, msg='') => alert(title, msg, { icon:'<i class="fas fa-exclamation-circle" style="color: var(--amber); font-size: 28px;"></i>', btnLabel:'OK', btnCls:'btn-warning', width:'400px' });

  const confirm = (title, msg='', { icon='<i class="fas fa-question-circle" style="color: var(--amber); font-size: 28px;"></i>', confirmLabel='Confirm', cancelLabel='Cancel', confirmCls='btn-danger', width='450px' }={}) =>
    new Promise(res => _show({ icon, title, msg, width, actions:[
      { label:cancelLabel,  cls:'btn-secondary', cb:()=>{ res(false); } },
      { label:confirmLabel, cls:confirmCls,       cb:()=>{ res(true);  } },
    ]}));

  const prompt = (title, msg='', { icon='<i class="fas fa-edit"></i>', placeholder='', defVal='', confirmLabel='Submit', cancelLabel='Cancel', inpType='text', width='450px' }={}) =>
    new Promise(res => {
      _show({ icon, title, msg, inp:true, placeholder, defVal, inpType, width, actions:[
        { label:cancelLabel,  cls:'btn-secondary', cb:()=>{ res(null); } },
        { label:confirmLabel, cls:'btn-ug',         cb:()=>{ const v=$('modal-input')?.value?.trim()||''; res(v); } },
      ]});
      const input = $('modal-input');
      if (input) {
        input.onkeydown = e => { 
          if (e.key === 'Enter') { 
            const v = e.target.value.trim(); 
            close(); 
            res(v); 
          } 
        };
      }
    });

  // Loading indicator - spinner icon
  function loading(msg='Please wait', width='350px') {
    _show({ 
      icon:'<div class="loading-spinner-inline" style="width:40px;height:40px;border:3px solid var(--border2);border-top-color:var(--ug);border-radius:50%;animation:spin 0.8s linear infinite;margin:0 auto"></div>', 
      title:msg, 
      msg:'', 
      width,
      actions:[] 
    });
  }

  // User-friendly error message formatter - NO CODE EXPOSURE
  function formatErrorMessage(error, context = '') {
    const errorMap = {
      // Firebase Auth errors
      'auth/user-not-found': 'No account found with this email address. Please check and try again, or create a new account.',
      'auth/wrong-password': 'Incorrect password. Please try again or use the "Forgot Password" option.',
      'auth/email-already-in-use': 'This email address is already registered. Please sign in instead.',
      'auth/weak-password': 'The password is too weak. Please use at least 8 characters with uppercase, lowercase, and numbers.',
      'auth/invalid-email': 'Please enter a valid email address.',
      'auth/user-disabled': 'This account has been disabled. Please contact support for assistance.',
      'auth/too-many-requests': 'Too many unsuccessful attempts. Please wait a few minutes before trying again.',
      'auth/network-request-failed': 'Network connection issue. Please check your internet connection and try again.',
      'auth/internal-error': 'An internal error occurred. Please try again later.',
      'auth/invalid-credential': 'Invalid login credentials. Please check your email and password.',
      'auth/operation-not-allowed': 'This sign-in method is not enabled. Please contact support.',
      'auth/requires-recent-login': 'Please log in again to complete this action for security reasons.',
      'auth/provider-already-linked': 'This account is already linked to another provider.',
      'auth/invalid-verification-code': 'Invalid verification code. Please request a new one.',
      'auth/invalid-verification-id': 'Verification failed. Please try again.',
      'auth/quota-exceeded': 'Service quota exceeded. Please try again later.',
      
      // Network errors
      'NETWORK_ERROR': 'Unable to connect to the server. Please check your internet connection.',
      'TIMEOUT_ERROR': 'The request timed out. Please check your connection and try again.',
      'CONNECTION_REFUSED': 'Cannot reach the server. Please check your internet connection.',
      
      // Database errors
      'permission-denied': 'You do not have permission to perform this action. Please contact an administrator.',
      'not-found': 'The requested information could not be found. It may have been deleted.',
      'already-exists': 'This record already exists in the system.',
      'failed-precondition': 'Operation cannot be performed at this time. Please try again later.',
      'out-of-range': 'The requested operation is outside the valid range.',
      'unauthenticated': 'Please log in to continue.',
      'resource-exhausted': 'Resource limit reached. Please try again later.',
      'aborted': 'The operation was aborted. Please try again.',
      
      // File upload errors
      'FILE_TOO_LARGE': 'The selected file is too large. Maximum size is 5MB.',
      'INVALID_FILE_TYPE': 'Invalid file type. Please upload a valid file (PDF, JPG, or PNG).',
      'FILE_UPLOAD_FAILED': 'File upload failed. Please try again.',
      
      // GPS/Location errors
      'GEOLOCATION_NOT_SUPPORTED': 'Your browser does not support location services. Please update your browser or use a different device.',
      'PERMISSION_DENIED': 'Location access was denied. Please enable location services in your browser settings to use this feature.',
      'POSITION_UNAVAILABLE': 'Unable to determine your location. Please ensure GPS is enabled and you are in an area with good signal.',
      'TIMEOUT': 'Location request timed out. Please try again in an area with better GPS signal.',
      
      // QR Code errors
      'INVALID_QR_CODE': 'This QR code is invalid or has been tampered with. Please scan a valid attendance QR code.',
      'EXPIRED_SESSION': 'This attendance session has expired. Please ask your lecturer to generate a new QR code.',
      
      // Biometric errors
      'WEBAUTHN_NOT_SUPPORTED': 'Your device does not support biometric authentication. Please use a device with fingerprint or face recognition.',
      'WEBAUTHN_FAILED': 'Biometric verification failed. Please try again or use alternative verification method.',
      'BIOMETRIC_NOT_REGISTERED': 'You have not registered a biometric for your account. Please contact your lecturer to set up biometric verification.',
      
      // General errors
      'RATE_LIMIT_EXCEEDED': 'Too many attempts. Please wait a moment before trying again.',
      'SESSION_EXPIRED': 'Your session has expired. Please log in again to continue.',
      'INVALID_INPUT': 'Please check the information you entered and try again.',
    };
    
    // Extract error code from various error object structures
    let errorCode = null;
    let errorMessage = null;
    
    if (typeof error === 'string') {
      errorMessage = error;
    } else if (error && error.code) {
      errorCode = error.code;
      errorMessage = error.message;
    } else if (error && error.name) {
      errorCode = error.name;
      errorMessage = error.message;
    } else if (error && error.message) {
      errorMessage = error.message;
    }
    
    // Try to map error code to user-friendly message
    if (errorCode && errorMap[errorCode]) {
      return errorMap[errorCode];
    }
    
    // Check for common error patterns
    if (errorMessage) {
      if (errorMessage.includes('network') || errorMessage.includes('fetch')) {
        return errorMap.NETWORK_ERROR;
      }
      if (errorMessage.includes('timeout')) {
        return errorMap.TIMEOUT_ERROR;
      }
      if (errorMessage.includes('permission')) {
        return errorMap['permission-denied'];
      }
      if (errorMessage.includes('quota')) {
        return errorMap['quota-exceeded'];
      }
    }
    
    // Generic fallback - NO CODE, just helpful text
    return context 
      ? `Unable to ${context}. Please try again later or contact support if the issue persists.`
      : 'An unexpected error occurred. Please try again later. If the problem continues, please contact support.';
  }

  // Safe error handler that never exposes code to users
  function handleError(error, context = '', fallbackMessage = null) {
    console.error(`[ERROR] ${context}:`, error);
    
    const userMessage = fallbackMessage || formatErrorMessage(error, context);
    
    // Don't show error modal for certain cancellations
    if (error && (error.name === 'AbortError' || error.code === 'auth/popup-closed-by-user')) {
      return;
    }
    
    return error(userMessage, '');
  }
  
  return { 
    alert, 
    success, 
    error, 
    warning,
    confirm, 
    prompt, 
    loading, 
    close,
    formatErrorMessage,
    handleError
  };
})();

window.MODAL = MODAL;
console.log('[MODAL] Module loaded with professional error handling (no emojis)');
