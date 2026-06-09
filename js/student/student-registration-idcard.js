/* student-registration-idcard.js — UG ID Card QR Registration (Native Camera) */
'use strict';

const STUDENT_REG_IDCARD = (() => {
  
  // ============================================
  // SCAN QR CODE USING NATIVE CAMERA
  // ============================================
  
  async function scanIDCardQR() {
    console.log('[REG_IDCARD] Starting ID card QR scan');
    
    return new Promise((resolve, reject) => {
      const modalContent = `
        <div style="text-align: center;">
          <div class="inner-panel" style="margin-bottom: 15px; background: var(--ug-l);">
            <p><strong><i class="fas fa-id-card"></i> Scan Your UG ID Card</strong></p>
            <p>Take a photo of the QR code on the back of your student ID card.</p>
            <p class="note">The QR code contains your official university information.</p>
          </div>
          
          <div id="scan-area" style="border: 2px dashed var(--border); border-radius: 12px; padding: 30px; cursor: pointer; background: var(--surface2);">
            <i class="fas fa-camera" style="font-size: 48px; color: var(--ug);"></i>
            <p style="margin-top: 10px;">Click to open camera</p>
            <p class="note">Position the QR code in the frame and take a clear photo</p>
            <input type="file" id="camera-input" accept="image/*" capture="environment" style="display: none;">
          </div>
          
          <div id="qr-status" style="margin-top: 15px; padding: 10px; border-radius: 8px; font-size: 13px;">
            <i class="fas fa-info-circle"></i> Click above to open camera
          </div>
        </div>
      `;
      
      MODAL.alert('Scan ID Card', modalContent, {
        icon: '<i class="fas fa-qrcode"></i>',
        btnLabel: 'Cancel',
        width: '500px'
      });
      
      const scanArea = document.getElementById('scan-area');
      const cameraInput = document.getElementById('camera-input');
      const statusDiv = document.getElementById('qr-status');
      
      if (!scanArea || !cameraInput) {
        reject(new Error('Could not initialize scanner'));
        return;
      }
      
      // Handle click on scan area
      scanArea.onclick = () => {
        cameraInput.click();
      };
      
      // Handle file selection
      cameraInput.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        statusDiv.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> Processing image...';
        statusDiv.style.background = 'var(--surface2)';
        
        // Load jsQR library if not already loaded
        if (typeof jsQR === 'undefined') {
          statusDiv.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> Loading QR scanner...';
          await loadJSQR();
        }
        
        try {
          // Read the image file
          const imageDataUrl = await readImageAsDataURL(file);
          
          // Create image element
          const img = new Image();
          img.src = imageDataUrl;
          
          await new Promise((resolveImg) => {
            img.onload = resolveImg;
          });
          
          // Create canvas and draw image
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, img.width, img.height);
          
          // Get image data
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          
          // Decode QR code
          const code = jsQR(imageData.data, canvas.width, canvas.height, {
            inversionAttempts: 'attemptBoth'
          });
          
          if (code) {
            console.log('[REG_IDCARD] QR Code detected:', code.data);
            statusDiv.innerHTML = '<i class="fas fa-check-circle"></i> QR Code detected! Processing data...';
            statusDiv.style.background = 'var(--teal-s)';
            statusDiv.style.color = 'var(--teal)';
            
            // Parse QR content
            let studentData;
            try {
              studentData = JSON.parse(code.data);
            } catch(e) {
              studentData = parseCustomQRFormat(code.data);
            }
            
            // Validate required fields
            if (!studentData.studentId) {
              statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Invalid QR code: Student ID not found';
              statusDiv.style.background = 'var(--danger-s)';
              statusDiv.style.color = 'var(--danger-t)';
              return;
            }
            
            // Check if student already exists
            const existing = await DB.STUDENTS.byStudentId(studentData.studentId);
            if (existing) {
              statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Student already registered. Please login instead.';
              statusDiv.style.background = 'var(--danger-s)';
              statusDiv.style.color = 'var(--danger-t)';
              return;
            }
            
            setTimeout(() => {
              MODAL.close();
              resolve(studentData);
            }, 1000);
            
          } else {
            statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> No QR code found. Please take a clearer photo.';
            statusDiv.style.background = 'var(--danger-s)';
            statusDiv.style.color = 'var(--danger-t)';
            cameraInput.value = ''; // Clear input to allow retry
          }
          
        } catch (err) {
          console.error('[REG_IDCARD] Error:', err);
          statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Error processing image. Please try again.';
          statusDiv.style.background = 'var(--danger-s)';
          statusDiv.style.color = 'var(--danger-t)';
          cameraInput.value = '';
        }
      };
      
      // Handle cancel
      const checkCancel = setInterval(() => {
        const cancelBtn = document.querySelector('.modal-actions .btn-secondary');
        if (cancelBtn && cancelBtn.textContent === 'Cancel') {
          cancelBtn.onclick = function() {
            clearInterval(checkCancel);
            reject(new Error('Scan cancelled'));
          };
        }
      }, 500);
    });
  }
  
  function readImageAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  
  function parseCustomQRFormat(content) {
    // Try pipe-delimited
    let parts = content.split('|');
    if (parts.length >= 3) {
      return {
        studentId: parts[0].trim(),
        name: parts[1].trim(),
        email: parts[2].trim(),
        programme: parts[3] ? parts[3].trim() : 'Not specified',
        level: parts[4] ? parseInt(parts[4]) : 100,
        college: parts[5] ? parts[5].trim() : '',
        source: 'qr_scan'
      };
    }
    
    // Try comma-delimited
    parts = content.split(',');
    if (parts.length >= 3) {
      return {
        studentId: parts[0].trim(),
        name: parts[1].trim(),
        email: parts[2].trim(),
        programme: parts[3] ? parts[3].trim() : 'Not specified',
        level: parts[4] ? parseInt(parts[4]) : 100,
        college: parts[5] ? parts[5].trim() : '',
        source: 'qr_scan'
      };
    }
    
    return {
      studentId: content.trim(),
      name: '',
      email: '',
      programme: 'Not specified',
      level: 100,
      source: 'qr_scan'
    };
  }
  
  function loadJSQR() {
    return new Promise((resolve, reject) => {
      if (typeof jsQR !== 'undefined') {
        resolve();
        return;
      }
      var script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
      script.onload = resolve;
      script.onerror = function() {
        reject(new Error('Failed to load QR scanner library'));
      };
      document.head.appendChild(script);
    });
  }
  
  // ============================================
  // CAPTURE SELFIE
  // ============================================
  
  async function captureSelfie() {
    console.log('[REG_IDCARD] Capturing selfie');
    
    return new Promise((resolve, reject) => {
      const modalContent = `
        <div style="text-align: center;">
          <div class="inner-panel" style="margin-bottom: 15px; background: var(--amber-s);">
            <p><strong><i class="fas fa-camera"></i> Take a Selfie</strong></p>
            <p>Please look at the camera. This photo will be your profile picture.</p>
            <p class="note">Make sure your face is clearly visible and well-lit.</p>
          </div>
          
          <div id="selfie-area" style="border: 2px dashed var(--border); border-radius: 12px; padding: 30px; cursor: pointer; background: var(--surface2);">
            <i class="fas fa-camera" style="font-size: 48px; color: var(--ug);"></i>
            <p style="margin-top: 10px;">Click to open camera</p>
            <input type="file" id="selfie-input" accept="image/*" capture="user" style="display: none;">
          </div>
          
          <div id="selfie-status" style="margin-top: 15px; padding: 10px; border-radius: 8px; font-size: 13px;">
            <i class="fas fa-info-circle"></i> Click above to take a selfie
          </div>
        </div>
      `;
      
      MODAL.alert('Take Selfie', modalContent, {
        icon: '<i class="fas fa-camera"></i>',
        btnLabel: 'Cancel',
        width: '500px'
      });
      
      const selfieArea = document.getElementById('selfie-area');
      const selfieInput = document.getElementById('selfie-input');
      const statusDiv = document.getElementById('selfie-status');
      
      selfieArea.onclick = () => {
        selfieInput.click();
      };
      
      selfieInput.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        statusDiv.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> Processing selfie...';
        
        const reader = new FileReader();
        reader.onload = (event) => {
          const photo = event.target.result;
          statusDiv.innerHTML = '<i class="fas fa-check-circle"></i> Selfie captured!';
          statusDiv.style.background = 'var(--teal-s)';
          statusDiv.style.color = 'var(--teal)';
          
          setTimeout(() => {
            MODAL.close();
            resolve(photo);
          }, 500);
        };
        reader.readAsDataURL(file);
      };
      
      // Handle cancel
      const checkCancel = setInterval(() => {
        const cancelBtn = document.querySelector('.modal-actions .btn-secondary');
        if (cancelBtn && cancelBtn.textContent === 'Cancel') {
          cancelBtn.onclick = function() {
            clearInterval(checkCancel);
            reject(new Error('Selfie cancelled'));
          };
        }
      }, 500);
    });
  }
  
  // ============================================
  // CREATE ACCOUNT IN FIREBASE
  // ============================================
  
  async function createAccount(studentData, password, selfiePhoto) {
    console.log('[REG_IDCARD] Creating Firebase account for:', studentData.studentId);
    
    // Generate email if not provided
    let email = studentData.email;
    if (!email) {
      email = `${studentData.studentId}@st.ug.edu.gh`;
    }
    
    // Generate name if not provided
    let name = studentData.name;
    if (!name) {
      name = `Student ${studentData.studentId}`;
    }
    
    // Create Firebase Auth user
    let userCredential;
    try {
      userCredential = await firebase.auth().createUserWithEmailAndPassword(email, password);
      await userCredential.user.updateProfile({ displayName: name });
      console.log('[REG_IDCARD] Firebase Auth user created:', userCredential.user.uid);
    } catch (authError) {
      console.error('[REG_IDCARD] Auth error:', authError.code);
      if (authError.code === 'auth/email-already-in-use') {
        throw new Error('This email is already registered. Please login.');
      }
      throw new Error('Failed to create account: ' + authError.message);
    }
    
    // Generate device fingerprint
    const deviceFingerprint = await generateDeviceFingerprint();
    const sanitizedFingerprint = sanitizeFirebaseKey(deviceFingerprint);
    
    // Create student record
    const studentRecord = {
      studentId: studentData.studentId,
      name: name,
      programme: studentData.programme || 'Not specified',
      level: studentData.level || 100,
      email: email,
      telephone: studentData.telephone || '',
      college: studentData.college || '',
      
      profilePicture: selfiePhoto,
      photoSource: 'id_card_qr',
      photoVerified: true,
      
      verificationStatus: 'verified',
      verifiedAt: Date.now(),
      
      pwHash: UI.hashPw(password),
      registeredAt: Date.now(),
      active: true,
      createdAt: Date.now(),
      firebaseUid: userCredential.user.uid,
      primaryDeviceFingerprint: sanitizedFingerprint,
      devices: {},
      enrolledCourses: [],
      
      registrationMethod: 'id_card_qr',
      registrationComplete: true
    };
    
    studentRecord.devices[sanitizedFingerprint] = {
      registeredAt: Date.now(),
      lastUsed: Date.now(),
      userAgent: navigator.userAgent,
      deviceName: navigator.platform || 'Unknown',
      isPrimary: true
    };
    
    await DB.STUDENTS.set(studentData.studentId, studentRecord);
    console.log('[REG_IDCARD] Student record saved');
    
    // Create userRoles entry
    await firebase.database().ref(`userRoles/${userCredential.user.uid}`).set({
      role: 'student',
      entityId: studentData.studentId,
      email: email,
      createdAt: Date.now(),
      registrationMethod: 'id_card_qr'
    });
    
    return userCredential;
  }
  
  async function generateDeviceFingerprint() {
    const components = [
      navigator.userAgent, navigator.language,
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
  
  async function promptForPassword() {
    return new Promise((resolve) => {
      const modalContent = `
        <div class="field">
          <label class="fl">Create Password</label>
          <div class="pw"><input type="password" id="reg-password" class="fi" placeholder="Minimum 8 characters"><button class="eye" onclick="UI.tgEye('reg-password',this)"><i class="fas fa-eye"></i></button></div>
        </div>
        <div class="field">
          <label class="fl">Confirm Password</label>
          <div class="pw"><input type="password" id="reg-password2" class="fi" placeholder="Confirm password"><button class="eye" onclick="UI.tgEye('reg-password2',this)"><i class="fas fa-eye"></i></button></div>
        </div>
      `;
      
      MODAL.confirm('Create Password', modalContent, {
        confirmLabel: 'Create Account',
        cancelLabel: 'Cancel',
        width: '450px'
      }).then((confirmed) => {
        if (!confirmed) { resolve(null); return; }
        const p1 = document.getElementById('reg-password')?.value;
        const p2 = document.getElementById('reg-password2')?.value;
        if (!p1 || p1.length < 8) { alert('Password must be at least 8 characters'); resolve(promptForPassword()); return; }
        if (p1 !== p2) { alert('Passwords do not match'); resolve(promptForPassword()); return; }
        resolve(p1);
      });
    });
  }
  
  // ============================================
  // MAIN REGISTRATION FUNCTION
  // ============================================
  
  async function startRegistration() {
    console.log('[REG_IDCARD] Starting ID card registration');
    
    const alertDiv = document.getElementById('ss-alert');
    if (alertDiv) {
      alertDiv.innerHTML = '';
      alertDiv.className = 'alert';
      alertDiv.style.display = 'none';
    }
    
    try {
      // Step 1: Scan QR code from ID card
      const studentData = await scanIDCardQR();
      if (!studentData) throw new Error('QR scan cancelled');
      
      console.log('[REG_IDCARD] Student data:', studentData);
      
      // Step 2: Take selfie photo
      const selfiePhoto = await captureSelfie();
      if (!selfiePhoto) throw new Error('Selfie cancelled');
      
      // Step 3: Create password
      const password = await promptForPassword();
      if (!password) throw new Error('Password creation cancelled');
      
      // Step 4: Create account in Firebase
      await createAccount(studentData, password, selfiePhoto);
      
      await MODAL.success('Registration Complete!', 
        `<div style="text-align: center;">
           <i class="fas fa-check-circle" style="font-size: 48px; color: var(--teal); margin-bottom: 15px;"></i>
           <p><strong>Welcome, ${studentData.name || studentData.studentId}!</strong></p>
           <p>Your account has been successfully created using your UG ID card.</p>
           <p><strong>Student ID:</strong> ${studentData.studentId}</p>
           <p>You can now log in and check in to sessions.</p>
         </div>`
      );
      
      APP.goTo('student-login');
      
    } catch (err) {
      console.error('[REG_IDCARD] Registration error:', err);
      if (alertDiv) UI.setAlert('ss-alert', err.message);
      else alert(err.message);
    }
  }
  
  return { startRegistration };
})();

window.STUDENT_REG_IDCARD = STUDENT_REG_IDCARD;
console.log('[STUDENT_REG_IDCARD] Module loaded');
