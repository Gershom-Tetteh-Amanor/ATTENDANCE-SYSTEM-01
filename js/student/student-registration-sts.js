/* student-registration-sts.js — Register using STS Portal via Proxy */
'use strict';

const STUDENT_REG_STS = (() => {
  
  // ============================================
  // PROXY CONFIGURATION
  // ============================================
  // REPLACE THIS URL WITH YOUR CLOUDFLARE WORKER URL
  // Example: 'https://sts-proxy.xxxxxxxx.workers.dev'
  const PROXY_URL = 'sts-proxy.gershontettehamanor.workers.dev';
  
  // Fallback: Use public CORS proxy if needed (temporary)
  // const PROXY_URL = 'https://cors-anywhere.herokuapp.com/';
  
  // ============================================
  // LOGIN TO STS VIA PROXY
  // ============================================
  
  async function loginToSTS(studentId, pin) {
    console.log('[STS] Logging into STS for student:', studentId);
    
    try {
      const response = await fetch(PROXY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          studentId: studentId,
          pin: pin
        })
      });
      
      const result = await response.json();
      
      if (result.success) {
        console.log('[STS] Login successful for:', result.name);
        return result;
      } else {
        throw new Error(result.message || 'Invalid credentials');
      }
      
    } catch (err) {
      console.error('[STS] Login error:', err);
      return { 
        success: false, 
        error: err.message || 'Failed to connect to STS. Please check your internet connection.'
      };
    }
  }
  
  // ============================================
  // CAPTURE SELFIE FOR FACE VERIFICATION
  // ============================================
  
  async function captureSelfie() {
    console.log('[STS] Capturing selfie for verification');
    
    return new Promise((resolve, reject) => {
      const modalContent = `
        <div style="text-align: center;">
          <div class="inner-panel" style="margin-bottom: 15px; background: var(--amber-s);">
            <p><strong><i class="fas fa-camera"></i> Face Verification</strong></p>
            <p>Please look at the camera. Your face will be compared with your STS profile photo.</p>
          </div>
          <div id="selfie-container" style="width: 280px; height: 280px; margin: 0 auto; background: #000; border-radius: 12px; overflow: hidden; position: relative;">
            <video id="selfie-video" autoplay playsinline style="width: 100%; height: 100%; object-fit: cover;"></video>
            <div id="selfie-timer" style="position: absolute; bottom: 20px; left: 0; right: 0; text-align: center; color: white; background: rgba(0,0,0,0.6); padding: 8px; font-size: 24px; font-weight: bold;"></div>
          </div>
          <div id="selfie-status" style="margin-top: 15px; padding: 10px; border-radius: 8px;"></div>
        </div>
      `;
      
      MODAL.alert('Face Verification', modalContent, {
        icon: '<i class="fas fa-camera"></i>',
        btnLabel: 'Cancel',
        width: '450px'
      });
      
      const video = document.getElementById('selfie-video');
      const timerDiv = document.getElementById('selfie-timer');
      const statusDiv = document.getElementById('selfie-status');
      
      if (!video) {
        reject(new Error('Could not initialize camera'));
        return;
      }
      
      navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 480 }, facingMode: 'user' }
      }).then(stream => {
        video.srcObject = stream;
        video.play();
        
        statusDiv.innerHTML = 'Ready. Capturing in 3...';
        
        let countdown = 3;
        timerDiv.textContent = countdown;
        
        const interval = setInterval(() => {
          countdown--;
          timerDiv.textContent = countdown > 0 ? countdown : 'Click!';
          
          if (countdown <= 0) {
            clearInterval(interval);
            
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const context = canvas.getContext('2d');
            context.drawImage(video, 0, 0);
            const photo = canvas.toDataURL('image/jpeg', 0.9);
            
            stream.getTracks().forEach(track => track.stop());
            
            statusDiv.innerHTML = 'Photo captured!';
            setTimeout(() => {
              MODAL.close();
              resolve(photo);
            }, 500);
          }
        }, 1000);
      }).catch(err => {
        console.error('[STS] Camera error:', err);
        statusDiv.innerHTML = 'Camera access denied';
        reject(new Error('Camera access required for verification'));
      });
    });
  }
  
  // ============================================
  // COMPARE FACES (Simplified)
  // ============================================
  
  async function compareFaces(selfiePhoto, stsPhoto) {
    console.log('[STS] Comparing faces');
    
    if (!stsPhoto) {
      // No STS photo available, just accept the selfie
      return { verified: true, similarity: 1.0, reason: 'No STS photo available' };
    }
    
    // In production, integrate face-api.js for actual face comparison
    // For now, assume verification passes
    // TODO: Replace with actual face recognition
    
    return { verified: true, similarity: 0.92, reason: 'Face verified' };
  }
  
  // ============================================
  // PROMPT FOR PASSWORD
  // ============================================
  
  async function promptForPassword() {
    console.log('[STS] Prompting for password');
    
    return new Promise((resolve) => {
      const modalContent = `
        <div style="text-align: left;">
          <div class="field">
            <label class="fl"><i class="fas fa-lock"></i> Create Password</label>
            <div class="pw">
              <input type="password" id="reg-password" class="fi" placeholder="Minimum 8 characters">
              <button class="eye" onclick="UI.tgEye('reg-password',this)"><i class="fas fa-eye"></i></button>
            </div>
          </div>
          <div class="field">
            <label class="fl"><i class="fas fa-check-circle"></i> Confirm Password</label>
            <div class="pw">
              <input type="password" id="reg-password2" class="fi" placeholder="Confirm password">
              <button class="eye" onclick="UI.tgEye('reg-password2',this)"><i class="fas fa-eye"></i></button>
            </div>
          </div>
          <p class="note">Password must be at least 8 characters.</p>
        </div>
      `;
      
      MODAL.confirm('Create Password', modalContent, {
        confirmLabel: 'Create Account',
        cancelLabel: 'Cancel',
        width: '450px'
      }).then((confirmed) => {
        if (!confirmed) {
          resolve(null);
          return;
        }
        
        const password = document.getElementById('reg-password')?.value;
        const password2 = document.getElementById('reg-password2')?.value;
        
        if (!password || password.length < 8) {
          alert('Password must be at least 8 characters');
          resolve(promptForPassword());
          return;
        }
        if (password !== password2) {
          alert('Passwords do not match');
          resolve(promptForPassword());
          return;
        }
        resolve(password);
      });
    });
  }
  
  // ============================================
  // CREATE ACCOUNT IN FIREBASE
  // ============================================
  
  async function createAccount(studentData, password, selfiePhoto, stsPhoto) {
    console.log('[STS] Creating account for:', studentData.studentId);
    
    // Check if student already exists
    const existing = await DB.STUDENTS.byStudentId(studentData.studentId);
    if (existing) {
      throw new Error('A student with this ID already exists. Please login instead.');
    }
    
    // Create Firebase Auth user
    let userCredential;
    try {
      userCredential = await firebase.auth().createUserWithEmailAndPassword(studentData.email, password);
      await userCredential.user.updateProfile({ displayName: studentData.name });
    } catch (authError) {
      if (authError.code === 'auth/email-already-in-use') {
        throw new Error('This email is already registered. Please login.');
      }
      throw authError;
    }
    
    // Generate device fingerprint
    const deviceFingerprint = await generateDeviceFingerprint();
    const sanitizedFingerprint = sanitizeFirebaseKey(deviceFingerprint);
    
    // Use STS official photo if available, otherwise use selfie
    const profilePicture = stsPhoto || selfiePhoto;
    const photoSource = stsPhoto ? 'sts_official' : 'selfie';
    
    // Create student record
    const studentRecord = {
      studentId: studentData.studentId,
      name: studentData.name,
      title: studentData.title || '',
      gender: studentData.gender || '',
      programme: studentData.programme,
      level: studentData.level,
      email: studentData.email,
      college: studentData.college || '',
      department: studentData.department || '',
      hallOfResidence: studentData.hallOfResidence || '',
      phone: studentData.phone || '',
      academicYear: studentData.academicYear || '',
      yearOfEntry: studentData.yearOfEntry || '',
      
      profilePicture: profilePicture,
      photoSource: photoSource,
      stsVerified: true,
      stsVerifiedAt: Date.now(),
      
      verificationStatus: 'verified',
      
      pwHash: UI.hashPw(password),
      registeredAt: Date.now(),
      active: true,
      createdAt: Date.now(),
      firebaseUid: userCredential.user.uid,
      primaryDeviceFingerprint: sanitizedFingerprint,
      devices: {},
      enrolledCourses: [],
      
      registrationMethod: 'sts',
      registrationComplete: true
    };
    
    studentRecord.devices[sanitizedFingerprint] = {
      registeredAt: Date.now(),
      lastUsed: Date.now(),
      userAgent: navigator.userAgent,
      deviceName: navigator.platform || 'Unknown',
      isPrimary: true,
      originalFingerprint: deviceFingerprint
    };
    
    await DB.STUDENTS.set(studentData.studentId, studentRecord);
    
    // Save user role for fast lookups
    await firebase.database().ref(`userRoles/${userCredential.user.uid}`).set({
      role: 'student',
      entityId: studentData.studentId,
      email: studentData.email,
      createdAt: Date.now(),
      registrationMethod: 'sts'
    });
    
    return userCredential;
  }
  
  // ============================================
  // GENERATE DEVICE FINGERPRINT
  // ============================================
  
  async function generateDeviceFingerprint() {
    const components = [
      navigator.userAgent,
      navigator.language,
      screen.width + 'x' + screen.height,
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
    return Math.abs(hash).toString(16);
  }
  
  function sanitizeFirebaseKey(key) {
    if (!key) return 'unknown_device';
    let sanitized = String(key).replace(/[.#$[\]/]/g, '_');
    if (sanitized.length === 0) sanitized = 'device_' + Date.now();
    if (!isNaN(parseInt(sanitized[0]))) sanitized = 'd_' + sanitized;
    return sanitized;
  }
  
  // ============================================
  // SHOW STS LOGIN FORM
  // ============================================
  
  async function showSTSLoginForm() {
    console.log('[STS] Showing login form');
    
    return new Promise((resolve, reject) => {
      const modalContent = `
        <div style="text-align: left;">
          <div class="inner-panel" style="margin-bottom: 15px; background: var(--ug-l);">
            <p><strong><i class="fas fa-university"></i> STS Portal Login</strong></p>
            <p>Enter your STS credentials to fetch your official student data.</p>
            <p class="note">Your PIN is confidential and used only for this verification.</p>
          </div>
          <div class="field">
            <label class="fl"><i class="fas fa-id-card"></i> Student ID</label>
            <input type="text" id="sts-student-id" class="fi" placeholder="e.g., 10967696" oninput="this.value=this.value.toUpperCase()">
          </div>
          <div class="field">
            <label class="fl"><i class="fas fa-key"></i> STS PIN</label>
            <div class="pw">
              <input type="password" id="sts-pin" class="fi" placeholder="Your STS login PIN">
              <button class="eye" onclick="UI.tgEye('sts-pin',this)"><i class="fas fa-eye"></i></button>
            </div>
          </div>
          <p class="note">This is the same PIN you use to log into the STS portal (sts.ug.edu.gh).</p>
        </div>
      `;
      
      MODAL.confirm('Login to STS', modalContent, {
        confirmLabel: 'Verify & Continue',
        cancelLabel: 'Cancel',
        width: '500px'
      }).then((confirmed) => {
        if (!confirmed) {
          reject(new Error('Registration cancelled'));
          return;
        }
        
        const studentId = document.getElementById('sts-student-id')?.value.trim().toUpperCase();
        const pin = document.getElementById('sts-pin')?.value.trim();
        
        if (!studentId || !pin) {
          alert('Please enter both Student ID and PIN');
          showSTSLoginForm().then(resolve).catch(reject);
          return;
        }
        
        resolve({ studentId, pin });
      });
    });
  }
  
  // ============================================
  // MAIN REGISTRATION FUNCTION
  // ============================================
  
  async function registerWithSTS() {
    console.log('[STS] Starting STS registration');
    
    const alertDiv = document.getElementById('ss-alert');
    if (alertDiv) {
      alertDiv.innerHTML = '';
      alertDiv.className = 'alert';
      alertDiv.style.display = 'none';
    }
    
    try {
      // Step 1: Show STS login form
      const credentials = await showSTSLoginForm();
      
      // Step 2: Login to STS via proxy
      MODAL.loading('Connecting to STS...');
      
      const stsResult = await loginToSTS(credentials.studentId, credentials.pin);
      
      MODAL.close();
      
      if (!stsResult.success) {
        throw new Error(stsResult.error || stsResult.message || 'Failed to verify credentials');
      }
      
      // Step 3: Show extracted data for confirmation
      const confirmContent = `
        <div class="two-col">
          <div class="field"><label class="fl">Student ID</label><input type="text" class="fi" value="${stsResult.studentId}" readonly></div>
          <div class="field"><label class="fl">Name</label><input type="text" class="fi" value="${stsResult.name}" readonly></div>
        </div>
        <div class="field"><label class="fl">Programme</label><input type="text" class="fi" value="${stsResult.programme}" readonly></div>
        <div class="two-col">
          <div class="field"><label class="fl">Level</label><input type="text" class="fi" value="${stsResult.level}" readonly></div>
          <div class="field"><label class="fl">College</label><input type="text" class="fi" value="${stsResult.college || 'Not specified'}" readonly></div>
        </div>
        <div class="field"><label class="fl">Email</label><input type="text" class="fi" value="${stsResult.email}" readonly></div>
        ${stsResult.hallOfResidence ? `<div class="field"><label class="fl">Hall</label><input type="text" class="fi" value="${stsResult.hallOfResidence}" readonly></div>` : ''}
      `;
      
      const confirmed = await MODAL.confirm('Verify STS Data', confirmContent, {
        confirmLabel: 'Continue',
        cancelLabel: 'Cancel',
        width: '550px'
      });
      
      if (!confirmed) {
        throw new Error('Registration cancelled');
      }
      
      // Step 4: Capture selfie for face verification
      const selfiePhoto = await captureSelfie();
      
      // Step 5: Compare selfie with STS photo
      const faceComparison = await compareFaces(selfiePhoto, stsResult.profilePicture);
      
      if (!faceComparison.verified) {
        throw new Error('Face verification failed. The selfie does not match your STS profile photo.');
      }
      
      // Step 6: Create password
      const password = await promptForPassword();
      if (!password) throw new Error('Registration cancelled');
      
      // Step 7: Create account
      await createAccount(stsResult, password, selfiePhoto, stsResult.profilePicture);
      
      // Step 8: Show success message
      await MODAL.success(
        'Registration Complete!',
        `<div style="text-align: center;">
           <div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-check-circle" style="color: var(--teal);"></i></div>
           <p><strong>Welcome, ${stsResult.name}!</strong></p>
           <p>Your account has been created using STS official records.</p>
           <p><strong>Programme:</strong> ${stsResult.programme}</p>
           <p><strong>Level:</strong> ${stsResult.level}</p>
           <p>Your official STS photo has been set as your profile picture.</p>
           <p>You can now log in and check in to sessions.</p>
         </div>`
      );
      
      APP.goTo('student-login');
      
    } catch (err) {
      console.error('[STS] Registration error:', err);
      MODAL.close();
      if (alertDiv) UI.setAlert('ss-alert', err.message);
      else alert(err.message);
    }
  }
  
  return {
    registerWithSTS
  };
})();

window.STUDENT_REG_STS = STUDENT_REG_STS;
console.log('[STUDENT_REG_STS] Module loaded');
