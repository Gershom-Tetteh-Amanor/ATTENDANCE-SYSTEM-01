/* session-attendance.js — Attendance Records and TA Management with Firestore */
'use strict';

const SESSION_ATTENDANCE = (() => {
  const core = () => window.SESSION_CORE;
  
  let attendanceCache = new Map();
  let sessionsCache = [];
  let lastSessionsFetch = 0;
  const SESSIONS_CACHE_TTL = 30000;
  let tasCache = [];
  let lastTAsFetch = 0;
  const TAS_CACHE_TTL = 60000;
  
  function getGlobalMinAttendance() {
    const saved = localStorage.getItem('global_min_attendance_percentage');
    if (saved && !isNaN(parseInt(saved))) {
      return parseInt(saved);
    }
    return 75;
  }
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatCheckinTime(checkedAt) {
    if (!checkedAt) return '—';
    try {
      if (typeof checkedAt.toDate === 'function') {
        return checkedAt.toDate().toLocaleTimeString();
      }
      if (checkedAt instanceof Date) {
        return checkedAt.toLocaleTimeString();
      }
      if (typeof checkedAt === 'number') {
        return new Date(checkedAt).toLocaleTimeString();
      }
      if (typeof checkedAt === 'string') {
        return new Date(checkedAt).toLocaleTimeString();
      }
      return '—';
    } catch(e) {
      return '—';
    }
  }

  function formatVerificationMethod(method) {
    if (!method) return '—';
    const methodLower = method.toLowerCase();
    if (methodLower === 'webauthn' || methodLower === 'biometric') {
      return '<span class="badge" style="background: var(--teal);"><i class="fas fa-fingerprint"></i> Biometric</span>';
    }
    if (methodLower === 'manual') {
      return '<span class="badge" style="background: var(--amber);"><i class="fas fa-user-edit"></i> Manual</span>';
    }
    return '<span class="badge" style="background: var(--gray-b);">—</span>';
  }

  async function getAllSessionsForLecturer(lecId, year = null, semester = null) {
    let allSessions = [];
    const seenIds = new Set();
    
    try {
      let query = firebase.firestore().collection('sessions_all').where('lecFbId', '==', lecId);
      if (year) query = query.where('year', '==', parseInt(year));
      if (semester) query = query.where('semester', '==', parseInt(semester));
      
      const snapshot = await query.get();
      for (const doc of snapshot.docs) {
        if (!seenIds.has(doc.id)) {
          seenIds.add(doc.id);
          allSessions.push({ id: doc.id, ...doc.data() });
        }
      }
    } catch (err) {
      console.log('[ATTENDANCE] sessions_all not found:', err.message);
    }
    
    const currentYear = new Date().getFullYear();
    const yearCollections = [];
    
    if (year) {
      yearCollections.push(`sessions_${year}`);
      if (year > 2020) yearCollections.push(`sessions_${year - 1}`);
    } else {
      for (let y = currentYear; y >= currentYear - 3; y--) {
        yearCollections.push(`sessions_${y}`);
      }
    }
    
    for (const collName of yearCollections) {
      try {
        let query = firebase.firestore().collection(collName).where('lecFbId', '==', lecId);
        if (year) query = query.where('year', '==', parseInt(year));
        if (semester) query = query.where('semester', '==', parseInt(semester));
        
        const snapshot = await query.get();
        for (const doc of snapshot.docs) {
          if (!seenIds.has(doc.id)) {
            seenIds.add(doc.id);
            allSessions.push({ id: doc.id, ...doc.data() });
          }
        }
      } catch (err) {
        // Collection might not exist
      }
    }
    
    console.log(`[ATTENDANCE] Found ${allSessions.length} sessions for lecturer ${lecId}`);
    return allSessions;
  }

  async function getRecordsForSession(sessionId, limit = 100) {
    let records = [];
    
    try {
      const recordsSnapshot = await firebase.firestore()
        .collection('sessions_all')
        .doc(sessionId)
        .collection('records')
        .orderBy('checkedAt', 'desc')
        .limit(limit)
        .get();
      
      if (!recordsSnapshot.empty) {
        records = recordsSnapshot.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            ...data,
            checkedAtFormatted: formatCheckinTime(data.checkedAt),
            methodDisplay: formatVerificationMethod(data.verificationMethod || data.authMethod)
          };
        });
      }
    } catch (err) {
      console.log(`[ATTENDANCE] Could not get records from sessions_all:`, err.message);
    }
    
    if (records.length === 0) {
      try {
        const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
        const session = sessionDoc.data();
        const year = session?.year || new Date().getFullYear();
        
        const recordsSnapshot = await firebase.firestore()
          .collection(`sessions_${year}`)
          .doc(sessionId)
          .collection('records')
          .orderBy('checkedAt', 'desc')
          .limit(limit)
          .get();
        
        records = recordsSnapshot.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            ...data,
            checkedAtFormatted: formatCheckinTime(data.checkedAt),
            methodDisplay: formatVerificationMethod(data.verificationMethod || data.authMethod)
          };
        });
      } catch (err) {
        console.log(`[ATTENDANCE] Could not get records for ${sessionId}:`, err.message);
      }
    }
    
    return records;
  }

  // ==================== OPTIMIZED MANUAL CHECK-IN ====================
  
  async function performManualCheckin(sessionId, studentId, studentName, studentEmail, note) {
    console.log('[MANUAL] Starting manual check-in for:', studentId);
    
    const startTime = performance.now();
    
    // Show loading in button if available
    const checkinBtn = document.querySelector('#manual-checkin-modal .btn-ug, [onclick*="performManualCheckin"]');
    let originalBtnText = '';
    if (checkinBtn) {
      originalBtnText = checkinBtn.innerHTML;
      checkinBtn.disabled = true;
      checkinBtn.innerHTML = '<span class="spin"></span> Processing...';
    }
    
    try {
      // Get session data first (single read)
      const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
      if (!sessionDoc.exists) {
        await MODAL.error('Error', 'Session not found.');
        return;
      }
      const session = sessionDoc.data();
      
      // Quick check if already checked in
      const checkinExists = await firebase.firestore()
        .collection('sessions_all')
        .doc(sessionId)
        .collection('checkins')
        .doc(studentId)
        .get();
      
      if (checkinExists.exists) {
        await MODAL.alert('Already Checked In', `Student ${studentId} has already checked in to this session.`);
        return;
      }
      
      // Get or create student record
      let studentDoc = await firebase.firestore().collection('students').doc(studentId).get();
      let student = studentDoc.data();
      
      if (!student) {
        if (!studentName || !studentEmail) {
          MODAL.close();
          const name = await MODAL.prompt('Student Name', "Enter student's full name:", { 
            icon: '<i class="fas fa-user"></i>', 
            placeholder: 'Full name' 
          });
          if (!name) return;
          
          const email = await MODAL.prompt('Student Email', "Enter student's UG email:", { 
            icon: '<i class="fas fa-envelope"></i>', 
            placeholder: 'student@st.ug.edu.gh' 
          });
          if (!email) return;
          
          studentName = name;
          studentEmail = email;
        }
        
        const pass = Math.random().toString(36).substring(2, 10);
        const hashedPassword = await UI.hashPw(pass);
        student = {
          studentId: studentId,
          name: studentName,
          email: studentEmail,
          pwHash: hashedPassword,
          registeredAt: Date.now(),
          active: true,
          createdAt: Date.now(),
          manualRegistration: true
        };
        await firebase.firestore().collection('students').doc(studentId).set(student);
        console.log('[MANUAL] Created new student record');
      }
      
      const myId = await core().getCurrentLecturerId();
      const timestamp = Date.now();
      const sanitizedDeviceId = `manual_${timestamp}_${studentId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      const recordId = `${timestamp}_${Math.random().toString(36).substr(2, 6)}`;
      const year = session.year || new Date().getFullYear();
      const currentUser = await core().getCurrentUser();
      const manualByName = currentUser?.name || 'Lecturer';
      
      // Use batch writes for better performance (single commit)
      const batch = firebase.firestore().batch();
      
      // 1. Add to sessions_all records
      const recordRef = firebase.firestore()
        .collection('sessions_all')
        .doc(sessionId)
        .collection('records')
        .doc(recordId);
      batch.set(recordRef, {
        studentId: studentId,
        studentName: student.name,
        verificationMethod: 'Manual',
        distanceMeters: null,
        checkedAt: firebase.firestore.FieldValue.serverTimestamp(),
        note: note || 'Manual check-in',
        manualBy: manualByName,
        manualCheckin: true,
        timestamp: timestamp
      });
      
      // 2. Add to checkins
      const checkinRef = firebase.firestore()
        .collection('sessions_all')
        .doc(sessionId)
        .collection('checkins')
        .doc(studentId);
      batch.set(checkinRef, { 
        checkedAt: firebase.firestore.FieldValue.serverTimestamp(),
        manualCheckin: true,
        verifiedBy: myId,
        timestamp: timestamp
      });
      
      // 3. Add to devices
      const deviceRef = firebase.firestore()
        .collection('sessions_all')
        .doc(sessionId)
        .collection('devices')
        .doc(sanitizedDeviceId);
      batch.set(deviceRef, { 
        usedAt: timestamp, 
        deviceId: sanitizedDeviceId,
        manualCheckin: true
      });
      
      // 4. Update session total checkins
      const sessionRef = firebase.firestore().collection('sessions_all').doc(sessionId);
      batch.update(sessionRef, {
        totalCheckins: firebase.firestore.FieldValue.increment(1)
      });
      
      // 5. Year-based collection updates
      const yearSessionRef = firebase.firestore().collection(`sessions_${year}`).doc(sessionId);
      batch.set(yearSessionRef, {
        totalCheckins: firebase.firestore.FieldValue.increment(1)
      }, { merge: true });
      
      // 6. Year-based records
      const yearRecordRef = firebase.firestore()
        .collection(`sessions_${year}`)
        .doc(sessionId)
        .collection('records')
        .doc(recordId);
      batch.set(yearRecordRef, {
        studentId: studentId,
        studentName: student.name,
        verificationMethod: 'Manual',
        distanceMeters: null,
        checkedAt: firebase.firestore.FieldValue.serverTimestamp(),
        note: note || 'Manual check-in',
        manualBy: manualByName,
        manualCheckin: true,
        timestamp: timestamp
      });
      
      // 7. Year-based checkins
      const yearCheckinRef = firebase.firestore()
        .collection(`sessions_${year}`)
        .doc(sessionId)
        .collection('checkins')
        .doc(studentId);
      batch.set(yearCheckinRef, { 
        checkedAt: firebase.firestore.FieldValue.serverTimestamp(),
        manualCheckin: true,
        verifiedBy: myId,
        timestamp: timestamp
      });
      
      // 8. Year-based devices
      const yearDeviceRef = firebase.firestore()
        .collection(`sessions_${year}`)
        .doc(sessionId)
        .collection('devices')
        .doc(sanitizedDeviceId);
      batch.set(yearDeviceRef, { 
        usedAt: timestamp, 
        deviceId: sanitizedDeviceId,
        manualCheckin: true
      });
      
      // Commit the batch (all writes in one go)
      await batch.commit();
      
      // Fire-and-forget updates (don't await - run in background)
      updateEnrollmentAndSummary(studentId, student, session, timestamp, myId, note).catch(err => 
        console.warn('[MANUAL] Background update error:', err)
      );
      
      // Clear caches immediately for UI refresh
      clearAttendanceCache();
      
      const duration = performance.now() - startTime;
      console.log(`[MANUAL] Check-in completed in ${duration}ms`);
      
      await MODAL.success('Checked In', `${student.name} has been checked in successfully.`);
      
      // Refresh the current view in background
      refreshCurrentView();
      
    } catch(err) {
      console.error('[MANUAL] Check-in error:', err);
      await MODAL.error('Error', err.message);
    } finally {
      if (checkinBtn) {
        checkinBtn.disabled = false;
        checkinBtn.innerHTML = originalBtnText || 'Check In';
      }
    }
  }

  // Background update for enrollment and summary
  async function updateEnrollmentAndSummary(studentId, student, session, timestamp, myId, note) {
    try {
      // Update enrollment
      const enrollmentId = `${studentId}_${session.courseCode}_${session.year}_${session.semester}`;
      await firebase.firestore().collection('enrollments').doc(enrollmentId).set({
        studentId: studentId,
        studentName: student.name,
        studentEmail: student.email,
        lecId: session.lecFbId,
        courseCode: session.courseCode,
        courseName: session.courseName,
        year: session.year,
        semester: session.semester,
        enrolledAt: Date.now(),
        active: true,
        lastCheckIn: timestamp,
        lastCheckInSession: session.id,
        lastCheckInMethod: 'manual',
        lastCheckInNote: note || 'Manual check-in'
      }, { merge: true });
      
      // Update attendance summary
      const summaryId = `${studentId}_${session.courseCode}_${session.year}_${session.semester}`;
      const summaryDoc = await firebase.firestore().collection('attendance_summaries').doc(summaryId).get();
      
      let totalSessions = 1;
      let attendedSessions = 1;
      
      if (summaryDoc.exists) {
        const existing = summaryDoc.data();
        totalSessions = (existing.totalSessions || 0) + 1;
        attendedSessions = (existing.attendedSessions || 0) + 1;
      } else {
        const sessionsSnapshot = await firebase.firestore()
          .collection('sessions_all')
          .where('courseCode', '==', session.courseCode)
          .where('year', '==', session.year)
          .where('semester', '==', session.semester)
          .get();
        totalSessions = sessionsSnapshot.size;
        attendedSessions = 1;
      }
      
      const attendancePercentage = Math.round((attendedSessions / totalSessions) * 100);
      
      await firebase.firestore().collection('attendance_summaries').doc(summaryId).set({
        studentId: studentId,
        studentName: student.name,
        studentEmail: student.email,
        courseCode: session.courseCode,
        courseName: session.courseName,
        year: session.year,
        semester: session.semester,
        totalSessions: totalSessions,
        attendedSessions: attendedSessions,
        attendancePercentage: attendancePercentage,
        lastComputed: firebase.firestore.FieldValue.serverTimestamp(),
        lastCheckInSession: session.id,
        lastCheckInDate: timestamp,
        lastCheckInMethod: 'manual',
        status: attendancePercentage >= 75 ? 'good' : (attendancePercentage >= 60 ? 'warning' : 'danger')
      }, { merge: true });
      
      console.log('[MANUAL] Background updates completed for:', studentId);
    } catch(err) {
      console.warn('[MANUAL] Background update failed:', err);
    }
  }

  // ==================== OPTIMIZED BULK UPLOAD ====================
  
  async function showBulkCheckinModal() {
    const myId = await core().getCurrentLecturerId();
    const sessionsSnapshot = await firebase.firestore().collection('sessions_all')
      .where('lecFbId', '==', myId)
      .get();
    const mySessions = sessionsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    
    if (mySessions.length === 0) {
      await MODAL.alert('No Sessions', 'No sessions found. Please start a session first.');
      return;
    }
    
    let sessionOptions = '<option value="">-- Select a session --</option>';
    for (const s of mySessions.slice(0, 30)) {
      const recordsSnapshot = await firebase.firestore().collection('sessions_all').doc(s.id).collection('records').get();
      sessionOptions += `<option value="${s.id}">${s.courseCode} - ${s.date} (${recordsSnapshot.size} checked in)</option>`;
    }
    
    const modalContent = `
      <div style="max-height: 60vh; overflow-y: auto;">
        <div class="field">
          <label class="fl">Select Session</label>
          <select id="bulk-session-select" class="fi">
            ${sessionOptions}
          </select>
        </div>
        <div class="field">
          <label class="fl">Upload File (Excel or CSV)</label>
          <input type="file" id="bulk-file-input" accept=".xlsx,.xls,.csv" class="fi">
          <p class="note">File should have Student IDs in first column. Supports Excel (.xlsx, .xls) or CSV.</p>
        </div>
        <div class="field">
          <label class="fl">Default Note (optional)</label>
          <input type="text" id="bulk-note" class="fi" placeholder="e.g., Bulk upload">
        </div>
        <div class="strip-amber" style="font-size: 12px; margin-top: 10px;">
          <i class="fas fa-info-circle"></i> For large files (100+ students), processing will continue in background.
        </div>
      </div>
    `;
    
    const confirmed = await MODAL.confirm('Bulk Check-in', modalContent, {
      confirmLabel: 'Process Upload',
      cancelLabel: 'Cancel',
      confirmCls: 'btn-ug',
      width: '550px'
    });
    
    if (!confirmed) return;
    
    const selectedSessionId = document.getElementById('bulk-session-select')?.value;
    const file = document.getElementById('bulk-file-input')?.files[0];
    const note = document.getElementById('bulk-note')?.value.trim() || 'Bulk upload by lecturer';
    
    if (!selectedSessionId) {
      await MODAL.alert('Missing Info', 'Please select a session.');
      return;
    }
    if (!file) {
      await MODAL.alert('Missing File', 'Please select a file to upload.');
      return;
    }
    
    await processBulkUpload(file, selectedSessionId, note);
  }

  async function processBulkUpload(file, sessionId, note) {
    if (!file) return;
    
    const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
    if (!sessionDoc.exists) {
      await MODAL.error('Error', 'Session not found.');
      return;
    }
    const session = sessionDoc.data();
    
    MODAL.loading('Processing file...');
    
    const reader = new FileReader();
    
    reader.onload = async (e) => {
      try {
        const data = e.target.result;
        let studentIds = [];
        
        // Parse file based on type
        if (file.name.endsWith('.csv')) {
          const lines = data.split(/\r?\n/);
          for (const line of lines) {
            const cleaned = line.trim().toUpperCase().replace(/^["']|["']$/g, '');
            if (cleaned && /^[0-9]{7,}$/.test(cleaned)) studentIds.push(cleaned);
          }
        } else {
          const workbook = XLSX.read(data, { type: 'binary' });
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
          for (const row of rows) {
            if (row && Array.isArray(row)) {
              for (const cell of row) {
                const cleaned = String(cell).trim().toUpperCase().replace(/^["']|["']$/g, '');
                if (cleaned && /^[0-9]{7,}$/.test(cleaned)) studentIds.push(cleaned);
              }
            }
          }
        }
        
        studentIds = [...new Set(studentIds)];
        
        if (studentIds.length === 0) {
          MODAL.close();
          await MODAL.alert('No Valid IDs', 'No valid student IDs found in the file.');
          return;
        }
        
        const confirmed = await MODAL.confirm(
          'Confirm Bulk Check-in',
          `Found ${studentIds.length} student IDs. Process check-ins for ${session.courseCode} on ${session.date}?`,
          { confirmLabel: 'Yes, Process', confirmCls: 'btn-ug' }
        );
        
        if (!confirmed) {
          MODAL.close();
          return;
        }
        
        // Process in batches to avoid timeout
        const BATCH_SIZE = 20;
        let processed = 0;
        let successCount = 0;
        let errorCount = 0;
        
        MODAL.loading(`Processing 0/${studentIds.length} students...`);
        
        for (let i = 0; i < studentIds.length; i += BATCH_SIZE) {
          const batch = studentIds.slice(i, i + BATCH_SIZE);
          const batchPromises = batch.map(async (studentId) => {
            try {
              await performManualCheckin(sessionId, studentId, '', '', note);
              successCount++;
            } catch (err) {
              console.error(`[BULK] Failed for ${studentId}:`, err);
              errorCount++;
            }
          });
          
          await Promise.all(batchPromises);
          processed += batch.length;
          MODAL.loading(`Processing ${processed}/${studentIds.length} students...`);
        }
        
        MODAL.close();
        
        // Clear cache and refresh
        clearAttendanceCache();
        refreshCurrentView();
        
        let message = `✅ Bulk check-in completed!\n\n`;
        message += `Successfully checked in: ${successCount} student(s)\n`;
        if (errorCount > 0) message += `Failed: ${errorCount} student(s)\n`;
        message += `Total processed: ${studentIds.length} student(s)`;
        
        await MODAL.alert('Bulk Check-in Results', message, { icon: '<i class="fas fa-chart-bar"></i>' });
        
      } catch (err) {
        console.error('[BULK] Upload error:', err);
        MODAL.close();
        await MODAL.error('Error', 'Failed to process file. Please check the format and try again.');
      }
    };
    
    reader.onerror = async () => {
      MODAL.close();
      await MODAL.error('Error', 'Failed to read file.');
    };
    
    if (file.name.endsWith('.csv')) {
      reader.readAsText(file);
    } else {
      reader.readAsBinaryString(file);
    }
  }

  // ==================== HELPER FUNCTIONS FOR CACHE AND REFRESH ====================
  
  function clearAttendanceCache() {
    attendanceCache.clear();
    sessionsCache = [];
    lastSessionsFetch = 0;
    tasCache = [];
    lastTAsFetch = 0;
    console.log('[ATTENDANCE] Cache cleared');
  }

  function refreshCurrentView() {
    setTimeout(async () => {
      const activeTab = document.querySelector('#view-lecturer .tab-content.active')?.id;
      
      if (activeTab === 'records-view' && typeof SESSION_ATTENDANCE !== 'undefined') {
        if (SESSION_ATTENDANCE.loadAllSessions) await SESSION_ATTENDANCE.loadAllSessions();
      } else if (activeTab === 'session-view' && typeof SESSION_SESSIONS !== 'undefined') {
        if (SESSION_SESSIONS.loadActiveSessions) await SESSION_SESSIONS.loadActiveSessions();
      } else if (activeTab === 'mycourses-view' && typeof SESSION_COURSES !== 'undefined') {
        if (SESSION_COURSES.loadDashboardStats) await SESSION_COURSES.loadDashboardStats();
        if (SESSION_COURSES.viewCoursesGrid) await SESSION_COURSES.viewCoursesGrid();
      }
    }, 500);
  }

  // ==================== EXISTING FUNCTIONS (UNCHANGED) ====================
  
  async function showManualCheckinForSession(sessionId, prefilledStudentId = '', prefilledStudentName = '') {
    const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
    if (!sessionDoc.exists) {
      await MODAL.alert('Error', 'Session not found.');
      return;
    }
    const session = { id: sessionDoc.id, ...sessionDoc.data() };
    
    const modalContent = `
      <div>
        <div class="inner-panel" style="margin-bottom: 15px; padding: 12px; background: var(--surface2);">
          <p><strong>${escapeHtml(session.courseCode)} - ${escapeHtml(session.courseName)}</strong></p>
          <p>${session.date} | ${session.active ? 'ACTIVE' : 'Ended'}</p>
        </div>
        <div class="field">
          <label class="fl">Student ID</label>
          <input type="text" id="manual-student-id" class="fi" placeholder="e.g., 10967696" value="${escapeHtml(prefilledStudentId)}">
        </div>
        <div class="field">
          <label class="fl">Student Name (if new)</label>
          <input type="text" id="manual-student-name" class="fi" placeholder="Auto-fetched if exists" value="${escapeHtml(prefilledStudentName)}">
        </div>
        <div class="field">
          <label class="fl">Student Email (if new)</label>
          <input type="text" id="manual-student-email" class="fi" placeholder="student@st.ug.edu.gh">
        </div>
        <div class="field">
          <label class="fl">Note (optional)</label>
          <input type="text" id="manual-note" class="fi" placeholder="e.g., Make-up class, Camera issue">
        </div>
      </div>
    `;
    
    const confirmed = await MODAL.confirm('Manual Check-in', modalContent, {
      confirmLabel: 'Check In',
      cancelLabel: 'Cancel',
      confirmCls: 'btn-ug',
      width: '450px'
    });
    
    if (!confirmed) return;
    
    const studentId = document.getElementById('manual-student-id')?.value.trim().toUpperCase();
    const studentName = document.getElementById('manual-student-name')?.value.trim();
    const studentEmail = document.getElementById('manual-student-email')?.value.trim().toLowerCase();
    const note = document.getElementById('manual-note')?.value.trim() || 'Manual check-in by lecturer';
    
    if (!studentId) {
      await MODAL.alert('Missing Info', 'Please enter Student ID.');
      return;
    }
    
    await performManualCheckin(sessionId, studentId, studentName, studentEmail, note);
  }
  
  async function showManualCheckinModal() {
    const myId = await core().getCurrentLecturerId();
    const sessionsSnapshot = await firebase.firestore().collection('sessions_all')
      .where('lecFbId', '==', myId)
      .get();
    const mySessions = sessionsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    
    const activeSessions = mySessions.filter(s => s.active === true);
    const endedSessions = mySessions.filter(s => s.active === false);
    
    if (mySessions.length === 0) {
      await MODAL.alert('No Sessions', 'No sessions found. Please start a session first.');
      return;
    }
    
    let sessionOptions = '<optgroup label="Active Sessions">';
    for (const s of activeSessions.slice(0, 20)) {
      const recordsSnapshot = await firebase.firestore().collection('sessions_all').doc(s.id).collection('records').get();
      sessionOptions += `<option value="${s.id}">${s.courseCode} - ${s.date} (${recordsSnapshot.size} checked in)</option>`;
    }
    sessionOptions += '</optgroup>';
    
    if (endedSessions.length > 0) {
      sessionOptions += '<optgroup label="Ended Sessions (Last 10)">';
      for (const s of endedSessions.slice(0, 10)) {
        const recordsSnapshot = await firebase.firestore().collection('sessions_all').doc(s.id).collection('records').get();
        sessionOptions += `<option value="${s.id}">${s.courseCode} - ${s.date} (${recordsSnapshot.size} checked in)</option>`;
      }
      sessionOptions += '</optgroup>';
    }
    
    const modalContent = `
      <div style="max-height: 60vh; overflow-y: auto;">
        <div class="field">
          <label class="fl">Select Session</label>
          <select id="manual-session-select" class="fi">
            ${sessionOptions}
          </select>
        </div>
        <div class="field">
          <label class="fl">Student ID</label>
          <input type="text" id="manual-student-id" class="fi" placeholder="e.g., 10967696">
        </div>
        <div class="field">
          <label class="fl">Student Name (if new)</label>
          <input type="text" id="manual-student-name" class="fi" placeholder="Auto-fetched if exists">
        </div>
        <div class="field">
          <label class="fl">Student Email (if new)</label>
          <input type="text" id="manual-student-email" class="fi" placeholder="student@st.ug.edu.gh">
        </div>
        <div class="field">
          <label class="fl">Optional Note</label>
          <input type="text" id="manual-note" class="fi" placeholder="e.g., Make-up class">
        </div>
      </div>
    `;
    
    const confirmed = await MODAL.confirm('Manual Check-in', modalContent, {
      confirmLabel: 'Check In',
      cancelLabel: 'Cancel',
      confirmCls: 'btn-ug',
      width: '500px'
    });
    
    if (!confirmed) return;
    
    const selectedSessionId = document.getElementById('manual-session-select')?.value;
    const studentId = document.getElementById('manual-student-id')?.value.trim().toUpperCase();
    const studentName = document.getElementById('manual-student-name')?.value.trim();
    const studentEmail = document.getElementById('manual-student-email')?.value.trim().toLowerCase();
    const note = document.getElementById('manual-note')?.value.trim() || 'Manual check-in by lecturer';
    
    if (!selectedSessionId) {
      await MODAL.alert('Missing Info', 'Please select a session.');
      return;
    }
    if (!studentId) {
      await MODAL.alert('Missing Info', 'Please enter Student ID.');
      return;
    }
    
    await performManualCheckin(selectedSessionId, studentId, studentName, studentEmail, note);
  }
  
  async function showBulkCheckinForSession(sessionId) {
    const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
    if (!sessionDoc.exists) {
      await MODAL.alert('Error', 'Session not found.');
      return;
    }
    const session = { id: sessionDoc.id, ...sessionDoc.data() };
    
    const modalContent = `
      <div>
        <div class="inner-panel" style="margin-bottom: 15px; padding: 12px; background: var(--surface2);">
          <p><strong>${escapeHtml(session.courseCode)} - ${escapeHtml(session.courseName)}</strong></p>
          <p>${session.date} | ${session.active ? 'ACTIVE' : 'Ended'}</p>
        </div>
        <div class="field">
          <label class="fl">Upload File</label>
          <input type="file" id="bulk-file-input" accept=".xlsx,.xls,.csv" class="fi">
          <p class="note">Supported formats: Excel (.xlsx, .xls) or CSV with Student IDs in first column</p>
        </div>
        <div class="field">
          <label class="fl">Default Note (optional)</label>
          <input type="text" id="bulk-note" class="fi" placeholder="e.g., Bulk upload">
        </div>
      </div>
    `;
    
    const confirmed = await MODAL.confirm('Bulk Check-in', modalContent, {
      confirmLabel: 'Process Upload',
      cancelLabel: 'Cancel',
      confirmCls: 'btn-ug',
      width: '500px'
    });
    
    if (!confirmed) return;
    
    const file = document.getElementById('bulk-file-input')?.files[0];
    const note = document.getElementById('bulk-note')?.value.trim() || 'Bulk upload by lecturer';
    
    if (!file) {
      await MODAL.alert('Missing File', 'Please select a file to upload.');
      return;
    }
    
    await processBulkUpload(file, sessionId, note);
  }

  async function loadRecords() {
    const container = document.getElementById('records-list');
    if (!container) return;
    
    const myId = await core().getCurrentLecturerId();
    const availableYears = core().getAvailableYears();
    const currentPeriod = core().getAcademicPeriod();
    
    container.innerHTML = `
      <div class="filter-bar" style="margin-bottom: 20px; flex-wrap: wrap; gap: 10px;">
        <div style="min-width: 120px;">
          <label class="fl">Academic Year</label>
          <select id="records-year" class="fi">
            <option value="">Select Year</option>
            ${availableYears.map(y => `<option value="${y}" ${y === currentPeriod.year ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </div>
        <div style="min-width: 120px;">
          <label class="fl">Semester</label>
          <select id="records-semester" class="fi">
            <option value="">Select Semester</option>
            <option value="1">First Semester</option>
            <option value="2">Second Semester</option>
          </select>
        </div>
        <div style="min-width: 200px;">
          <label class="fl">Course</label>
          <select id="records-course" class="fi">
            <option value="">All Courses</option>
          </select>
        </div>
        <div>
          <button class="btn btn-ug" onclick="SESSION_ATTENDANCE.loadAllSessions()">Load Sessions</button>
        </div>
        <div>
          <button class="btn btn-teal" onclick="SESSION_ATTENDANCE.showManualCheckinModal()">Manual Check-in</button>
        </div>
        <div>
          <button class="btn btn-secondary" onclick="SESSION_ATTENDANCE.showBulkCheckinModal()">Bulk Upload</button>
        </div>
      </div>
      <div id="sessions-list-container">
        <div class="att-empty">Select Year and Semester, then click Load Sessions</div>
      </div>
    `;
    
    const yearSelect = document.getElementById('records-year');
    const semesterSelect = document.getElementById('records-semester');
    
    if (yearSelect) yearSelect.onchange = () => populateCoursesDropdown();
    if (semesterSelect) semesterSelect.onchange = () => populateCoursesDropdown();
    
    if (yearSelect?.value && semesterSelect?.value) {
      await populateCoursesDropdown();
    }
  }

  async function populateCoursesDropdown() {
    const year = document.getElementById('records-year')?.value;
    const semester = document.getElementById('records-semester')?.value;
    const courseSelect = document.getElementById('records-course');
    
    if (!year || !semester || !courseSelect) return;
    
    courseSelect.innerHTML = '<option value="">Loading...</option>';
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      const yearInt = parseInt(year);
      const semInt = parseInt(semester);
      
      const coursesSnapshot = await firebase.firestore().collection('courses')
        .where('lecId', '==', myId)
        .get();
      
      const periodCourses = [];
      coursesSnapshot.forEach(doc => {
        const course = doc.data();
        if (course.year === yearInt && course.semester === semInt && course.active !== false) {
          periodCourses.push(course);
        }
      });
      
      if (periodCourses.length === 0) {
        courseSelect.innerHTML = '<option value="">No courses found for this period</option>';
        return;
      }
      
      let options = '<option value="">All Courses</option>';
      for (const course of periodCourses) {
        options += `<option value="${escapeHtml(course.code)}">${escapeHtml(course.code)} - ${escapeHtml(course.name)}</option>`;
      }
      courseSelect.innerHTML = options;
      
    } catch(err) { 
      console.error('[ATTENDANCE] Populate courses error:', err);
      courseSelect.innerHTML = '<option value="">Error loading courses</option>'; 
    }
  }
  
  async function loadAllSessions() {
    const year = document.getElementById('records-year')?.value;
    const semester = document.getElementById('records-semester')?.value;
    const courseCode = document.getElementById('records-course')?.value;
    const container = document.getElementById('sessions-list-container');
    
    if (!year || !semester) {
      await MODAL.alert('Missing Info', 'Please select both Year and Semester.');
      return;
    }
    
    container.innerHTML = '<div class="att-empty">Loading sessions...</div>';
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      const yearInt = parseInt(year);
      const semInt = parseInt(semester);
      
      let filteredSessions = await getAllSessionsForLecturer(myId, yearInt, semInt);
      
      if (courseCode && courseCode !== '') {
        filteredSessions = filteredSessions.filter(s => s.courseCode === courseCode);
      }
      
      filteredSessions.sort((a, b) => new Date(b.date) - new Date(a.date));
      
      console.log(`[ATTENDANCE] Found ${filteredSessions.length} sessions for year ${yearInt}, semester ${semInt}`);
      
      if (filteredSessions.length === 0) {
        container.innerHTML = `
          <div class="no-rec" style="text-align: center; padding: 40px;">
            No sessions found for ${year} - ${semInt === 1 ? 'First Semester' : 'Second Semester'}.<br><br>
            <button class="btn btn-ug btn-sm" onclick="SESSION_SESSIONS.showStartSessionPage('COURSE', 'Course', ${yearInt}, ${semInt})">Start a Session</button>
          </div>
        `;
        return;
      }
      
      await renderSessionsList(filteredSessions, container);
      
    } catch(err) {
      console.error('[ATTENDANCE] Load error:', err);
      container.innerHTML = `<div class="no-rec">Error: ${escapeHtml(err.message)}</div>`;
    }
  }
  
  async function renderSessionsList(sessions, container) {
    let html = `
      <div class="stats-grid" style="margin-bottom: 20px;">
        <div class="stat-card"><div class="stat-value">${sessions.length}</div><div class="stat-label">Total Sessions</div></div>
        <div class="stat-card"><div class="stat-value">${sessions.filter(s => s.active).length}</div><div class="stat-label">Active Sessions</div></div>
        <div class="stat-card"><div class="stat-value">${sessions.filter(s => !s.active).length}</div><div class="stat-label">Ended Sessions</div></div>
      </div>
      <div class="sessions-grid" style="display: flex; flex-direction: column; gap: 20px;">
    `;
    
    for (const session of sessions) {
      const records = await getRecordsForSession(session.id, 10);
      const totalCheckedIn = records.length;
      const isActive = session.active;
      
      const first10Records = records.slice(0, 10);
      const hasMoreRecords = records.length > 10;
      
      const statusBadge = isActive ? 
        '<span class="badge" style="background: #1d9e75;">ACTIVE</span>' : 
        '<span class="badge" style="background: #6c757d;">ENDED</span>';
      
      let studentsTableHtml = '';
      
      if (totalCheckedIn === 0) {
        studentsTableHtml = `
          <div class="no-rec" style="text-align: center; padding: 20px;">
            No students have checked in to this session yet.<br>
            <small>Students need to scan the QR code to check in, or use the "Manual Check-in" button below.</small>
          </div>
        `;
      } else {
        studentsTableHtml = `
          <div style="overflow-x: auto; margin-top: 15px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
              <thead>
                <tr style="background: var(--surface2); border-bottom: 2px solid var(--border);">
                  <th style="padding: 10px; text-align: left;">#</th>
                  <th style="padding: 10px; text-align: left;">Student ID</th>
                  <th style="padding: 10px; text-align: left;">Student Name</th>
                  <th style="padding: 10px; text-align: center;">Check-in Time</th>
                  <th style="padding: 10px; text-align: center;">Method</th>
                  <th style="padding: 10px; text-align: center;">Location</th>
                </tr>
              </thead>
              <tbody>
                ${first10Records.map((record, index) => `
                  <tr style="border-bottom: 1px solid var(--border);">
                    <td style="padding: 10px; text-align: center;">${index + 1}<\/td>
                    <td style="padding: 10px;"><strong>${escapeHtml(record.studentId)}<\/strong><\/td>
                    <td style="padding: 10px;">${escapeHtml(record.studentName)}<\/td>
                    <td style="padding: 10px; text-align: center;">${record.checkedAtFormatted}<\/td>
                    <td style="padding: 10px; text-align: center;">${record.methodDisplay}<\/td>
                    <td style="padding: 10px; text-align: center;">${record.distanceMeters ? record.distanceMeters + 'm' : (record.manualCheckin ? 'Manual' : '—')}<\/td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `;
      }
      
      html += `
        <div class="session-card" style="background: var(--surface); border-radius: 16px; border: 1px solid var(--border); overflow: hidden;">
          <div style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 15px 20px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
              <div>
                <h3 style="margin: 0; color: white;">${escapeHtml(session.courseCode)} - ${escapeHtml(session.courseName)}</h3>
                <p style="margin: 5px 0 0; opacity: 0.9;">${session.date}</p>
                <p style="margin: 2px 0 0; opacity: 0.8; font-size: 12px;">${session.durationMins || 60} min session</p>
              </div>
              <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                ${statusBadge}
                <span class="badge" style="background: var(--teal);">${totalCheckedIn} checked in</span>
              </div>
            </div>
          </div>
          <div style="padding: 20px;">
            ${studentsTableHtml}
            
            ${hasMoreRecords ? `
              <div style="text-align: center; margin: 15px 0;">
                <button class="btn btn-outline btn-sm" onclick="SESSION_ATTENDANCE.viewAllCheckins('${session.id}')">
                  View All ${totalCheckedIn} Check-ins
                </button>
              </div>
            ` : ''}
            
            <div style="display: flex; gap: 10px; margin-top: 15px; justify-content: center; flex-wrap: wrap;">
              <button class="btn btn-primary btn-sm" onclick="SESSION_ATTENDANCE.showManualCheckinForSession('${session.id}')">
                Manual Check-in
              </button>
              <button class="btn btn-secondary btn-sm" onclick="SESSION_ATTENDANCE.showBulkCheckinForSession('${session.id}')">
                Bulk Upload
              </button>
              <button class="btn btn-teal btn-sm" onclick="SESSION_ATTENDANCE.exportSingleSessionToExcel('${session.id}')">
                Download Excel
              </button>
              ${isActive ? `
                <button class="btn btn-danger btn-sm" onclick="SESSION_ATTENDANCE.endSessionNow('${session.id}')">
                  End Session
                </button>
              ` : ''}
            </div>
          </div>
        </div>
      `;
    }
    
    html += `</div>`;
    container.innerHTML = html;
  }
  
  async function viewAllCheckins(sessionId) {
    const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
    if (!sessionDoc.exists) {
      await MODAL.alert('Error', 'Session not found.');
      return;
    }
    const session = { id: sessionDoc.id, ...sessionDoc.data() };
    
    const records = await getRecordsForSession(sessionId, 500);
    const hasMore = records.length >= 500;
    
    let tableHtml = `
      <div style="max-height: 60vh; overflow-y: auto;">
        <div style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 15px; border-radius: 12px; margin-bottom: 15px;">
          <h4 style="margin: 0; color: white;">${escapeHtml(session.courseCode)} - ${escapeHtml(session.courseName)}</h4>
          <p style="margin: 5px 0 0;">${session.date} | Total Check-ins: ${records.length}</p>
        </div>
        <div style="overflow-x: auto;">
          <table style="width: 100%; border-collapse: collapse; font-size: 12px; min-width: 500px;">
            <thead>
              <tr style="background: var(--ug); color: white; position: sticky; top: 0;">
                <th style="padding: 8px;">#</th>
                <th style="padding: 8px;">Student ID</th>
                <th style="padding: 8px;">Student Name</th>
                <th style="padding: 8px;">Check-in Time</th>
                <th style="padding: 8px;">Method</th>
                <th style="padding: 8px;">Location/Note</th>
              </td>
            </thead>
            <tbody>
              ${records.map((record, i) => `
                <tr style="border-bottom: 1px solid var(--border);">
                  <td style="padding: 6px; text-align: center;">${i + 1}<\/td>
                  <td style="padding: 6px;"><strong>${escapeHtml(record.studentId)}<\/strong><\/td>
                  <td style="padding: 6px;">${escapeHtml(record.studentName)}<\/td>
                  <td style="padding: 6px;">${record.checkedAtFormatted}<\/td>
                  <td style="padding: 6px;">${record.methodDisplay}<\/td>
                  <td style="padding: 6px;">${record.manualCheckin ? 'Manual by ' + (record.manualBy || 'Lecturer') : (record.distanceMeters ? record.distanceMeters + 'm' : '—')}<\/td>
                </td>
              `).join('')}
            </tbody>
          </table>
        </div>
        ${hasMore ? `<p class="note" style="margin-top: 10px; text-align: center;">Showing first 500 of ${records.length} check-ins. Export to Excel for complete list.</p>` : ''}
      </div>
    `;
    
    await MODAL.alert(`All Check-ins: ${session.courseCode} - ${session.date}`, tableHtml, { 
      icon: '<i class="fas fa-list"></i>', 
      btnLabel: 'Close', 
      width: '900px' 
    });
  }
  
  async function exportSingleSessionToExcel(sessionId) {
    if (typeof XLSX === 'undefined') { 
      await MODAL.alert('Library Error', 'Excel export not loaded.'); 
      return; 
    }
    
    try {
      const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
      if (!sessionDoc.exists) {
        await MODAL.alert('Error', 'Session not found.');
        return;
      }
      const session = { id: sessionDoc.id, ...sessionDoc.data() };
      
      const records = await getRecordsForSession(sessionId, 10000);
      
      const wsData = [
        [`Attendance Records - ${session.courseCode} - ${session.courseName}`],
        [`Session Date: ${session.date}`],
        [`Session Duration: ${session.durationMins || 60} minutes`],
        [`Session Status: ${session.active ? 'Active' : 'Ended'}`],
        [`Generated: ${new Date().toLocaleString()}`],
        [`Total Check-ins: ${records.length}`],
        [],
        ['#', 'Student ID', 'Student Name', 'Check-in Time', 'Verification Method', 'Note/Location']
      ];
      
      records.forEach((r, i) => {
        wsData.push([
          i + 1,
          r.studentId || '',
          r.studentName || '',
          r.checkedAtFormatted,
          r.verificationMethod === 'Biometric' || r.verificationMethod === 'webauthn' ? 'Biometric' : (r.verificationMethod === 'Manual' ? 'Manual' : '—'),
          r.manualCheckin ? `Manual by ${r.manualBy || 'Lecturer'}` : (r.distanceMeters ? `${r.distanceMeters}m` : (r.note || '—'))
        ]);
      });
      
      const ws = XLSX.utils.aoa_to_sheet(wsData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `Session_${session.courseCode}_${session.date.replace(/\s/g, '_')}`);
      
      XLSX.writeFile(wb, `UG_Session_${session.courseCode}_${session.date.replace(/\s/g, '_')}.xlsx`);
      await MODAL.success('Export Complete', `Session exported with ${records.length} records.`);
      
    } catch(err) {
      console.error('Export session error:', err);
      await MODAL.error('Export Failed', err.message);
    }
  }
  
  async function endSessionNow(sessionId) {
    const confirmed = await MODAL.confirm('End Session', 'End this session? All records will be saved.', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    
    try {
      await firebase.firestore().collection('sessions_all').doc(sessionId).update({ 
        active: false, 
        endedAt: Date.now(), 
        endedReason: 'manual' 
      });
      
      const session = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
      const year = session.data()?.year || new Date().getFullYear();
      await firebase.firestore().collection(`sessions_${year}`).doc(sessionId).update({ 
        active: false, 
        endedAt: Date.now(), 
        endedReason: 'manual' 
      });
      
      await firebase.firestore().collection('active_sessions').doc(sessionId).delete();
      
      attendanceCache.clear();
      await loadAllSessions();
      if (typeof SESSION_SESSIONS !== 'undefined' && SESSION_SESSIONS.loadActiveSessions) {
        await SESSION_SESSIONS.loadActiveSessions();
      }
    } catch(err) {
      await MODAL.error('Error', err.message);
    }
  }
  
  async function viewSessionDetails(sessionId) {
    const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
    if (!sessionDoc.exists) return;
    const session = { id: sessionDoc.id, ...sessionDoc.data() };
    
    const records = await getRecordsForSession(sessionId, 20);
    
    await MODAL.alert(`Session: ${session.courseCode}`, `
      <div class="stats-grid"><div class="stat-card"><div class="stat-value">${records.length}</div><div class="stat-label">Students</div></div></div>
      <p><strong>Lecturer:</strong> ${escapeHtml(session.lecturer || 'Unknown')}</p>
      <div style="overflow-x: auto;"><table style="width: 100%; border-collapse: collapse;"><thead><tr style="background: var(--ug); color: white;"><th style="padding: 8px;">Student</th><th style="padding: 8px;">ID</th><th style="padding: 8px;">Time</th><th style="padding: 8px;">Method</th></td></thead><tbody>${records.map(r => `<tr style="border-bottom: 1px solid var(--border);"><td style="padding: 8px;">${escapeHtml(r.studentName)}</strong></td><td style="padding: 8px;"><strong>${escapeHtml(r.studentId)}</strong></td><td style="padding: 8px;">${r.checkedAtFormatted}</strong></td><td style="padding: 8px;">${r.methodDisplay}</strong></td>`).join('')}</tbody>}</div>
    `, { icon: '<i class="fas fa-chart-bar"></i>', width: '700px' });
  }
  
  // ==================== TA MANAGEMENT FUNCTIONS ====================
  
  async function loadTAs() {
    const container = document.getElementById('ta-list');
    if (!container) return;
    
    const currentUser = await core().getCurrentUser();
    const isTA = currentUser?.role === 'ta';
    
    container.innerHTML = `
      ${!isTA ? `
        <div class="inner-panel" style="margin-bottom: 20px;">
          <h3>Invite New Teaching Assistant</h3>
          <p class="sub">TAs will have limited permissions: start sessions, view attendance, but cannot add other TAs.</p>
          <div class="field"><label class="fl">TA Email Address</label><input type="email" id="ta-email-input" class="fi" placeholder="ta@ug.edu.gh"/></div>
          <button class="btn btn-ug" onclick="SESSION_ATTENDANCE.inviteTA()" style="width: auto; padding: 10px 20px; margin-top: 10px;">Send Invite Email</button>
        </div>
      ` : `
        <div class="inner-panel" style="margin-bottom: 20px; background: var(--amber-s);">
          <p><i class="fas fa-info-circle"></i> You are logged in as a Teaching Assistant. You cannot add or manage other TAs.</p>
        </div>
      `}
      <div style="display: flex; justify-content: space-between; margin-bottom: 10px; margin-top: 20px;">
        <h3>Teaching Assistants Assigned to You</h3>
        <span class="badge" id="ta-count">0</span>
      </div>
      <div id="ta-list-container"><div class="att-empty">No TAs added yet. Send an invite above.</div></div>
    `;
    // Start real-time listener so TA list updates automatically without page refresh
    const myIdForListener = await core().getCurrentLecturerId();
    if (myIdForListener) {
      startTARealtimeListener(myIdForListener);
    } else {
      await refreshTAList();
    }
  }
  
  // Real-time Firestore listener for TAs - updates the UI automatically when TA data changes
  let taListUnsubscribe = null;

  function startTARealtimeListener(myId) {
    if (taListUnsubscribe) {
      taListUnsubscribe();
      taListUnsubscribe = null;
    }
    taListUnsubscribe = firebase.firestore()
      .collection('tas')
      .where('lecturers', 'array-contains', myId)
      .onSnapshot(snapshot => {
        const updatedTAs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        tasCache = updatedTAs;
        lastTAsFetch = Date.now();
        const container = document.getElementById('ta-list-container');
        const countElement = document.getElementById('ta-count');
        if (!container) return;
        _renderTAList(updatedTAs, countElement, container);
        console.log('[ATTENDANCE] TA list updated via real-time listener, count:', updatedTAs.length);
      }, err => {
        console.warn('[ATTENDANCE] TA real-time listener error:', err.message);
      });
    console.log('[ATTENDANCE] Started real-time TA listener for lecturer:', myId);
  }

  async function refreshTAList() {
    const container = document.getElementById('ta-list-container');
    const countElement = document.getElementById('ta-count');
    if (!container) return;
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) {
        container.innerHTML = '<div class="no-rec">Unable to load TAs</div>';
        return;
      }
      
      const now = Date.now();
      let allTAs = tasCache;
      if (tasCache.length === 0 || (now - lastTAsFetch) > TAS_CACHE_TTL) {
        // Query only TAs that belong to this lecturer using array-contains (avoids full collection scan)
        const tasSnapshot = await firebase.firestore().collection('tas')
          .where('lecturers', 'array-contains', myId)
          .get();
        allTAs = tasSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        tasCache = allTAs;
        lastTAsFetch = now;
      }

      // myTAs is already filtered by the query above
      const myTAs = allTAs;
      
      const myId2 = myId; // alias for closure
      const activeTAs = myTAs.filter(ta => {
        const endedTenures = ta.endedTenures || {};
        return !endedTenures[myId2];
      });

      _renderTAList(activeTAs, countElement, container);
    } catch(err) {
      console.error('Load TAs error:', err);
      container.innerHTML = `<div class="no-rec">Error: ${escapeHtml(err.message)}</div>`;
    }
  }
  
  function _renderTAList(activeTAs, countElement, container) {
    if (countElement) countElement.textContent = activeTAs.length;
    if (activeTAs.length === 0) {
      container.innerHTML = '<div class="no-rec">No active TAs. Send an invite above.</div>';
      return;
    }
    container.innerHTML = `<div class="courses-grid">${activeTAs.map(ta => `
      <div class="course-card">
        <div class="course-header">
          <span class="course-code">${escapeHtml(ta.name || 'Pending Registration')}</span>
          <span class="badge ${ta.status === 'active' ? 'badge-teal' : 'badge-gray'}">${ta.status === 'active' ? 'Active' : (ta.status === 'suspended' ? 'Suspended' : 'Pending')}</span>
        </div>
        <div class="course-name">${escapeHtml(ta.email)}</div>
        <div class="course-stats">
          <span>Role: Teaching Assistant</span>
          <span>Joined: ${ta.createdAt ? new Date(ta.createdAt).toLocaleDateString() : '—'}</span>
        </div>
        <div class="course-buttons">
          ${ta.status === 'suspended' ?
            `<button class="btn btn-teal btn-sm" onclick="SESSION_ATTENDANCE.unsuspendTA('${ta.id}')">Unsuspend</button>` :
            `<button class="btn btn-warning btn-sm" onclick="SESSION_ATTENDANCE.suspendTA('${ta.id}')">Suspend</button>`
          }
          <button class="btn btn-danger btn-sm" onclick="SESSION_ATTENDANCE.endTenure('${ta.id}')">End Tenure</button>
        </div>
      </div>
    `).join('')}</div>`;
  }

  async function suspendTA(taId) {
    const confirmed = await MODAL.confirm('Suspend TA', 'Suspend this TA? They will not be able to access your dashboard.', { confirmCls: 'btn-warning' });
    if (!confirmed) return;
    await firebase.firestore().collection('tas').doc(taId).update({ status: 'suspended', suspendedAt: Date.now() });
    tasCache = [];
    await refreshTAList();
    await MODAL.success('TA Suspended', 'The TA has been suspended.');
  }
  
  async function unsuspendTA(taId) {
    const confirmed = await MODAL.confirm('Unsuspend TA', 'Reactivate this TA?', { confirmCls: 'btn-teal' });
    if (!confirmed) return;
    await firebase.firestore().collection('tas').doc(taId).update({ status: 'active', unsuspendedAt: Date.now() });
    tasCache = [];
    await refreshTAList();
    await MODAL.success('TA Unsuspended', 'The TA has been reactivated.');
  }
  
  async function endTenure(taId) {
    const confirmed = await MODAL.confirm('End Tenure', 'Remove this TA from your dashboard? They will no longer have access to your courses.', { confirmLabel: 'Yes, End Tenure', confirmCls: 'btn-danger' });
    if (!confirmed) return;
    
    const myId = await core().getCurrentLecturerId();
    if (!myId) return;
    
    const taDoc = await firebase.firestore().collection('tas').doc(taId).get();
    if (!taDoc.exists) {
      await MODAL.error('Not Found', 'TA not found.');
      return;
    }
    
    const ta = taDoc.data();
    const lecturers = ta.lecturers || [];
    const endedTenures = ta.endedTenures || {};
    
    if (lecturers.includes(myId)) {
      const updatedLecturers = lecturers.filter(id => id !== myId);
      endedTenures[myId] = Date.now();
      
      await firebase.firestore().collection('tas').doc(taId).update({ 
        lecturers: updatedLecturers,
        endedTenures: endedTenures
      });
      
      if (updatedLecturers.length === 0) {
        await firebase.firestore().collection('tas').doc(taId).update({ active: false, status: 'inactive' });
      }
      
      tasCache = [];
      
      await MODAL.success('Tenure Ended', 'TA removed from your dashboard.');
      await refreshTAList();
    } else {
      await MODAL.alert('Not Found', 'This TA is not associated with your account.');
    }
  }
  
  async function inviteTA() {
    const email = document.getElementById('ta-email-input')?.value.trim().toLowerCase();
    if (!email) { 
      await MODAL.alert('Missing Info', 'Please enter TA email address.'); 
      return; 
    }
    if (!email.includes('@')) { 
      await MODAL.alert('Invalid Email', 'Please enter a valid email address.'); 
      return; 
    }
    
    const myId = await core().getCurrentLecturerId();
    if (!myId) {
      await MODAL.alert('Error', 'Could not identify your account.');
      return;
    }
    
    const lecturerDoc = await firebase.firestore().collection('lecs').doc(myId).get();
    const lecturer = lecturerDoc.data();
    if (!lecturer) {
      await MODAL.alert('Error', 'Lecturer account not found.');
      return;
    }
    
    // Check if this email already exists as a LECTURER
    const lecturerCheck = await firebase.firestore().collection('lecs').where('email', '==', email).limit(1).get();
    if (!lecturerCheck.empty) {
      await MODAL.alert(
        'Invalid Invitation',
        'This email is already registered as a lecturer. TAs must use a different email address (e.g., @st.ug.edu.gh).'
      );
      return;
    }
    
    let existingTa = null;
    let existingTaId = null;
    
    const taSnapshot = await firebase.firestore().collection('tas').where('email', '==', email).limit(1).get();
    if (!taSnapshot.empty) {
      existingTa = { id: taSnapshot.docs[0].id, ...taSnapshot.docs[0].data() };
      existingTaId = existingTa.id;
    }
    
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    const inviteKey = 'invite_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
    const user = await core().getCurrentUser();
    const lecturerName = user?.name || lecturer.name || 'Lecturer';
    
    const inviteData = {
      code: code,
      toEmail: email,
      lecturerId: myId,
      lecturerName: lecturerName,
      lecturerEmail: lecturer.email,
      department: lecturer.department || '',
      createdAt: Date.now(),
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
      usedAt: null,
      status: 'pending',
      isExistingTA: !!existingTa,
      existingTaId: existingTaId || null,
      existingTaName: existingTa?.name || null,
      inviteType: existingTa ? 'acceptance' : 'registration',
      role: 'ta'
    };
    
    try {
      await firebase.firestore().collection('taInvites').doc(inviteKey).set(inviteData);
      
      if (typeof EMAIL_SERVICE !== 'undefined' && EMAIL_SERVICE.showTAInviteModal) {
        await EMAIL_SERVICE.showTAInviteModal(code, email, lecturerName, lecturer.department || 'Department');
      } else {
        await navigator.clipboard.writeText(code);
        await MODAL.alert(
          'Invitation Created',
          `<div style="text-align:center">
             <i class="fas fa-check-circle" style="font-size: 48px; color: var(--teal); margin-bottom: 15px;"></i>
             <p>TA invitation created for ${escapeHtml(email)}</p>
             <p>The TA will be added to your dashboard with LIMITED permissions:</p>
             <ul style="text-align: left; margin-top: 10px;">
               <li>Start and end sessions</li>
               <li>View attendance records</li>
               <li>Generate reports</li>
               <li>Perform manual check-ins</li>
             </ul>
             <p>TAs CANNOT add other TAs or modify course settings.</p>
           </div>`,
          { icon: '<i class="fas fa-envelope"></i>', btnLabel: 'OK', width: '450px' }
        );
      }
      
      document.getElementById('ta-email-input').value = '';
      tasCache = [];
      await refreshTAList();
      
    } catch(err) {
      console.error('[TA INVITE] Error:', err);
      await MODAL.error('Error', 'Failed to create invitation. Please try again.');
    }
  }

  // Clear cache function for external use
  function clearCache() {
    clearAttendanceCache();
  }
  
  return {
    loadRecords,
    populateCoursesDropdown,
    loadAllSessions,
    viewAllCheckins,
    showManualCheckinForSession,
    showBulkCheckinForSession,
    showManualCheckinModal,
    showBulkCheckinModal,
    performManualCheckin,
    processBulkUpload,
    exportSingleSessionToExcel,
    endSessionNow,
    loadTAs,
    refreshTAList,
    clearCache: () => { tasCache = []; lastTAsFetch = 0; if (taListUnsubscribe) { taListUnsubscribe(); taListUnsubscribe = null; } },
    suspendTA,
    unsuspendTA,
    inviteTA,
    endTenure,
    viewSessionDetails,
    clearCache
  };
})();

window.SESSION_ATTENDANCE = SESSION_ATTENDANCE;
console.log('[SESSION_ATTENDANCE] Firestore module loaded with optimized check-ins');
