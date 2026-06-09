/* user-account.js — Universal User Account Management (No Profile Picture) */
'use strict';

const USER_ACCOUNT = (() => {
  let currentUser = null;

  async function init() {
    currentUser = await AUTH.getSession();
    if (!currentUser) return;
    console.log('[USER_ACCOUNT] Initialized for user:', currentUser.role, currentUser);
  }

  function getAvatarIcon(role) {
    switch(role) {
      case 'student': return '<i class="fas fa-user-graduate"></i>';
      case 'lecturer': return '<i class="fas fa-chalkboard-user"></i>';
      case 'ta': return '<i class="fas fa-users"></i>';
      case 'superAdmin': return '<i class="fas fa-shield-alt"></i>';
      case 'coAdmin': return '<i class="fas fa-user-tie"></i>';
      default: return '<i class="fas fa-user-circle"></i>';
    }
  }

  async function getUserData() {
    try {
      if (!currentUser) return null;
      if (currentUser.role === 'student') {
        const doc = await firebase.firestore().collection('students').doc(currentUser.studentId).get();
        return doc.exists ? { id: doc.id, ...doc.data() } : currentUser;
      } else if (currentUser.role === 'lecturer' || currentUser.role === 'ta') {
        const doc = await firebase.firestore().collection('lecs').doc(currentUser.id).get();
        return doc.exists ? { id: doc.id, ...doc.data() } : currentUser;
      } else if (currentUser.role === 'superAdmin') {
        const doc = await firebase.firestore().collection('users').doc('superadmin').get();
        return doc.exists ? { id: doc.id, ...doc.data() } : currentUser;
      } else if (currentUser.role === 'coAdmin') {
        const doc = await firebase.firestore().collection('cas').doc(currentUser.id).get();
        return doc.exists ? { id: doc.id, ...doc.data() } : currentUser;
      }
      return currentUser;
    } catch(e) {
      console.warn('[USER_ACCOUNT] Get user data error:', e);
      return currentUser;
    }
  }

  async function updateUserData(updateFields) {
    if (!currentUser) throw new Error('No user logged in');
    
    console.log('[USER_ACCOUNT] Updating user data:', updateFields);
    
    if (currentUser.role === 'student') {
      await firebase.firestore().collection('students').doc(currentUser.studentId).update(updateFields);
      const updatedStudent = await firebase.firestore().collection('students').doc(currentUser.studentId).get();
      if (updatedStudent.exists) {
        Object.assign(currentUser, updatedStudent.data());
      }
    } else if (currentUser.role === 'lecturer' || currentUser.role === 'ta') {
      await firebase.firestore().collection('lecs').doc(currentUser.id).update(updateFields);
      const updatedLec = await firebase.firestore().collection('lecs').doc(currentUser.id).get();
      if (updatedLec.exists) {
        Object.assign(currentUser, updatedLec.data());
      }
    } else if (currentUser.role === 'superAdmin') {
      const sa = await firebase.firestore().collection('users').doc('superadmin').get();
      if (sa.exists) {
        const updated = { ...sa.data(), ...updateFields };
        await firebase.firestore().collection('users').doc('superadmin').set(updated);
        Object.assign(currentUser, updated);
      }
    } else if (currentUser.role === 'coAdmin') {
      await firebase.firestore().collection('cas').doc(currentUser.id).update(updateFields);
      const updatedCA = await firebase.firestore().collection('cas').doc(currentUser.id).get();
      if (updatedCA.exists) {
        Object.assign(currentUser, updatedCA.data());
      }
    }
  }

  async function updateProfileName() {
    const newName = document.getElementById('profile-name-input')?.value.trim();
    if (!newName) {
      await MODAL.error('Error', 'Name cannot be empty.');
      return;
    }
    
    const confirmed = await MODAL.confirm('Update Name', `Change name to "${escapeHtml(newName)}"?`);
    if (!confirmed) return;
    
    MODAL.loading('Updating...');
    
    try {
      await updateUserData({ name: newName });
      
      const tbName = document.querySelector('.tb-user');
      if (tbName) tbName.textContent = newName;
      
      const lecturerSidebar = document.querySelector('#view-lecturer .sidebar-header h3');
      if (lecturerSidebar) lecturerSidebar.textContent = newName;
      
      const sadmSidebar = document.querySelector('#view-sadmin .sidebar-header h3');
      if (sadmSidebar) sadmSidebar.textContent = newName;
      
      const cadmSidebar = document.querySelector('#view-cadmin .sidebar-header h3');
      if (cadmSidebar) cadmSidebar.textContent = newName;
      
      const studentSidebar = document.getElementById('student-sidebar-name');
      if (studentSidebar) studentSidebar.innerHTML = `<i class="fas fa-user-graduate"></i> ${escapeHtml(newName)}`;
      
      MODAL.close();
      await MODAL.success('Updated', 'Name changed successfully.');
      await showProfile();
      
    } catch(err) {
      MODAL.close();
      await MODAL.error('Error', err.message);
    }
  }

  // ==================== CHANGE PASSWORD (FIXED) ====================
  
  async function showChangePassword() {
    const html = `
      <div>
        <div class="field">
          <label class="fl">Current Password</label>
          <div class="pw">
            <input type="password" id="change-current-password" class="fi" placeholder="Enter your current password">
            <button class="eye" onclick="UI.tgEye('change-current-password',this)"><i class="fas fa-eye"></i></button>
          </div>
        </div>
        <div class="field">
          <label class="fl">New Password</label>
          <div class="pw">
            <input type="password" id="change-new-password" class="fi" placeholder="Minimum 8 characters">
            <button class="eye" onclick="UI.tgEye('change-new-password',this)"><i class="fas fa-eye"></i></button>
          </div>
        </div>
        <div class="field">
          <label class="fl">Confirm New Password</label>
          <div class="pw">
            <input type="password" id="change-confirm-password" class="fi" placeholder="Confirm your new password">
            <button class="eye" onclick="UI.tgEye('change-confirm-password',this)"><i class="fas fa-eye"></i></button>
          </div>
        </div>
        <div class="password-requirements" style="font-size: 12px; color: var(--text3); margin-top: 10px; padding: 8px; background: var(--surface2); border-radius: 8px;">
          <p><strong>Password requirements:</strong></p>
          <ul style="margin-left: 20px;">
            <li id="req-length">At least 8 characters</li>
            <li id="req-upper">At least one uppercase letter (A-Z)</li>
            <li id="req-lower">At least one lowercase letter (a-z)</li>
            <li id="req-number">At least one number (0-9)</li>
          </ul>
        </div>
      </div>
    `;
    
    const result = await MODAL.confirm('Change Password', html, { 
      confirmLabel: 'Update Password', 
      cancelLabel: 'Cancel', 
      confirmCls: 'btn-ug', 
      width: '480px' 
    });
    
    if (!result) return;
    
    setTimeout(() => {
      const newPassInput = document.getElementById('change-new-password');
      if (newPassInput) {
        newPassInput.addEventListener('input', function() {
          const password = this.value;
          
          const lengthReq = document.getElementById('req-length');
          const upperReq = document.getElementById('req-upper');
          const lowerReq = document.getElementById('req-lower');
          const numberReq = document.getElementById('req-number');
          
          if (lengthReq) {
            lengthReq.style.color = password.length >= 8 ? 'var(--teal)' : 'var(--text3)';
            lengthReq.innerHTML = password.length >= 8 ? '✓ At least 8 characters' : '○ At least 8 characters';
          }
          if (upperReq) {
            const hasUpper = /[A-Z]/.test(password);
            upperReq.style.color = hasUpper ? 'var(--teal)' : 'var(--text3)';
            upperReq.innerHTML = hasUpper ? '✓ Uppercase letter' : '○ Uppercase letter';
          }
          if (lowerReq) {
            const hasLower = /[a-z]/.test(password);
            lowerReq.style.color = hasLower ? 'var(--teal)' : 'var(--text3)';
            lowerReq.innerHTML = hasLower ? '✓ Lowercase letter' : '○ Lowercase letter';
          }
          if (numberReq) {
            const hasNumber = /[0-9]/.test(password);
            numberReq.style.color = hasNumber ? 'var(--teal)' : 'var(--text3)';
            numberReq.innerHTML = hasNumber ? '✓ Number' : '○ Number';
          }
        });
      }
    }, 100);
    
    const currentPassword = document.getElementById('change-current-password')?.value;
    const newPassword = document.getElementById('change-new-password')?.value;
    const confirmPassword = document.getElementById('change-confirm-password')?.value;
    
    if (!currentPassword) {
      await MODAL.error('Error', 'Please enter your current password.');
      return;
    }
    
    if (!newPassword) {
      await MODAL.error('Error', 'Please enter a new password.');
      return;
    }
    
    if (newPassword.length < 8) {
      await MODAL.error('Error', 'New password must be at least 8 characters.');
      return;
    }
    
    const hasUpper = /[A-Z]/.test(newPassword);
    const hasLower = /[a-z]/.test(newPassword);
    const hasNumber = /[0-9]/.test(newPassword);
    
    if (!hasUpper || !hasLower || !hasNumber) {
      await MODAL.error('Error', 'Password must contain at least one uppercase letter, one lowercase letter, and one number.');
      return;
    }
    
    if (newPassword !== confirmPassword) {
      await MODAL.error('Error', 'New passwords do not match.');
      return;
    }
    
    MODAL.loading('Verifying and updating password...');
    
    try {
      const firebaseUser = firebase.auth().currentUser;
      if (!firebaseUser) {
        MODAL.close();
        await MODAL.error('Error', 'You are not logged in. Please log in again.');
        return;
      }
      
      const credential = firebase.auth.EmailAuthProvider.credential(
        firebaseUser.email,
        currentPassword
      );
      
      try {
        await firebaseUser.reauthenticateWithCredential(credential);
        console.log('[USER_ACCOUNT] Re-authentication successful');
      } catch (reauthError) {
        MODAL.close();
        if (reauthError.code === 'auth/wrong-password') {
          await MODAL.error('Error', 'Current password is incorrect.');
        } else if (reauthError.code === 'auth/user-mismatch') {
          await MODAL.error('Error', 'User account mismatch. Please log in again.');
        } else {
          await MODAL.error('Error', reauthError.message || 'Failed to verify current password.');
        }
        return;
      }
      
      await firebaseUser.updatePassword(newPassword);
      console.log('[USER_ACCOUNT] Password updated successfully in Firebase Auth');
      
      const hashedPassword = await UI.hashPw(newPassword);
      
      if (currentUser.role === 'student') {
        await firebase.firestore().collection('students').doc(currentUser.studentId).update({ 
          pwHash: hashedPassword,
          passwordUpdatedAt: Date.now()
        });
      } else if (currentUser.role === 'lecturer' || currentUser.role === 'ta') {
        await firebase.firestore().collection('lecs').doc(currentUser.id).update({ 
          pwHash: hashedPassword,
          passwordUpdatedAt: Date.now()
        });
      } else if (currentUser.role === 'superAdmin') {
        const saDoc = await firebase.firestore().collection('users').doc('superadmin').get();
        if (saDoc.exists) {
          const saData = saDoc.data();
          saData.pwHash = hashedPassword;
          saData.passwordUpdatedAt = Date.now();
          await firebase.firestore().collection('users').doc('superadmin').set(saData);
        }
      } else if (currentUser.role === 'coAdmin') {
        await firebase.firestore().collection('cas').doc(currentUser.id).update({ 
          pwHash: hashedPassword,
          passwordUpdatedAt: Date.now()
        });
      }
      
      MODAL.close();
      
      await MODAL.success(
        'Password Updated', 
        'Your password has been changed successfully. Please log in again with your new password.'
      );
      
      setTimeout(() => {
        if (typeof AUTH !== 'undefined' && AUTH.clearSession) {
          AUTH.clearSession();
        }
        if (typeof firebase !== 'undefined' && firebase.auth) {
          firebase.auth().signOut();
        }
        if (typeof APP !== 'undefined' && APP.goTo) {
          APP.goTo('landing');
        } else {
          window.location.href = '/';
        }
      }, 2500);
      
    } catch (err) {
      console.error('[USER_ACCOUNT] Password change error:', err);
      MODAL.close();
      
      if (err.code === 'auth/weak-password') {
        await MODAL.error('Error', 'New password is too weak. Please use a stronger password.');
      } else if (err.code === 'auth/requires-recent-login') {
        await MODAL.error('Error', 'Please log in again before changing your password.');
        setTimeout(() => {
          if (typeof AUTH !== 'undefined' && AUTH.clearSession) {
            AUTH.clearSession();
          }
          if (typeof firebase !== 'undefined' && firebase.auth) {
            firebase.auth().signOut();
          }
          APP.goTo('landing');
        }, 2000);
      } else {
        await MODAL.error('Error', err.message || 'Failed to change password. Please try again.');
      }
    }
  }

  // ==================== BIOMETRIC STATUS (STUDENT ONLY) ====================
  
  async function showBiometricStatus() {
    if (currentUser?.role !== 'student') {
      await MODAL.alert('Not Available', 'Biometric status is only available for student accounts.');
      return;
    }
    
    try {
      const studentDoc = await firebase.firestore().collection('students').doc(currentUser.studentId).get();
      const student = studentDoc.data();
      if (!student) {
        await MODAL.alert('Error', 'Student record not found.');
        return;
      }
      
      const hasBiometric = !!(student.webAuthnCredentialId);
      const lastUse = student.lastBiometricUse ? new Date(student.lastBiometricUse).toLocaleString() : 'Never';
      const registeredAt = student.biometricRegisteredAt ? new Date(student.biometricRegisteredAt).toLocaleString() : 'Not registered';
      const deviceCount = student.devices ? Object.keys(student.devices).length : 0;
      
      let statusHtml = '';
      let statusColor = '';
      let statusIcon = '';
      
      if (hasBiometric) {
        statusHtml = 'Registered';
        statusColor = 'var(--teal)';
        statusIcon = '<i class="fas fa-check-circle"></i>';
      } else {
        statusHtml = 'Not Registered';
        statusColor = 'var(--danger)';
        statusIcon = '<i class="fas fa-times-circle"></i>';
      }
      
      const html = `
        <div style="text-align: center;">
          <div style="font-size: 64px; margin-bottom: 15px;">
            <i class="fas fa-fingerprint" style="color: ${statusColor};"></i>
          </div>
          
          <div style="background: var(--surface2); border-radius: 12px; padding: 15px; margin-bottom: 15px;">
            <p style="margin: 0;">
              <strong>Biometric Status:</strong> 
              <span style="color: ${statusColor}; font-weight: 600;">${statusIcon} ${statusHtml}</span>
            </p>
          </div>
          
          <div style="text-align: left; background: var(--surface); border-radius: 12px; padding: 15px; margin-bottom: 15px;">
            <p><strong><i class="fas fa-info-circle"></i> Biometric Information</strong></p>
            <hr style="margin: 8px 0;">
            <p><strong>Student ID:</strong> ${escapeHtml(student.studentId)}</p>
            <p><strong>Student Name:</strong> ${escapeHtml(student.name)}</p>
            ${hasBiometric ? `
              <p><strong>Registered On:</strong> ${registeredAt}</p>
              <p><strong>Last Used:</strong> ${lastUse}</p>
              <p><strong>Registered Devices:</strong> ${deviceCount}</p>
            ` : ''}
          </div>
          
          <div style="text-align: left; background: var(--surface2); border-radius: 12px; padding: 15px; font-size: 12px;">
            <p><strong><i class="fas fa-shield-alt"></i> About Biometric Verification</strong></p>
            <p>Biometric verification uses your device's fingerprint sensor, Face ID, or Windows Hello to securely verify your identity during check-in.</p>
            ${!hasBiometric ? `
              <p class="note" style="margin-top: 10px; color: var(--danger);">
                <i class="fas fa-exclamation-triangle"></i> Your account does not have biometric registered. 
                Please contact your lecturer to set up biometric for your account.
              </p>
            ` : ''}
          </div>
        </div>
      `;
      
      await MODAL.alert('Biometric Status', html, { 
        icon: '<i class="fas fa-fingerprint"></i>', 
        btnLabel: 'Close', 
        width: '450px' 
      });
      
    } catch(err) {
      console.error('[USER_ACCOUNT] Biometric status error:', err);
      await MODAL.alert('Error', 'Could not load biometric status. Please try again.');
    }
  }

  // ==================== SHOW PROFILE ====================
  
  async function showProfile() {
    if (!currentUser) {
      await MODAL.error('Not Logged In', 'Please log in to access your profile.');
      return;
    }

    try {
      const userData = await getUserData();
      
      let roleDisplayName = 'User';
      let roleIcon = '';
      switch(currentUser?.role) {
        case 'student': roleDisplayName = 'Student'; roleIcon = '<i class="fas fa-user-graduate"></i>'; break;
        case 'lecturer': roleDisplayName = 'Lecturer'; roleIcon = '<i class="fas fa-chalkboard-user"></i>'; break;
        case 'ta': roleDisplayName = 'Teaching Assistant'; roleIcon = '<i class="fas fa-users"></i>'; break;
        case 'superAdmin': roleDisplayName = 'Super Administrator'; roleIcon = '<i class="fas fa-shield-alt"></i>'; break;
        case 'coAdmin': roleDisplayName = 'Co-Administrator'; roleIcon = '<i class="fas fa-user-tie"></i>'; break;
      }
      
      const userEmail = currentUser?.email || userData?.email || 'Not available';
      const userDepartment = currentUser?.department || userData?.department || '';
      const memberSince = userData?.createdAt || currentUser?.createdAt || currentUser?.registeredAt || Date.now();
      const memberSinceDate = new Date(memberSince).toLocaleDateString();
      const userName = userData?.name || currentUser?.name || 'User';
      const isStudent = currentUser?.role === 'student';
      
      const html = `
        <div style="max-height: 60vh; overflow-y: auto; padding-right: 10px;">
          <div style="text-align:center; margin-bottom:20px">
            <div style="width:100px; height:100px; border-radius:50%; background-color:var(--surface2); display:flex; align-items:center; justify-content:center; font-size:48px; border:3px solid var(--ug); margin:0 auto;">
              ${roleIcon}
            </div>
            <h3 style="margin-top:10px;">${escapeHtml(userName)}</h3>
            <p style="font-size:12px">${escapeHtml(userEmail)} · ${roleIcon} ${roleDisplayName}</p>
          </div>
          <div>
            <div class="field">
              <label class="fl">Full Name</label>
              <input type="text" id="profile-name-input" class="fi" value="${escapeHtml(userName)}">
            </div>
            <div class="field">
              <label class="fl">Email</label>
              <input type="email" class="fi" value="${escapeHtml(userEmail)}" readonly>
            </div>
            <div class="field">
              <label class="fl">Role</label>
              <input type="text" class="fi" value="${roleDisplayName}" readonly>
            </div>
            ${userDepartment ? `<div class="field"><label class="fl">Department</label><input type="text" class="fi" value="${escapeHtml(userDepartment)}" readonly></div>` : ''}
            <div class="field">
              <label class="fl">Member Since</label>
              <input type="text" class="fi" value="${memberSinceDate}" readonly>
            </div>
            <hr>
            <div style="display:flex; gap:10px; flex-wrap: wrap;">
              <button type="button" onclick="USER_ACCOUNT.updateProfileName()" class="btn btn-ug" style="flex:1;">Save Changes</button>
              <button type="button" onclick="USER_ACCOUNT.showChangePassword()" class="btn btn-secondary" style="flex:1;">Change Password</button>
            </div>
            ${isStudent ? `
              <hr>
              <div style="margin-top: 10px;">
                <button type="button" onclick="USER_ACCOUNT.showBiometricStatus()" class="btn btn-outline btn-sm" style="width: 100%;">
                  <i class="fas fa-fingerprint"></i> Biometric Status
                </button>
              </div>
            ` : ''}
          </div>
        </div>
      `;
      
      await MODAL.alert('My Profile', html, { 
        icon: '<i class="fas fa-user-circle"></i>', 
        btnLabel: 'Close', 
        width: '500px' 
      });
      
    } catch(err) {
      console.error('[USER_ACCOUNT] Show profile error:', err);
      await MODAL.error('Error', 'Could not load profile.');
    }
  }

  // ==================== HELP ====================
  
  function getHelpContentByRole(role, userName) {
    const roleDisplayName = {
      'student': 'Student',
      'lecturer': 'Lecturer',
      'ta': 'Teaching Assistant',
      'superAdmin': 'Super Administrator',
      'coAdmin': 'Co-Administrator'
    }[role] || 'User';
    
    let specificContent = '';
    
    if (role === 'student') {
      specificContent = `
        <div class="inner-panel">
          <h3><i class="fas fa-chart-line"></i> Student Dashboard Overview</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-chart-line"></i> <strong>Overview:</strong> View your attendance summary, course progress, and upcoming sessions</li>
            <li><i class="fas fa-calendar-alt"></i> <strong>Schedule:</strong> View your class timetable and personal study schedule (24-hour format)</li>
            <li><i class="fas fa-history"></i> <strong>History:</strong> View and export your complete attendance history</li>
            <li><i class="fas fa-qrcode"></i> <strong>Check In:</strong> Scan the QR code displayed by your lecturer to record attendance</li>
            <li><i class="fas fa-fingerprint"></i> <strong>Biometric:</strong> Register your fingerprint/FaceID for secure check-ins</li>
          </ul>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-clock"></i> Understanding Your Attendance Status</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-check-circle" style="color: var(--teal);"></i> <strong>Good Standing (≥80%):</strong> Excellent attendance record</li>
            <li><i class="fas fa-exclamation-triangle" style="color: var(--amber);"></i> <strong>Needs Attention (60-79%):</strong> Your attendance requires improvement</li>
            <li><i class="fas fa-times-circle" style="color: var(--danger);"></i> <strong>At Risk (<60%):</strong> Critical attendance - please contact your lecturer</li>
          </ul>
          <p class="note" style="margin-top: 8px;">Minimum attendance required: 75% per course (set by System Administrator)</p>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-fingerprint"></i> Biometric Registration</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li>When you scan a QR code for the first time, you will be prompted to register your biometric</li>
            <li>Use your device's fingerprint sensor, Face ID, or Windows Hello</li>
            <li>Your biometric is bound to your specific device for security</li>
            <li>If you change devices, contact your lecturer to reset your passkey</li>
          </ul>
        </div>
      `;
    } else if (role === 'lecturer') {
      specificContent = `
        <div class="inner-panel">
          <h3><i class="fas fa-chalkboard-user"></i> Lecturer Dashboard Overview</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-book-open"></i> <strong>My Courses:</strong> View your courses and start new sessions</li>
            <li><i class="fas fa-play-circle"></i> <strong>Active Sessions:</strong> Manage ongoing sessions, download QR codes</li>
            <li><i class="fas fa-clipboard-list"></i> <strong>Attendance Records:</strong> View check-ins, perform manual/bulk check-ins</li>
            <li><i class="fas fa-chart-bar"></i> <strong>Reports:</strong> Generate cumulative attendance reports with export to Excel</li>
            <li><i class="fas fa-book"></i> <strong>Course Management:</strong> Add, edit, or archive courses</li>
            <li><i class="fas fa-users"></i> <strong>Teaching Assistants:</strong> Invite and manage TAs</li>
            <li><i class="fas fa-fingerprint"></i> <strong>Passkey Reset:</strong> Reset student biometric passkeys</li>
          </ul>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-play-circle"></i> Starting a Session</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li>Go to "My Courses" and click "Start Session" on any course</li>
            <li>Select session duration (5-180 minutes) and check-in radius (10-100 meters)</li>
            <li>Choose Security Mode: Enhanced (GPS + Sonic + Biometric) or Standard (GPS + Biometric)</li>
            <li>Click "Get Current Location" to acquire your GPS position</li>
            <li>Click "Start Session" - the QR code will be generated for students</li>
            <li>Display the QR code or share the link for students to check in</li>
          </ul>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-user-plus"></i> Manual & Bulk Check-ins</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><strong>Manual Check-in:</strong> For students who couldn't scan the QR code</li>
            <li><strong>Bulk Check-in:</strong> Upload an Excel/CSV file with student IDs for mass check-ins</li>
            <li>Both options create student accounts automatically if they don't exist</li>
          </ul>
        </div>
      `;
    } else if (role === 'ta') {
      specificContent = `
        <div class="inner-panel">
          <h3><i class="fas fa-users"></i> Teaching Assistant Dashboard</h3>
          <p class="sub">Teaching Assistants have limited permissions compared to lecturers.</p>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-play-circle"></i> Start and end sessions</li>
            <li><i class="fas fa-list"></i> View attendance records</li>
            <li><i class="fas fa-chart-bar"></i> Generate attendance reports</li>
            <li><i class="fas fa-user"></i> Perform manual check-ins for students</li>
            <li><i class="fas fa-exchange-alt"></i> Switch between multiple lecturers (if assigned to more than one)</li>
          </ul>
          <div class="strip-amber" style="margin-top: 12px;">
            <i class="fas fa-info-circle"></i> TAs CANNOT add other TAs or modify course settings.
          </div>
        </div>
      `;
    } else if (role === 'superAdmin') {
      specificContent = `
        <div class="inner-panel">
          <h3><i class="fas fa-shield-alt"></i> Super Administrator Dashboard</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-id-card"></i> <strong>Unique IDs:</strong> Generate and manage lecturer registration IDs</li>
            <li><i class="fas fa-chalkboard-user"></i> <strong>Lecturers:</strong> View, suspend, or remove lecturer accounts</li>
            <li><i class="fas fa-user-tie"></i> <strong>Co-Admins:</strong> Approve or reject co-admin applications, add joint admins</li>
            <li><i class="fas fa-clock"></i> <strong>Sessions:</strong> View all system sessions with filtering by year, semester, department</li>
            <li><i class="fas fa-book"></i> <strong>Courses:</strong> View all courses across the system</li>
            <li><i class="fas fa-building"></i> <strong>Departments:</strong> Add, edit, disable, or delete departments</li>
            <li><i class="fas fa-chart-line"></i> <strong>Reports:</strong> Generate overall attendance reports with charts and exports</li>
            <li><i class="fas fa-database"></i> <strong>Backup:</strong> Create manual backups, configure automatic backups</li>
            <li><i class="fas fa-cog"></i> <strong>Settings:</strong> Set global minimum attendance percentage, manage data</li>
            <li><i class="fas fa-history"></i> <strong>System Logs:</strong> View complete audit logs of all system actions</li>
          </ul>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-building"></i> Department Management</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li>Add new departments as they are created in the university</li>
            <li>Edit department names if they change</li>
            <li>Disable departments that are no longer active</li>
            <li>Permanently delete only disabled departments</li>
            <li>Departments appear in dropdowns for lecturer registration</li>
          </ul>
        </div>
      `;
    } else if (role === 'coAdmin') {
      specificContent = `
        <div class="inner-panel">
          <h3><i class="fas fa-user-tie"></i> Co-Administrator Dashboard</h3>
          <p class="sub">Co-admins have access only to their assigned department.</p>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-id-card"></i> <strong>Generate IDs:</strong> Create unique registration IDs for lecturers in your department</li>
            <li><i class="fas fa-chalkboard-user"></i> <strong>Lecturers:</strong> View, suspend, or remove lecturers in your department</li>
            <li><i class="fas fa-clock"></i> <strong>Sessions:</strong> Filter and view sessions by year, semester, course, and lecturer</li>
            <li><i class="fas fa-chart-bar"></i> <strong>Reports:</strong> Generate department attendance reports with Excel/PDF export</li>
            <li><i class="fas fa-book"></i> <strong>Courses:</strong> View all courses in your department with filters</li>
            <li><i class="fas fa-database"></i> <strong>Backup:</strong> Create and manage department data backups</li>
          </ul>
        </div>
      `;
    } else {
      specificContent = `
        <div class="inner-panel">
          <h3><i class="fas fa-info-circle"></i> System Overview</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li>The UG QR Attendance System allows lecturers to take attendance using QR codes</li>
            <li>Students check in by scanning the QR code and verifying with biometric/GPS</li>
            <li>All attendance records are stored securely in the cloud</li>
            <li>The system works offline and syncs when connection is restored</li>
          </ul>
        </div>
      `;
    }
    
    return `
      <div class="pg">
        <div class="help-header" style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 20px; border-radius: 12px; margin-bottom: 20px;">
          <div style="display: flex; align-items: center; gap: 15px; flex-wrap: wrap;">
            <div style="font-size: 48px;"><i class="fas fa-question-circle"></i></div>
            <div>
              <h2 style="margin: 0; color: white;">Help & Support Center</h2>
              <p style="margin: 5px 0 0; opacity: 0.9;">${roleDisplayName} Dashboard Guide</p>
              <p style="margin: 5px 0 0; opacity: 0.8;"><i class="fas fa-user"></i> Welcome, ${escapeHtml(userName || 'User')}</p>
            </div>
          </div>
        </div>
        
        ${specificContent}
        
        <div class="inner-panel">
          <h3><i class="fas fa-info-circle"></i> Quick Tips</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-search"></i> Use the filter bars to narrow down data</li>
            <li><i class="fas fa-download"></i> Click Export buttons to download data as Excel</li>
            <li><i class="fas fa-sync-alt"></i> Refresh the page if data doesn't load immediately</li>
            <li><i class="fas fa-moon"></i> Toggle dark/light mode using the moon/sun icon in topbar</li>
            <li><i class="fas fa-fingerprint"></i> Students can check their biometric status from Profile</li>
          </ul>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-headset"></i> Contact Support</h3>
          <p><i class="fas fa-envelope"></i> Email: <a href="mailto:support@ug.edu.gh">support@ug.edu.gh</a></p>
          <p><i class="fas fa-phone-alt"></i> Phone: +233 (0) 30 123 4567</p>
          <p><i class="fab fa-whatsapp"></i> WhatsApp: +233 (0) 50 123 4567</p>
          <p><i class="fas fa-globe"></i> Website: <a href="https://www.ug.edu.gh" target="_blank">www.ug.edu.gh</a></p>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-clock"></i> Support Hours</h3>
          <p><i class="fas fa-calendar-day"></i> Monday - Friday: 8:00 AM - 5:00 PM</p>
          <p><i class="fas fa-calendar-day"></i> Saturday: 9:00 AM - 1:00 PM</p>
          <p><i class="fas fa-calendar-day"></i> Sunday: Closed</p>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-map-marked-alt"></i> Location</h3>
          <p><i class="fas fa-university"></i> University of Ghana, Legon</p>
          <p><i class="fas fa-building"></i> Main Library, Level 2 - IT Help Desk</p>
          <button class="btn btn-outline btn-sm" onclick="window.open('https://maps.google.com/?q=University+of+Ghana+Legon', '_blank')"><i class="fas fa-external-link-alt"></i> Open in Maps</button>
        </div>
        
        <div class="inner-panel" style="margin-top: 20px;">
          <h3><i class="fas fa-download"></i> Quick Actions</h3>
          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            <button class="btn btn-outline btn-sm" onclick="window.print()"><i class="fas fa-print"></i> Print Guide</button>
            <button class="btn btn-outline btn-sm" onclick="location.reload()"><i class="fas fa-sync-alt"></i> Refresh Page</button>
          </div>
        </div>
      </div>
    `;
  }

  async function showHelp() {
    const userRole = currentUser?.role || 'guest';
    const userName = currentUser?.name || currentUser?.email || 'User';
    
    const helpHtml = getHelpContentByRole(userRole, userName);
    
    // Get the active view container
    const activeView = document.querySelector('.view.active');
    if (!activeView) return;
    
    // Find or create help content area
    let helpContainer = document.getElementById('help-content-container');
    
    if (!helpContainer) {
      helpContainer = document.createElement('div');
      helpContainer.id = 'help-content-container';
      helpContainer.className = 'help-content-container';
      
      // Insert into appropriate location based on view
      if (activeView.id === 'view-student-dashboard') {
        const overviewView = document.getElementById('overview-view');
        if (overviewView) {
          overviewView.innerHTML = '';
          overviewView.appendChild(helpContainer);
        }
      } else if (activeView.id === 'view-lecturer') {
        const mycoursesView = document.getElementById('mycourses-view');
        if (mycoursesView) {
          mycoursesView.innerHTML = '';
          mycoursesView.appendChild(helpContainer);
        }
      } else if (activeView.id === 'view-sadmin') {
        const sadmContent = document.getElementById('sadm-content');
        if (sadmContent) {
          sadmContent.innerHTML = '';
          sadmContent.appendChild(helpContainer);
        }
      } else if (activeView.id === 'view-cadmin') {
        const cadmContent = document.getElementById('cadm-content');
        if (cadmContent) {
          cadmContent.innerHTML = '';
          cadmContent.appendChild(helpContainer);
        }
      }
    }
    
    helpContainer.innerHTML = helpHtml;
    
    // Also update the title in the dashboard
    const tbTitle = document.querySelector('.view.active .tb-title');
    if (tbTitle) {
      tbTitle.innerHTML = '<i class="fas fa-question-circle"></i> Help & Support';
    }
  }

  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return {
    init,
    showProfile,
    showHelp,
    showChangePassword,
    showBiometricStatus,
    updateProfileName,
    getUserData
  };
})();

window.USER_ACCOUNT = USER_ACCOUNT;
console.log('[USER_ACCOUNT] Module loaded - Help now displays in main content area');
