/* auth.js — Complete Firebase Authentication with Audit Logging and Sentry Integration */
'use strict';

const AUTH = (() => {
  
  // ==================== AUDIT LOGGING HELPER ====================
  
  async function logActivity(action, details, severity = 'info') {
    if (typeof AUDIT_LOGGER !== 'undefined' && AUDIT_LOGGER.log) {
      await AUDIT_LOGGER.log(action, details, severity);
    }
  }

  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function getElem(id) {
    return document.getElementById(id);
  }

  async function getCurrentFirebaseUser() {
    return new Promise((resolve) => {
      const unsubscribe = firebase.auth().onAuthStateChanged((user) => {
        unsubscribe();
        resolve(user);
      });
    });
  }
  
  // ==================== USER-FRIENDLY ERROR MESSAGES ====================
  
  function getUserFriendlyErrorMessage(error, defaultMessage = 'An error occurred. Please try again.') {
    const errorMap = {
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
      'auth/user-mismatch': 'The provided credentials do not match the current user. Please log in again.',
      'auth/popup-closed-by-user': 'Sign-in window was closed. Please try again.',
    };
    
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
    
    if (errorCode && errorMap[errorCode]) {
      return errorMap[errorCode];
    }
    
    if (errorMessage) {
      if (errorMessage.toLowerCase().includes('network')) {
        return 'Network connection issue. Please check your internet connection.';
      }
      if (errorMessage.toLowerCase().includes('timeout')) {
        return 'The request timed out. Please check your connection and try again.';
      }
      if (errorMessage.toLowerCase().includes('permission')) {
        return 'You do not have permission to perform this action.';
      }
    }
    
    return defaultMessage;
  }

  // ==================== GET SESSION ====================
  
  async function getSession() {
    try {
      const firebaseUser = firebase.auth().currentUser;
      if (!firebaseUser) {
        const user = await getCurrentFirebaseUser();
        if (!user) return null;
      }
      
      const uid = (firebase.auth().currentUser || await getCurrentFirebaseUser())?.uid;
      if (!uid) return null;

      let roleDoc = null;
      try {
        roleDoc = await firebase.firestore().collection('userRoles').doc(uid).get();
      } catch (err) {
        console.log('[AUTH] userRoles collection not accessible yet');
        return null;
      }
      
      if (roleDoc.exists) {
        const rd = roleDoc.data();
        let entity = null;
        
        if (rd.role === 'superAdmin') {
          try {
            const adminDoc = await firebase.firestore().collection('users').doc('superadmin').get();
            if (adminDoc.exists) {
              entity = { id: adminDoc.id, ...adminDoc.data() };
            }
          } catch (err) {}
          if (entity) {
            return { ...entity, role: 'superAdmin' };
          }
        }
        
        if (rd.role === 'coAdmin') {
          try {
            const coAdminDoc = await firebase.firestore().collection('cas').doc(rd.entityId).get();
            if (coAdminDoc.exists && (coAdminDoc.data().status === 'approved' || coAdminDoc.data().status === 'joint')) {
              entity = { id: coAdminDoc.id, ...coAdminDoc.data() };
            }
          } catch (err) {}
          if (entity) {
            return { ...entity, role: 'coAdmin' };
          }
        }
        
        if (rd.role === 'lecturer') {
          try {
            const lecturerDoc = await firebase.firestore().collection('lecs').doc(rd.entityId).get();
            if (lecturerDoc.exists) {
              entity = { id: lecturerDoc.id, ...lecturerDoc.data() };
            }
          } catch (err) {}
          if (entity) {
            return { ...entity, role: 'lecturer' };
          }
        }
        
        if (rd.role === 'ta') {
          try {
            const taDoc = await firebase.firestore().collection('tas').doc(rd.entityId).get();
            if (taDoc.exists) {
              entity = { id: taDoc.id, ...taDoc.data() };
              const activeLecturerId = sessionStorage.getItem('active_lecturer_id');
              if (activeLecturerId) {
                try {
                  const lecturerDoc = await firebase.firestore().collection('lecs').doc(activeLecturerId).get();
                  if (lecturerDoc.exists) {
                    entity.activeLecturerId = activeLecturerId;
                    entity.activeLecturer = lecturerDoc.data();
                    entity.activeLecturerName = lecturerDoc.data().name;
                  }
                } catch (err) {}
              }
            }
          } catch (err) {}
          if (entity) {
            return { ...entity, role: 'ta' };
          }
        }
        
        if (rd.role === 'student') {
          try {
            const studentDoc = await firebase.firestore().collection('students').doc(rd.entityId).get();
            if (studentDoc.exists) {
              entity = { id: studentDoc.id, ...studentDoc.data() };
            }
          } catch (err) {}
          if (entity) {
            return { ...entity, role: 'student' };
          }
        }
      }

      return await _getSessionLegacy(uid);
      
    } catch(err) {
      console.error('[AUTH] getSession error:', err.message);
      return null;
    }
  }

  async function _getSessionLegacy(uid) {
    const firebaseUser = firebase.auth().currentUser;
    if (!firebaseUser) return null;
    const email = firebaseUser.email;

    try {
      const studentsSnapshot = await firebase.firestore().collection('students').where('firebaseUid', '==', uid).limit(1).get();
      if (!studentsSnapshot.empty) {
        const studentDoc = studentsSnapshot.docs[0];
        const student = { id: studentDoc.id, ...studentDoc.data() };
        await firebase.firestore().collection('userRoles').doc(uid).set({
          role: 'student',
          entityId: student.id,
          email: email,
          migratedAt: Date.now()
        }, { merge: true });
        return { ...student, role: 'student' };
      }
      
      const studentsByEmail = await firebase.firestore().collection('students').where('email', '==', email).limit(1).get();
      if (!studentsByEmail.empty) {
        const studentDoc = studentsByEmail.docs[0];
        const student = { id: studentDoc.id, ...studentDoc.data() };
        await firebase.firestore().collection('userRoles').doc(uid).set({
          role: 'student',
          entityId: student.id,
          email: email,
          migratedAt: Date.now()
        }, { merge: true });
        return { ...student, role: 'student' };
      }
      
      const adminDoc = await firebase.firestore().collection('users').doc('superadmin').get();
      if (adminDoc.exists && adminDoc.data().email === email) {
        const admin = { id: adminDoc.id, ...adminDoc.data() };
        await firebase.firestore().collection('userRoles').doc(uid).set({
          role: 'superAdmin',
          entityId: 'superadmin',
          email: email,
          migratedAt: Date.now()
        }, { merge: true });
        return { ...admin, role: 'superAdmin' };
      }
      
      const coAdminSnapshot = await firebase.firestore().collection('cas').where('email', '==', email).limit(1).get();
      if (!coAdminSnapshot.empty) {
        const ca = { id: coAdminSnapshot.docs[0].id, ...coAdminSnapshot.docs[0].data() };
        if (ca && (ca.status === 'approved' || ca.status === 'joint')) {
          await firebase.firestore().collection('userRoles').doc(uid).set({
            role: 'coAdmin',
            entityId: ca.id,
            email: email,
            migratedAt: Date.now()
          }, { merge: true });
          return { ...ca, role: 'coAdmin' };
        }
      }
      
      const lecturerSnapshot = await firebase.firestore().collection('lecs').where('email', '==', email).limit(1).get();
      if (!lecturerSnapshot.empty) {
        const lec = { id: lecturerSnapshot.docs[0].id, ...lecturerSnapshot.docs[0].data() };
        if (lec) {
          await firebase.firestore().collection('userRoles').doc(uid).set({
            role: 'lecturer',
            entityId: lec.id,
            email: email,
            migratedAt: Date.now()
          }, { merge: true });
          return { ...lec, role: 'lecturer' };
        }
      }
      
      const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', email).limit(1).get();
      if (!taSnapshot.empty) {
        const ta = { id: taSnapshot.docs[0].id, ...taSnapshot.docs[0].data() };
        if (ta) {
          await firebase.firestore().collection('userRoles').doc(uid).set({
            role: 'ta',
            entityId: ta.id,
            email: email,
            migratedAt: Date.now()
          }, { merge: true });
          return { ...ta, role: 'ta' };
        }
      }
      
    } catch (err) {
      console.error('[AUTH] Legacy session lookup error:', err.message);
    }
    
    return { email, id: uid, role: 'unknown' };
  }

  async function clearSession() {
    if (typeof Sentry !== 'undefined') {
      Sentry.setUser(null);
    }
    
    const user = await getSession();
    if (user && user.email) {
      await logActivity('LOGOUT', {
        details: `${user.email} logged out`,
        email: user.email,
        role: user.role
      }, 'info');
    }
    
    localStorage.removeItem(CONFIG.KEYS.USER_SESSION);
    sessionStorage.removeItem('current_view');
    sessionStorage.removeItem('selected_course_code');
    sessionStorage.removeItem('selected_course_name');
    sessionStorage.removeItem('starting_course_code');
    sessionStorage.removeItem('starting_course_name');
    sessionStorage.removeItem('active_lecturer_id');
    sessionStorage.removeItem('active_lecturer_name');
    sessionStorage.removeItem('active_lecturer_email');
    sessionStorage.removeItem('active_lecturer_dept');
    sessionStorage.removeItem('admin_exists');
    sessionStorage.removeItem('admin_created');
    sessionStorage.removeItem('prevent_invite_redirect');
    
    if (firebase.auth) await firebase.auth().signOut();
    console.log('[AUTH] Session cleared');
  }

  // ==================== SUPER ADMIN SETUP ====================
  
  async function setupSuperAdmin() {
    console.log('[AUTH] setupSuperAdmin called');
    const name = getElem('sa-name')?.value.trim();
    const email = getElem('sa-email')?.value.trim().toLowerCase();
    const pass = getElem('sa-pass')?.value;
    const pass2 = getElem('sa-pass2')?.value;
    
    const alertEl = getElem('al-alert');
    if (alertEl) UI.clrAlert('al-alert');
    if(!name||!email||!pass) return UI.setAlert('al-alert','All fields are required.');
    if(pass.length<8) return UI.setAlert('al-alert','Password must be at least 8 characters.');
    if(pass!==pass2) return UI.setAlert('al-alert','Passwords do not match.');
    
    UI.btnLoad('sa-btn',true);
    
    try {
      let adminExists = false;
      try {
        const adminDoc = await firebase.firestore().collection('users').doc('superadmin').get();
        adminExists = adminDoc.exists;
      } catch (checkErr) {
        adminExists = false;
      }
      
      if (adminExists) {
        UI.btnLoad('sa-btn',false,'Create admin account');
        UI.setAlert('al-alert','An admin account already exists. Please sign in.');
        const setupDiv = document.getElementById('al-setup');
        const loginDiv = document.getElementById('al-login');
        if (setupDiv) setupDiv.style.display = 'none';
        if (loginDiv) loginDiv.style.display = 'block';
        return;
      }
      
      try {
        const methods = await firebase.auth().fetchSignInMethodsForEmail(email);
        if (methods && methods.length > 0) {
          UI.btnLoad('sa-btn',false,'Create admin account');
          UI.setAlert('al-alert', 'This email is already registered. Please sign in instead.');
          return;
        }
      } catch(e) {}
      
      const userCredential = await firebase.auth().createUserWithEmailAndPassword(email, pass);
      await userCredential.user.updateProfile({ displayName: name });
      
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      const uid = userCredential.user.uid;
      
      const hashedPassword = await UI.hashPw(pass);
      
      const adminData = {
        id: 'superadmin',
        name: name,
        email: email,
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        role: 'superAdmin',
        firebaseUid: uid,
        pwHash: hashedPassword
      };
      
      await firebase.firestore().collection('users').doc('superadmin').set(adminData);
      
      await firebase.firestore().collection('userRoles').doc(uid).set({
        role: 'superAdmin',
        entityId: 'superadmin',
        email: email,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      
      await firebase.firestore().collection('settings').doc('minAttendance').set({ value: 75 });
      
      sessionStorage.setItem('admin_exists', 'true');
      localStorage.setItem('admin_created', 'true');
      
      UI.btnLoad('sa-btn',false,'Create admin account');
      await MODAL.success('Admin account created', `Welcome, ${escapeHtml(name)}!`);
      
      await logActivity('SETUP_ADMIN', {
        details: `Super admin account created for ${email} by ${name}`,
        email: email,
        name: name
      }, 'critical');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: 'superadmin', email: email, role: 'superAdmin' });
      }
      
      setTimeout(() => { window.location.reload(); }, 1500);
      
    } catch(err) {
      console.error('[AUTH] Setup error:', err);
      UI.btnLoad('sa-btn',false,'Create admin account');
      const userMessage = getUserFriendlyErrorMessage(err, 'Failed to create admin account. Please try again.');
      UI.setAlert('al-alert', userMessage);
      
      if (err.code === 'auth/email-already-in-use') {
        const setupDiv = document.getElementById('al-setup');
        const loginDiv = document.getElementById('al-login');
        if (setupDiv) setupDiv.style.display = 'none';
        if (loginDiv) loginDiv.style.display = 'block';
      }
    }
  }

  // ==================== ADMIN / CO-ADMIN LOGIN ====================
  
  async function adminLogin() {
    console.log('[AUTH] Admin/Co-admin login started');
    
    const email = getElem('al-email')?.value.trim().toLowerCase();
    const pass = getElem('al-pass')?.value;
    UI.clrAlert('al-alert');
    
    if(!email||!pass) {
      UI.setAlert('al-alert','Enter your email and password.');
      return;
    }
    
    UI.btnLoad('al-btn',true);
    
    try {
      let userRole = null;
      let userData = null;
      let userId = null;
      
      const adminDoc = await firebase.firestore().collection('users').doc('superadmin').get();
      if (adminDoc.exists && adminDoc.data().email === email) {
        userRole = 'superAdmin';
        userData = adminDoc.data();
        userId = 'superadmin';
      }
      
      if (!userRole) {
        const coAdminSnapshot = await firebase.firestore().collection('cas').where('email', '==', email).limit(1).get();
        if (!coAdminSnapshot.empty) {
          const coAdmin = coAdminSnapshot.docs[0].data();
          if (coAdmin.status === 'approved' || coAdmin.status === 'joint') {
            userRole = 'coAdmin';
            userData = coAdmin;
            userId = coAdminSnapshot.docs[0].id;
          } else {
            UI.btnLoad('al-btn', false, 'Sign in');
            await logActivity('ADMIN_LOGIN_FAILED', {
              details: `Co-admin login failed - status: ${coAdmin.status}`,
              email: email
            }, 'warning');
            return UI.setAlert('al-alert', `Your application status is ${coAdmin.status}. Please wait for approval.`);
          }
        }
      }
      
      if (!userRole) {
        UI.btnLoad('al-btn', false, 'Sign in');
        await logActivity('ADMIN_LOGIN_FAILED', {
          details: `No admin account found for ${email}`,
          email: email
        }, 'warning');
        return UI.setAlert('al-alert', 'No admin account found with this email.');
      }
      
      let userCredential;
      try {
        userCredential = await firebase.auth().signInWithEmailAndPassword(email, pass);
      } catch (authError) {
        if (authError.code === 'auth/user-not-found') {
          userCredential = await firebase.auth().createUserWithEmailAndPassword(email, pass);
          await userCredential.user.updateProfile({ displayName: userData.name });
        } else if (authError.code === 'auth/wrong-password') {
          UI.btnLoad('al-btn', false, 'Sign in');
          await logActivity('ADMIN_LOGIN_FAILED', { details: `Wrong password for ${email}`, email: email }, 'warning');
          return UI.setAlert('al-alert', 'Incorrect password.');
        } else if (authError.code === 'auth/user-disabled') {
          UI.btnLoad('al-btn', false, 'Sign in');
          return UI.setAlert('al-alert', 'Your account is pending approval.');
        } else {
          throw authError;
        }
      }
      
      const updateData = { firebaseUid: userCredential.user.uid, lastLoginAt: Date.now() };
      
      if (userRole === 'superAdmin') {
        await firebase.firestore().collection('users').doc('superadmin').update(updateData);
      } else {
        await firebase.firestore().collection('cas').doc(userId).update(updateData);
        await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).set({
          role: 'coAdmin',
          entityId: userId,
          email: email,
          lastLoginAt: Date.now()
        }, { merge: true });
      }
      
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      
      sessionStorage.setItem('admin_exists', 'true');
      localStorage.setItem('admin_created', 'true');
      
      UI.btnLoad('al-btn', false, 'Sign in');
      
      await logActivity('ADMIN_LOGIN', { details: `${email} logged in as ${userRole}`, email: email, role: userRole }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: userId, email: email, role: userRole });
      }
      
      if (typeof APP !== 'undefined' && APP.activateAdmin) {
        await APP.activateAdmin({ ...userData, role: userRole });
      }
      
    } catch(err) {
      console.error('[AUTH] Admin login error:', err);
      UI.btnLoad('al-btn', false, 'Sign in');
      
      await logActivity('ADMIN_LOGIN_FAILED', { details: err.message || 'Unknown error', email: email }, 'error');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'admin_login' }, extra: { email: email } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Login failed. Please try again.');
      UI.setAlert('al-alert', userMessage);
    }
  }

  async function adminLogout() { 
    await clearSession(); 
    sessionStorage.removeItem('admin_exists');
    localStorage.removeItem('admin_created');
    if (typeof APP !== 'undefined') APP.goTo('landing'); 
  }

  // ==================== CO-ADMIN APPLICATION ====================
  
  async function coAdminApply() {
    const name = getElem('ca-name')?.value.trim();
    const email = getElem('ca-email')?.value.trim().toLowerCase();
    const dept = getElem('ca-dept')?.value;
    const pass = getElem('ca-pass')?.value;
    const pass2 = getElem('ca-pass2')?.value;
    
    UI.clrAlert('ca-alert');
    if(!name||!email||!dept||!pass) return UI.setAlert('ca-alert','All fields are required.');
    
    const hasMinLength = pass.length >= 8;
    const hasUpperCase = /[A-Z]/.test(pass);
    const hasLowerCase = /[a-z]/.test(pass);
    const hasNumber = /[0-9]/.test(pass);
    const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(pass);
    
    if (!hasMinLength) return UI.setAlert('ca-alert', 'Password must be at least 8 characters.');
    if (!hasUpperCase) return UI.setAlert('ca-alert', 'Password must contain at least one uppercase letter.');
    if (!hasLowerCase) return UI.setAlert('ca-alert', 'Password must contain at least one lowercase letter.');
    if (!hasNumber) return UI.setAlert('ca-alert', 'Password must contain at least one number.');
    if (!hasSpecial) return UI.setAlert('ca-alert', 'Password must contain at least one special character.');
    
    if(pass !== pass2) return UI.setAlert('ca-alert','Passwords do not match.');
    
    UI.btnLoad('ca-btn',true);
    
    try {
      const existingMethods = await firebase.auth().fetchSignInMethodsForEmail(email);
      if (existingMethods && existingMethods.length > 0) {
        UI.btnLoad('ca-btn',false,'Submit Application');
        return UI.setAlert('ca-alert', 'This email is already registered. Please use a different email address.');
      }
      
      const userCredential = await firebase.auth().createUserWithEmailAndPassword(email, pass);
      await userCredential.user.updateProfile({ displayName: name });
      
      const uid = userCredential.user.uid;
      
      await firebase.firestore().collection('cas').doc(uid).set({
        id: uid,
        name: name,
        email: email,
        department: dept,
        status: 'pending',
        createdAt: Date.now(),
        firebaseUid: uid,
        appliedAt: Date.now()
      });
      
      await firebase.auth().signOut();
      
      UI.btnLoad('ca-btn',false,'Submit Application');
      
      await logActivity('COADMIN_APPLIED', {
        details: `${name} (${email}) from ${dept} department applied for Co-Administrator access.`,
        name: name,
        email: email,
        department: dept
      }, 'info');
      
      await MODAL.success('Application Submitted', `<div style="text-align: center;"><i class="fas fa-check-circle" style="font-size: 48px; color: var(--teal); margin-bottom: 15px;"></i><p><strong>Thank you for applying, ${escapeHtml(name)}</strong></p><p>Your application has been submitted for review.</p><p>The administrator will review your application.</p><p class="note">You will receive an email when your application is approved.</p></div>`);
      
      if (typeof APP !== 'undefined') APP.goTo('admin-login');
      
    } catch(err) {
      console.error('[AUTH] Co-admin application error:', err);
      UI.btnLoad('ca-btn',false,'Submit Application');
      
      await logActivity('COADMIN_APPLICATION_FAILED', { details: err.message, email: email }, 'error');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'coadmin_application' }, extra: { email: email, name: name, department: dept } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Submission failed. Please try again.');
      UI.setAlert('ca-alert', userMessage);
    }
  }

  // ==================== LECTURER SIGNUP ====================
  
  async function lecSignup() {
    const uid = getElem('ls-uid')?.value.trim().toUpperCase();
    const name = getElem('ls-name')?.value.trim();
    const email = getElem('ls-email')?.value.trim().toLowerCase();
    const dept = getElem('ls-dept')?.value;
    const pass = getElem('ls-pass')?.value;
    const pass2 = getElem('ls-pass2')?.value;
    
    UI.clrAlert('ls-alert');
    if(!uid||!name||!email||!dept||!pass) return UI.setAlert('ls-alert','All fields are required.');
    
    const hasMinLength = pass.length >= 8;
    const hasUpperCase = /[A-Z]/.test(pass);
    const hasLowerCase = /[a-z]/.test(pass);
    const hasNumber = /[0-9]/.test(pass);
    
    if (!hasMinLength) return UI.setAlert('ls-alert','Password must be at least 8 characters.');
    if (!hasUpperCase) return UI.setAlert('ls-alert','Password must contain at least one uppercase letter.');
    if (!hasLowerCase) return UI.setAlert('ls-alert','Password must contain at least one lowercase letter.');
    if (!hasNumber) return UI.setAlert('ls-alert','Password must contain at least one number.');
    
    if(pass!==pass2) return UI.setAlert('ls-alert','Passwords do not match.');
    
    UI.btnLoad('ls-btn',true);
    
    try {
      const uidDoc = await firebase.firestore().collection('uids').doc(uid).get();
      const uidData = uidDoc.data();
      
      if(!uidData || uidData.status !== 'available') {
        UI.btnLoad('ls-btn',false,'Create account');
        await logActivity('LECTURER_REGISTRATION_FAILED', { details: `Invalid UID: ${uid}`, email: email, uid: uid }, 'warning');
        return UI.setAlert('ls-alert','Invalid, already used, or revoked Unique ID.');
      }
      
      if (uidData.email && uidData.email.toLowerCase() !== email) {
        UI.btnLoad('ls-btn',false,'Create account');
        return UI.setAlert('ls-alert', `This UID was generated for ${uidData.email}. Please use that email address.`);
      }
      
      let existingFirebaseUser = false;
      try {
        const methods = await firebase.auth().fetchSignInMethodsForEmail(email);
        if (methods && methods.length > 0) existingFirebaseUser = true;
      } catch (checkErr) {}
      
      if(existingFirebaseUser) {
        UI.btnLoad('ls-btn',false,'Create account');
        return UI.setAlert('ls-alert','An account with this email already exists. Please sign in.');
      }
      
      const lecCheck = await firebase.firestore().collection('lecs').where('email', '==', email).limit(1).get();
      if(!lecCheck.empty) {
        UI.btnLoad('ls-btn',false,'Create account');
        return UI.setAlert('ls-alert','An account with this email already exists.');
      }
      
      const userCredential = await firebase.auth().createUserWithEmailAndPassword(email, pass);
      await userCredential.user.updateProfile({ displayName: name });
      
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      await userCredential.user.getIdToken(true);
      
      await firebase.firestore().collection('uids').doc(uid).update({ 
        status: 'assigned', 
        assignedTo: email, 
        assignedAt: Date.now(),
        assignedToName: name
      });
      
      const hashedPassword = await UI.hashPw(pass);
      
      const lec = {
        id: userCredential.user.uid,
        lecId: uid,
        name: name,
        email: email,
        department: dept,
        createdAt: Date.now(),
        firebaseUid: userCredential.user.uid,
        status: 'active',
        pwHash: hashedPassword
      };
      
      await firebase.firestore().collection('lecs').doc(userCredential.user.uid).set(lec);
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).set({
        role: 'lecturer',
        entityId: userCredential.user.uid,
        email: email,
        createdAt: Date.now()
      });
      
      UI.btnLoad('ls-btn',false,'Create account');
      
      await logActivity('LECTURER_REGISTERED', {
        details: `${name} (${email}) from ${dept} department registered using UID ${uid}.`,
        name: name,
        email: email,
        department: dept,
        uid: uid
      }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: userCredential.user.uid, email: email, role: 'lecturer' });
      }
      
      await MODAL.success('Account created', `Welcome, ${escapeHtml(name)}! Your lecturer account has been created.`);
      
      if (typeof APP !== 'undefined' && APP.activateLecturer) {
        await APP.activateLecturer({...lec, role: 'lecturer'});
      }
      
    } catch(err) {
      console.error('[AUTH] Lecturer signup error:', err);
      UI.btnLoad('ls-btn',false,'Create account');
      
      await logActivity('LECTURER_REGISTRATION_FAILED', { details: err.message, email: email }, 'error');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'lecturer_signup' }, extra: { email: email, uid: uid } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Registration failed. Please try again.');
      UI.setAlert('ls-alert', userMessage);
    }
  }

  // ==================== LECTURER LOGIN ====================
  
  async function lecLogin() {
    console.log('[AUTH] lecLogin called');
    const email = getElem('ll-email')?.value.trim().toLowerCase();
    const pass = getElem('ll-pass')?.value;
    UI.clrAlert('ll-alert');
    if(!email||!pass) return UI.setAlert('ll-alert','Enter your email and password.');
    
    UI.btnLoad('ll-btn',true);
    
    try {
      const userCredential = await firebase.auth().signInWithEmailAndPassword(email, pass);
      
      const lecSnapshot = await firebase.firestore().collection('lecs').where('email', '==', email).limit(1).get();
      let lec = null;
      
      if (!lecSnapshot.empty) {
        lec = { id: lecSnapshot.docs[0].id, ...lecSnapshot.docs[0].data() };
      }
      
      if (!lec) {
        await firebase.auth().signOut();
        UI.btnLoad('ll-btn',false,'Sign in');
        await logActivity('LECTURER_LOGIN_FAILED', { details: `No lecturer account found for ${email}`, email: email }, 'warning');
        return UI.setAlert('ll-alert', 'No lecturer account found. Please register first.');
      }
      
      if (lec.status === 'suspended') {
        await firebase.auth().signOut();
        UI.btnLoad('ll-btn',false,'Sign in');
        await logActivity('LECTURER_LOGIN_FAILED', { details: `Suspended account: ${email}`, email: email }, 'warning');
        return UI.setAlert('ll-alert', 'Your account has been suspended. Please contact the administrator.');
      }
      
      await firebase.firestore().collection('lecs').doc(lec.id).update({ lastLoginAt: Date.now() });
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).update({ lastLoginAt: Date.now() }, { merge: true });
      
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      
      UI.btnLoad('ll-btn',false,'Sign in');
      
      await logActivity('LECTURER_LOGIN', { details: `Lecturer ${email} logged in successfully`, email: email, name: lec.name, department: lec.department }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: lec.id, email: email, role: 'lecturer' });
      }
      
      if (typeof APP !== 'undefined' && APP.activateLecturer) {
        await APP.activateLecturer({...lec, role: 'lecturer'});
      }
      
    } catch(err) {
      console.error('[AUTH] Lecturer login error:', err);
      UI.btnLoad('ll-btn',false,'Sign in');
      
      await logActivity('LECTURER_LOGIN_FAILED', { details: err.message, email: email }, 'warning');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'lecturer_login' }, extra: { email: email } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Login failed. Please try again.');
      UI.setAlert('ll-alert', userMessage);
    }
  }

  const lecLogout = async () => { 
    if(window.LEC && LEC.stopTimers) LEC.stopTimers(); 
    await clearSession(); 
    if (typeof APP !== 'undefined') APP.goTo('landing'); 
  };

  // ==================== TA LOGIN (WITH LECTURER SWITCHING) ====================
  
  async function taLogin() {
    console.log('[AUTH] taLogin called');
    const email = getElem('tl-email')?.value.trim().toLowerCase();
    const pass = getElem('tl-pass')?.value;
    UI.clrAlert('tl-alert');
    if (!email || !pass) {
      UI.btnLoad('tl-btn', false, 'Sign in');
      return UI.setAlert('tl-alert', 'Enter your email and password.');
    }
    
    UI.btnLoad('tl-btn', true);
    
    try {
      const userCredential = await firebase.auth().signInWithEmailAndPassword(email, pass);
      
      const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', email).limit(1).get();
      let ta = null;
      
      if (!taSnapshot.empty) {
        ta = { id: taSnapshot.docs[0].id, ...taSnapshot.docs[0].data() };
      }
      
      if (!ta) {
        await firebase.auth().signOut();
        UI.btnLoad('tl-btn', false, 'Sign in');
        await logActivity('TA_LOGIN_FAILED', { details: `No TA account found for ${email}`, email: email }, 'warning');
        return UI.setAlert('tl-alert', 'No TA account found. Please use the invitation link to register.');
      }
      
      if (ta.active === false) {
        await firebase.auth().signOut();
        UI.btnLoad('tl-btn', false, 'Sign in');
        return UI.setAlert('tl-alert', 'Your account has been deactivated.');
      }
      
      await firebase.firestore().collection('tas').doc(ta.id).update({ lastLoginAt: Date.now() });
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).update({ lastLoginAt: Date.now() }, { merge: true });
      
      const lecturers = ta.lecturers || [];
      const endedTenures = ta.endedTenures || {};
      const activeLecturers = [];
      
      for (const lecId of lecturers) {
        if (endedTenures[lecId]) continue;
        try {
          const lecturerDoc = await firebase.firestore().collection('lecs').doc(lecId).get();
          const lecturer = lecturerDoc.data();
          if (lecturer && lecturer.active !== false && lecturer.status !== 'suspended') {
            activeLecturers.push({
              id: lecturer.id,
              name: lecturer.name,
              email: lecturer.email,
              department: lecturer.department
            });
          }
        } catch (err) {
          console.warn('[AUTH] Could not fetch lecturer:', lecId);
        }
      }
      
      if (activeLecturers.length === 0) {
        await firebase.auth().signOut();
        UI.btnLoad('tl-btn', false, 'Sign in');
        return UI.setAlert('tl-alert', 'You have no active lecturer assignments.');
      }
      
      let selected = activeLecturers[0];
      if (activeLecturers.length > 1) {
        selected = await _selectLecturerModal(activeLecturers);
        if (!selected) {
          await firebase.auth().signOut();
          UI.btnLoad('tl-btn', false, 'Sign in');
          return;
        }
      }
      
      // CRITICAL: Store active lecturer in session storage
      sessionStorage.setItem('active_lecturer_id', selected.id);
      sessionStorage.setItem('active_lecturer_name', selected.name);
      sessionStorage.setItem('active_lecturer_email', selected.email);
      sessionStorage.setItem('active_lecturer_dept', selected.department || '');
      
      console.log('[AUTH] TA login - Stored active lecturer:', selected.name);
      
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      
      UI.btnLoad('tl-btn', false, 'Sign in');
      console.log('[AUTH] TA login successful for lecturer:', selected.name);
      
      await logActivity('TA_LOGIN', {
        details: `TA ${email} logged in for ${selected.name}`,
        email: email,
        taName: ta.name,
        lecturerName: selected.name,
        lecturerId: selected.id
      }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: ta.id, email: email, role: 'ta' });
        Sentry.addBreadcrumb(`TA ${ta.name} logged in for ${selected.name}`, 'auth', 'info');
      }
      
      if (typeof APP !== 'undefined' && APP.activateLecturer) {
        await APP.activateLecturer({ 
          ...ta, 
          role: 'ta', 
          activeLecturerId: selected.id, 
          activeLecturer: selected,
          activeLecturerName: selected.name
        });
      }
      
    } catch(err) {
      UI.btnLoad('tl-btn', false, 'Sign in');
      console.error('TA login error:', err);
      
      await logActivity('TA_LOGIN_FAILED', { details: err.message, email: email }, 'warning');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'ta_login' }, extra: { email: email } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Login failed. Please try again.');
      UI.setAlert('tl-alert', userMessage);
    }
  }

  // ==================== TA LECTURER SWITCHING ====================
  
  async function switchLecturer() {
    console.log('[AUTH] switchLecturer called');
    
    const currentUser = firebase.auth().currentUser;
    if (!currentUser) {
      await MODAL.error('Not Authorized', 'Please log in first.');
      return;
    }
    
    const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', currentUser.email).limit(1).get();
    let ta = null;
    
    if (!taSnapshot.empty) {
      ta = { id: taSnapshot.docs[0].id, ...taSnapshot.docs[0].data() };
    }
    
    if (!ta) {
      await MODAL.error('Not Authorized', 'Only Teaching Assistants can switch lecturers.');
      return;
    }
    
    const lecturers = ta.lecturers || [];
    const endedTenures = ta.endedTenures || {};
    const activeLecturers = [];
    
    for (const lecId of lecturers) {
      if (endedTenures[lecId]) continue;
      try {
        const lecturerDoc = await firebase.firestore().collection('lecs').doc(lecId).get();
        const lecturer = lecturerDoc.data();
        if (lecturer && lecturer.active !== false && lecturer.status !== 'suspended') {
          const isCurrent = sessionStorage.getItem('active_lecturer_id') === lecId;
          activeLecturers.push({
            id: lecturer.id,
            name: lecturer.name,
            email: lecturer.email,
            department: lecturer.department,
            isCurrent: isCurrent
          });
        }
      } catch(e) {
        console.warn('[AUTH] Could not fetch lecturer:', lecId);
      }
    }
    
    if (activeLecturers.length <= 1) {
      await MODAL.alert('No Other Lecturers', 'You are only assigned to one lecturer.');
      return;
    }
    
    const optionsHtml = activeLecturers.map(lec => `
      <div onclick="AUTH.performLecturerSwitch('${lec.id}')" style="
        padding: 15px; 
        border: 2px solid ${lec.isCurrent ? 'var(--teal)' : 'var(--border)'}; 
        border-radius: 12px; 
        margin-bottom: 12px; 
        cursor: pointer;
        background: ${lec.isCurrent ? 'var(--teal-s)' : 'var(--surface)'};
        transition: all 0.2s;
        display: flex;
        align-items: center;
        gap: 12px;">
        <div style="font-size: 40px;"><i class="fas fa-chalkboard-user"></i></div>
        <div style="flex: 1;">
          <div style="font-weight: 700; color: var(--ug); font-size: 16px;">${escapeHtml(lec.name)}</div>
          <div style="font-size: 12px; color: var(--text3); margin-top: 4px;">${escapeHtml(lec.department || 'Department')}</div>
        </div>
        ${lec.isCurrent ? '<div style="color: var(--teal); font-weight: bold;">Current</div>' : '<div style="font-size: 20px;">→</div>'}
      </div>
    `).join('');
    
    await MODAL.alert('Switch Lecturer Dashboard', optionsHtml, { 
      icon: '<i class="fas fa-exchange-alt"></i>', 
      btnLabel: 'Cancel', 
      width: '500px' 
    });
  }
  
  async function performLecturerSwitch(lecturerId) {
    console.log('[AUTH] performLecturerSwitch called for:', lecturerId);
    MODAL.close();
    
    try {
      const lecturerDoc = await firebase.firestore().collection('lecs').doc(lecturerId).get();
      const lecturer = lecturerDoc.data();
      
      if (!lecturer) {
        await MODAL.error('Error', 'Lecturer not found.');
        return;
      }
      
      sessionStorage.setItem('active_lecturer_id', lecturer.id);
      sessionStorage.setItem('active_lecturer_name', lecturer.name);
      sessionStorage.setItem('active_lecturer_email', lecturer.email);
      sessionStorage.setItem('active_lecturer_dept', lecturer.department || '');

      // Clear all module caches so TA sees the new lecturer's fresh data
      if (typeof SESSION_COURSES !== 'undefined' && SESSION_COURSES.clearCaches) SESSION_COURSES.clearCaches();
      if (typeof SESSION_ATTENDANCE !== 'undefined' && SESSION_ATTENDANCE.clearCache) SESSION_ATTENDANCE.clearCache();
      if (typeof SESSION_SESSIONS !== 'undefined' && SESSION_SESSIONS.clearCache) SESSION_SESSIONS.clearCache();

      console.log('[AUTH] Switched to lecturer:', lecturer.name);
      
      const currentUser = firebase.auth().currentUser;
      const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', currentUser.email).limit(1).get();
      let ta = null;
      
      if (!taSnapshot.empty) {
        ta = { id: taSnapshot.docs[0].id, ...taSnapshot.docs[0].data() };
      }
      
      await logActivity('TA_LECTURER_SWITCHED', {
        details: `TA ${ta?.email} switched to lecturer ${lecturer.name}`,
        taEmail: ta?.email,
        lecturerName: lecturer.name,
        lecturerId: lecturer.id
      }, 'info');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.addBreadcrumb(`TA ${ta?.name} switched to lecturer ${lecturer.name}`, 'auth', 'info');
      }
      
      await MODAL.success('Lecturer Switched', `You are now viewing dashboard for ${lecturer.name}.`);
      
      if (typeof APP !== 'undefined' && APP.activateLecturer) {
        await APP.activateLecturer({ 
          ...ta, 
          role: 'ta', 
          activeLecturerId: lecturer.id, 
          activeLecturer: lecturer,
          activeLecturerName: lecturer.name
        });
      }
      
      if (typeof LEC !== 'undefined') {
        if (LEC.resetForm) LEC.resetForm();
        if (LEC.loadDashboardStats) LEC.loadDashboardStats();
        if (LEC.switchTab) LEC.switchTab('mycourses');
      }
      
    } catch(err) {
      console.error('[AUTH] Lecturer switch error:', err);
      await MODAL.error('Error', err.message);
    }
  }

  // ==================== SELECT LECTURER MODAL ====================
  
  async function _selectLecturerModal(lecturers) {
    return new Promise((resolve) => {
      const options = lecturers.map((l, i) => `
        <div onclick="AUTH._selectLecturerCallback(${i})" style="
          padding: 16px; 
          border: 2px solid var(--border); 
          border-radius: 12px; 
          margin-bottom: 12px; 
          cursor: pointer;
          background: var(--surface);
          transition: all 0.2s;
          display: flex;
          align-items: center;
          gap: 12px;">
          <div style="font-size: 40px;"><i class="fas fa-chalkboard-user"></i></div>
          <div style="flex: 1;">
            <div style="font-weight: 700; color: var(--ug); font-size: 16px;">${escapeHtml(l.name)}</div>
            <div style="font-size: 12px; color: var(--text3); margin-top: 4px;">${escapeHtml(l.department || 'Department')}</div>
          </div>
          <div style="font-size: 20px;">→</div>
        </div>
      `).join('');
      
      MODAL.alert(
        'Select Lecturer Dashboard',
        `<div style="text-align: center; margin-bottom: 20px;">
           <p>You are assigned as TA to multiple lecturers. Select which dashboard to access:</p>
         </div>
         ${options}`,
        { icon: '', btnLabel: 'Cancel', width: '500px' }
      ).then(() => resolve(null));
      
      window._selectLecturerCallback = (index) => {
        MODAL.close();
        resolve(lecturers[index]);
      };
    });
  }

  // ==================== TA INVITATION HANDLING ====================

  async function checkTAInviteOnLoad() {
    console.log('[AUTH] Checking TA invite');
    
    const inviteHandler = document.getElementById('ta-invite-handler');
    if (!inviteHandler) {
      console.error('[AUTH] TA invite handler element not found');
      return;
    }
    
    const urlParams = new URLSearchParams(window.location.search);
    let inviteParam = urlParams.get('invite');
    
    if (!inviteParam && window.location.hash) {
      const hashParams = new URLSearchParams(window.location.hash.split('?')[1]);
      inviteParam = hashParams.get('invite');
    }
    
    console.log('[AUTH] Invite parameter found:', inviteParam);
    
    if (!inviteParam) {
      inviteHandler.style.display = 'none';
      return;
    }
    
    inviteHandler.style.display = 'block';
    
    document.querySelectorAll('.view').forEach(view => {
      view.classList.remove('active');
      view.style.display = 'none';
    });
    
    const loadingDiv = document.getElementById('ta-loading');
    const errorDiv = document.getElementById('ta-error');
    const existingPanel = document.getElementById('existing-ta-panel');
    const newPanel = document.getElementById('new-ta-panel');
    const titleEl = document.getElementById('ta-signup-title');
    const subEl = document.getElementById('ta-signup-sub');
    
    if (loadingDiv) loadingDiv.style.display = 'block';
    if (errorDiv) errorDiv.style.display = 'none';
    if (existingPanel) existingPanel.style.display = 'none';
    if (newPanel) newPanel.style.display = 'none';
    
    try {
      const inviteDoc = await firebase.firestore().collection('taInvites').doc(inviteParam).get();
      const invite = inviteDoc.data();
      
      if (!invite) {
        if (loadingDiv) loadingDiv.style.display = 'none';
        if (errorDiv) {
          const errorTitle = document.getElementById('ta-error-title');
          const errorMsg = document.getElementById('ta-error-message');
          if (errorTitle) errorTitle.textContent = 'Invalid Invitation';
          if (errorMsg) errorMsg.innerHTML = 'This invitation link is invalid. Please contact your lecturer.';
          errorDiv.style.display = 'block';
        }
        return;
      }
      
      if (invite.usedAt) {
        if (loadingDiv) loadingDiv.style.display = 'none';
        if (errorDiv) {
          const errorTitle = document.getElementById('ta-error-title');
          const errorMsg = document.getElementById('ta-error-message');
          if (errorTitle) errorTitle.textContent = 'Invitation Already Used';
          if (errorMsg) errorMsg.innerHTML = 'This invitation has already been used.';
          errorDiv.style.display = 'block';
        }
        return;
      }
      
      if (invite.expiresAt < Date.now()) {
        if (loadingDiv) loadingDiv.style.display = 'none';
        if (errorDiv) {
          const errorTitle = document.getElementById('ta-error-title');
          const errorMsg = document.getElementById('ta-error-message');
          if (errorTitle) errorTitle.textContent = 'Invitation Expired';
          if (errorMsg) errorMsg.innerHTML = 'This invitation has expired. Please ask your lecturer for a new one.';
          errorDiv.style.display = 'block';
        }
        return;
      }
      
      const currentUser = firebase.auth().currentUser;
      
      const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', invite.toEmail).limit(1).get();
      let existingTa = null;
      let existingTaId = null;
      
      if (!taSnapshot.empty) {
        existingTa = { id: taSnapshot.docs[0].id, ...taSnapshot.docs[0].data() };
        existingTaId = existingTa.id;
      }
      
      let currentUserIsTA = false;
      let currentUserTaData = null;
      if (currentUser && !taSnapshot.empty) {
        const taByUid = await firebase.firestore().collection('tas').doc(currentUser.uid).get();
        if (taByUid.exists) {
          currentUserIsTA = true;
          currentUserTaData = { id: taByUid.id, ...taByUid.data() };
        }
      }
      
      if (titleEl) titleEl.innerHTML = 'Teaching Assistant Invitation';
      
      if (currentUserIsTA && currentUserTaData) {
        if (subEl) subEl.innerHTML = `You have been invited by ${invite.lecturerName} to become a Teaching Assistant for their courses.`;
        
        const taNameEl = document.getElementById('existing-ta-name');
        if (taNameEl) taNameEl.textContent = `${currentUserTaData.name} (${currentUserTaData.email})`;
        
        const emailInput = document.getElementById('existing-ta-email');
        if (emailInput) emailInput.value = currentUserTaData.email;
        
        const lecturerNameEl = document.getElementById('invite-lecturer');
        const deptEl = document.getElementById('invite-dept');
        if (lecturerNameEl) lecturerNameEl.textContent = invite.lecturerName || 'Lecturer';
        if (deptEl) deptEl.textContent = invite.department || 'Department not specified';
        
        window.currentInviteData = {
          key: inviteParam,
          lecturerId: invite.lecturerId,
          lecturerName: invite.lecturerName,
          taId: currentUserTaData.id,
          taEmail: currentUserTaData.email,
          isExistingTA: true
        };
        
        const acceptBtn = document.getElementById('accept-invite-btn');
        const declineBtn = document.getElementById('decline-invite-btn');
        if (acceptBtn) acceptBtn.onclick = () => acceptTAInvitationWithPassword();
        if (declineBtn) declineBtn.onclick = () => declineTAInvitation(inviteParam);
        
        if (loadingDiv) loadingDiv.style.display = 'none';
        if (existingPanel) existingPanel.style.display = 'block';
        
      } else if (existingTa) {
        if (subEl) subEl.innerHTML = `You have been invited by ${invite.lecturerName} to become a Teaching Assistant. Please log in to accept.`;
        
        const taNameEl = document.getElementById('existing-ta-name');
        if (taNameEl) taNameEl.textContent = `${existingTa.name} (${existingTa.email})`;
        
        const emailInput = document.getElementById('existing-ta-email');
        if (emailInput) emailInput.value = existingTa.email;
        
        const lecturerNameEl = document.getElementById('invite-lecturer');
        const deptEl = document.getElementById('invite-dept');
        if (lecturerNameEl) lecturerNameEl.textContent = invite.lecturerName || 'Lecturer';
        if (deptEl) deptEl.textContent = invite.department || 'Department not specified';
        
        window.currentInviteData = {
          key: inviteParam,
          lecturerId: invite.lecturerId,
          lecturerName: invite.lecturerName,
          taId: existingTa.id,
          taEmail: existingTa.email,
          isExistingTA: true
        };
        
        const acceptBtn = document.getElementById('accept-invite-btn');
        const declineBtn = document.getElementById('decline-invite-btn');
        if (acceptBtn) acceptBtn.onclick = () => acceptTAInvitationWithPassword();
        if (declineBtn) declineBtn.onclick = () => declineTAInvitation(inviteParam);
        
        if (loadingDiv) loadingDiv.style.display = 'none';
        if (existingPanel) existingPanel.style.display = 'block';
        
      } else {
        if (subEl) subEl.innerHTML = `Complete registration to work with ${invite.lecturerName}.`;
        
        const codeInput = document.getElementById('new-ts-code');
        if (codeInput) codeInput.value = invite.code;
        
        if (invite.toEmail) {
          const emailInput = document.getElementById('new-ts-email');
          if (emailInput) {
            emailInput.value = invite.toEmail;
            emailInput.readOnly = true;
            emailInput.style.background = 'var(--surface2)';
          }
        }
        
        const newInviteLecturerEl = document.getElementById('new-invite-lecturer');
        if (newInviteLecturerEl) {
          newInviteLecturerEl.innerHTML = `You have been invited by ${invite.lecturerName || 'a lecturer'} to become a Teaching Assistant.`;
        }
        
        window.currentInviteData = {
          key: inviteParam,
          lecturerId: invite.lecturerId,
          lecturerName: invite.lecturerName,
          code: invite.code,
          toEmail: invite.toEmail,
          isExistingTA: false
        };
        
        const createBtn = document.getElementById('create-ta-btn');
        if (createBtn) createBtn.onclick = () => registerNewTAWithInvite();
        
        if (loadingDiv) loadingDiv.style.display = 'none';
        if (newPanel) newPanel.style.display = 'block';
      }
      
    } catch(err) {
      console.error('[AUTH] Check TA invite error:', err);
      if (loadingDiv) loadingDiv.style.display = 'none';
      if (errorDiv) {
        const errorTitle = document.getElementById('ta-error-title');
        const errorMsg = document.getElementById('ta-error-message');
        if (errorTitle) errorTitle.textContent = 'Error';
        if (errorMsg) errorMsg.innerHTML = 'Could not load invitation details. Please try again.';
        errorDiv.style.display = 'block';
      }
    }
  }

  async function acceptTAInvitationWithPassword() {
    console.log('[AUTH] Accepting TA invitation with password verification');
    
    const password = document.getElementById('existing-ta-password')?.value;
    const alertDiv = document.getElementById('ts-alert');
    
    if (!password) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Please enter your password to confirm.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    
    const inviteData = window.currentInviteData;
    if (!inviteData) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Invitation data not found. Please refresh the page.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    
    const acceptBtn = document.getElementById('accept-invite-btn');
    if (acceptBtn) {
      acceptBtn.disabled = true;
      acceptBtn.innerHTML = 'Verifying...';
    }
    
    try {
      const userCredential = await firebase.auth().signInWithEmailAndPassword(inviteData.taEmail, password);
      
      if (!userCredential.user) {
        throw new Error('Invalid password');
      }
      
      const taDoc = await firebase.firestore().collection('tas').doc(inviteData.taId).get();
      const ta = taDoc.data();
      
      if (!ta) {
        throw new Error('TA account not found');
      }
      
      const currentLecturers = ta.lecturers || [];
      if (currentLecturers.includes(inviteData.lecturerId)) {
        await MODAL.alert('Already Associated', 'You are already working with this lecturer.');
        if (acceptBtn) {
          acceptBtn.disabled = false;
          acceptBtn.innerHTML = 'Accept Invitation';
        }
        return;
      }
      
      currentLecturers.push(inviteData.lecturerId);
      
      await firebase.firestore().collection('tas').doc(inviteData.taId).update({
        lecturers: currentLecturers,
        updatedAt: Date.now(),
        lastInviteAccepted: Date.now()
      });
      
      await firebase.firestore().collection('taInvites').doc(inviteData.key).update({
        usedAt: Date.now(),
        accepted: true,
        status: 'accepted',
        acceptedAt: Date.now()
      });
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).set({
        role: 'ta',
        entityId: inviteData.taId,
        email: inviteData.taEmail,
        updatedAt: Date.now()
      }, { merge: true });
      
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      
      await logActivity('TA_INVITE_ACCEPTED', {
        details: `TA ${inviteData.taEmail} accepted invite from ${inviteData.lecturerName}`,
        taEmail: inviteData.taEmail,
        lecturerName: inviteData.lecturerName
      }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: inviteData.taId, email: inviteData.taEmail, role: 'ta' });
        Sentry.addBreadcrumb(`TA ${inviteData.taEmail} accepted invitation from ${inviteData.lecturerName}`, 'auth', 'info');
      }
      
      await MODAL.success(
        'Invitation Accepted',
        `<div style="text-align: center;">
           <i class="fas fa-check-circle" style="font-size: 48px; color: var(--teal); margin-bottom: 10px;"></i>
           <p>You have been added as a Teaching Assistant for ${inviteData.lecturerName}.</p>
           <p>You are now logged in. Click OK to go to your dashboard.</p>
         </div>`
      );
      
      const updatedTaDoc = await firebase.firestore().collection('tas').doc(inviteData.taId).get();
      const updatedTa = updatedTaDoc.data();
      
      if (typeof APP !== 'undefined' && APP.activateLecturer) {
        await APP.activateLecturer({ 
          ...updatedTa, 
          role: 'ta', 
          activeLecturerId: inviteData.lecturerId, 
          activeLecturer: { name: inviteData.lecturerName },
          activeLecturerName: inviteData.lecturerName
        });
      }
      
    } catch (err) {
      console.error('[AUTH] Accept invitation error:', err);
      await logActivity('TA_INVITE_ACCEPT_FAILED', { details: err.message, email: inviteData?.taEmail }, 'error');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'ta_accept_invite' }, extra: { email: inviteData?.taEmail, lecturerId: inviteData?.lecturerId } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Failed to accept invitation. Please check your password and try again.');
      if (alertDiv) {
        alertDiv.innerHTML = userMessage;
        alertDiv.className = 'alert alert-err show';
      }
      if (acceptBtn) {
        acceptBtn.disabled = false;
        acceptBtn.innerHTML = 'Accept Invitation';
      }
    }
  }

  async function declineTAInvitation(inviteKey) {
    console.log('[AUTH] Declining TA invitation:', inviteKey);
    
    const confirmed = await MODAL.confirm(
      'Decline Invitation',
      'Are you sure you want to decline this invitation?',
      { confirmLabel: 'Yes, Decline', confirmCls: 'btn-danger' }
    );
    
    if (!confirmed) return;
    
    try {
      await firebase.firestore().collection('taInvites').doc(inviteKey).update({
        usedAt: Date.now(),
        accepted: false,
        status: 'declined',
        declinedAt: Date.now()
      });
      
      await logActivity('TA_INVITE_DECLINED', { details: `TA invitation ${inviteKey} was declined` }, 'info');
      
      await MODAL.success(
        'Invitation Declined',
        `<div style="text-align: center;">
           <i class="fas fa-times-circle" style="font-size: 48px; color: var(--danger); margin-bottom: 10px;"></i>
           <p>You have declined the invitation.</p>
         </div>`
      );
      
      setTimeout(() => { window.location.href = '/'; }, 2000);
      
    } catch (err) {
      console.error('[AUTH] Decline invitation error:', err);
      await logActivity('TA_INVITE_DECLINE_FAILED', { details: err.message }, 'error');
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Failed to decline invitation.');
      await MODAL.error('Error', userMessage);
    }
  }

  // ==================== REGISTER NEW TA WITH INVITE ====================
  
  async function registerNewTAWithInvite() {
    console.log('[AUTH] Registering new TA with invite');
    
    const code = document.getElementById('new-ts-code')?.value.trim().toUpperCase();
    const name = document.getElementById('new-ts-name')?.value.trim();
    const email = document.getElementById('new-ts-email')?.value.trim().toLowerCase();
    const pass = document.getElementById('new-ts-pass')?.value;
    const pass2 = document.getElementById('new-ts-pass2')?.value;
    const alertDiv = document.getElementById('ts-alert');
    
    if (alertDiv) {
      alertDiv.style.display = 'block';
      alertDiv.innerHTML = '';
    }
    
    if (!code) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Invite code not found. Please refresh the page.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    if (!name || !email || !pass) {
      if (alertDiv) {
        alertDiv.innerHTML = 'All fields are required.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    
    const hasMinLength = pass.length >= 8;
    const hasUpperCase = /[A-Z]/.test(pass);
    const hasLowerCase = /[a-z]/.test(pass);
    const hasNumber = /[0-9]/.test(pass);
    
    if (!hasMinLength) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must be at least 8 characters.'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    if (!hasUpperCase) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one uppercase letter.'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    if (!hasLowerCase) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one lowercase letter.'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    if (!hasNumber) {
      if (alertDiv) { alertDiv.innerHTML = 'Password must contain at least one number.'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (pass !== pass2) {
      if (alertDiv) { alertDiv.innerHTML = 'Passwords do not match.'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    const inviteData = window.currentInviteData;
    if (!inviteData) {
      if (alertDiv) { alertDiv.innerHTML = 'Invitation data not found. Please refresh the page.'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (code !== inviteData.code) {
      if (alertDiv) { alertDiv.innerHTML = 'Invalid invite code.'; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    if (inviteData.toEmail && inviteData.toEmail !== email) {
      if (alertDiv) { alertDiv.innerHTML = `This invitation was sent to ${inviteData.toEmail}. Please use that email address.`; alertDiv.className = 'alert alert-err show'; }
      return;
    }
    
    const createBtn = document.getElementById('create-ta-btn');
    if (createBtn) {
      createBtn.disabled = true;
      createBtn.innerHTML = 'Creating account...';
    }
    
    try {
      const lecturerDoc = await firebase.firestore().collection('lecs').doc(inviteData.lecturerId).get();
      const lecturer = lecturerDoc.data();
      
      if (!lecturer) {
        throw new Error('The lecturer who invited you no longer exists.');
      }
      
      const lecturerCheck = await firebase.firestore().collection('lecs').where('email', '==', email).limit(1).get();
      if (!lecturerCheck.empty) {
        throw new Error('This email is already registered as a lecturer. Please use a different email address for TA account (e.g., @st.ug.edu.gh).');
      }
      
      let existingFirebaseUser = false;
      try {
        const methods = await firebase.auth().fetchSignInMethodsForEmail(email);
        if (methods && methods.length > 0) existingFirebaseUser = true;
      } catch (checkErr) {}
      
      let userCredential;
      if (existingFirebaseUser) {
        userCredential = await firebase.auth().signInWithEmailAndPassword(email, pass);
      } else {
        userCredential = await firebase.auth().createUserWithEmailAndPassword(email, pass);
        await userCredential.user.updateProfile({ displayName: name });
      }
      
      const uid = userCredential.user.uid;
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      
      const hashedPassword = await UI.hashPw(pass);
      
      const existingTaDoc = await firebase.firestore().collection('tas').doc(uid).get();
      
      if (existingTaDoc.exists) {
        // Use arrayUnion to avoid race condition when two lecturers invite the same TA simultaneously
        await firebase.firestore().collection('tas').doc(uid).update({
          name: name,
          email: email,
          lecturers: firebase.firestore.FieldValue.arrayUnion(inviteData.lecturerId),
          status: 'active',
          active: true,
          updatedAt: Date.now(),
          firebaseUid: uid,
          pwHash: hashedPassword,
          role: 'ta'
        });
      } else {
        await firebase.firestore().collection('tas').doc(uid).set({
          id: uid,
          name: name,
          email: email,
          lecturers: [inviteData.lecturerId],
          status: 'active',
          active: true,
          createdAt: Date.now(),
          endedTenures: {},
          firebaseUid: uid,
          pwHash: hashedPassword,
          role: 'ta',
          invitedBy: inviteData.lecturerId,
          invitedAt: Date.now()
        });
      }
      
      await firebase.firestore().collection('userRoles').doc(uid).set({
        role: 'ta',
        entityId: uid,
        email: email,
        createdAt: Date.now()
      });
      
      await firebase.firestore().collection('taInvites').doc(inviteData.key).update({
        usedAt: Date.now(),
        taId: uid,
        accepted: true,
        status: 'registered'
      });
      
      if (createBtn) {
        createBtn.disabled = false;
        createBtn.innerHTML = 'Create TA Account';
      }
      
      await logActivity('TA_REGISTERED', {
        details: `${name} (${email}) registered as a Teaching Assistant for ${lecturer.name}.`,
        name: name,
        email: email,
        lecturerName: lecturer.name
      }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: uid, email: email, role: 'ta' });
        Sentry.addBreadcrumb(`TA ${name} registered`, 'auth', 'info');
      }
      
      await MODAL.success(
        'TA Account Created',
        `<div style="text-align: center;">
           <div style="font-size: 48px; margin-bottom: 10px;"><i class="fas fa-check-circle" style="color: var(--teal);"></i></div>
           <p><strong>Welcome, ${escapeHtml(name)}!</strong></p>
           <p>You are now a Teaching Assistant for <strong>${escapeHtml(lecturer.name)}</strong>.</p>
           <p>Your permissions are limited to:</p>
           <ul style="text-align: left; margin-top: 10px;">
             <li><i class="fas fa-play-circle"></i> Start and end sessions</li>
             <li><i class="fas fa-list"></i> View attendance records</li>
             <li><i class="fas fa-chart-bar"></i> Generate reports</li>
             <li><i class="fas fa-user"></i> Manage student check-ins</li>
           </ul>
           <p>You cannot add other TAs or modify course settings.</p>
           <p>Click OK to go to your dashboard.</p>
         </div>`
      );
      
      const newTaDoc = await firebase.firestore().collection('tas').doc(uid).get();
      const newTa = newTaDoc.data();
      
      if (typeof APP !== 'undefined' && APP.activateLecturer) {
        await APP.activateLecturer({ 
          ...newTa, 
          role: 'ta', 
          activeLecturerId: inviteData.lecturerId, 
          activeLecturer: lecturer,
          activeLecturerName: lecturer.name
        });
      }
      
    } catch (err) {
      console.error('[AUTH] Register TA error:', err);
      if (createBtn) {
        createBtn.disabled = false;
        createBtn.innerHTML = 'Create TA Account';
      }
      
      await logActivity('TA_REGISTRATION_FAILED', { details: err.message, email: email }, 'error');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'ta_register' }, extra: { email: email, code: code } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Registration failed. Please try again.');
      if (alertDiv) {
        alertDiv.innerHTML = userMessage;
        alertDiv.className = 'alert alert-err show';
      }
    }
  }

  // ==================== TA DIRECT REGISTRATION ====================
  
  async function registerTADirect() {
    console.log('[AUTH] Direct TA registration started');
    
    const code = document.getElementById('ta-direct-code')?.value.trim().toUpperCase();
    const name = document.getElementById('ta-direct-name')?.value.trim();
    const email = document.getElementById('ta-direct-email')?.value.trim().toLowerCase();
    const pass = document.getElementById('ta-direct-pass')?.value;
    const pass2 = document.getElementById('ta-direct-pass2')?.value;
    const alertDiv = document.getElementById('ta-direct-alert');
    
    if (alertDiv) {
      alertDiv.style.display = 'block';
      alertDiv.innerHTML = '';
      alertDiv.className = 'alert';
    }
    
    if (!code) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Please enter your invitation code.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    
    if (!name || !email || !pass) {
      if (alertDiv) {
        alertDiv.innerHTML = 'All fields are required.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    
    const hasMinLength = pass.length >= 8;
    const hasUpperCase = /[A-Z]/.test(pass);
    const hasLowerCase = /[a-z]/.test(pass);
    const hasNumber = /[0-9]/.test(pass);
    
    if (!hasMinLength) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Password must be at least 8 characters.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    if (!hasUpperCase) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Password must contain at least one uppercase letter.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    if (!hasLowerCase) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Password must contain at least one lowercase letter.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    if (!hasNumber) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Password must contain at least one number.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    
    if (pass !== pass2) {
      if (alertDiv) {
        alertDiv.innerHTML = 'Passwords do not match.';
        alertDiv.className = 'alert alert-err show';
      }
      return;
    }
    
    const btn = document.getElementById('ta-direct-register-btn');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = 'Verifying invitation...';
    }
    
    try {
      const inviteQuery = await firebase.firestore().collection('taInvites')
        .where('code', '==', code)
        .where('usedAt', '==', null)
        .limit(1)
        .get();
      
      if (inviteQuery.empty) {
        throw new Error('Invalid or expired invitation code.');
      }
      
      const inviteDoc = inviteQuery.docs[0];
      const invite = inviteDoc.data();
      
      if (invite.expiresAt < Date.now()) {
        throw new Error('This invitation code has expired.');
      }
      
      if (invite.toEmail && invite.toEmail !== email) {
        throw new Error(`This invitation was sent to ${invite.toEmail}. Please use that email address.`);
      }
      
      const lecturerDoc = await firebase.firestore().collection('lecs').doc(invite.lecturerId).get();
      const lecturer = lecturerDoc.data();
      
      if (!lecturer) {
        throw new Error('The lecturer who invited you no longer exists.');
      }
      
      const lecturerCheck = await firebase.firestore().collection('lecs').where('email', '==', email).limit(1).get();
      if (!lecturerCheck.empty) {
        throw new Error('This email is already registered as a lecturer. Please use a different email address for TA account.');
      }
      
      let existingFirebaseUser = false;
      try {
        const methods = await firebase.auth().fetchSignInMethodsForEmail(email);
        if (methods && methods.length > 0) existingFirebaseUser = true;
      } catch (checkErr) {}
      
      let userCredential;
      if (existingFirebaseUser) {
        userCredential = await firebase.auth().signInWithEmailAndPassword(email, pass);
      } else {
        userCredential = await firebase.auth().createUserWithEmailAndPassword(email, pass);
        await userCredential.user.updateProfile({ displayName: name });
      }
      
      const uid = userCredential.user.uid;
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      
      const hashedPassword = await UI.hashPw(pass);
      
      const existingTaDoc = await firebase.firestore().collection('tas').doc(uid).get();
      
      if (existingTaDoc.exists) {
        // Use arrayUnion to avoid race condition
        await firebase.firestore().collection('tas').doc(uid).update({
          name: name,
          email: email,
          lecturers: firebase.firestore.FieldValue.arrayUnion(invite.lecturerId),
          status: 'active',
          active: true,
          updatedAt: Date.now(),
          firebaseUid: uid,
          pwHash: hashedPassword,
          role: 'ta'
        });
      } else {
        await firebase.firestore().collection('tas').doc(uid).set({
          id: uid,
          name: name,
          email: email,
          lecturers: [invite.lecturerId],
          status: 'active',
          active: true,
          createdAt: Date.now(),
          endedTenures: {},
          firebaseUid: uid,
          pwHash: hashedPassword,
          role: 'ta'
        });
      }
      
      await firebase.firestore().collection('userRoles').doc(uid).set({
        role: 'ta',
        entityId: uid,
        email: email,
        createdAt: Date.now()
      });
      
      await inviteDoc.ref.update({
        usedAt: Date.now(),
        taId: uid,
        accepted: true,
        status: 'registered'
      });
      
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = 'Register as TA';
      }
      
      await logActivity('TA_DIRECT_REGISTERED', {
        details: `${name} (${email}) directly registered as a Teaching Assistant for ${lecturer.name}.`,
        name: name,
        email: email,
        lecturerName: lecturer.name
      }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: uid, email: email, role: 'ta' });
        Sentry.addBreadcrumb(`TA ${name} directly registered`, 'auth', 'info');
      }
      
      await MODAL.success(
        'TA Account Created',
        `<div style="text-align: center;">
           <i class="fas fa-check-circle" style="font-size: 48px; color: var(--teal); margin-bottom: 10px;"></i>
           <p><strong>Welcome, ${escapeHtml(name)}!</strong></p>
           <p>You are now a Teaching Assistant for <strong>${escapeHtml(lecturer.name)}</strong>.</p>
           <p>Click OK to go to your dashboard.</p>
         </div>`
      );
      
      document.getElementById('ta-direct-code').value = '';
      document.getElementById('ta-direct-name').value = '';
      document.getElementById('ta-direct-email').value = '';
      document.getElementById('ta-direct-pass').value = '';
      document.getElementById('ta-direct-pass2').value = '';
      
      APP.goTo('ta-login');
      
    } catch (err) {
      console.error('[AUTH] Direct TA registration error:', err);
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = 'Register as TA';
      }
      
      await logActivity('TA_DIRECT_REGISTRATION_FAILED', { details: err.message, email: email }, 'error');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'ta_direct_register' }, extra: { email: email, code: code } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Registration failed. Please try again.');
      if (alertDiv) {
        alertDiv.innerHTML = userMessage;
        alertDiv.className = 'alert alert-err show';
      }
    }
  }

  async function handleLoggedInTAInvite(inviteKey) {
    console.log('[AUTH] Handling logged-in TA invite - redirecting to signup page with invite');
    window.location.href = `${CONFIG.SITE_URL}#ta-signup?invite=${inviteKey}`;
  }

  // ==================== STUDENT SIGNUP ====================
  
  async function studentSignup() {
    console.log('[AUTH] Student signup started');
    
    const email = document.getElementById('ss-email')?.value.trim().toLowerCase();
    
    if (email) {
      try {
        const adminCheck = await firebase.firestore().collection('users').doc('superadmin').get();
        if (adminCheck.exists && adminCheck.data().email === email) {
          await MODAL.alert('Email Already Used', 'This email is registered as a system administrator. Student accounts cannot use admin emails.', { icon: '<i class="fas fa-exclamation-triangle"></i>' });
          return;
        }
        
        const coAdminCheck = await firebase.firestore().collection('cas').where('email', '==', email).limit(1).get();
        if (!coAdminCheck.empty) {
          await MODAL.alert('Email Already Used', 'This email is registered as a co-administrator. Student accounts cannot use admin emails.', { icon: '<i class="fas fa-exclamation-triangle"></i>' });
          return;
        }
      } catch (err) {
        console.warn('[AUTH] Admin email check error:', err);
      }
    }
    
    const studentId = document.getElementById('ss-id')?.value.trim().toUpperCase();
    const name = document.getElementById('ss-name')?.value.trim();
    const password = document.getElementById('ss-pass')?.value;
    const confirmPassword = document.getElementById('ss-pass2')?.value;
    
    const alertDiv = document.getElementById('ss-alert');
    if (alertDiv) {
      alertDiv.innerHTML = '';
      alertDiv.className = 'alert';
      alertDiv.style.display = 'none';
    }
    
    if (!studentId) {
      UI.setAlert('ss-alert', 'Please enter your Student ID');
      return;
    }
    if (!CONFIG.VALIDATION.STUDENT_ID_PATTERN.test(studentId)) {
      UI.setAlert('ss-alert', 'Student ID must be 7 to 10 digits (numbers only)');
      return;
    }
    
    if (!name) {
      UI.setAlert('ss-alert', 'Please enter your full name');
      return;
    }
    
    if (!email) {
      UI.setAlert('ss-alert', 'Please enter your email address');
      return;
    }
    
    if (!CONFIG.VALIDATION.UG_EMAIL_PATTERN.test(email)) {
      UI.setAlert('ss-alert', 'Please use a valid UG email address (@st.ug.edu.gh or @ug.edu.gh)');
      return;
    }
    
    if (!password) {
      UI.setAlert('ss-alert', 'Please enter a password');
      return;
    }
    
    if (password.length < CONFIG.VALIDATION.MIN_PASSWORD_LENGTH) {
      UI.setAlert('ss-alert', 'Password must be at least 8 characters');
      return;
    }
    
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    
    if (!hasUpperCase) {
      UI.setAlert('ss-alert', 'Password must contain at least one uppercase letter (A-Z)');
      return;
    }
    if (!hasLowerCase) {
      UI.setAlert('ss-alert', 'Password must contain at least one lowercase letter (a-z)');
      return;
    }
    if (!hasNumber) {
      UI.setAlert('ss-alert', 'Password must contain at least one number (0-9)');
      return;
    }
    
    if (password !== confirmPassword) {
      UI.setAlert('ss-alert', 'Passwords do not match');
      return;
    }
    
    const btn = document.getElementById('ss-btn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = 'Creating account...';
    
    try {
      const studentCheck = await firebase.firestore().collection('students').doc(studentId).get();
      if (studentCheck.exists) {
        throw new Error('A student with this ID already exists');
      }
      
      const emailCheck = await firebase.firestore().collection('students').where('email', '==', email).limit(1).get();
      if (!emailCheck.empty) {
        throw new Error('This email is already registered');
      }
      
      const userCredential = await firebase.auth().createUserWithEmailAndPassword(email, password);
      await userCredential.user.updateProfile({ displayName: name });
      
      await firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      
      const hashedPassword = await UI.hashPw(password);
      
      const studentData = {
        studentId: studentId,
        name: name,
        email: email,
        firebaseUid: userCredential.user.uid,
        createdAt: Date.now(),
        registeredAt: Date.now(),
        active: true,
        lastLoginAt: Date.now(),
        biometricRegistered: false,
        pwHash: hashedPassword
      };
      
      await firebase.firestore().collection('students').doc(studentId).set(studentData);
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).set({
        role: 'student',
        entityId: studentId,
        email: email,
        createdAt: Date.now()
      });
      
      const sessionData = { ...studentData, role: 'student' };
      localStorage.setItem(CONFIG.KEYS.USER_SESSION, JSON.stringify(sessionData));
      
      btn.disabled = false;
      btn.innerHTML = originalText;
      
      document.getElementById('ss-id').value = '';
      document.getElementById('ss-name').value = '';
      document.getElementById('ss-email').value = '';
      document.getElementById('ss-pass').value = '';
      document.getElementById('ss-pass2').value = '';
      
      await logActivity('STUDENT_REGISTERED', {
        details: `${name} (${studentId}) registered using manual form.`,
        studentId: studentId,
        name: name,
        email: email,
        method: 'manual'
      }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: studentId, email: email, role: 'student' });
        Sentry.addBreadcrumb(`Student ${name} registered`, 'auth', 'info');
      }
      
      await MODAL.success('Account Created Successfully', `<div style="text-align: center;"><div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-check-circle" style="color: var(--teal);"></i></div><p><strong>Welcome, ${escapeHtml(name)}!</strong></p><p>Your account has been created successfully.</p><p><strong>Student ID:</strong> ${escapeHtml(studentId)}</p><p><strong>Email:</strong> ${escapeHtml(email)}</p><p class="note">When you scan a QR code for the first time, you will be prompted to register your biometric for secure check-ins.</p><p>Click OK to continue to your dashboard.</p></div>`);
      
      if (typeof AUDIT_LOGGER !== 'undefined') {
        await AUDIT_LOGGER.log('student_signup', `Student ${name} (${studentId}) signed up with email ${email}`, 'info');
      }
      
      if (typeof APP !== 'undefined' && APP.activateStudent) {
        await APP.activateStudent(sessionData);
      }
      
    } catch (error) {
      console.error('[AUTH] Signup error:', error.message);
      btn.disabled = false;
      btn.innerHTML = originalText;
      
      await logActivity('STUDENT_REGISTRATION_FAILED', { details: error.message, studentId: studentId, email: email }, 'error');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(error, { tags: { action: 'student_signup' }, extra: { studentId: studentId, email: email } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(error, 'Registration failed. Please try again.');
      
      if (alertDiv) {
        alertDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${userMessage}`;
        alertDiv.className = 'alert alert-err show';
        alertDiv.style.display = 'block';
      } else {
        MODAL.error('Registration Failed', userMessage);
      }
    }
  }

  // ==================== STUDENT LOGIN ====================
  
  async function studentLogin() {
    console.log('[AUTH] Student login started');
    
    const currentFirebaseUser = firebase.auth().currentUser;
    if (currentFirebaseUser) {
      try {
        const roleCheck = await firebase.firestore().collection('userRoles').doc(currentFirebaseUser.uid).get();
        if (roleCheck.exists && (roleCheck.data().role === 'superAdmin' || roleCheck.data().role === 'coAdmin')) {
          await MODAL.alert('Admin Account Detected', 'This email is registered as an administrator. Please use the Admin login page instead of Student Portal.', { icon: '<i class="fas fa-shield-alt"></i>', btnLabel: 'Go to Admin Login' });
          APP.goTo('admin-login');
          return;
        }
      } catch (err) {
        console.warn('[AUTH] Role check error:', err);
      }
    }
    
    const email = document.getElementById('sl-email')?.value.trim().toLowerCase();
    const password = document.getElementById('sl-pass')?.value;
    
    const alertDiv = document.getElementById('sl-alert');
    if (alertDiv) {
      alertDiv.innerHTML = '';
      alertDiv.className = 'alert';
      alertDiv.style.display = 'none';
    }
    
    if (!email) {
      UI.setAlert('sl-alert', 'Enter your email address');
      return;
    }
    
    if (!password) {
      UI.setAlert('sl-alert', 'Enter your password');
      return;
    }
    
    const btn = document.getElementById('sl-btn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = 'Signing in...';
    
    try {
      const userCredential = await firebase.auth().signInWithEmailAndPassword(email, password);
      
      const studentSnapshot = await firebase.firestore().collection('students').where('email', '==', email).limit(1).get();
      let student = null;
      let studentId = null;
      
      if (!studentSnapshot.empty) {
        const doc = studentSnapshot.docs[0];
        student = doc.data();
        studentId = doc.id;
      }
      
      if (!student) {
        studentId = 'STU_' + userCredential.user.uid.slice(0, 8);
        student = {
          studentId: studentId,
          name: userCredential.user.displayName || email.split('@')[0],
          email: email,
          firebaseUid: userCredential.user.uid,
          createdAt: Date.now(),
          registeredAt: Date.now(),
          active: true,
          biometricRegistered: false
        };
        await firebase.firestore().collection('students').doc(studentId).set(student);
      }
      
      await firebase.firestore().collection('students').doc(studentId).update({
        lastLoginAt: Date.now(),
        firebaseUid: userCredential.user.uid
      });
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).set({
        role: 'student',
        entityId: studentId,
        email: email,
        lastLoginAt: Date.now()
      }, { merge: true });
      
      const sessionData = { ...student, role: 'student' };
      localStorage.setItem(CONFIG.KEYS.USER_SESSION, JSON.stringify(sessionData));
      
      btn.disabled = false;
      btn.innerHTML = originalText;
      
      await logActivity('STUDENT_LOGIN', {
        details: `Student ${student.name} (${studentId}) logged in`,
        email: email,
        studentId: studentId,
        name: student.name
      }, 'success');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.setUser({ id: studentId, email: email, role: 'student' });
        Sentry.addBreadcrumb(`Student ${student.name} logged in`, 'auth', 'info');
      }
      
      await showStudentDashboard(sessionData);
      
    } catch (error) {
      console.error('[AUTH] Login error:', error.code, error.message);
      btn.disabled = false;
      btn.innerHTML = originalText;
      
      await logActivity('STUDENT_LOGIN_FAILED', { details: error.message, email: email }, 'warning');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(error, { tags: { action: 'student_login' }, extra: { email: email } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(error, 'Login failed. Please try again.');
      
      if (alertDiv) {
        alertDiv.innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${userMessage}`;
        alertDiv.className = 'alert alert-err show';
        alertDiv.style.display = 'block';
      } else {
        MODAL.error('Login Failed', userMessage);
      }
    }
  }

  // ==================== SHOW STUDENT DASHBOARD ====================
  
  async function showStudentDashboard(studentData) {
    console.log('[AUTH] Showing student dashboard');
    
    try {
      const allViews = document.querySelectorAll('.view');
      allViews.forEach(view => {
        view.classList.remove('active');
        view.style.display = 'none';
      });
      
      const dashboard = document.getElementById('view-student-dashboard');
      if (dashboard) {
        dashboard.classList.add('active');
        dashboard.style.display = 'block';
        
        const nameEl = document.getElementById('student-dash-name');
        const sidebarName = document.getElementById('student-sidebar-name');
        const sidebarId = document.getElementById('student-sidebar-id');
        const userAvatar = document.getElementById('student-avatar');
        const title = document.getElementById('student-dash-title');
        
        if (nameEl) nameEl.textContent = studentData.name || studentData.email;
        if (sidebarName) sidebarName.innerHTML = 'Student: ' + (studentData.name || 'Student');
        if (sidebarId) sidebarId.innerHTML = 'ID: ' + (studentData.studentId || '');
        if (userAvatar) userAvatar.innerHTML = '<i class="fas fa-user-graduate"></i>';
        if (title) title.innerHTML = 'Student Dashboard';
        
        sessionStorage.setItem('current_view', 'student-dashboard');
        
        if (typeof STUDENT_DASH !== 'undefined' && STUDENT_DASH.init) {
          await STUDENT_DASH.init();
        } else if (typeof STUDENT_MAIN !== 'undefined' && STUDENT_MAIN.init) {
          await STUDENT_MAIN.init();
        }
        
        if (typeof STUDENT_OVERVIEW !== 'undefined' && STUDENT_OVERVIEW.loadOverview) {
          await STUDENT_OVERVIEW.loadOverview();
        }
        
        return true;
      } else {
        window.location.hash = 'student-dashboard';
        setTimeout(() => location.reload(), 500);
        return false;
      }
    } catch (error) {
      console.error('[AUTH] Error showing dashboard:', error);
      window.location.hash = 'student-dashboard';
      return false;
    }
  }

  // ==================== FORGOT PASSWORD ====================
  
  async function showForgotPassword(alertId) {
    const email = await MODAL.prompt(
      'Reset Your Password',
      'Enter the email address linked to your account.',
      { icon:'<i class="fas fa-key"></i>', placeholder:'your@email.com', confirmLabel:'Send reset email' }
    );
    if(!email || !email.trim()) return;
    const e = email.trim().toLowerCase();

    try {
      await firebase.auth().sendPasswordResetEmail(e);
      
      await logActivity('PASSWORD_RESET_REQUESTED', { details: `Password reset email sent to ${e}`, email: e }, 'info');
      
      await MODAL.success('Reset Email Sent', `Password reset instructions have been sent to ${escapeHtml(e)}. Please check your email.`);
      
    } catch(err) {
      console.error('Forgot password error:', err);
      
      await logActivity('PASSWORD_RESET_FAILED', { details: err.message, email: e }, 'warning');
      
      if (typeof Sentry !== 'undefined') {
        Sentry.captureException(err, { tags: { action: 'forgot_password' }, extra: { email: e } });
      }
      
      const userMessage = getUserFriendlyErrorMessage(err, 'Could not send reset email. Please try again.');
      await MODAL.error('Reset Failed', userMessage);
    }
  }

  // ==================== UID EMAIL FUNCTION ====================
  
  async function _sendUIDEmail(uid, lecturerName, lecturerEmail, department) {
    if (typeof EMAIL_SERVICE !== 'undefined' && EMAIL_SERVICE.showLecturerInviteModal) {
      await EMAIL_SERVICE.showLecturerInviteModal(uid, lecturerEmail, lecturerName, department);
      return true;
    } else {
      await navigator.clipboard.writeText(uid);
      
      await logActivity('UID_COPIED', {
        details: `UID ${uid} copied for lecturer ${lecturerName} (${lecturerEmail})`,
        uid: uid,
        lecturerEmail: lecturerEmail,
        lecturerName: lecturerName
      }, 'info');
      
      await MODAL.alert('Email Service Not Ready', `<div style="text-align:center"><i class="fas fa-exclamation-triangle" style="font-size: 48px; color: var(--danger); margin-bottom: 15px;"></i><p>Email service is still loading.</p><p>The UID has been copied to your clipboard.</p><p>Please paste and send it to ${escapeHtml(lecturerEmail)}</p></div>`, { icon: 'Warning', btnLabel: 'OK', width: '450px' });
      return true;
    }
  }

  async function checkAuthStatus() {
    const currentUser = firebase.auth().currentUser;
    return { user: currentUser, isLoggedIn: !!currentUser };
  }

  async function generateAndSendUID(lecturerEmail, lecturerName, department) {
    const uid = 'LEC-' + Math.random().toString(36).substring(2, 12).toUpperCase();
    
    await firebase.firestore().collection('uids').doc(uid).set({ 
      id: uid, 
      department: department, 
      email: lecturerEmail,
      lecturerName: lecturerName,
      status: 'available', 
      createdAt: Date.now() 
    });
    
    await logActivity('UID_GENERATED', {
      details: `Generated UID ${uid} for ${lecturerEmail} (${department})`,
      uid: uid,
      lecturerEmail: lecturerEmail,
      department: department
    }, 'info');
    
    if (typeof EMAIL_SERVICE !== 'undefined' && EMAIL_SERVICE.showLecturerInviteModal) {
      await EMAIL_SERVICE.showLecturerInviteModal(uid, lecturerEmail, lecturerName, department);
    } else {
      await navigator.clipboard.writeText(uid);
      await MODAL.success('UID Generated', `UID copied to clipboard. Share it with ${lecturerEmail}`);
    }
    
    return uid;
  }

  // ==================== EXPORTS ====================
  return {
    setupSuperAdmin,
    adminLogin,
    adminLogout,
    coAdminApply,
    lecLogin,
    lecSignup,
    lecLogout,
    taLogin,
    switchLecturer,
    performLecturerSwitch,
    checkTAInviteOnLoad,
    acceptTAInvitationWithPassword,
    declineTAInvitation,
    registerNewTAWithInvite,
    registerTADirect,
    handleLoggedInTAInvite,
    studentLogin,
    studentSignup,
    showForgotPassword,
    getSession,
    clearSession,
    getCurrentFirebaseUser,
    _sendUIDEmail,
    checkAuthStatus,
    showStudentDashboard,
    generateAndSendUID,
    _selectLecturerCallback: (index) => {
      if (window._selectLecturerCallback) window._selectLecturerCallback(index);
    },
    testAuth: async () => {
      const user = await getCurrentFirebaseUser();
      const session = await getSession();
      return !!user;
    }
  };
})();

window.AUTH = AUTH;
window.AUTH_selectLecturerCallback = AUTH._selectLecturerCallback;
console.log('[AUTH] Firebase Authentication module loaded with TA lecturer switching');
