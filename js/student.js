/* student.js — Secure Student Check-in with Biometric Registration and Device Bonding */
'use strict';

const STU = (() => {
  const S = { 
    session: null, 
    cdTimer: null, 
    stuLat: null, 
    stuLng: null, 
    registeredStudent: null, 
    locationAccuracy: null,
    locationTimestamp: null,
    locationSource: null,
    biometricVerified: false,
    biometricVerifiedAt: null,
    isNewRegistration: false,
    deviceFingerprint: null,
    shouldRegisterDevice: false,
    checkInAttempts: 0,
    lastAttemptTime: null,
    webAuthnSupported: false,
    webAuthnCredentialId: null,
    webAuthnData: null,
    isResettingBiometric: false,
    resetRequestToken: null,
    currentNonce: null
  };

  const MAX_CHECKIN_ATTEMPTS = 3;
  const ATTEMPT_WINDOW_MS = 60000;
  const GPS_TIMEOUT_MS = 20000;
  const GPS_READINGS_TO_AVERAGE = 5;
  const GPS_REQUIRED_ACCURACY = 100;
  const GPS_MAX_ATTEMPTS = 5;
  
  let studentLookupCache = new Map();
  const LOOKUP_CACHE_TTL = 30000;
  
  // ==================== AUDIT LOGGING HELPER ====================
  
  async function logActivity(action, details, severity = 'info') {
    if (typeof AUDIT_LOGGER !== 'undefined' && AUDIT_LOGGER.log) {
      await AUDIT_LOGGER.log(action, details, severity);
    }
  }
  
  // Dynamic buffer based on GPS accuracy only (no hall selection)
  const ACCURACY_LEVELS = {
    EXCELLENT: { maxAccuracy: 15, multiplier: 0.8, confidence: 'high' },
    GOOD:      { maxAccuracy: 30, multiplier: 1.0, confidence: 'good' },
    FAIR:      { maxAccuracy: 60, multiplier: 1.5, confidence: 'moderate' },
    POOR:      { maxAccuracy: 100, multiplier: 2.0, confidence: 'low' },
    VERY_POOR: { maxAccuracy: 200, multiplier: 3.0, confidence: 'very_low' }
  };
  
  // ==================== HELPER FUNCTIONS ====================
  
  function sanitizeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function sanitizeFirebaseKey(key) {
    if (!key) return 'unknown_device';
    let sanitized = String(key);
    sanitized = sanitized.replace(/[~*\/[\]']/g, '_');
    sanitized = sanitized.replace(/\./g, '_');
    if (sanitized.length > 0 && /^[0-9]/.test(sanitized[0])) {
      sanitized = 'd_' + sanitized;
    }
    if (sanitized.length === 0) {
      sanitized = 'device_' + Date.now();
    }
    if (sanitized.length > 100) {
      sanitized = sanitized.substring(0, 100);
    }
    return sanitized;
  }

  async function generateDeviceFingerprint() {
    console.log('[STU] Generating device fingerprint');
    const components = [
      navigator.userAgent,
      navigator.language,
      screen.width + 'x' + screen.height + 'x' + screen.colorDepth,
      new Date().getTimezoneOffset(),
      navigator.hardwareConcurrency || 0,
      navigator.deviceMemory || 0,
      navigator.platform || ''
    ];
    const str = components.join('|||');
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    let fingerprint = Math.abs(hash).toString(16);
    fingerprint = fingerprint.replace(/[^a-f0-9]/g, '');
    fingerprint = 'fp_' + fingerprint;
    if (fingerprint.length > 50) {
      fingerprint = fingerprint.substring(0, 50);
    }
    console.log('[STU] Device fingerprint generated');
    return fingerprint;
  }
  
  function getBufferMultiplier(accuracy) {
    for (const [level, config] of Object.entries(ACCURACY_LEVELS)) {
      if (accuracy <= config.maxAccuracy) {
        return config.multiplier;
      }
    }
    return ACCURACY_LEVELS.VERY_POOR.multiplier;
  }
  
  function getConfidenceLevel(accuracy) {
    for (const [level, config] of Object.entries(ACCURACY_LEVELS)) {
      if (accuracy <= config.maxAccuracy) {
        return { level: level, confidence: config.confidence };
      }
    }
    return { level: 'VERY_POOR', confidence: 'very_low' };
  }
  
  function calculateDynamicBuffer(gpsAccuracy, baseRadius) {
    let multiplier = getBufferMultiplier(gpsAccuracy);
    let buffer = gpsAccuracy * multiplier;
    const effectiveRadius = baseRadius + buffer;
    const confidence = getConfidenceLevel(gpsAccuracy);
    
    return {
      gpsAccuracy: gpsAccuracy,
      baseRadius: baseRadius,
      multiplier: multiplier,
      buffer: Math.round(buffer),
      effectiveRadius: Math.round(effectiveRadius),
      confidence: confidence.confidence,
      confidenceLevel: confidence.level
    };
  }
  
  function getGPSQualityHTML(accuracy, confidence) {
    const qualityMap = {
      'high': { icon: '<i class="fas fa-signal"></i>', text: 'Excellent', color: 'var(--teal)' },
      'good': { icon: '<i class="fas fa-signal"></i>', text: 'Good', color: 'var(--teal)' },
      'moderate': { icon: '<i class="fas fa-signal"></i>', text: 'Fair', color: 'var(--amber)' },
      'low': { icon: '<i class="fas fa-signal"></i>', text: 'Poor', color: 'var(--danger)' },
      'very_low': { icon: '<i class="fas fa-signal"></i>', text: 'Very Poor', color: 'var(--danger)' }
    };
    
    const quality = qualityMap[confidence] || qualityMap.moderate;
    return '<span style="color: ' + quality.color + ';">' + quality.icon + ' GPS Signal: ' + quality.text + ' (+/-' + Math.round(accuracy) + 'm)</span>';
  }

  function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  }
  
  async function getAverageGPSPosition() {
    const positions = [];
    const startTime = Date.now();
    let bestAccuracy = Infinity;
    let bestPosition = null;
    let goodReadings = 0;
    
    console.log('[GPS] Starting enhanced GPS acquisition...');
    _setLoc('busy', 'Acquiring GPS signal (0/' + GPS_READINGS_TO_AVERAGE + ')...');
    
    for (let i = 0; i < GPS_READINGS_TO_AVERAGE && (Date.now() - startTime) < 15000; i++) {
      try {
        const position = await getSingleGPSPosition();
        const accuracy = position.coords.accuracy;
        
        positions.push(position);
        
        if (accuracy < bestAccuracy) {
          bestAccuracy = accuracy;
          bestPosition = position;
        }
        
        if (accuracy <= 30) {
          goodReadings++;
        }
        
        console.log('[GPS] Reading', i + 1 + '/' + GPS_READINGS_TO_AVERAGE + ':', 'accuracy', accuracy.toFixed(1) + 'm');
        _setLoc('busy', 'Acquiring GPS signal (' + (i + 1) + '/' + GPS_READINGS_TO_AVERAGE + ', best: ' + bestAccuracy.toFixed(0) + 'm)...');
        
        if (goodReadings >= 2 && positions.length >= 3) {
          console.log('[GPS] Stopping early - have 2 good readings');
          break;
        }
        
        if (i < GPS_READINGS_TO_AVERAGE - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        
      } catch(e) {
        console.warn('[GPS] Reading failed:', e.message);
      }
    }
    
    if (positions.length === 0 && bestPosition) {
      console.log('[GPS] Using best single reading (no average available)');
      return {
        latitude: bestPosition.coords.latitude,
        longitude: bestPosition.coords.longitude,
        accuracy: bestPosition.coords.accuracy,
        readings: 1
      };
    }
    
    if (positions.length === 0) {
      throw new Error('Could not get GPS position after multiple attempts');
    }
    
    let totalWeight = 0;
    let weightedLat = 0;
    let weightedLng = 0;
    let weightedAccuracy = 0;
    
    for (const pos of positions) {
      const weight = 100 / (pos.coords.accuracy + 1);
      weightedLat += pos.coords.latitude * weight;
      weightedLng += pos.coords.longitude * weight;
      weightedAccuracy += pos.coords.accuracy * weight;
      totalWeight += weight;
    }
    
    const avgLat = weightedLat / totalWeight;
    const avgLng = weightedLng / totalWeight;
    const avgAccuracy = weightedAccuracy / totalWeight;
    
    console.log('[GPS] Final: accuracy', avgAccuracy.toFixed(1), 'm');
    
    return {
      latitude: avgLat,
      longitude: avgLng,
      accuracy: avgAccuracy,
      readings: positions.length
    };
  }

  function getSingleGPSPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation not supported'));
        return;
      }
      
      navigator.geolocation.getCurrentPosition(
        resolve,
        reject,
        {
          enableHighAccuracy: true,
          timeout: GPS_TIMEOUT_MS,
          maximumAge: 0
        }
      );
    });
  }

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

  async function generateNonce() {
    const nonce = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...nonce));
  }

  // ==================== GPS QUALITY DISPLAY ====================
  
  function createGPSQualityElement() {
    let qualityEl = document.getElementById('gps-quality-indicator');
    if (qualityEl) return qualityEl;
    
    qualityEl = document.createElement('div');
    qualityEl.id = 'gps-quality-indicator';
    qualityEl.style.cssText = 'font-size: 12px; margin-top: 8px; padding: 6px 10px; background: var(--surface2); border-radius: 6px;';
    
    const locBox = document.getElementById('ls-box');
    if (locBox && locBox.parentNode) {
      locBox.parentNode.insertBefore(qualityEl, locBox.nextSibling);
    }
    
    return qualityEl;
  }

  // ==================== INITIALIZATION ====================
  
  async function init(ciParam) {
    console.log('[STU] INIT STARTED');
    
    _resetState();
    _hideAll();
    
    const loadingDiv = document.getElementById('stu-loading');
    if (loadingDiv) loadingDiv.classList.add('show');
    
    const urlParams = new URLSearchParams(window.location.search);
    const resetParam = urlParams.get('reset');
    
    if (resetParam) {
      console.log('[STU] Reset parameter detected');
      await handleBiometricReset(resetParam);
      return;
    }
    
    if (!ciParam) {
      console.log('[STU] No QR parameter found');
      _invalid('No Session', 'Please scan a valid QR code to check in.');
      return;
    }
    
    try {
      const decodedData = UI.b64d(decodeURIComponent(ciParam));
      console.log('[STU] Decoded data:', decodedData);
      
      const data = JSON.parse(decodedData);
      console.log('[STU] Parsed session data:', data);
      
      if (!data || !data.id || !data.token) {
        _invalid('Invalid QR Code', 'The QR code is malformed. Please ask your lecturer for a new one.');
        return;
      }
      
      if (Date.now() > data.expiresAt) {
        _invalid('Session Expired', 'The sign-in window has closed.');
        return;
      }
      
      S.session = data;
      
      const codeEl = document.getElementById('s-code');
      const courseEl = document.getElementById('s-course');
      const dateEl = document.getElementById('s-date');
      
      if (codeEl) codeEl.textContent = data.code || 'N/A';
      if (courseEl) courseEl.textContent = data.course || 'N/A';
      if (dateEl) dateEl.textContent = data.date || new Date().toLocaleDateString();
      
      const bioAvailable = await checkBiometricAvailability();
      S.webAuthnSupported = bioAvailable.available;
      
      S.deviceFingerprint = await generateDeviceFingerprint();
      
      if (loadingDiv) loadingDiv.classList.remove('show');
      
      const form = document.getElementById('stu-form');
      if (form) form.style.display = 'block';
      
      _showStep('step-identity');
      
      _cdTick();
      if (S.cdTimer) clearInterval(S.cdTimer);
      S.cdTimer = setInterval(_cdTick, 1000);
      
      S.checkInAttempts = 0;
      S.lastAttemptTime = null;
      
      console.log('[STU] INIT COMPLETE');
      
    } catch(e) {
      console.error('[STU] Init error:', e);
      const loadingDiv = document.getElementById('stu-loading');
      if (loadingDiv) loadingDiv.classList.remove('show');
      _invalid('Error', 'Something went wrong. Please try again.');
    }
  }

  async function handleBiometricReset(token) {
    console.log('[STU] handleBiometricReset called with token:', token);
    _hideAll();
    
    const loadingDiv = document.getElementById('stu-loading');
    if (loadingDiv) loadingDiv.classList.remove('show');
    
    const form = document.getElementById('stu-form');
    if (form) form.style.display = 'block';
    
    try {
      const resetDoc = await firebase.firestore().collection('biometricResets').doc(token).get();
      const resetRequest = resetDoc.data();
      
      if (!resetRequest) {
        _invalid('Invalid Reset Link', 'This passkey reset link is invalid or has expired.');
        return;
      }
      
      if (resetRequest.expiresAt < Date.now()) {
        _invalid('Reset Link Expired', 'This reset link has expired.');
        return;
      }
      
      if (resetRequest.used) {
        _invalid('Reset Link Already Used', 'This reset link has already been used.');
        return;
      }
      
      S.resetRequestToken = token;
      S.registeredStudent = resetRequest;
      S.isResettingBiometric = true;
      
      S.deviceFingerprint = await generateDeviceFingerprint();
      
      const stepBiometric = document.getElementById('step-biometric');
      if (stepBiometric) {
        stepBiometric.style.display = 'block';
        const nameEl = document.getElementById('s-reg-name');
        const sidEl = document.getElementById('s-reg-sid');
        const emailEl = document.getElementById('s-reg-email');
        
        if (nameEl) nameEl.textContent = resetRequest.studentName || 'Student';
        if (sidEl) sidEl.textContent = resetRequest.studentId || '—';
        if (emailEl) emailEl.textContent = resetRequest.studentEmail || '—';
      }
      
      const stepIdentity = document.getElementById('step-identity');
      const stepCheckin = document.getElementById('step-checkin');
      if (stepIdentity) stepIdentity.style.display = 'none';
      if (stepCheckin) stepCheckin.style.display = 'none';
      
    } catch(err) {
      console.error('[STU] Reset error:', err);
      _invalid('Error', 'Something went wrong.');
    }
  }

  async function registerResetBiometric() {
    const bioAvailable = await checkBiometricAvailability();
    if (!bioAvailable.available) {
      await MODAL.error('Biometric Not Available', 'Please use a device with biometric capabilities.');
      return;
    }
    
    const status = document.getElementById('webauthn-reset-status');
    if(status) status.textContent = 'Please scan your fingerprint or face when prompted...';
    
    try {
      const nonce = await generateNonce();
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const student = S.registeredStudent;
      
      if (!student || !student.studentId) {
        throw new Error('Student information not found.');
      }
      
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge: challenge,
          rp: { name: "UG QR Attendance System", id: window.location.hostname },
          user: {
            id: new TextEncoder().encode(student.studentEmail || student.studentId),
            name: student.studentEmail || student.studentId,
            displayName: student.studentName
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
      const sanitizedFingerprint = sanitizeFirebaseKey(S.deviceFingerprint);
      
      const devices = {};
      devices[sanitizedFingerprint] = {
        registeredAt: Date.now(),
        lastUsed: Date.now(),
        userAgent: navigator.userAgent,
        deviceName: navigator.platform || 'Unknown',
        isPrimary: true,
        originalFingerprint: S.deviceFingerprint
      };
      
      const updateData = {
        webAuthnCredentialId: credentialId,
        webAuthnData: { credentialId, clientDataJSON, attestationObject: attestationObjectB64 },
        lastBiometricReset: Date.now(),
        biometricResetReason: 'device_change',
        primaryDeviceFingerprint: sanitizedFingerprint,
        lastDeviceCheck: Date.now(),
        biometricRegistered: true,
        devices: devices,
        lastNonce: nonce,
        nonceExpiresAt: Date.now() + 120000
      };
      
      await firebase.firestore().collection('students').doc(student.studentId).update(updateData);
      
      if (S.resetRequestToken) {
        await firebase.firestore().collection('biometricResets').doc(S.resetRequestToken).update({ 
          used: true, 
          usedAt: Date.now(),
          newCredentialId: credentialId
        });
      }
      
      if(status) status.textContent = 'Biometric registered successfully!';
      await MODAL.success('Biometric Registered!', 'Your biometric has been registered successfully!');
      setTimeout(() => APP.goTo('student-login'), 2000);
      
    } catch(err) {
      console.error('[STU] Registration error:', err);
      if(status) status.textContent = 'Registration failed. Please try again.';
      await MODAL.error('Registration Failed', err.message || 'Could not register biometric.');
    }
  }

  function _resetState() {
    const idLookup = document.getElementById('s-id-lookup');
    if(idLookup) idLookup.value = '';
    const regBlock = document.getElementById('stu-reg-block');
    if(regBlock) regBlock.style.display = 'none';
    const hintBlock = document.getElementById('stu-new-hint');
    if(hintBlock) hintBlock.style.display = 'none';
    S.webAuthnCredentialId = null;
    S.webAuthnData = null;
    S.biometricVerified = false;
    S.biometricVerifiedAt = null;
    S.registeredStudent = null;
    S.isNewRegistration = false;
    S.stuLat = null;
    S.stuLng = null;
    S.locationAccuracy = null;
    S.locationTimestamp = null;
    S.locationSource = null;
    S.isResettingBiometric = false;
    S.shouldRegisterDevice = false;
    S.currentNonce = null;
    _setCheckinButtonsEnabled(false);
  }

  function _hideAll() {
    const loading = document.getElementById('stu-loading');
    if(loading) loading.classList.remove('show');
    const invalid = document.getElementById('stu-invalid');
    if(invalid) invalid.classList.remove('show');
    const done = document.getElementById('stu-done');
    if(done) done.classList.remove('show');
    const form = document.getElementById('stu-form');
    if(form) form.style.display = 'none';
    const stepIds = ['step-identity', 'step-biometric', 'step-checkin'];
    stepIds.forEach(id => {
      const el = document.getElementById(id);
      if(el) el.style.display = 'none';
    });
  }
  
  function _invalid(title, msg) {
    if (S.cdTimer) {
      clearInterval(S.cdTimer);
      S.cdTimer = null;
    }
    const form = document.getElementById('stu-form');
    if(form) form.style.display = 'none';
    const loadingDiv = document.getElementById('stu-loading');
    if(loadingDiv) loadingDiv.classList.remove('show');
    const invalidDiv = document.getElementById('stu-invalid');
    if(invalidDiv) invalidDiv.classList.add('show');
    const titleEl = document.getElementById('inv-title');
    if(titleEl) titleEl.textContent = title;
    const msgEl = document.getElementById('inv-msg');
    if(msgEl) msgEl.innerHTML = sanitizeHtml(msg);
  }
  
  function _showStep(stepId) { 
    const form = document.getElementById('stu-form');
    if(form) form.style.display = 'block'; 
    ['step-identity','step-biometric','step-checkin'].forEach(id => { 
      const el = document.getElementById(id); 
      if(el) el.style.display = id === stepId ? 'block' : 'none'; 
    }); 
  }
  
  function _cdTick() { 
    if(!S.session) return;
    const rem = Math.max(0, S.session.expiresAt - Date.now());
    const el = document.getElementById('s-cd');
    if(!el) return; 
    if(rem === 0) {
      el.textContent = 'Session expired';
      el.className = 'countdown exp';
      if (S.cdTimer) clearInterval(S.cdTimer);
      S.cdTimer = null;
      _invalid('Session expired', 'Sign-in window closed.');
      return;
    }
    const m = Math.floor((rem % 3600000) / 60000);
    const s2 = Math.floor((rem % 60000) / 1000);
    el.textContent = m + ':' + UI.pad(s2) + ' left'; 
    el.className = 'countdown ' + (rem < 180000 ? 'warn' : 'ok'); 
  }

  function _isRateLimited() {
    const now = Date.now();
    if (S.lastAttemptTime && (now - S.lastAttemptTime) > ATTEMPT_WINDOW_MS) {
      S.checkInAttempts = 0;
    }
    S.lastAttemptTime = now;
    S.checkInAttempts++;
    return S.checkInAttempts > MAX_CHECKIN_ATTEMPTS;
  }

  // ==================== CHECK GPS DISTANCE WITH DYNAMIC BUFFER ====================
  
  async function checkGPSDistance() {
    const session = S.session;
    const gpsAccuracy = S.locationAccuracy;
    const baseRadius = session.radius || 30;
    
    const distance = calculateDistance(
      S.stuLat, S.stuLng,
      session.lat, session.lng
    );
    
    const dynamicConfig = calculateDynamicBuffer(gpsAccuracy, baseRadius);
    const isWithinRange = distance <= dynamicConfig.effectiveRadius;
    
    const qualityEl = createGPSQualityElement();
    if (qualityEl) {
      qualityEl.innerHTML = getGPSQualityHTML(gpsAccuracy, dynamicConfig.confidence);
    }
    
    console.log('[GPS DISTANCE CHECK]');
    console.log('  Distance to lecturer:', Math.round(distance), 'm');
    console.log('  GPS accuracy:', Math.round(gpsAccuracy), 'm');
    console.log('  Lecturer location:', session.lat, session.lng);
    console.log('  Student location:', S.stuLat, S.stuLng);
    console.log('  Buffer multiplier:', dynamicConfig.multiplier);
    console.log('  Buffer:', dynamicConfig.buffer, 'm');
    console.log('  Effective radius:', dynamicConfig.effectiveRadius, 'm');
    console.log('  Result:', isWithinRange ? 'PASS' : 'FAIL');
    
    if (!isWithinRange) {
      let errorMsg = 'Location check failed.\n\n';
      errorMsg += 'Distance to lecturer: ' + Math.round(distance) + 'm\n';
      errorMsg += 'GPS accuracy: +/- ' + Math.round(gpsAccuracy) + 'm\n';
      errorMsg += 'Effective limit: ' + dynamicConfig.effectiveRadius + 'm\n\n';
      
      if (dynamicConfig.confidence === 'low' || dynamicConfig.confidence === 'very_low') {
        errorMsg += 'Your GPS signal is weak. Please move closer to a window or go outside the building.\n\n';
      }
      
      errorMsg += 'If you are in class, please show your ID to the lecturer for manual check-in.';
      
      _err(errorMsg);
      return false;
    }
    
    _setLoc('ok', '<i class="fas fa-check-circle"></i> Location verified (' + Math.round(distance) + 'm / ' + dynamicConfig.effectiveRadius + 'm limit, GPS: +/- ' + Math.round(gpsAccuracy) + 'm)');
    
    return true;
  }

  // ==================== REGISTER BIOMETRIC FOR EXISTING STUDENT ====================
  
  async function registerBiometricForExisting() {
    console.log('[STU] Registering biometric for existing student');
    
    const bioAvailable = await checkBiometricAvailability();
    if (!bioAvailable.available) {
      await MODAL.error('Biometric Not Available', 
        'Your device does not support fingerprint or face recognition.\n\n' +
        'Please use a device with biometric capabilities, or contact your lecturer.'
      );
      return false;
    }
    
    const status = document.getElementById('webauthn-reg-status');
    if(status) {
      status.style.display = 'block';
      status.textContent = 'Please scan your fingerprint or face...';
    }
    
    try {
      const nonce = await generateNonce();
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const student = S.registeredStudent;
      
      if (!student || !student.studentId) {
        throw new Error('Student information not found.');
      }
      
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
      const sanitizedFingerprint = sanitizeFirebaseKey(S.deviceFingerprint);
      
      const devices = {};
      devices[sanitizedFingerprint] = {
        registeredAt: Date.now(),
        lastUsed: Date.now(),
        userAgent: navigator.userAgent,
        deviceName: navigator.platform || 'Unknown',
        isPrimary: true,
        originalFingerprint: S.deviceFingerprint
      };
      
      const updateData = {
        webAuthnCredentialId: credentialId,
        webAuthnData: { credentialId, clientDataJSON, attestationObject: attestationObjectB64 },
        lastBiometricUse: Date.now(),
        lastVerificationMethod: 'webauthn',
        biometricRegistered: true,
        biometricRegisteredAt: Date.now(),
        primaryDeviceFingerprint: sanitizedFingerprint,
        lastDeviceCheck: Date.now(),
        devices: devices,
        lastNonce: nonce,
        nonceExpiresAt: Date.now() + 120000
      };
      
      await firebase.firestore().collection('students').doc(student.studentId).update(updateData);
      
      S.registeredStudent.webAuthnCredentialId = credentialId;
      S.registeredStudent.biometricRegistered = true;
      S.registeredStudent.primaryDeviceFingerprint = sanitizedFingerprint;
      
      if(status) status.textContent = 'Biometric registered successfully!';
      await MODAL.success('Biometric Registered!', 
        'Your fingerprint or face has been registered successfully!\n\n' +
        'You can now use biometric verification for future check-ins.'
      );
      
      return true;
      
    } catch(err) {
      console.error('[STU] Biometric registration error:', err);
      if(status) status.textContent = 'Registration failed. Please try again.';
      
      if (err.name === 'NotAllowedError') {
        await MODAL.error('Registration Cancelled', 'You cancelled the biometric prompt.');
      } else if (err.name === 'NotSupportedError') {
        await MODAL.error('Not Supported', 'Your device does not support biometric authentication.');
      } else {
        await MODAL.error('Registration Failed', err.message || 'Could not register biometric.');
      }
      return false;
    }
  }

  // ==================== LOOKUP STUDENT ====================
  
  async function lookupStudent() {
    console.log('[STU] lookupStudent called');
    
    if(_isRateLimited()) {
      UI.setAlert('stu-id-alert', 'Too many attempts. Please wait.');
      return;
    }
    
    const sid = document.getElementById('s-id-lookup')?.value.trim().toUpperCase();
    UI.clrAlert('stu-id-alert');
    
    if(!sid) {
      const input = document.getElementById('s-id-lookup');
      if(input) input.classList.add('err');
      UI.setAlert('stu-id-alert', 'Enter your Student ID.');
      return;
    }
    
    if(!/^[0-9]{7,10}$/.test(sid)) {
      UI.setAlert('stu-id-alert', 'Student ID must be 7 to 10 digits (numbers only)');
      return;
    }
    
    const inputEl = document.getElementById('s-id-lookup');
    if(inputEl) inputEl.classList.remove('err');
    UI.btnLoad('btn-lookup', true);
    
    try {
      console.log('[STU] Looking up student ID:', sid);
      
      let existing = studentLookupCache.get(sid);
      if (!existing) {
        const studentDoc = await firebase.firestore().collection('students').doc(sid).get();
        if (studentDoc.exists) {
          existing = { id: studentDoc.id, ...studentDoc.data() };
          studentLookupCache.set(sid, existing);
          setTimeout(() => studentLookupCache.delete(sid), LOOKUP_CACHE_TTL);
        }
      }
      
      UI.btnLoad('btn-lookup', false, 'Continue');
      
      if(existing) {
        console.log('[STU] Existing student found:', existing.studentId);
        S.registeredStudent = existing;
        S.isNewRegistration = false;
        
        const nameEl = document.getElementById('s-reg-name');
        const sidEl = document.getElementById('s-reg-sid');
        const emailEl = document.getElementById('s-reg-email');
        
        if(nameEl) nameEl.textContent = existing.name;
        if(sidEl) sidEl.textContent = existing.studentId;
        if(emailEl) emailEl.textContent = existing.email;
        
        const hasWebAuthn = !!existing.webAuthnCredentialId;
        
        let isRegisteredDevice = false;
        
        if (existing.primaryDeviceFingerprint) {
          const sanitizedCurrent = sanitizeFirebaseKey(S.deviceFingerprint);
          isRegisteredDevice = (existing.primaryDeviceFingerprint === sanitizedCurrent);
          
          if (!isRegisteredDevice && existing.devices) {
            for (const [fp, deviceInfo] of Object.entries(existing.devices)) {
              if (deviceInfo.originalFingerprint === S.deviceFingerprint) {
                isRegisteredDevice = true;
                break;
              }
            }
          }
        }
        
        if (hasWebAuthn && !isRegisteredDevice) {
          console.log('[DEVICE] Unrecognized device detected');
          await MODAL.alert(
            'Device Not Recognized',
            'You have already registered a biometric on another device.\n\n' +
            'For security, only one device can be registered per student account.\n\n' +
            'If you need to change devices, please contact your lecturer to reset your passkey.'
          );
          _setCheckinButtonsEnabled(false);
          return;
        }
        
        if (hasWebAuthn && isRegisteredDevice) {
          S.biometricVerified = false;
          _setCheckinButtonsEnabled(false);
          _showStep('step-biometric');
          return;
        }
        
        if (!hasWebAuthn) {
          console.log('[STU] No biometric registered. Offering registration.');
          
          const shouldRegister = await MODAL.confirm(
            'Biometric Registration Required',
            '<div style="text-align: center;">' +
               '<div style="font-size: 48px; margin-bottom: 10px;"><i class="fas fa-fingerprint"></i></div>' +
               '<p><strong>No Biometric Registered</strong></p>' +
               '<p>Your account does not have a biometric (fingerprint/FaceID) registered.</p>' +
               '<p>You need to register your biometric to check in.</p>' +
               '<p class="note" style="margin-top: 10px;">This uses your device\'s fingerprint sensor or face recognition.</p>' +
             '</div>',
            { confirmLabel: 'Register Now', cancelLabel: 'Cancel', confirmCls: 'btn-ug' }
          );
          
          if (shouldRegister) {
            const success = await registerBiometricForExisting();
            if (success) {
              const updatedDoc = await firebase.firestore().collection('students').doc(sid).get();
              const updated = { id: updatedDoc.id, ...updatedDoc.data() };
              studentLookupCache.set(sid, updated);
              S.registeredStudent = updated;
              S.biometricVerified = false;
              _setCheckinButtonsEnabled(false);
              _showStep('step-biometric');
            } else {
              UI.setAlert('stu-bio-alert', 'Biometric registration failed. Please try again or contact your lecturer.');
              _setCheckinButtonsEnabled(false);
            }
          } else {
            UI.setAlert('stu-bio-alert', 'Biometric registration is required to check in. Please contact your lecturer if you need assistance.');
            _setCheckinButtonsEnabled(false);
          }
          return;
        }
        
      } else {
        console.log('[STU] New student detected. Showing registration form.');
        S.isNewRegistration = true;
        S.biometricVerified = false;
        _setCheckinButtonsEnabled(false);
        _showRegFields(sid);
        
        const regBlock = document.getElementById('stu-reg-block');
        if (regBlock) regBlock.style.display = 'block';
        const hintBlock = document.getElementById('stu-new-hint');
        if (hintBlock) hintBlock.style.display = 'block';
        
        _showStep('step-biometric');
      }
      
    } catch(err) {
      console.error('[STU] Lookup error:', err);
      UI.btnLoad('btn-lookup', false, 'Continue');
      UI.setAlert('stu-id-alert', err.message || 'Error looking up student.');
    }
  }

  function _showRegFields(sid) {
    console.log('[STU] Showing registration fields for student ID:', sid);
    
    const idInput = document.getElementById('s-id-lookup');
    if(idInput) idInput.value = sid;
    
    const nameInput = document.getElementById('s-reg-full-name');
    if(nameInput) nameInput.value = '';
    const emailInput = document.getElementById('s-reg-email-input');
    if(emailInput) emailInput.value = '';
    const passInput = document.getElementById('s-reg-pass');
    if(passInput) passInput.value = '';
    const pass2Input = document.getElementById('s-reg-pass2');
    if(pass2Input) pass2Input.value = '';
    
    const regBlock = document.getElementById('stu-reg-block');
    if (regBlock) {
      regBlock.style.display = 'block';
    }
    
    const hintBlock = document.getElementById('stu-new-hint');
    if (hintBlock) {
      hintBlock.style.display = 'block';
    }
    
    const existingBlock = document.getElementById('stu-existing-block');
    if (existingBlock) {
      existingBlock.style.display = 'none';
    }
  }

  // ==================== REGISTER WEBAUTHN ====================

  async function registerWebAuthnForCheckin() {
    const bioAvailable = await checkBiometricAvailability();
    if (!bioAvailable.available) {
      await MODAL.error('Biometric Not Available', 'Please use a device with biometric capabilities.');
      return false;
    }
    
    const status = document.getElementById('webauthn-reg-status');
    if(status) {
      status.style.display = 'block';
      status.textContent = 'Please scan your fingerprint or face...';
    }
    
    try {
      const nonce = await generateNonce();
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userEmail = document.getElementById('s-reg-email-input')?.value.trim().toLowerCase();
      const userName = document.getElementById('s-reg-full-name')?.value.trim();
      
      if (!userEmail || !userName) {
        throw new Error('Please enter your email and name first.');
      }
      
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge: challenge,
          rp: { name: "UG QR Attendance System", id: window.location.hostname },
          user: {
            id: new TextEncoder().encode(userEmail),
            name: userEmail,
            displayName: userName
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
      
      S.webAuthnCredentialId = btoa(String.fromCharCode(...new Uint8Array(credential.rawId)));
      S.webAuthnData = {
        credentialId: S.webAuthnCredentialId,
        clientDataJSON: btoa(String.fromCharCode(...new Uint8Array(credential.response.clientDataJSON))),
        attestationObject: btoa(String.fromCharCode(...new Uint8Array(credential.response.attestationObject)))
      };
      S.currentNonce = nonce;
      
      if(status) status.textContent = 'Biometric registered successfully!';
      await MODAL.success('Biometric Registered!', 'Your biometric has been registered successfully!');
      return true;
      
    } catch(err) {
      console.error('[STU] WebAuthn registration error:', err);
      if(status) status.textContent = 'Registration failed. Please try again.';
      await MODAL.error('Registration Failed', err.message);
      return false;
    }
  }

  // ==================== REGISTER STUDENT ====================
  
  async function registerStudent() {
    console.log('[STU] REGISTER STUDENT CALLED');
    
    const sid = document.getElementById('ss-id')?.value.trim().toUpperCase();
    const name = document.getElementById('ss-name')?.value.trim();
    const email = document.getElementById('ss-email')?.value.trim().toLowerCase();
    const password = document.getElementById('ss-pass')?.value;
    const password2 = document.getElementById('ss-pass2')?.value;
    
    const alertDiv = document.getElementById('ss-alert');
    
    if (alertDiv) {
      alertDiv.innerHTML = '';
      alertDiv.className = 'alert';
      alertDiv.style.display = 'block';
    }
    
    if (!sid) {
      if (alertDiv) { alertDiv.innerHTML = 'Please enter your Student ID'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!/^[0-9]{7,10}$/.test(sid)) {
      if (alertDiv) { alertDiv.innerHTML = 'Student ID must be 7 to 10 digits (numbers only)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!name) {
      if (alertDiv) { alertDiv.innerHTML = 'Please enter your full name'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!email) {
      if (alertDiv) { alertDiv.innerHTML = 'Please enter your email address'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!email.endsWith('@st.ug.edu.gh') && !email.endsWith('@ug.edu.gh')) {
      if (alertDiv) { alertDiv.innerHTML = 'Please use a valid UG email address (@st.ug.edu.gh or @ug.edu.gh)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!password) {
      if (alertDiv) { alertDiv.innerHTML = 'Please enter a password'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (password.length < 8) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must be at least 8 characters'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (password !== password2) {
      if (alertDiv) { alertDiv.innerHTML = 'Passwords do not match'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    
    if (!hasUpperCase) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one uppercase letter (A-Z)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    if (!hasLowerCase) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one lowercase letter (a-z)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    if (!hasNumber) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one number (0-9)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    try {
      const existingDoc = await firebase.firestore().collection('students').doc(sid).get();
      if (existingDoc.exists) {
        if (alertDiv) { alertDiv.innerHTML = 'A student with this ID already exists. Please login instead.'; alertDiv.className = 'alert alert-err show'; }
        return;
      }
    } catch (err) {
      console.warn('[STU] Error checking existing student:', err);
    }
    
    const btn = document.getElementById('ss-btn');
    const originalText = btn ? btn.innerHTML : 'Create Account';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = 'Creating account...';
    }
    
    try {
      let userCredential;
      try {
        userCredential = await firebase.auth().createUserWithEmailAndPassword(email, password);
        await userCredential.user.updateProfile({ displayName: name });
        console.log('[STU] Firebase user created:', userCredential.user.uid);
      } catch (authError) {
        console.error('[STU] Auth error:', authError.code, authError.message);
        
        if (authError.code === 'auth/email-already-in-use') {
          UI.setAlert('ss-alert', 'This email is already registered. Please login instead.');
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalText;
          }
          return;
        } else if (authError.code === 'auth/weak-password') {
          UI.setAlert('ss-alert', 'Password is too weak. Please use at least 8 characters with letters and numbers.');
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalText;
          }
          return;
        } else {
          throw authError;
        }
      }
      
      const deviceFingerprint = await generateDeviceFingerprint();
      const sanitizedFingerprint = sanitizeFirebaseKey(deviceFingerprint);
      
      const devices = {};
      devices[sanitizedFingerprint] = {
        registeredAt: Date.now(),
        lastUsed: Date.now(),
        userAgent: navigator.userAgent,
        deviceName: navigator.platform || 'Unknown',
        isPrimary: true,
        originalFingerprint: deviceFingerprint
      };
      
      const hashedPassword = await UI.hashPw(password);
      
      const student = {
        studentId: sid,
        name: name,
        email: email,
        pwHash: hashedPassword,
        registeredAt: Date.now(),
        active: true,
        createdAt: Date.now(),
        firebaseUid: userCredential.user.uid,
        biometricRegistered: false,
        primaryDeviceFingerprint: sanitizedFingerprint,
        deviceFingerprint: deviceFingerprint,
        devices: devices,
        enrolledCourses: []
      };
      
      await firebase.firestore().collection('students').doc(sid).set(student);
      console.log('[STU] Student record saved to database - biometric not registered');
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).set({
        role: 'student',
        entityId: sid,
        email: email,
        createdAt: Date.now()
      });
      console.log('[STU] UserRoles index created');
      
      const sessionData = { ...student, role: 'student' };
      localStorage.setItem(CONFIG.KEYS.USER_SESSION, JSON.stringify(sessionData));
      
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalText;
      }
      
      await MODAL.success(
        'Registration Complete', 
        '<div style="text-align: center;">' +
           '<div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-check-circle" style="color: var(--teal);"></i></div>' +
           '<p><strong>Welcome, ' + sanitizeHtml(name) + '!</strong></p>' +
           '<p>Your account has been created successfully.</p>' +
           '<p><strong>Student ID:</strong> ' + sanitizeHtml(sid) + '</p>' +
           '<p><strong>Email:</strong> ' + sanitizeHtml(email) + '</p>' +
           '<p class="note">When you scan a QR code for the first time, you will be prompted to register your biometric for secure check-ins.</p>' +
           '<p>You can now log in to your account.</p>' +
         '</div>'
      );
      
      const idInput = document.getElementById('ss-id');
      const nameInput = document.getElementById('ss-name');
      const emailInput = document.getElementById('ss-email');
      const passInput = document.getElementById('ss-pass');
      const pass2Input = document.getElementById('ss-pass2');
      
      if(idInput) idInput.value = '';
      if(nameInput) nameInput.value = '';
      if(emailInput) emailInput.value = '';
      if(passInput) passInput.value = '';
      if(pass2Input) pass2Input.value = '';
      
      if (typeof APP !== 'undefined') {
        APP.goTo('student-login');
      }
      
    } catch(err) {
      console.error('[STU] Registration error:', err);
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalText;
      }
      
      let errorMessage = err.message || 'Registration failed. Please try again.';
      if (alertDiv) {
        alertDiv.innerHTML = errorMessage;
        alertDiv.className = 'alert alert-err show';
      }
    }
  }

  // ==================== REGISTER STUDENT FROM CHECK-IN ====================
  
  async function registerStudentFromCheckin() {
    console.log('[STU] REGISTER STUDENT FROM CHECK-IN CALLED');
    
    const sid = document.getElementById('s-id-lookup')?.value.trim().toUpperCase();
    const name = document.getElementById('s-reg-full-name')?.value.trim();
    const email = document.getElementById('s-reg-email-input')?.value.trim().toLowerCase();
    const password = document.getElementById('s-reg-pass')?.value;
    const password2 = document.getElementById('s-reg-pass2')?.value;
    
    const alertDiv = document.getElementById('stu-id-alert');
    
    if (alertDiv) {
      alertDiv.innerHTML = '';
      alertDiv.className = 'alert';
      alertDiv.style.display = 'block';
    }
    
    if (!sid) {
      if (alertDiv) { alertDiv.innerHTML = 'Please enter your Student ID'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!/^[0-9]{7,10}$/.test(sid)) {
      if (alertDiv) { alertDiv.innerHTML = 'Student ID must be 7 to 10 digits (numbers only)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!name) {
      if (alertDiv) { alertDiv.innerHTML = 'Please enter your full name'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!email) {
      if (alertDiv) { alertDiv.innerHTML = 'Please enter your email address'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!email.endsWith('@st.ug.edu.gh') && !email.endsWith('@ug.edu.gh')) {
      if (alertDiv) { alertDiv.innerHTML = 'Please use a valid UG email address (@st.ug.edu.gh or @ug.edu.gh)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (!password) {
      if (alertDiv) { alertDiv.innerHTML = 'Please enter a password'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (password.length < 8) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must be at least 8 characters'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (password !== password2) {
      if (alertDiv) { alertDiv.innerHTML = 'Passwords do not match'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    
    if (!hasUpperCase) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one uppercase letter (A-Z)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    if (!hasLowerCase) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one lowercase letter (a-z)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    if (!hasNumber) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one number (0-9)'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    try {
      const existingDoc = await firebase.firestore().collection('students').doc(sid).get();
      if (existingDoc.exists) {
        if (alertDiv) { alertDiv.innerHTML = 'A student with this ID already exists. Please login instead.'; alertDiv.className = 'alert alert-err show'; }
        return;
      }
    } catch (err) {
      console.warn('[STU] Error checking existing student:', err);
    }
    
    const btn = document.getElementById('btn-register-student');
    const originalText = btn ? btn.innerHTML : 'Register and Continue';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = 'Creating account...';
    }
    
    try {
      let userCredential;
      try {
        userCredential = await firebase.auth().createUserWithEmailAndPassword(email, password);
        await userCredential.user.updateProfile({ displayName: name });
        console.log('[STU] Firebase user created:', userCredential.user.uid);
      } catch (authError) {
        console.error('[STU] Auth error:', authError.code, authError.message);
        
        if (authError.code === 'auth/email-already-in-use') {
          userCredential = await firebase.auth().signInWithEmailAndPassword(email, password);
          console.log('[STU] Existing user signed in:', userCredential.user.uid);
        } else {
          throw authError;
        }
      }
      
      const biometricSuccess = await registerWebAuthnForCheckin();
      
      if (!biometricSuccess) {
        if (userCredential && userCredential.user) {
          await userCredential.user.delete().catch(() => {});
        }
        if (alertDiv) { alertDiv.innerHTML = 'Biometric registration is required. Please try again.'; alertDiv.className = 'alert alert-err show'; }
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = originalText;
        }
        return;
      }
      
      const deviceFingerprint = await generateDeviceFingerprint();
      const sanitizedFingerprint = sanitizeFirebaseKey(deviceFingerprint);
      
      const devices = {};
      devices[sanitizedFingerprint] = {
        registeredAt: Date.now(),
        lastUsed: Date.now(),
        userAgent: navigator.userAgent,
        deviceName: navigator.platform || 'Unknown',
        isPrimary: true,
        originalFingerprint: deviceFingerprint
      };
      
      const hashedPassword = await UI.hashPw(password);
      
      const studentRecord = {
        studentId: sid,
        name: name,
        email: email,
        pwHash: hashedPassword,
        webAuthnCredentialId: S.webAuthnCredentialId,
        webAuthnData: S.webAuthnData,
        registeredAt: Date.now(),
        lastBiometricUse: Date.now(),
        lastVerificationMethod: 'webauthn',
        active: true,
        createdAt: Date.now(),
        firebaseUid: userCredential.user.uid,
        biometricRegistered: true,
        primaryDeviceFingerprint: sanitizedFingerprint,
        deviceFingerprint: deviceFingerprint,
        devices: devices,
        enrolledCourses: [],
        registrationMethod: 'checkin_modal',
        registrationComplete: true,
        lastNonce: S.currentNonce,
        nonceExpiresAt: Date.now() + 120000
      };
      
      await firebase.firestore().collection('students').doc(sid).set(studentRecord);
      console.log('[STU] Student record saved from check-in');
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).set({
        role: 'student',
        entityId: sid,
        email: email,
        createdAt: Date.now(),
        registrationMethod: 'checkin_modal'
      });
      
      const sessionData = { ...studentRecord, role: 'student' };
      localStorage.setItem(CONFIG.KEYS.USER_SESSION, JSON.stringify(sessionData));
      
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalText;
      }
      
      if (alertDiv) {
        alertDiv.innerHTML = '';
        alertDiv.className = 'alert';
      }
      
      S.registeredStudent = studentRecord;
      S.isNewRegistration = false;
      
      const continueRegistration = await MODAL.confirm(
        'Account Created Successfully',
        '<div style="text-align: center;">' +
           '<div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-check-circle" style="color: var(--teal);"></i></div>' +
           '<p><strong>Welcome, ' + sanitizeHtml(name) + '!</strong></p>' +
           '<p>Your account has been created.</p>' +
           '<p><strong>Student ID:</strong> ' + sanitizeHtml(sid) + '</p>' +
           '<p><strong>Next Step:</strong> Verify your biometric to check in.</p>' +
         '</div>',
        { confirmLabel: 'Verify Biometric Now', cancelLabel: 'Cancel' }
      );
      
      if (continueRegistration) {
        const nameEl = document.getElementById('s-reg-name');
        const sidEl = document.getElementById('s-reg-sid');
        const emailEl = document.getElementById('s-reg-email');
        if(nameEl) nameEl.textContent = name;
        if(sidEl) sidEl.textContent = sid;
        if(emailEl) emailEl.textContent = email;
        
        const regBlock = document.getElementById('stu-reg-block');
        const existingBlock = document.getElementById('stu-existing-block');
        if (regBlock) regBlock.style.display = 'none';
        if (existingBlock) existingBlock.style.display = 'block';
        
        _showStep('step-biometric');
      } else {
        _showStep('step-identity');
      }
      
    } catch(err) {
      console.error('[STU] Registration from check-in error:', err);
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalText;
      }
      if (alertDiv) {
        alertDiv.innerHTML = err.message || 'Registration failed. Please try again.';
        alertDiv.className = 'alert alert-err show';
      }
    }
  }

  // ==================== VERIFY WEBAUTHN ====================
  
  async function verifyWebAuthn() {
    console.log('[STU] verifyWebAuthn called');
    
    const bioAvailable = await checkBiometricAvailability();
    if (!bioAvailable.available) {
      await MODAL.error('Biometric Not Available', 'Please use a device with biometric capabilities.');
      return;
    }
    
    const student = S.registeredStudent;
    if (!student || !student.webAuthnCredentialId) {
      await MODAL.alert('No Biometric', 'You have not registered a biometric for this account.');
      return;
    }
    
    const sanitizedCurrent = sanitizeFirebaseKey(S.deviceFingerprint);
    const isRegisteredDevice = (student.primaryDeviceFingerprint === sanitizedCurrent);
    
    if (!isRegisteredDevice) {
      await MODAL.alert(
        'Device Not Registered',
        'Your biometric is registered on a different device.\n\n' +
        'For security, only one device can be used per student account.\n\n' +
        'Please use your registered device, or contact your lecturer to reset your passkey.'
      );
      return;
    }
    
    if (student.lastNonce && student.nonceExpiresAt && Date.now() < student.nonceExpiresAt) {
      console.log('[STU] Existing nonce still valid, requiring fresh verification');
    }
    
    const btn = document.getElementById('btn-verify-webauthn');
    const status = document.getElementById('webauthn-verify-status');
    
    if(btn) { btn.disabled = true; btn.innerHTML = 'Waiting for biometric...'; }
    if(status) { status.style.display = 'block'; status.textContent = 'Please scan your fingerprint or face...'; }
    
    try {
      const credentialId = Uint8Array.from(atob(student.webAuthnCredentialId), c => c.charCodeAt(0));
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const newNonce = await generateNonce();
      
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: challenge,
          allowCredentials: [{ id: credentialId, type: "public-key", transports: ["internal"] }],
          userVerification: "required",
          timeout: 60000
        }
      });
      
      if (assertion) {
        S.biometricVerified = true;
        S.biometricVerifiedAt = Date.now();
        
        const updateData = {
          lastBiometricUse: Date.now(),
          lastVerificationMethod: 'webauthn',
          lastNonce: newNonce,
          nonceExpiresAt: Date.now() + 120000
        };
        
        const studentDoc = await firebase.firestore().collection('students').doc(student.studentId).get();
        const currentDevices = studentDoc.data()?.devices || {};
        if (currentDevices[sanitizedCurrent]) {
          currentDevices[sanitizedCurrent].lastUsed = Date.now();
          updateData.devices = currentDevices;
        }
        
        await firebase.firestore().collection('students').doc(student.studentId).update(updateData);
        
        if(status) status.textContent = 'Biometric verified successfully!';
        if(btn) { btn.disabled = false; btn.innerHTML = 'Verified'; }
        
        await MODAL.success('Verification Successful!', 'Your fingerprint or face has been verified.');
        
        _setCheckinButtonsEnabled(true);
        _prefillCheckin(student);
        _showStep('step-checkin');
      } else {
        throw new Error('Verification failed');
      }
      
    } catch(err) {
      console.error('[STU] WebAuthn verification error:', err);
      if(status) status.textContent = 'Verification failed. Please try again.';
      if(btn) { btn.disabled = false; btn.innerHTML = 'Verify with Biometric'; }
      S.biometricVerified = false;
      
      if (err.name === 'NotAllowedError') {
        await MODAL.error('Verification Cancelled', 'You cancelled the biometric prompt.');
      } else {
        await MODAL.error('Verification Failed', err.message || 'Could not verify biometric.');
      }
    }
  }

  function _prefillCheckin(student) {
    const nameInput = document.getElementById('s-name');
    const sidInput = document.getElementById('s-sid');
    if(nameInput) nameInput.value = student.name;
    if(sidInput) sidInput.value = student.studentId;
    
    const card = document.getElementById('stu-profile-card');
    if(card) {
      const spName = document.getElementById('sp-name');
      const spSid = document.getElementById('sp-sid');
      const spEmail = document.getElementById('sp-email');
      if(spName) spName.textContent = student.name;
      if(spSid) spSid.textContent = student.studentId;
      if(spEmail) spEmail.textContent = student.email;
      card.style.display = 'block';
    }
    
    if(S.session?.locEnabled && S.session?.lat != null) {
      const locBtnRow = document.getElementById('loc-btn-row');
      const noLocRow = document.getElementById('no-loc-row');
      if(locBtnRow) locBtnRow.style.display = 'flex';
      if(noLocRow) noLocRow.style.display = 'none';
      _autoGetLocation();
    } else {
      const locBtnRow = document.getElementById('loc-btn-row');
      const noLocRow = document.getElementById('no-loc-row');
      if(locBtnRow) locBtnRow.style.display = 'none';
      if(noLocRow) noLocRow.style.display = 'block';
      const lsBox = document.getElementById('ls-box');
      if(lsBox) _setLoc('idle', 'Location not required');
    }
    _setCheckinButtonsEnabled(S.biometricVerified);
  }

  function _setCheckinButtonsEnabled(enabled) {
    const ciBtn = document.getElementById('ci-btn');
    const ciBtnLoc = document.getElementById('ci-btn-loc');
    if(ciBtn) { 
      ciBtn.disabled = !enabled; 
      ciBtn.title = enabled ? '' : 'Verify your biometric first'; 
      ciBtn.style.opacity = enabled ? '1' : '0.5'; 
    }
    if(ciBtnLoc) { 
      ciBtnLoc.disabled = !enabled; 
      ciBtnLoc.title = enabled ? '' : 'Verify your biometric first'; 
      ciBtnLoc.style.opacity = enabled ? '1' : '0.5'; 
    }
  }

  async function _autoGetLocation() {
    console.log('[STUDENT] Getting location...');
    _setLoc('busy', 'Getting your location...');
    
    try {
      const gpsData = await getAverageGPSPosition();
      
      S.stuLat = gpsData.latitude;
      S.stuLng = gpsData.longitude;
      S.locationAccuracy = gpsData.accuracy;
      S.locationTimestamp = Date.now();
      S.locationSource = 'gps';
      
      let displayMessage = 'Location acquired. Processing check-in...';
      
      if (S.session?.lat && S.session?.lng && S.session.locEnabled) {
        const classRadius = S.session.radius || 100;
        const distance = calculateDistance(S.stuLat, S.stuLng, S.session.lat, S.session.lng);
        const dynamicConfig = calculateDynamicBuffer(S.locationAccuracy, classRadius);
        const isWithin = distance <= dynamicConfig.effectiveRadius;
        
        if (isWithin) {
          displayMessage = 'Location verified. You are within check-in range.';
          _setLoc('ok', displayMessage);
        } else {
          displayMessage = 'Location verified. You are outside check-in range. Please move closer.';
          _setLoc('err', displayMessage);
        }
        
        const qualityEl = createGPSQualityElement();
        if (qualityEl) {
          qualityEl.innerHTML = getGPSQualityHTML(S.locationAccuracy, dynamicConfig.confidence);
        }
      } else {
        _setLoc('ok', displayMessage);
      }
      
    } catch(err) {
      console.error('[STUDENT] Location error:', err);
      
      let errorMsg = 'Could not get your location.\n\n';
      if (err.code === 1) {
        errorMsg += 'Location permission denied. Please enable location access in your browser settings.';
      } else if (err.code === 2) {
        errorMsg += 'GPS signal unavailable. Please move near a window.';
      } else if (err.code === 3) {
        errorMsg += 'GPS request timed out. Please try again.';
      } else {
        errorMsg += err.message;
      }
      
      _setLoc('err', errorMsg);
    }
  }

  function getLocation() {
    _autoGetLocation();
  }

  function _setLoc(cls, msg) { 
    const b = document.getElementById('ls-box'); 
    if(!b) return; 
    b.className = 'loc-status ' + cls; 
    const te = document.getElementById('ls-text'); 
    if(te) te.innerHTML = msg.replace(/\n/g, '<br>'); 
  }

  // ==================== FIRESTORE CHECK-IN FUNCTIONS ====================
  
  async function checkIfAlreadyCheckedIn(sessionId, studentId) {
    const checkinDoc = await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .collection('checkins')
      .doc(studentId)
      .get();
    return checkinDoc.exists;
  }
  
  async function checkIfDeviceUsed(sessionId, deviceId) {
    const sanitizedId = sanitizeFirebaseKey(deviceId);
    const deviceDoc = await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .collection('devices')
      .doc(sanitizedId)
      .get();
    return deviceDoc.exists;
  }
  
  async function markDeviceAsUsed(sessionId, deviceId) {
    const sanitizedId = sanitizeFirebaseKey(deviceId);
    await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .collection('devices')
      .doc(sanitizedId)
      .set({
        usedAt: Date.now(),
        deviceId: sanitizedId,
        originalDeviceId: deviceId
      });
  }
  
  async function markStudentAsCheckedIn(sessionId, studentId) {
    await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .collection('checkins')
      .doc(studentId)
      .set({
        checkedAt: Date.now(),
        studentId: studentId
      });
  }
  
  async function addCheckinRecord(sessionId, record) {
    const recordId = Date.now() + '_' + Math.random().toString(36).substr(2, 6);
    
    await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .collection('records')
      .doc(recordId)
      .set({
        studentId: record.studentId,
        studentName: record.name,
        verificationMethod: 'Biometric',
        distanceMeters: record.distanceMeters || null,
        checkedAt: new Date(),
        deviceFingerprint: record.deviceFingerprint,
        userAgent: record.userAgent,
        locationAccuracy: record.locationAccuracy,
        locationValid: record.locationValid,
        validatedBy: 'firestore_rules'
      });
    
    await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .update({
        totalCheckins: firebase.firestore.FieldValue.increment(1)
      });
    
    const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
    const session = sessionDoc.data();
    
    if (session && session.courseCode) {
      const enrollmentId = record.studentId + '_' + session.courseCode + '_' + session.year + '_' + session.semester;
      const enrollmentDoc = await firebase.firestore().collection('enrollments').doc(enrollmentId).get();
      
      if (!enrollmentDoc.exists) {
        const studentDoc = await firebase.firestore().collection('students').doc(record.studentId).get();
        const student = studentDoc.data();
        
        await firebase.firestore().collection('enrollments').doc(enrollmentId).set({
          studentId: record.studentId,
          studentName: student?.name || record.name,
          studentEmail: student?.email || '',
          lecId: session.lecFbId,
          courseCode: session.courseCode,
          courseName: session.courseName,
          year: session.year,
          semester: session.semester,
          enrolledAt: new Date(),
          active: true,
          lastCheckIn: new Date()
        });
        console.log('[STU] Created enrollment for:', record.studentId, session.courseCode);
        
        const summaryId = record.studentId + '_' + session.courseCode + '_' + session.year + '_' + session.semester;
        await firebase.firestore().collection('attendance_summaries').doc(summaryId).set({
          studentId: record.studentId,
          courseCode: session.courseCode,
          year: session.year,
          semester: session.semester,
          totalSessions: 1,
          attendedSessions: 1,
          attendancePercentage: 100,
          lastComputed: new Date(),
          status: 'good'
        });
        console.log('[STU] Created attendance summary for:', record.studentId, session.courseCode);
      }
    }
    
    return recordId;
  }
  
  async function recordBlockedCheckin(sessionId, blockedData) {
    const blockedId = Date.now() + '_' + Math.random().toString(36).substr(2, 6);
    await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .collection('blocked')
      .doc(blockedId)
      .set(blockedData);
  }
  
  function getCurrentTime() {
    return new Date().toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit', second:'2-digit'});
  }

  // ==================== MAIN CHECK-IN FUNCTION ====================
  
  async function checkIn() {
    console.log('[STU] Secure checkIn called');
    
    const resErr = document.getElementById('res-err');
    if(resErr) resErr.style.display = 'none';
    
    if(_isRateLimited()) {
      _err('Too many attempts. Please wait.');
      _resetBtns();
      return;
    }
    
    const name = document.getElementById('s-name')?.value.trim();
    const sid = document.getElementById('s-sid')?.value.trim();
    
    if(!name) { 
      _err('Please enter your name.'); 
      _resetBtns(); 
      return; 
    }
    if(!sid) { 
      _err('Student ID is required.'); 
      _resetBtns(); 
      return; 
    }
    if(!S.session) {
      _err('No active session found.'); 
      _resetBtns(); 
      return;
    }
    if(Date.now() > S.session.expiresAt) { 
      _err('This session has expired.'); 
      _resetBtns(); 
      return; 
    }
    if(!S.biometricVerified) {
      _err('Biometric verification required.'); 
      _resetBtns(); 
      _showStep('step-biometric');
      return;
    }
    
    if(S.session.locEnabled && (!S.stuLat || !S.stuLng)) {
      _err('Getting location... Please wait and try again.'); 
      _autoGetLocation(); 
      setTimeout(() => checkIn(), 3000); 
      _resetBtns(); 
      return;
    }
    
    const alreadyCheckedIn = await checkIfAlreadyCheckedIn(S.session.id, sid.toUpperCase().trim());
    if (alreadyCheckedIn) {
      _err('Student ID "' + sid + '" has already checked in to this session.');
      _resetBtns();
      return;
    }
    
    let isAllowed = true;
    let distanceMeters = null;
    let altitudeCheckResult = { valid: true, skipped: true };
    let dynamicBufferResult = null;

    if(S.session.locEnabled && S.session.lat != null && S.session.lng != null && typeof ELEVATION !== 'undefined') {
      try {
        altitudeCheckResult = await ELEVATION.validateAltitude(S.session.lat, S.session.lng);
        if (!altitudeCheckResult.valid) {
          try {
            await firebase.firestore().collection('audit_logs').doc('checkin_' + Date.now() + '_' + sid).set({
              type: 'ALTITUDE_SPOOF_DETECTED', studentId: sid,
              sessionId: S.session.id, details: altitudeCheckResult.details,
              timestamp: Date.now()
            });
          } catch(e) {}
          _err('Location verification failed. Please ensure you are physically present in the classroom.');
          _resetBtns();
          return;
        }
      } catch(altErr) {
        console.warn('[STU] Altitude check error (non-blocking):', altErr);
      }
    }
    
    if(S.session.locEnabled && S.session.lat != null && S.session.lng != null) {
      const classRadius = S.session.radius || 100;
      
      const distance = calculateDistance(
        S.stuLat, S.stuLng, 
        S.session.lat, S.session.lng
      );
      
      distanceMeters = Math.round(distance);
      dynamicBufferResult = calculateDynamicBuffer(S.locationAccuracy, classRadius);
      isAllowed = distance <= dynamicBufferResult.effectiveRadius;
      
      const qualityEl = createGPSQualityElement();
      if (qualityEl && dynamicBufferResult) {
        qualityEl.innerHTML = getGPSQualityHTML(S.locationAccuracy, dynamicBufferResult.confidence);
      }
      
      if(!isAllowed) { 
        let errorMsg = 'Location check failed.\n\n';
        errorMsg += 'Distance to lecturer: ' + distanceMeters + 'm\n';
        errorMsg += 'GPS accuracy: +/- ' + Math.round(S.locationAccuracy) + 'm\n';
        errorMsg += 'Effective limit: ' + dynamicBufferResult.effectiveRadius + 'm\n\n';
        
        if (dynamicBufferResult.confidence === 'low' || dynamicBufferResult.confidence === 'very_low') {
          errorMsg += 'Your GPS signal is weak. Please move closer to a window.\n\n';
        }
        
        errorMsg += 'If you are in class, please show your ID to the lecturer.';
        
        _err(errorMsg);
        _resetBtns(); 
        return; 
      }
    }
    
    const normSid = sid.toUpperCase().trim();
    const biometricId = S.webAuthnCredentialId || sanitizeFirebaseKey(S.deviceFingerprint);
    const sanitizedDeviceKey = sanitizeFirebaseKey(S.deviceFingerprint);
    
    const ciBtn = document.getElementById('ci-btn');
    if(ciBtn) {
      ciBtn.disabled = true;
      ciBtn.innerHTML = 'Checking in...';
    }
    
    try {
      const alreadyExists = await checkIfAlreadyCheckedIn(S.session.id, normSid);
      if (alreadyExists) {
        _err('Student ID "' + sid + '" has already checked in.');
        _resetBtns();
        return;
      }
      
      const deviceAlreadyUsed = await checkIfDeviceUsed(S.session.id, biometricId);
      if(deviceAlreadyUsed) {
        await recordBlockedCheckin(S.session.id, { name, studentId: sid, reason: 'Biometric already used', time: getCurrentTime(), biometricId });
        _err('You have already checked in with this device.');
        _resetBtns();
        return;
      }
      
      await markDeviceAsUsed(S.session.id, biometricId);
      await markStudentAsCheckedIn(S.session.id, normSid);
      await addCheckinRecord(S.session.id, {
        studentId: normSid,
        name: name,
        distanceMeters: distanceMeters,
        deviceFingerprint: S.deviceFingerprint,
        deviceFingerprintSanitized: sanitizedDeviceKey,
        userAgent: navigator.userAgent,
        locationAccuracy: S.locationAccuracy,
        locationValid: isAllowed
      });
      
      console.log('[STU] Check-in successful!');
      
      // ==================== AUDIT LOGGING: CHECK-IN SUCCESS ====================
      await logActivity('STUDENT_CHECKIN', {
        details: `${name} (${sid}) successfully checked in to ${S.session.courseCode} (${S.session.courseName})`,
        studentId: sid,
        studentName: name,
        courseCode: S.session.courseCode,
        courseName: S.session.courseName,
        sessionId: S.session.id,
        verificationMethod: 'Biometric',
        distanceFromLecturer: distanceMeters,
        locationValid: isAllowed
      }, 'success');
      
      if (S.cdTimer) clearInterval(S.cdTimer);
      S.cdTimer = null;
      _hideAll();
      
      _showResult(true);
      
      if (typeof NOTIFICATIONS !== 'undefined') {
        await NOTIFICATIONS.add({
          title: 'Check-in Successful',
          message: 'Checked in to ' + S.session.courseCode + ' - ' + S.session.courseName,
          type: 'success',
          link: null
        });
      }
      
      _resetBtns();
      
    } catch(err) {
      console.error('[STU] Check-in error:', err);
      
      await logActivity('CHECKIN_FAILED', {
        details: `${name} (${sid}) failed to check in to ${S.session?.courseCode}. Error: ${err.message}`,
        studentId: sid,
        studentName: name,
        courseCode: S.session?.courseCode,
        error: err.message
      }, 'error');
      
      _err('Error: ' + (err.message || 'Something went wrong.'));
      _resetBtns();
    }
  }

  function _showResult(success) {
    const doneDiv = document.getElementById('stu-done');
    const invalidDiv = document.getElementById('stu-invalid');
    const doneMsg = document.getElementById('done-msg');
    const invalidMsg = document.getElementById('inv-msg');
    const invalidTitle = document.getElementById('inv-title');
    
    if (success) {
      if (doneDiv) doneDiv.classList.add('show');
      if (invalidDiv) invalidDiv.classList.remove('show');
      if (doneMsg) {
        let message = 'Attendance recorded!\n\n';
        message += 'Verified with biometric\n';
        message += 'Time: ' + getCurrentTime() + '\n\n';
        message += 'You can now log in to your dashboard.';
        doneMsg.innerHTML = sanitizeHtml(message);
      }
      
      const dashboardBtn = doneDiv?.querySelector('.btn-ug');
      if (dashboardBtn) {
        const newBtn = dashboardBtn.cloneNode(true);
        dashboardBtn.parentNode.replaceChild(newBtn, dashboardBtn);
        newBtn.onclick = () => {
          console.log('[STU] Go to Dashboard clicked, redirecting to student login');
          APP.goTo('student-login');
        };
      }
    } else {
      if (doneDiv) doneDiv.classList.remove('show');
      if (invalidDiv) invalidDiv.classList.add('show');
      if (invalidTitle) invalidTitle.textContent = 'Check-in Denied';
      if (invalidMsg) {
        let message = 'Unable to verify your location.\n\n';
        message += 'Please move closer to the classroom and try again.\n';
        message += 'If you are already in class, ask your lecturer to adjust the check-in radius.';
        invalidMsg.innerHTML = sanitizeHtml(message);
      }
    }
  }

  function _err(msg) { 
    const el = document.getElementById('res-err'); 
    if(!el) return; 
    el.innerHTML = '<strong>Check-in failed</strong><br>' + sanitizeHtml(msg) + '<br><br><small>Please refresh your location and try again.</small>'; 
    el.style.display = 'block'; 
    setTimeout(() => { 
      if(el) el.style.display = 'none'; 
    }, 8000);
  }
  
  function _resetBtns() { 
    const en = S.biometricVerified; 
    const ciBtn = document.getElementById('ci-btn');
    const ciBtnLoc = document.getElementById('ci-btn-loc');
    if(ciBtn) { 
      ciBtn.disabled = !en; 
      ciBtn.textContent = 'Check in'; 
      ciBtn.title = en ? '' : 'Verify your biometric first'; 
      ciBtn.style.opacity = en ? '1' : '0.5'; 
    }
    if(ciBtnLoc) { 
      ciBtnLoc.disabled = !en; 
      ciBtnLoc.textContent = 'Check in'; 
      ciBtnLoc.title = en ? '' : 'Verify your biometric first'; 
      ciBtnLoc.style.opacity = en ? '1' : '0.5'; 
    }
  }

  async function requestBiometricReset(studentId, lecturerId, reason = 'device_change') {
    const studentDoc = await firebase.firestore().collection('students').doc(studentId).get();
    const student = studentDoc.data();
    if (!student) throw new Error('Student not found');
    
    const token = UI.makeToken(32);
    const resetLink = CONFIG.SITE_URL + '?reset=' + token;
    
    await firebase.firestore().collection('biometricResets').doc(token).set({
      token: token,
      studentId: student.studentId,
      studentName: student.name,
      studentEmail: student.email,
      lecturerId: lecturerId,
      reason: reason,
      createdAt: Date.now(),
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
      used: false
    });
    
    return resetLink;
  }

  // ==================== EXPORTS ====================
  
  return { 
    init,
    registerStudent,
    registerStudentFromCheckin,
    lookupStudent,
    verifyWebAuthn,
    registerBiometricForExisting,
    registerWebAuthnForCheckin,
    registerResetBiometric,
    getLocation,
    checkIn,
    requestBiometricReset,
    checkBiometricAvailability
  };
})();

window.STU = STU;
console.log('[STU] Secured student module loaded');

document.addEventListener('DOMContentLoaded', function() {
  console.log('[STU] DOM loaded, checking for registration button');
  const regBtn = document.getElementById('ss-btn');
  if (regBtn) {
    console.log('[STU] Registration button found, ensuring onclick is set');
    regBtn.removeAttribute('onclick');
    regBtn.onclick = function(e) {
      e.preventDefault();
      console.log('[STU] Registration button clicked via event listener');
      STU.registerStudent();
    };
  } else {
    console.log('[STU] Registration button not found yet');
  }
});
