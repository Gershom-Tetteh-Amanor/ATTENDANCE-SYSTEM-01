/* password-validator.js — Real-time password strength validation for all user types */
'use strict';

const PASSWORD_VALIDATOR = (() => {
  
  // Check password requirements
  function checkPasswordStrength(password) {
    const requirements = {
      length: password.length >= 8,
      upper: /[A-Z]/.test(password),
      lower: /[a-z]/.test(password),
      number: /[0-9]/.test(password),
      special: /[!@#$%^&*(),.?":{}|<>]/.test(password)
    };
    
    const passedCount = Object.values(requirements).filter(Boolean).length;
    let strength = 'weak';
    let strengthColor = 'var(--danger)';
    let strengthText = 'Weak';
    
    if (passedCount === 5) {
      strength = 'strong';
      strengthColor = 'var(--teal)';
      strengthText = 'Strong';
    } else if (passedCount >= 3) {
      strength = 'medium';
      strengthColor = 'var(--amber)';
      strengthText = 'Medium';
    }
    
    return { requirements, strength, strengthColor, strengthText, passedCount };
  }
  
  // Update UI for password requirements
  function updateRequirementsUI(requirements, prefix = '') {
    const lengthEl = document.getElementById(`${prefix}req-length`);
    const upperEl = document.getElementById(`${prefix}req-upper`);
    const lowerEl = document.getElementById(`${prefix}req-lower`);
    const numberEl = document.getElementById(`${prefix}req-number`);
    const specialEl = document.getElementById(`${prefix}req-special`);
    
    if (lengthEl) {
      lengthEl.innerHTML = requirements.length 
        ? '<i class="fas fa-check-circle" style="color: var(--teal); margin-right: 8px;"></i> At least 8 characters'
        : '<i class="fas fa-circle" style="font-size: 8px; margin-right: 8px;"></i> At least 8 characters';
      lengthEl.style.color = requirements.length ? 'var(--teal)' : 'var(--text3)';
    }
    
    if (upperEl) {
      upperEl.innerHTML = requirements.upper
        ? '<i class="fas fa-check-circle" style="color: var(--teal); margin-right: 8px;"></i> At least one uppercase letter (A-Z)'
        : '<i class="fas fa-circle" style="font-size: 8px; margin-right: 8px;"></i> At least one uppercase letter (A-Z)';
      upperEl.style.color = requirements.upper ? 'var(--teal)' : 'var(--text3)';
    }
    
    if (lowerEl) {
      lowerEl.innerHTML = requirements.lower
        ? '<i class="fas fa-check-circle" style="color: var(--teal); margin-right: 8px;"></i> At least one lowercase letter (a-z)'
        : '<i class="fas fa-circle" style="font-size: 8px; margin-right: 8px;"></i> At least one lowercase letter (a-z)';
      lowerEl.style.color = requirements.lower ? 'var(--teal)' : 'var(--text3)';
    }
    
    if (numberEl) {
      numberEl.innerHTML = requirements.number
        ? '<i class="fas fa-check-circle" style="color: var(--teal); margin-right: 8px;"></i> At least one number (0-9)'
        : '<i class="fas fa-circle" style="font-size: 8px; margin-right: 8px;"></i> At least one number (0-9)';
      numberEl.style.color = requirements.number ? 'var(--teal)' : 'var(--text3)';
    }
    
    if (specialEl) {
      specialEl.innerHTML = requirements.special
        ? '<i class="fas fa-check-circle" style="color: var(--teal); margin-right: 8px;"></i> At least one special character (!@#$%^&*)'
        : '<i class="fas fa-circle" style="font-size: 8px; margin-right: 8px;"></i> At least one special character (!@#$%^&*)';
      specialEl.style.color = requirements.special ? 'var(--teal)' : 'var(--text3)';
    }
  }
  
  // Update password strength indicator
  function updateStrengthUI(strength, strengthColor, strengthText, prefix = '') {
    const strengthEl = document.getElementById(`${prefix}password-strength`);
    if (strengthEl) {
      strengthEl.innerHTML = `
        <div style="display: flex; align-items: center; gap: 10px; margin-top: 5px;">
          <div style="flex: 1; height: 4px; background: var(--surface2); border-radius: 4px; overflow: hidden;">
            <div style="width: ${strength === 'strong' ? '100%' : (strength === 'medium' ? '60%' : '30%')}; height: 100%; background: ${strengthColor}; border-radius: 4px;"></div>
          </div>
          <span style="font-size: 11px; color: ${strengthColor};">Password Strength: ${strengthText}</span>
        </div>
      `;
    }
  }
  
  // Update password match status
  function updateMatchStatus(password, confirmPassword, prefix = '') {
    const matchEl = document.getElementById(`${prefix}password-match-status`);
    if (!matchEl) return;
    
    if (!confirmPassword) {
      matchEl.innerHTML = '';
      return;
    }
    
    if (password === confirmPassword) {
      matchEl.innerHTML = '<i class="fas fa-check-circle" style="color: var(--teal);"></i> <span style="color: var(--teal);">Passwords match</span>';
    } else {
      matchEl.innerHTML = '<i class="fas fa-times-circle" style="color: var(--danger);"></i> <span style="color: var(--danger);">Passwords do not match</span>';
    }
  }
  
  // Validate all requirements (returns true if valid)
  function isPasswordValid(password) {
    const { requirements } = checkPasswordStrength(password);
    return requirements.length && requirements.upper && requirements.lower && requirements.number;
  }
  
  function isStrongPasswordValid(password) {
    const { requirements } = checkPasswordStrength(password);
    return requirements.length && requirements.upper && requirements.lower && requirements.number && requirements.special;
  }
  
  return {
    checkPasswordStrength,
    updateRequirementsUI,
    updateStrengthUI,
    updateMatchStatus,
    isPasswordValid,
    isStrongPasswordValid
  };
})();

// Password validation UI handlers for all user types
const PASSWORD_UI = (() => {
  
  // ==================== STUDENT VALIDATION ====================
  
  function validateStudentPassword() {
    const password = document.getElementById('ss-pass')?.value || '';
    const result = PASSWORD_VALIDATOR.checkPasswordStrength(password);
    PASSWORD_VALIDATOR.updateRequirementsUI(result.requirements, '');
    PASSWORD_VALIDATOR.updateStrengthUI(result.strength, result.strengthColor, result.strengthText, '');
    
    const confirmPassword = document.getElementById('ss-pass2')?.value || '';
    if (confirmPassword) {
      validateStudentPasswordMatch();
    }
    
    // Update confirm password field styling if it has value
    const confirmField = document.getElementById('ss-pass2');
    if (confirmField && confirmPassword) {
      if (password === confirmPassword && PASSWORD_VALIDATOR.isPasswordValid(password)) {
        confirmField.style.borderColor = 'var(--teal)';
      } else {
        confirmField.style.borderColor = 'var(--danger)';
      }
    }
    
    // Update password field styling
    const passField = document.getElementById('ss-pass');
    if (passField) {
      if (password.length === 0) {
        passField.style.borderColor = '';
      } else if (PASSWORD_VALIDATOR.isPasswordValid(password)) {
        passField.style.borderColor = 'var(--teal)';
      } else {
        passField.style.borderColor = 'var(--danger)';
      }
    }
    
    return PASSWORD_VALIDATOR.isPasswordValid(password);
  }
  
  function validateStudentPasswordMatch() {
    const password = document.getElementById('ss-pass')?.value || '';
    const confirmPassword = document.getElementById('ss-pass2')?.value || '';
    PASSWORD_VALIDATOR.updateMatchStatus(password, confirmPassword, '');
    
    const confirmField = document.getElementById('ss-pass2');
    if (confirmField) {
      if (confirmPassword && password === confirmPassword) {
        confirmField.style.borderColor = 'var(--teal)';
      } else if (confirmPassword) {
        confirmField.style.borderColor = 'var(--danger)';
      } else {
        confirmField.style.borderColor = '';
      }
    }
  }
  
  // ==================== LECTURER VALIDATION ====================
  
  function validateLecturerPassword() {
    const password = document.getElementById('ls-pass')?.value || '';
    const result = PASSWORD_VALIDATOR.checkPasswordStrength(password);
    PASSWORD_VALIDATOR.updateRequirementsUI(result.requirements, 'ls-');
    PASSWORD_VALIDATOR.updateStrengthUI(result.strength, result.strengthColor, result.strengthText, 'ls-');
    
    const confirmPassword = document.getElementById('ls-pass2')?.value || '';
    if (confirmPassword) {
      validateLecturerPasswordMatch();
    }
    
    const confirmField = document.getElementById('ls-pass2');
    if (confirmField && confirmPassword) {
      if (password === confirmPassword && PASSWORD_VALIDATOR.isPasswordValid(password)) {
        confirmField.style.borderColor = 'var(--teal)';
      } else {
        confirmField.style.borderColor = 'var(--danger)';
      }
    }
    
    const passField = document.getElementById('ls-pass');
    if (passField) {
      if (password.length === 0) {
        passField.style.borderColor = '';
      } else if (PASSWORD_VALIDATOR.isPasswordValid(password)) {
        passField.style.borderColor = 'var(--teal)';
      } else {
        passField.style.borderColor = 'var(--danger)';
      }
    }
    
    return PASSWORD_VALIDATOR.isPasswordValid(password);
  }
  
  function validateLecturerPasswordMatch() {
    const password = document.getElementById('ls-pass')?.value || '';
    const confirmPassword = document.getElementById('ls-pass2')?.value || '';
    PASSWORD_VALIDATOR.updateMatchStatus(password, confirmPassword, 'ls-');
    
    const confirmField = document.getElementById('ls-pass2');
    if (confirmField) {
      if (confirmPassword && password === confirmPassword) {
        confirmField.style.borderColor = 'var(--teal)';
      } else if (confirmPassword) {
        confirmField.style.borderColor = 'var(--danger)';
      } else {
        confirmField.style.borderColor = '';
      }
    }
  }
  
  // ==================== TA VALIDATION (for invite handler) ====================
  
  function validateTAPassword() {
    const password = document.getElementById('new-ts-pass')?.value || '';
    const result = PASSWORD_VALIDATOR.checkPasswordStrength(password);
    PASSWORD_VALIDATOR.updateRequirementsUI(result.requirements, 'ta-');
    PASSWORD_VALIDATOR.updateStrengthUI(result.strength, result.strengthColor, result.strengthText, 'ta-');
    
    const confirmPassword = document.getElementById('new-ts-pass2')?.value || '';
    if (confirmPassword) {
      validateTAPasswordMatch();
    }
    
    const confirmField = document.getElementById('new-ts-pass2');
    if (confirmField && confirmPassword) {
      if (password === confirmPassword && PASSWORD_VALIDATOR.isPasswordValid(password)) {
        confirmField.style.borderColor = 'var(--teal)';
      } else {
        confirmField.style.borderColor = 'var(--danger)';
      }
    }
    
    const passField = document.getElementById('new-ts-pass');
    if (passField) {
      if (password.length === 0) {
        passField.style.borderColor = '';
      } else if (PASSWORD_VALIDATOR.isPasswordValid(password)) {
        passField.style.borderColor = 'var(--teal)';
      } else {
        passField.style.borderColor = 'var(--danger)';
      }
    }
    
    return PASSWORD_VALIDATOR.isPasswordValid(password);
  }
  
  function validateTAPasswordMatch() {
    const password = document.getElementById('new-ts-pass')?.value || '';
    const confirmPassword = document.getElementById('new-ts-pass2')?.value || '';
    PASSWORD_VALIDATOR.updateMatchStatus(password, confirmPassword, 'ta-');
    
    const confirmField = document.getElementById('new-ts-pass2');
    if (confirmField) {
      if (confirmPassword && password === confirmPassword) {
        confirmField.style.borderColor = 'var(--teal)';
      } else if (confirmPassword) {
        confirmField.style.borderColor = 'var(--danger)';
      } else {
        confirmField.style.borderColor = '';
      }
    }
  }
  
  // ==================== TA DIRECT REGISTRATION VALIDATION ====================
  
  function validateTAPasswordDirect() {
    const password = document.getElementById('ta-direct-pass')?.value || '';
    const result = PASSWORD_VALIDATOR.checkPasswordStrength(password);
    PASSWORD_VALIDATOR.updateRequirementsUI(result.requirements, 'ta-direct-');
    PASSWORD_VALIDATOR.updateStrengthUI(result.strength, result.strengthColor, result.strengthText, 'ta-direct-');
    
    const confirmPassword = document.getElementById('ta-direct-pass2')?.value || '';
    if (confirmPassword) {
      validateTAPasswordMatchDirect();
    }
    
    const confirmField = document.getElementById('ta-direct-pass2');
    if (confirmField && confirmPassword) {
      if (password === confirmPassword && PASSWORD_VALIDATOR.isPasswordValid(password)) {
        confirmField.style.borderColor = 'var(--teal)';
      } else {
        confirmField.style.borderColor = 'var(--danger)';
      }
    }
    
    const passField = document.getElementById('ta-direct-pass');
    if (passField) {
      if (password.length === 0) {
        passField.style.borderColor = '';
      } else if (PASSWORD_VALIDATOR.isPasswordValid(password)) {
        passField.style.borderColor = 'var(--teal)';
      } else {
        passField.style.borderColor = 'var(--danger)';
      }
    }
    
    return PASSWORD_VALIDATOR.isPasswordValid(password);
  }
  
  function validateTAPasswordMatchDirect() {
    const password = document.getElementById('ta-direct-pass')?.value || '';
    const confirmPassword = document.getElementById('ta-direct-pass2')?.value || '';
    PASSWORD_VALIDATOR.updateMatchStatus(password, confirmPassword, 'ta-direct-');
    
    const confirmField = document.getElementById('ta-direct-pass2');
    if (confirmField) {
      if (confirmPassword && password === confirmPassword) {
        confirmField.style.borderColor = 'var(--teal)';
      } else if (confirmPassword) {
        confirmField.style.borderColor = 'var(--danger)';
      } else {
        confirmField.style.borderColor = '';
      }
    }
  }
  
  // ==================== CO-ADMIN VALIDATION ====================
  
  function validateCoAdminPassword() {
    const password = document.getElementById('ca-pass')?.value || '';
    const result = PASSWORD_VALIDATOR.checkPasswordStrength(password);
    PASSWORD_VALIDATOR.updateRequirementsUI(result.requirements, 'ca-');
    PASSWORD_VALIDATOR.updateStrengthUI(result.strength, result.strengthColor, result.strengthText, 'ca-');
    
    const confirmPassword = document.getElementById('ca-pass2')?.value || '';
    if (confirmPassword) {
      validateCoAdminPasswordMatch();
    }
    
    const confirmField = document.getElementById('ca-pass2');
    if (confirmField && confirmPassword) {
      if (password === confirmPassword && PASSWORD_VALIDATOR.isStrongPasswordValid(password)) {
        confirmField.style.borderColor = 'var(--teal)';
      } else {
        confirmField.style.borderColor = 'var(--danger)';
      }
    }
    
    const passField = document.getElementById('ca-pass');
    if (passField) {
      if (password.length === 0) {
        passField.style.borderColor = '';
      } else if (PASSWORD_VALIDATOR.isStrongPasswordValid(password)) {
        passField.style.borderColor = 'var(--teal)';
      } else {
        passField.style.borderColor = 'var(--danger)';
      }
    }
    
    return PASSWORD_VALIDATOR.isStrongPasswordValid(password);
  }
  
  function validateCoAdminPasswordMatch() {
    const password = document.getElementById('ca-pass')?.value || '';
    const confirmPassword = document.getElementById('ca-pass2')?.value || '';
    PASSWORD_VALIDATOR.updateMatchStatus(password, confirmPassword, 'ca-');
    
    const confirmField = document.getElementById('ca-pass2');
    if (confirmField) {
      if (confirmPassword && password === confirmPassword) {
        confirmField.style.borderColor = 'var(--teal)';
      } else if (confirmPassword) {
        confirmField.style.borderColor = 'var(--danger)';
      } else {
        confirmField.style.borderColor = '';
      }
    }
  }
  
  // ==================== GENERIC PASSWORD CHECK ====================
  
  function checkPasswordStrength(password) {
    return PASSWORD_VALIDATOR.checkPasswordStrength(password);
  }
  
  return {
    // Student
    validateStudentPassword,
    validateStudentPasswordMatch,
    // Lecturer
    validateLecturerPassword,
    validateLecturerPasswordMatch,
    // TA (invite handler)
    validateTAPassword,
    validateTAPasswordMatch,
    // TA Direct Registration
    validateTAPasswordDirect,
    validateTAPasswordMatchDirect,
    // Co-Admin
    validateCoAdminPassword,
    validateCoAdminPasswordMatch,
    // Generic
    checkPasswordStrength
  };
})();

// Make available globally
window.PASSWORD_VALIDATOR = PASSWORD_VALIDATOR;
window.PASSWORD_UI = PASSWORD_UI;

console.log('[PASSWORD_VALIDATOR] Module loaded with support for all user types');
