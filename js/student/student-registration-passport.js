/* student-registration-passport.js — Registration with Passport Photo and Face Verification (MediaPipe) */
'use strict';

let uploadedPassportPhoto = null;
let capturedSelfie = null;
let faceDetectionInitialized = false;
let canvasContext = null;

// ============================================
// INITIALIZE MEDIAPIPE FACE DETECTION
// ============================================

async function initFaceDetection() {
  if (faceDetectionInitialized) return true;
  
  return new Promise((resolve, reject) => {
    console.log('[FACE] Initializing MediaPipe face detection...');
    
    // Create canvas for image processing
    const canvas = document.createElement('canvas');
    canvas.id = 'face-processing-canvas';
    canvas.style.display = 'none';
    document.body.appendChild(canvas);
    canvasContext = canvas.getContext('2d');
    
    // Initialize FaceDetection
    const faceDetection = new FaceDetection({
      locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/face_detection/${file}`;
      }
    });
    
    faceDetection.setOptions({
      model: 'short',
      minDetectionConfidence: 0.5
    });
    
    faceDetection.onResults((results) => {
      window.lastFaceDetectionResults = results;
    });
    
    window.faceDetection = faceDetection;
    faceDetectionInitialized = true;
    console.log('[FACE] MediaPipe initialized');
    resolve(true);
  });
}

// ============================================
// DETECT FACE IN IMAGE
// ============================================

async function detectFaceInImage(imageBase64) {
  await initFaceDetection();
  
  return new Promise((resolve, reject) => {
    // Create image element
    const img = new Image();
    img.onload = async () => {
      // Set canvas size to match image
      const canvas = document.getElementById('face-processing-canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      
      // Draw image on canvas
      canvasContext.drawImage(img, 0, 0, img.width, img.height);
      
      // Convert canvas to ImageData for MediaPipe
      const imageData = canvasContext.getImageData(0, 0, img.width, img.height);
      
      // Detect face
      try {
        await window.faceDetection.send({ image: imageData });
        
        const results = window.lastFaceDetectionResults;
        
        if (results && results.detections && results.detections.length > 0) {
          // Face detected
          const detection = results.detections[0];
          const boundingBox = detection.boundingBox;
          
          // Calculate face size ratio (to check if face is large enough)
          const faceArea = boundingBox.width * boundingBox.height;
          const imageArea = img.width * img.height;
          const faceRatio = faceArea / imageArea;
          
          resolve({
            detected: true,
            confidence: detection.score || 0.9,
            faceRatio: faceRatio,
            boundingBox: boundingBox
          });
        } else {
          resolve({ detected: false, reason: 'No face detected' });
        }
      } catch (err) {
        console.error('[FACE] Detection error:', err);
        resolve({ detected: false, reason: err.message });
      }
    };
    
    img.onerror = () => {
      reject(new Error('Failed to load image'));
    };
    
    img.src = imageBase64;
  });
}

// ============================================
// EXTRACT FACE REGION FOR SIMILARITY COMPARISON
// ============================================

async function extractFaceRegion(imageBase64) {
  await initFaceDetection();
  
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      const canvas = document.getElementById('face-processing-canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      canvasContext.drawImage(img, 0, 0, img.width, img.height);
      
      const imageData = canvasContext.getImageData(0, 0, img.width, img.height);
      
      try {
        await window.faceDetection.send({ image: imageData });
        const results = window.lastFaceDetectionResults;
        
        if (results && results.detections && results.detections.length > 0) {
          const detection = results.detections[0];
          const box = detection.boundingBox;
          
          // Add padding around face
          const padding = 20;
          const x = Math.max(0, box.xOrigin - padding);
          const y = Math.max(0, box.yOrigin - padding);
          const width = Math.min(img.width - x, box.width + padding * 2);
          const height = Math.min(img.height - y, box.height + padding * 2);
          
          // Extract face region
          const faceCanvas = document.createElement('canvas');
          faceCanvas.width = 150;
          faceCanvas.height = 150;
          const faceCtx = faceCanvas.getContext('2d');
          
          faceCtx.drawImage(img, x, y, width, height, 0, 0, 150, 150);
          const faceData = faceCanvas.toDataURL('image/jpeg', 0.9);
          
          resolve({ success: true, faceData: faceData, confidence: detection.score });
        } else {
          resolve({ success: false, reason: 'No face detected' });
        }
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = imageBase64;
  });
}

// ============================================
// COMPARE TWO FACES (Simple Hash-Based)
// ============================================

async function compareFaces(selfiePhoto, passportPhoto) {
  console.log('[FACE] Comparing faces');
  
  try {
    // Extract face regions from both images
    const selfieFace = await extractFaceRegion(selfiePhoto);
    const passportFace = await extractFaceRegion(passportPhoto);
    
    if (!selfieFace.success) {
      return { matched: false, similarity: 0, reason: 'No face detected in your selfie. Please ensure your face is clearly visible.' };
    }
    
    if (!passportFace.success) {
      return { matched: false, similarity: 0, reason: 'No face detected in passport photo. Please upload a clear photo.' };
    }
    
    // Compare the face regions using image similarity
    const similarity = await calculateImageSimilarity(selfieFace.faceData, passportFace.faceData);
    const matched = similarity >= 0.65;
    
    console.log(`[FACE] Similarity: ${(similarity * 100).toFixed(1)}%, Match: ${matched}`);
    
    return {
      matched: matched,
      similarity: similarity,
      reason: matched ? 'Faces match' : `Faces do not match (${Math.round(similarity * 100)}% similarity, need 65%)`
    };
    
  } catch (err) {
    console.error('[FACE] Comparison error:', err);
    return { matched: false, similarity: 0, reason: 'Face comparison failed. Please try again.' };
  }
}

// ============================================
// CALCULATE IMAGE SIMILARITY (Perceptual Hash)
// ============================================

async function calculateImageSimilarity(img1Base64, img2Base64) {
  return new Promise((resolve) => {
    // Load both images
    const img1 = new Image();
    const img2 = new Image();
    
    let loadedCount = 0;
    let img1Data = null;
    let img2Data = null;
    
    function checkComplete() {
      loadedCount++;
      if (loadedCount === 2) {
        // Calculate histogram similarity
        const similarity = compareHistograms(img1Data, img2Data);
        resolve(similarity);
      }
    }
    
    img1.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 100;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img1, 0, 0, 100, 100);
      img1Data = ctx.getImageData(0, 0, 100, 100).data;
      checkComplete();
    };
    
    img2.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 100;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img2, 0, 0, 100, 100);
      img2Data = ctx.getImageData(0, 0, 100, 100).data;
      checkComplete();
    };
    
    img1.src = img1Base64;
    img2.src = img2Base64;
  });
}

function compareHistograms(data1, data2) {
  let diff = 0;
  const length = Math.min(data1.length, data2.length);
  
  for (let i = 0; i < length; i++) {
    diff += Math.abs(data1[i] - data2[i]);
  }
  
  const maxDiff = 255 * length;
  const similarity = 1 - (diff / maxDiff);
  
  return Math.max(0, Math.min(1, similarity));
}

// ============================================
// SETUP PASSPORT UPLOAD
// ============================================

function setupPassportUpload() {
  const uploadBtn = document.getElementById('upload-passport-btn');
  const fileInput = document.getElementById('passport-photo');
  const preview = document.getElementById('passport-preview');
  
  if (!uploadBtn) return;
  
  uploadBtn.onclick = () => fileInput.click();
  
  fileInput.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    if (!file.type.startsWith('image/')) {
      alert('Please upload an image file');
      return;
    }
    
    if (file.size > 2 * 1024 * 1024) {
      alert('File too large. Maximum 2MB');
      return;
    }
    
    const reader = new FileReader();
    reader.onload = async (ev) => {
      uploadedPassportPhoto = ev.target.result;
      preview.innerHTML = `<img src="${uploadedPassportPhoto}" style="width: 100%; height: 100%; object-fit: cover;">`;
      
      // Verify face in passport photo
      const faceCheck = await detectFaceInImage(uploadedPassportPhoto);
      if (!faceCheck.detected) {
        alert('No face detected in the passport photo. Please upload a clear photo with your face visible.');
        uploadedPassportPhoto = null;
        preview.innerHTML = '<i class="fas fa-camera" style="font-size: 32px; color: var(--text4);"></i>';
      }
    };
    reader.readAsDataURL(file);
  };
}

// ============================================
// CAPTURE LIVE SELFIE
// ============================================

async function captureLiveSelfie() {
  console.log('[REG] Capturing live selfie');
  
  return new Promise((resolve, reject) => {
    const modalContent = `
      <div style="text-align: center;">
        <div class="inner-panel" style="margin-bottom: 15px; background: var(--amber-s);">
          <p><strong><i class="fas fa-camera"></i> Take a Live Selfie</strong></p>
          <p>Please look at the camera. Your face will be compared with your passport photo.</p>
        </div>
        <div id="selfie-container" style="width: 280px; height: 280px; margin: 0 auto; background: #000; border-radius: 12px; overflow: hidden; position: relative;">
          <video id="selfie-video" autoplay playsinline style="width: 100%; height: 100%; object-fit: cover;"></video>
          <div id="selfie-timer" style="position: absolute; bottom: 20px; left: 0; right: 0; text-align: center; color: white; background: rgba(0,0,0,0.6); padding: 8px; font-size: 24px;"></div>
        </div>
        <div id="selfie-status" style="margin-top: 15px; padding: 10px; border-radius: 8px;"></div>
      </div>
    `;
    
    MODAL.alert('Take a Selfie', modalContent, {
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
          
          statusDiv.innerHTML = 'Photo captured! Verifying...';
          
          // Verify face in selfie
          detectFaceInImage(photo).then(faceCheck => {
            if (!faceCheck.detected) {
              statusDiv.innerHTML = 'No face detected. Please try again.';
              setTimeout(() => {
                MODAL.close();
                reject(new Error('No face detected in selfie. Please ensure your face is visible.'));
              }, 1500);
            } else {
              setTimeout(() => {
                MODAL.close();
                resolve(photo);
              }, 500);
            }
          });
        }
      }, 1000);
    }).catch(err => {
      console.error('[REG] Camera error:', err);
      statusDiv.innerHTML = 'Camera access denied';
      reject(new Error('Camera access required for registration'));
    });
  });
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
// CREATE ACCOUNT
// ============================================

async function createAccount(studentData, password, passportPhoto, selfiePhoto) {
  console.log('[REG] Creating account for:', studentData.studentId);
  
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
  
  const deviceFingerprint = await generateDeviceFingerprint();
  const sanitizedFingerprint = sanitizeFirebaseKey(deviceFingerprint);
  
  const studentRecord = {
    studentId: studentData.studentId,
    name: studentData.name,
    programme: studentData.programme,
    level: studentData.level,
    email: studentData.email,
    phone: studentData.phone || '',
    
    profilePicture: passportPhoto,
    selfiePhoto: selfiePhoto,
    
    photoSource: 'passport_upload',
    photoVerified: true,
    photoVerifiedAt: Date.now(),
    
    verificationStatus: 'verified',
    
    pwHash: UI.hashPw(password),
    registeredAt: Date.now(),
    active: true,
    createdAt: Date.now(),
    firebaseUid: userCredential.user.uid,
    primaryDeviceFingerprint: sanitizedFingerprint,
    devices: {},
    enrolledCourses: [],
    
    registrationMethod: 'passport_photo',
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
  
  await firebase.database().ref(`userRoles/${userCredential.user.uid}`).set({
    role: 'student',
    entityId: studentData.studentId,
    email: studentData.email,
    createdAt: Date.now(),
    registrationMethod: 'passport_photo'
  });
  
  return userCredential;
}

// ============================================
// MAIN REGISTRATION FUNCTION
// ============================================

async function registerWithPassportPhoto() {
  console.log('[REG] Starting passport photo registration');
  
  const alertDiv = document.getElementById('ss-alert');
  if (alertDiv) {
    alertDiv.innerHTML = '';
    alertDiv.className = 'alert';
    alertDiv.style.display = 'none';
  }
  
  // Get form values
  const studentId = document.getElementById('ss-id')?.value.trim().toUpperCase();
  const name = document.getElementById('ss-name')?.value.trim();
  const email = document.getElementById('ss-email')?.value.trim().toLowerCase();
  const programme = document.getElementById('ss-programme')?.value.trim();
  const level = parseInt(document.getElementById('ss-level')?.value);
  const phone = document.getElementById('ss-phone')?.value.trim();
  const password = document.getElementById('ss-pass')?.value;
  const password2 = document.getElementById('ss-pass2')?.value;
  
  // Validation
  if (!studentId || !name || !email || !programme || !password) {
    UI.setAlert('ss-alert', 'Please fill all required fields');
    return;
  }
  
  if (!email.endsWith('@st.ug.edu.gh') && !email.endsWith('@ug.edu.gh')) {
    UI.setAlert('ss-alert', 'Please use a valid UG email address (@st.ug.edu.gh or @ug.edu.gh)');
    return;
  }
  
  if (password.length < 8) {
    UI.setAlert('ss-alert', 'Password must be at least 8 characters');
    return;
  }
  
  if (password !== password2) {
    UI.setAlert('ss-alert', 'Passwords do not match');
    return;
  }
  
  if (!uploadedPassportPhoto) {
    UI.setAlert('ss-alert', 'Please upload a passport photo');
    return;
  }
  
  if (!capturedSelfie) {
    UI.setAlert('ss-alert', 'Please take a selfie');
    return;
  }
  
  const btn = document.getElementById('ss-btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span> Verifying identity...';
  
  try {
    // Step 1: Compare selfie with passport photo
    const comparison = await compareFaces(capturedSelfie, uploadedPassportPhoto);
    
    if (!comparison.matched) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-user-plus"></i> Create Account';
      UI.setAlert('ss-alert', `Face verification failed: ${comparison.reason}`);
      return;
    }
    
    // Step 2: Create account
    await createAccount({
      studentId, name, email, programme, level, phone
    }, password, uploadedPassportPhoto, capturedSelfie);
    
    await MODAL.success(
      'Registration Complete!',
      `<div style="text-align: center;">
         <div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-check-circle" style="color: var(--teal);"></i></div>
         <p><strong>Welcome, ${name}!</strong></p>
         <p>Your account has been created successfully.</p>
         <p>Your passport photo will be used for daily check-in verification.</p>
         <p>You can now log in and check in to sessions.</p>
       </div>`
    );
    
    APP.goTo('student-login');
    
  } catch (err) {
    console.error('[REG] Error:', err);
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-user-plus"></i> Create Account';
    UI.setAlert('ss-alert', err.message);
  }
}

// ============================================
// INITIALIZE
// ============================================

document.addEventListener('DOMContentLoaded', () => {
  console.log('[REG] Initializing registration form');
  setupPassportUpload();
  
  const captureBtn = document.getElementById('capture-selfie-btn');
  if (captureBtn) {
    captureBtn.onclick = async () => {
      try {
        const selfie = await captureLiveSelfie();
        capturedSelfie = selfie;
        const preview = document.getElementById('selfie-preview');
        preview.innerHTML = `<img src="${selfie}" style="width: 100%; height: 100%; object-fit: cover;">`;
      } catch (err) {
        alert(err.message);
      }
    };
  }
});

// Make function available globally
window.registerWithPassportPhoto = registerWithPassportPhoto;
