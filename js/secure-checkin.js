/* secure-checkin.js — Server-side validation using Firestore queue */
'use strict';

const SECURE_CHECKIN = (() => {
  
  const VALIDATION_TIMEOUT = 10000;
  const MAX_RETRIES = 3;
  
  async function queueCheckin(checkinData) {
    console.log('[SECURE] Queueing check-in for validation...');
    
    const validationId = `${Date.now()}_${Math.random().toString(36).substr(2, 8)}`;
    const timestamp = Date.now();
    
    const validationRequest = {
      studentId: checkinData.studentId,
      sessionId: checkinData.sessionId,
      latitude: checkinData.latitude,
      longitude: checkinData.longitude,
      accuracy: checkinData.accuracy || 50,
      deviceFingerprint: checkinData.deviceFingerprint,
      biometricToken: checkinData.biometricToken,
      sonicVerified: checkinData.sonicVerified || false,
      timestamp: timestamp,
      status: 'pending',
      retryCount: 0
    };
    
    await firebase.firestore()
      .collection('validation_queue')
      .doc(validationId)
      .set(validationRequest);
    
    console.log('[SECURE] Validation request queued:', validationId);
    return await waitForValidation(validationId);
  }
  
  async function waitForValidation(validationId, retryCount = 0) {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        unsubscribe();
        if (retryCount < MAX_RETRIES) {
          console.log('[SECURE] Validation timeout, retrying...');
          resolve(retryValidation(validationId, retryCount + 1));
        } else {
          reject(new Error('Validation timeout. Please try again.'));
        }
      }, VALIDATION_TIMEOUT);
      
      const unsubscribe = firebase.firestore()
        .collection('validation_results')
        .doc(validationId)
        .onSnapshot((doc) => {
          if (doc.exists) {
            const result = doc.data();
            if (result.status === 'approved') {
              clearTimeout(timeoutId);
              unsubscribe();
              resolve(result);
            } else if (result.status === 'rejected') {
              clearTimeout(timeoutId);
              unsubscribe();
              reject(new Error(result.reason || 'Check-in rejected'));
            }
          }
        }, (err) => {
          clearTimeout(timeoutId);
          unsubscribe();
          reject(err);
        });
    });
  }
  
  async function retryValidation(validationId, retryCount) {
    await firebase.firestore()
      .collection('validation_queue')
      .doc(validationId)
      .update({ retryCount: retryCount });
    return await waitForValidation(validationId, retryCount);
  }
  
  async function generateDeviceFingerprint() {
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
    let fp = Math.abs(hash).toString(16);
    if (!isNaN(parseInt(fp[0]))) {
      fp = 'fp_' + fp;
    }
    return fp;
  }
  
  return {
    queueCheckin,
    generateDeviceFingerprint
  };
})();

window.SECURE_CHECKIN = SECURE_CHECKIN;
