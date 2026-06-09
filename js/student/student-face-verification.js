/* student-face-verification.js — Real Face Verification (Face-api.js) */
'use strict';

const STUDENT_FACE_VERIFY = (() => {
  
  let cameraStream = null;
  let modelsLoaded = false;
  let loadingPromise = null;
  
  const CONFIG = {
    SIMILARITY_THRESHOLD: 0.80,
    CAPTURE_DURATION_MS: 2000
  };
  
  // ============================================
  // LOAD FACE-API MODELS
  // ============================================
  
  async function loadFaceModels() {
    if (modelsLoaded) return true;
    
    // Return existing promise if already loading
    if (loadingPromise) return loadingPromise;
    
    loadingPromise = new Promise(async (resolve, reject) => {
      console.log('[FACE] Loading face-api.js...');
      
      // Wait for faceapi to be available
      if (typeof faceapi === 'undefined') {
        console.log('[FACE] Waiting for face-api.js library...');
        let attempts = 0;
        const maxAttempts = 50;
        
        const checkInterval = setInterval(() => {
          attempts++;
          if (typeof faceapi !== 'undefined') {
            clearInterval(checkInterval);
            console.log('[FACE] face-api.js loaded');
            loadModelsInternal().then(resolve).catch(reject);
          } else if (attempts >= maxAttempts) {
            clearInterval(checkInterval);
            reject(new Error('face-api.js failed to load. Please refresh the page.'));
          }
        }, 200);
      } else {
        await loadModelsInternal();
        resolve();
      }
    });
    
    return loadingPromise;
  }
  
  async function loadModelsInternal() {
    // Use CDN for models
    const MODEL_URL = 'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/models';
    
    console.log('[FACE] Loading face detection models...');
    
    await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
    await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
    await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
    
    modelsLoaded = true;
    console.log('[FACE] Models loaded successfully');
  }
  
  // ============================================
  // DETECT AND COMPARE FACES
  // ============================================
  
  async function detectFace(imageElement) {
    await loadFaceModels();
    
    try {
      const detection = await faceapi.detectSingleFace(imageElement, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks()
        .withFaceDescriptor();
      
      if (!detection) {
        return { detected: false, reason: 'No face detected' };
      }
      
      return {
        detected: true,
        descriptor: detection.descriptor,
        confidence: detection.detection.score
      };
    } catch (err) {
      console.error('[FACE] Detection error:', err);
      return { detected: false, reason: err.message };
    }
  }
  
  async function loadImageAsElement(imageBase64) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = imageBase64;
    });
  }
  
  async function compareFaces(liveImageBase64, storedImageBase64) {
    console.log('[FACE] Comparing faces');
    
    await loadFaceModels();
    
    try {
      const liveImg = await loadImageAsElement(liveImageBase64);
      const storedImg = await loadImageAsElement(storedImageBase64);
      
      const liveDetection = await faceapi.detectSingleFace(liveImg, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks()
        .withFaceDescriptor();
      
      const storedDetection = await faceapi.detectSingleFace(storedImg, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks()
        .withFaceDescriptor();
      
      if (!liveDetection) {
        return { matched: false, similarity: 0, reason: 'No face detected in live photo. Please ensure your face is visible.' };
      }
      
      if (!storedDetection) {
        return { matched: false, similarity: 0, reason: 'No face detected in registered photo. Please contact your lecturer.' };
      }
      
      // Calculate Euclidean distance between face descriptors
      const distance = faceapi.euclideanDistance(liveDetection.descriptor, storedDetection.descriptor);
      
      // Convert distance to similarity (0-1). Lower distance = more similar
      // Typical threshold: distance < 0.6 means same person
      const similarity = Math.max(0, Math.min(1, 1 - distance / 1.5));
      const matched = similarity >= CONFIG.SIMILARITY_THRESHOLD;
      
      console.log(`[FACE] Distance: ${distance.toFixed(4)}, Similarity: ${(similarity * 100).toFixed(1)}%, Match: ${matched}`);
      
      return {
        matched: matched,
        similarity: similarity,
        distance: distance,
        reason: matched ? 'Faces match' : `Faces do not match (${Math.round(similarity * 100)}% similarity, need ${CONFIG.SIMILARITY_THRESHOLD * 100}%)`
      };
      
    } catch (err) {
      console.error('[FACE] Comparison error:', err);
      return { matched: false, similarity: 0, reason: 'Face comparison failed. Please try again.' };
    }
  }
  
  // ============================================
  // CAPTURE PHOTO FROM VIDEO
  // ============================================
  
  function capturePhotoFromVideo(videoElement) {
    const canvas = document.createElement('canvas');
    canvas.width = videoElement.videoWidth;
    canvas.height = videoElement.videoHeight;
    const context = canvas.getContext('2d');
    context.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  }
  
  // ============================================
  // VERIFY FACE DURING CHECK-IN
  // ============================================
  
  async function verifyFace(storedPhotoBase64) {
    console.log('[FACE] Starting face verification');
    
    if (!storedPhotoBase64) {
      return { verified: false, reason: 'No registered photo found. Please contact your lecturer.' };
    }
    
    return new Promise((resolve, reject) => {
      const modalContent = `
        <div style="text-align: center;">
          <div class="inner-panel" style="margin-bottom: 15px; background: var(--amber-s);">
            <p><strong><i class="fas fa-camera"></i> Face Verification Required</strong></p>
            <p>Please look at the camera to verify your identity.</p>
            <p class="note">Make sure your face is clearly visible and well-lit.</p>
          </div>
          <div id="face-container" style="width: 280px; height: 280px; margin: 0 auto; background: #000; border-radius: 12px; overflow: hidden; position: relative;">
            <video id="face-video" autoplay playsinline style="width: 100%; height: 100%; object-fit: cover;"></video>
            <div id="face-guide" style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 180px; height: 180px; border: 2px dashed var(--teal); border-radius: 50%; pointer-events: none;"></div>
            <div id="face-timer" style="position: absolute; bottom: 10px; left: 0; right: 0; text-align: center; color: white; background: rgba(0,0,0,0.6); padding: 5px; font-size: 20px; font-weight: bold;"></div>
          </div>
          <div id="face-status" style="margin-top: 15px; padding: 10px; border-radius: 8px;">
            <i class="fas fa-spinner fa-pulse"></i> Initializing camera...
          </div>
          <div id="face-similarity" style="margin-top: 10px; font-size: 12px; display: none;">
            Match confidence: <span id="face-similarity-value">0</span>%
          </div>
        </div>
      `;
      
      MODAL.alert('Face Verification', modalContent, {
        icon: '<i class="fas fa-camera"></i>',
        btnLabel: 'Cancel',
        width: '450px'
      });
      
      const video = document.getElementById('face-video');
      const timerDiv = document.getElementById('face-timer');
      const statusDiv = document.getElementById('face-status');
      const similarityDiv = document.getElementById('face-similarity');
      const similarityValue = document.getElementById('face-similarity-value');
      
      if (!video) {
        reject(new Error('Could not initialize camera'));
        return;
      }
      
      let capturedPhoto = null;
      let stream = null;
      
      navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 480 }, facingMode: 'user' }
      }).then(async (mediaStream) => {
        stream = mediaStream;
        cameraStream = stream;
        video.srcObject = stream;
        await video.play();
        
        statusDiv.innerHTML = '<i class="fas fa-camera"></i> Ready. Capturing in 3...';
        
        let countdown = 3;
        timerDiv.textContent = countdown;
        
        const interval = setInterval(() => {
          countdown--;
          timerDiv.textContent = countdown > 0 ? countdown : 'Click!';
          
          if (countdown <= 0) {
            clearInterval(interval);
            
            capturedPhoto = capturePhotoFromVideo(video);
            
            if (stream) {
              stream.getTracks().forEach(track => track.stop());
              cameraStream = null;
            }
            
            statusDiv.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> Verifying face...';
            
            // Perform actual face comparison
            compareFaces(capturedPhoto, storedPhotoBase64).then(result => {
              similarityValue.textContent = Math.round(result.similarity * 100);
              similarityDiv.style.display = 'block';
              
              if (result.matched) {
                statusDiv.innerHTML = `<i class="fas fa-check-circle"></i> Face verified! (${Math.round(result.similarity * 100)}% match)`;
                statusDiv.style.background = 'var(--teal-s)';
                statusDiv.style.color = 'var(--teal)';
                setTimeout(() => {
                  MODAL.close();
                  resolve({ verified: true, similarity: result.similarity });
                }, 1000);
              } else {
                statusDiv.innerHTML = `<i class="fas fa-times-circle"></i> Verification failed (${Math.round(result.similarity * 100)}% match)`;
                statusDiv.style.background = 'var(--danger-s)';
                statusDiv.style.color = 'var(--danger-t)';
                setTimeout(() => {
                  MODAL.close();
                  resolve({ 
                    verified: false, 
                    similarity: result.similarity, 
                    reason: result.reason 
                  });
                }, 1500);
              }
            }).catch((err) => {
              console.error('[FACE] Verification error:', err);
              statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Verification failed';
              statusDiv.style.background = 'var(--danger-s)';
              setTimeout(() => {
                MODAL.close();
                resolve({ verified: false, reason: 'Face verification failed. Please try again.' });
              }, 1500);
            });
          }
        }, 1000);
      }).catch((err) => {
        console.error('[FACE] Camera error:', err);
        statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Camera access denied';
        statusDiv.style.background = 'var(--danger-s)';
        reject(new Error('Camera access required for face verification'));
      });
    });
  }
  
  // ============================================
  // STOP CAMERA
  // ============================================
  
  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      cameraStream = null;
    }
  }
  
  // ============================================
  // CHECK CAMERA PERMISSION
  // ============================================
  
  async function checkCameraPermission() {
    try {
      const permissionStatus = await navigator.permissions.query({ name: 'camera' });
      return {
        state: permissionStatus.state,
        canRequest: permissionStatus.state !== 'denied'
      };
    } catch (err) {
      return { state: 'unknown', canRequest: true };
    }
  }
  
  // ============================================
  // EXPORTS
  // ============================================
  
  return {
    verifyFace,
    stopCamera,
    checkCameraPermission,
    loadFaceModels,
    CONFIG
  };
})();

window.STUDENT_FACE_VERIFY = STUDENT_FACE_VERIFY;
console.log('[STUDENT_FACE_VERIFY] Module loaded with real face verification');
