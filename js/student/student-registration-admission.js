/* student-registration-admission.js — Admission Letter Registration with PDF.js */
'use strict';

const STUDENT_REG_ADMISSION = (() => {
  
  // ============================================
  // PDF.js LOADING - Guaranteed to work
  // ============================================
  
  let pdfjsReady = false;
  let pdfjsPromise = null;
  
  function waitForPDFJS() {
    // If already ready, return resolved promise
    if (pdfjsReady && typeof pdfjsLib !== 'undefined' && pdfjsLib.getDocument) {
      return Promise.resolve(true);
    }
    
    // If already loading, return existing promise
    if (pdfjsPromise) {
      return pdfjsPromise;
    }
    
    // Start loading
    pdfjsPromise = new Promise((resolve, reject) => {
      console.log('[ADMISSION] Loading PDF.js library...');
      
      // Check if already loaded by another method
      if (typeof pdfjsLib !== 'undefined' && pdfjsLib.getDocument) {
        console.log('[ADMISSION] PDF.js already loaded');
        pdfjsReady = true;
        resolve(true);
        return;
      }
      
      // Load PDF.js from CDN
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js';
      script.onload = () => {
        console.log('[ADMISSION] PDF.js script loaded, waiting for initialization...');
        
        // Small delay to ensure library is fully initialized
        setTimeout(() => {
          if (typeof pdfjsLib !== 'undefined' && pdfjsLib.getDocument) {
            // Set worker source
            pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
            pdfjsReady = true;
            console.log('[ADMISSION] PDF.js ready');
            resolve(true);
          } else {
            reject(new Error('PDF.js library not properly initialized'));
          }
        }, 500);
      };
      script.onerror = () => {
        console.error('[ADMISSION] Failed to load PDF.js');
        reject(new Error('Failed to load PDF.js library. Please check your internet connection.'));
      };
      document.head.appendChild(script);
    });
    
    return pdfjsPromise;
  }
  
  // ============================================
  // UG ADMISSION LETTER PATTERNS
  // ============================================
  
  const PATTERNS = {
    studentId: [
      /Student\s+Identification\s+Number\s*\(ID\)\s+is\s+(\d{7,10})/i,
      /ID\s+is\s+(\d{7,10})/i,
      /INDEX\s+NUMBER:\s*(\d{7,10})/i,
      /Student\s+ID:\s*(\d{7,10})/i
    ],
    
    maleName: [
      /MR\.\s*([A-Z]+\s+[A-Z]+\s+[A-Z]+)/i,
      /MR\.([A-Z]+\s+[A-Z]+\s+[A-Z]+)/i
    ],
    
    femaleName: [
      /MS\.\s*([A-Z]+\s+[A-Z]+(?:\s+[A-Z]+)?)/i,
      /MS\.([A-Z]+\s+[A-Z]+(?:\s+[A-Z]+)?)/i,
      /MRS\.\s*([A-Z]+\s+[A-Z]+(?:\s+[A-Z]+)?)/i,
      /MRS\.([A-Z]+\s+[A-Z]+(?:\s+[A-Z]+)?)/i,
      /MISS\.\s*([A-Z]+\s+[A-Z]+)/i,
      /MISS\.([A-Z]+\s+[A-Z]+)/i
    ],
    
    genericName: [
      /([A-Z]{2,}\s+[A-Z]{2,}\s+[A-Z]{2,})/i,
      /([A-Z]{2,}\s+[A-Z]{2,})/i
    ],
    
    title: [
      /(MR|MS|MRS|MISS)\./i
    ],
    
    email: [
      /([a-zA-Z0-9._%+-]+@st\.ug\.edu\.gh)/i,
      /([a-zA-Z0-9._%+-]+@ug\.edu\.gh)/i
    ],
    
    programme: [
      /BACHELOR\s+OF\s+SCIENCE\s+\(([^)]+)\)/i,
      /BACHELOR\s+OF\s+ARTS\s+\(([^)]+)\)/i,
      /BACHELOR\s+OF\s+LAWS\s+\(([^)]+)\)/i,
      /BACHELOR\s+OF\s+SCIENCE/i,
      /BACHELOR\s+OF\s+ARTS/i
    ],
    
    academicYear: [
      /(\d{4}\/\d{4})\s+academic\s+year/i,
      /for the\s+(\d{4}\/\d{4})/i
    ],
    
    college: [
      /College\s+of\s+([A-Za-z\s&]+?),/i,
      /COLLEGE\s+OF\s+([A-Za-z\s&]+)/i
    ]
  };
  
  // ============================================
  // EXTRACT NAME AND GENDER
  // ============================================
  
  function extractNameAndGender(text) {
    console.log('[ADMISSION] Extracting name and gender');
    
    let result = {
      name: null,
      title: null,
      gender: null,
      rawName: null
    };
    
    // Extract title
    const titleMatch = text.match(PATTERNS.title);
    if (titleMatch) {
      result.title = titleMatch[1].toUpperCase();
      if (result.title === 'MR') {
        result.gender = 'Male';
      } else if (result.title === 'MS' || result.title === 'MRS' || result.title === 'MISS') {
        result.gender = 'Female';
      }
    }
    
    // Extract male name
    for (const pattern of PATTERNS.maleName) {
      const match = text.match(pattern);
      if (match) {
        result.rawName = match[1];
        if (!result.gender) result.gender = 'Male';
        if (!result.title) result.title = 'MR';
        break;
      }
    }
    
    // Extract female name
    if (!result.rawName) {
      for (const pattern of PATTERNS.femaleName) {
        const match = text.match(pattern);
        if (match) {
          result.rawName = match[1];
          if (!result.gender) result.gender = 'Female';
          break;
        }
      }
    }
    
    // Fallback to generic name
    if (!result.rawName) {
      for (const pattern of PATTERNS.genericName) {
        const match = text.match(pattern);
        if (match) {
          result.rawName = match[1];
          break;
        }
      }
    }
    
    // Clean and format name
    if (result.rawName) {
      let cleanName = result.rawName.replace(/\s+/g, ' ').trim();
      cleanName = cleanName.split(' ').map(word => {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      }).join(' ');
      result.name = cleanName;
    }
    
    console.log('[ADMISSION] Extracted name:', result.name, 'Gender:', result.gender);
    return result;
  }
  
  // ============================================
  // EXTRACT DATA FROM TEXT
  // ============================================
  
  function extractFromText(fullText) {
    console.log('[ADMISSION] Extracting data from text, length:', fullText.length);
    
    const extractedData = {
      source: 'admission_letter',
      extractedAt: Date.now()
    };
    
    // Extract Student ID
    for (const pattern of PATTERNS.studentId) {
      const match = fullText.match(pattern);
      if (match) {
        extractedData.studentId = match[1];
        break;
      }
    }
    
    // Extract Name and Gender
    const nameInfo = extractNameAndGender(fullText);
    extractedData.name = nameInfo.name;
    extractedData.title = nameInfo.title;
    extractedData.gender = nameInfo.gender;
    
    // Extract Email
    for (const pattern of PATTERNS.email) {
      const match = fullText.match(pattern);
      if (match) {
        extractedData.email = match[1];
        break;
      }
    }
    
    // Extract Programme
    for (const pattern of PATTERNS.programme) {
      const match = fullText.match(pattern);
      if (match) {
        extractedData.programme = match[1] || match[0];
        extractedData.programme = extractedData.programme.replace(/[^A-Za-z\s&()]/g, '').trim();
        break;
      }
    }
    
    // Extract Academic Year
    for (const pattern of PATTERNS.academicYear) {
      const match = fullText.match(pattern);
      if (match) {
        extractedData.academicYear = match[1];
        break;
      }
    }
    
    // Extract College
    for (const pattern of PATTERNS.college) {
      const match = fullText.match(pattern);
      if (match) {
        extractedData.college = match[1];
        break;
      }
    }
    
    extractedData.level = 100;
    
    console.log('[ADMISSION] Extracted:', {
      studentId: extractedData.studentId,
      name: extractedData.name,
      email: extractedData.email,
      programme: extractedData.programme
    });
    
    return extractedData;
  }
  
  // ============================================
  // EXTRACT FROM PDF FILE (with retry)
  // ============================================
  
  async function extractFromPDF(file) {
    console.log('[ADMISSION] Extracting from PDF file:', file.name);
    
    // Wait for PDF.js to be fully loaded
    await waitForPDFJS();
    
    // Double-check PDF.js is ready
    if (typeof pdfjsLib === 'undefined' || !pdfjsLib.getDocument) {
      throw new Error('PDF.js library not available. Please refresh and try again.');
    }
    
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      
      reader.onload = async (e) => {
        try {
          const typedarray = new Uint8Array(e.target.result);
          console.log('[ADMISSION] PDF loaded, size:', typedarray.length, 'bytes');
          
          // Load PDF document
          const loadingTask = pdfjsLib.getDocument(typedarray);
          const pdf = await loadingTask.promise;
          console.log('[ADMISSION] PDF loaded, pages:', pdf.numPages);
          
          let fullText = '';
          
          // Extract text from each page
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map(item => item.str).join(' ');
            fullText += pageText + '\n';
            console.log('[ADMISSION] Page', i, 'extracted, text length:', pageText.length);
          }
          
          console.log('[ADMISSION] Total extracted text length:', fullText.length);
          
          // Parse the extracted text
          const extractedData = extractFromText(fullText);
          resolve(extractedData);
          
        } catch (err) {
          console.error('[ADMISSION] PDF extraction error:', err);
          reject(err);
        }
      };
      
      reader.onerror = () => {
        console.error('[ADMISSION] FileReader error');
        reject(new Error('Failed to read PDF file'));
      };
      
      reader.readAsArrayBuffer(file);
    });
  }
  
  // ============================================
  // SHOW MANUAL ENTRY FORM
  // ============================================
  
  function showManualForm(resolve, reject, existingData = {}) {
    const manualContent = `
      <div style="text-align: left;">
        <div class="inner-panel" style="margin-bottom: 15px; background: var(--amber-s);">
          <p><strong><i class="fas fa-edit"></i> Enter Details Manually</strong></p>
          <p>Could not extract data automatically. Please enter your details manually.</p>
        </div>
        <div class="field"><label class="fl">Student ID</label><input type="text" id="manual-student-id" class="fi" placeholder="e.g., 10967696" value="${existingData.studentId || ''}"></div>
        <div class="field"><label class="fl">Full Name</label><input type="text" id="manual-name" class="fi" placeholder="Your full name" value="${existingData.name || ''}"></div>
        <div class="two-col">
          <div class="field"><label class="fl">Title</label><select id="manual-title" class="fi"><option value="Mr">Mr</option><option value="Ms">Ms</option><option value="Mrs">Mrs</option></select></div>
          <div class="field"><label class="fl">Gender</label><select id="manual-gender" class="fi"><option value="Male">Male</option><option value="Female">Female</option></select></div>
        </div>
        <div class="field"><label class="fl">Email</label><input type="email" id="manual-email" class="fi" placeholder="student@st.ug.edu.gh" value="${existingData.email || ''}"></div>
        <div class="field"><label class="fl">Programme</label><input type="text" id="manual-programme" class="fi" placeholder="Your programme" value="${existingData.programme || ''}"></div>
        <div class="field"><label class="fl">College</label><input type="text" id="manual-college" class="fi" placeholder="Your college" value="${existingData.college || ''}"></div>
        <div class="field"><label class="fl">Level</label><select id="manual-level" class="fi"><option value="100">100</option><option value="200">200</option><option value="300">300</option><option value="400">400</option></select></div>
        <button class="btn btn-ug" id="submit-manual" style="margin-top: 15px;">Continue</button>
      </div>
    `;
    
    MODAL.alert('Enter Details Manually', manualContent, {
      icon: '<i class="fas fa-edit"></i>',
      confirmLabel: 'Cancel',
      width: '550px'
    });
    
    document.getElementById('submit-manual').onclick = () => {
      const data = {
        studentId: document.getElementById('manual-student-id')?.value.trim(),
        name: document.getElementById('manual-name')?.value.trim(),
        title: document.getElementById('manual-title')?.value,
        gender: document.getElementById('manual-gender')?.value,
        email: document.getElementById('manual-email')?.value.trim(),
        programme: document.getElementById('manual-programme')?.value.trim(),
        college: document.getElementById('manual-college')?.value.trim(),
        level: parseInt(document.getElementById('manual-level')?.value) || 100,
        source: 'manual_entry'
      };
      
      if (data.studentId && data.name && data.email) {
        MODAL.close();
        resolve(data);
      } else {
        alert('Please fill all required fields (Student ID, Name, Email)');
      }
    };
  }
  
  // ============================================
  // CAPTURE SELFIE
  // ============================================
  
  async function captureSelfie() {
    console.log('[ADMISSION] Capturing selfie');
    
    return new Promise((resolve, reject) => {
      const modalContent = `
        <div style="text-align: center;">
          <div class="inner-panel" style="margin-bottom: 15px; background: var(--amber-s);">
            <p><strong><i class="fas fa-camera"></i> Take a Selfie</strong></p>
            <p>Please look at the camera. This photo will be your profile picture.</p>
          </div>
          <div id="selfie-container" style="width: 280px; height: 280px; margin: 0 auto; background: #000; border-radius: 12px; overflow: hidden; position: relative;">
            <video id="selfie-video" autoplay playsinline style="width: 100%; height: 100%; object-fit: cover;"></video>
            <div id="selfie-timer" style="position: absolute; bottom: 20px; left: 0; right: 0; text-align: center; color: white; background: rgba(0,0,0,0.6); padding: 8px; font-size: 24px; font-weight: bold;"></div>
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
        
        statusDiv.innerHTML = '<i class="fas fa-camera"></i> Ready. Capturing in 3...';
        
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
            
            statusDiv.innerHTML = '<i class="fas fa-check-circle"></i> Photo captured!';
            setTimeout(() => {
              MODAL.close();
              resolve(photo);
            }, 1000);
          }
        }, 1000);
      }).catch(err => {
        console.error('[ADMISSION] Camera error:', err);
        statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Camera access denied';
        reject(new Error('Camera access required for registration'));
      });
    });
  }
  
  // ============================================
  // PROMPT FOR PASSWORD
  // ============================================
  
  async function promptForPassword() {
    console.log('[ADMISSION] Prompting for password');
    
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
  // CREATE ACCOUNT
  // ============================================
  
  async function createAccount(studentData, password, selfiePhoto) {
    console.log('[ADMISSION] Creating account for:', studentData.studentId);
    
    // Check if student already exists
    const existing = await DB.STUDENTS.byStudentId(studentData.studentId);
    if (existing) {
      throw new Error('A student with this ID already exists. Please login instead.');
    }
    
    // Create Firebase Auth user
    let userCredential;
    try {
      userCredential = await firebase.auth().createUserWithEmailAndPassword(studentData.email, password);
      await userCredential.user.updateProfile({ displayName: studentData.name || studentData.studentId });
    } catch (authError) {
      if (authError.code === 'auth/email-already-in-use') {
        throw new Error('This email is already registered. Please login.');
      }
      throw authError;
    }
    
    // Generate device fingerprint
    const deviceFingerprint = await STUDENT_CORE.generateDeviceFingerprint();
    const sanitizedFingerprint = STUDENT_CORE.sanitizeFirebaseKey(deviceFingerprint);
    
    // Calculate expiry date (30 days from now for temporary accounts)
    const tempExpiryDate = new Date();
    tempExpiryDate.setDate(tempExpiryDate.getDate() + 30);
    
    // Create student record
    const studentRecord = {
      studentId: studentData.studentId,
      name: studentData.name || `Student ${studentData.studentId}`,
      title: studentData.title || '',
      gender: studentData.gender || '',
      programme: studentData.programme || 'Not specified',
      level: studentData.level || 100,
      email: studentData.email,
      college: studentData.college || '',
      profilePicture: selfiePhoto,
      photoSource: 'admission_letter_selfie',
      verificationStatus: 'pending',
      tempAccountExpiry: tempExpiryDate.toISOString(),
      requiresIdCardVerification: true,
      pwHash: UI.hashPw(password),
      registeredAt: Date.now(),
      active: true,
      createdAt: Date.now(),
      firebaseUid: userCredential.user.uid,
      primaryDeviceFingerprint: sanitizedFingerprint,
      devices: {},
      enrolledCourses: [],
      registrationMethod: 'admission_letter',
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
      registrationMethod: 'admission_letter'
    });
    
    return userCredential;
  }
  
  // ============================================
  // MAIN REGISTRATION FUNCTION
  // ============================================
  
  async function uploadAndRegister() {
    console.log('[REG_ADMISSION] Starting admission letter registration');
    
    const alertDiv = document.getElementById('ss-alert');
    if (alertDiv) {
      alertDiv.innerHTML = '';
      alertDiv.className = 'alert';
      alertDiv.style.display = 'none';
    }
    
    try {
      // Step 1: Upload and parse PDF
      const extractedData = await uploadAndParsePDF();
      
      if (!extractedData || !extractedData.studentId) {
        throw new Error('Could not extract student data from admission letter');
      }
      
      // Step 2: Capture selfie
      const selfiePhoto = await captureSelfie();
      
      // Step 3: Create password
      const password = await promptForPassword();
      if (!password) throw new Error('Registration cancelled');
      
      // Step 4: Create account
      await createAccount(extractedData, password, selfiePhoto);
      
      // Step 5: Show success message
      const greeting = extractedData.gender === 'Female' ? 'Madam' : 'Sir';
      
      await MODAL.success(
        'Registration Complete!',
        `<div style="text-align: center;">
           <div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-check-circle" style="color: var(--teal);"></i></div>
           <p><strong>Welcome, ${greeting} ${extractedData.name || extractedData.studentId}!</strong></p>
           <p>Your account has been created using your admission letter.</p>
           <div class="inner-panel" style="margin-top: 15px; background: var(--amber-s);">
             <p><strong><i class="fas fa-id-card"></i> Next Step</strong></p>
             <p>When you receive your physical ID card, please verify your account to upgrade to full verification.</p>
           </div>
           <p>You can now log in and check in to sessions.</p>
         </div>`
      );
      
      APP.goTo('student-login');
      
    } catch (err) {
      console.error('[REG_ADMISSION] Error:', err);
      if (alertDiv) UI.setAlert('ss-alert', err.message);
      else alert(err.message);
    }
  }
  
  // ============================================
  // UPLOAD AND PARSE PDF (Modal)
  // ============================================
  
  async function uploadAndParsePDF() {
    console.log('[ADMISSION] Opening file upload dialog');
    
    return new Promise((resolve, reject) => {
      const modalContent = `
        <div style="text-align: center;">
          <div class="inner-panel" style="margin-bottom: 15px; background: var(--ug-l);">
            <p><strong><i class="fas fa-file-alt"></i> Upload Admission Letter</strong></p>
            <p>Upload your University of Ghana admission letter (PDF format).</p>
            <p class="note">The system will automatically extract your information.</p>
          </div>
          <div id="upload-area" style="border: 2px dashed var(--border); border-radius: 12px; padding: 30px; cursor: pointer;">
            <i class="fas fa-cloud-upload-alt" style="font-size: 48px; color: var(--ug);"></i>
            <p>Click or drag your admission letter PDF here</p>
            <input type="file" id="admission-file" accept=".pdf" style="display: none;">
          </div>
          <div id="extract-status" style="margin-top: 15px; padding: 10px; border-radius: 8px; display: none;"></div>
          <button class="btn btn-outline btn-sm" id="manual-entry-btn" style="margin-top: 15px;">Enter Details Manually</button>
        </div>
      `;
      
      MODAL.alert('Upload Admission Letter', modalContent, {
        icon: '<i class="fas fa-file-alt"></i>',
        btnLabel: 'Cancel',
        width: '550px'
      });
      
      const uploadArea = document.getElementById('upload-area');
      const fileInput = document.getElementById('admission-file');
      const statusDiv = document.getElementById('extract-status');
      
      const handleFile = async (file) => {
        if (!file) return;
        
        if (file.type !== 'application/pdf') {
          statusDiv.style.display = 'block';
          statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Please upload a PDF file.';
          statusDiv.style.background = 'var(--danger-s)';
          statusDiv.style.color = 'var(--danger-t)';
          return;
        }
        
        if (file.size > 5 * 1024 * 1024) {
          statusDiv.style.display = 'block';
          statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> File too large. Maximum 5MB.';
          statusDiv.style.background = 'var(--danger-s)';
          return;
        }
        
        statusDiv.style.display = 'block';
        statusDiv.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> Processing PDF...';
        statusDiv.style.background = 'var(--surface2)';
        statusDiv.style.color = 'var(--text)';
        
        try {
          const extractedData = await extractFromPDF(file);
          
          if (extractedData && extractedData.studentId) {
            statusDiv.innerHTML = '<i class="fas fa-check-circle"></i> Data extracted successfully!';
            statusDiv.style.background = 'var(--teal-s)';
            statusDiv.style.color = 'var(--teal)';
            
            // Show extracted data for confirmation
            const confirmContent = `
              <div class="two-col">
                <div class="field"><label class="fl">Student ID</label><input type="text" class="fi" value="${extractedData.studentId}" readonly></div>
                <div class="field"><label class="fl">Name</label><input type="text" class="fi" value="${extractedData.name || 'Not found'}" readonly></div>
              </div>
              <div class="field"><label class="fl">Email</label><input type="text" class="fi" value="${extractedData.email || 'Not found'}" readonly></div>
              <div class="field"><label class="fl">Programme</label><input type="text" class="fi" value="${extractedData.programme || 'Not found'}" readonly></div>
            `;
            
            const confirmed = await MODAL.confirm('Verify Extracted Data', confirmContent, {
              confirmLabel: 'Continue',
              cancelLabel: 'Edit Manually',
              width: '500px'
            });
            
            if (confirmed) {
              setTimeout(() => {
                MODAL.close();
                resolve(extractedData);
              }, 500);
            } else {
              showManualForm(resolve, reject, extractedData);
            }
          } else {
            statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Could not extract data. Please enter manually.';
            statusDiv.style.background = 'var(--danger-s)';
            showManualForm(resolve, reject);
          }
        } catch (err) {
          console.error('[ADMISSION] Parse error:', err);
          statusDiv.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Error processing PDF. Please enter manually.';
          statusDiv.style.background = 'var(--danger-s)';
          showManualForm(resolve, reject);
        }
      };
      
      uploadArea.onclick = () => fileInput.click();
      fileInput.onchange = (e) => handleFile(e.target.files[0]);
      
      uploadArea.ondragover = (e) => {
        e.preventDefault();
        uploadArea.style.borderColor = 'var(--teal)';
        uploadArea.style.background = 'var(--teal-s)';
      };
      
      uploadArea.ondragleave = () => {
        uploadArea.style.borderColor = 'var(--border)';
        uploadArea.style.background = 'transparent';
      };
      
      uploadArea.ondrop = (e) => {
        e.preventDefault();
        uploadArea.style.borderColor = 'var(--border)';
        uploadArea.style.background = 'transparent';
        const file = e.dataTransfer.files[0];
        if (file && file.type === 'application/pdf') handleFile(file);
      };
      
      const manualBtn = document.getElementById('manual-entry-btn');
      if (manualBtn) {
        manualBtn.onclick = () => showManualForm(resolve, reject);
      }
    });
  }
  
  return {
    uploadAndRegister
  };
})();

window.STUDENT_REG_ADMISSION = STUDENT_REG_ADMISSION;
console.log('[STUDENT_REG_ADMISSION] Module loaded');
