/* session-reports.js — Reports with Firestore (Fixed to find all sessions) */
'use strict';

const SESSION_REPORTS = (() => {
  const core = () => window.SESSION_CORE;
  
  let cachedReportData = null;
  let lastReportFetch = 0;
  const REPORT_CACHE_TTL = 60000;
  let cachedCourses = [];
  let lastCoursesFetch = 0;
  const COURSES_CACHE_TTL = 30000;
  
  // Helper function to safely format time from Firestore
  function formatCheckinTime(checkedAt) {
    if (!checkedAt) return '—';
    try {
      if (typeof checkedAt === 'object' && checkedAt !== null && typeof checkedAt.toDate === 'function') {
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
      console.warn('[REPORTS] Date formatting error:', e);
      return '—';
    }
  }

  // Helper function to safely format verification method
  function formatVerificationMethod(method) {
    if (!method) return '—';
    if (method === 'Biometric' || method === 'webauthn') return 'Biometric';
    if (method === 'Manual' || method === 'manual') return 'Manual';
    return method;
  }
  
  // FIXED: Helper to get sessions from ALL collections (both sessions_all and year-based)
  async function getAllSessionsForLecturer(lecId, year = null, semester = null) {
    let allSessions = [];
    const seenIds = new Set();
    
    // Try sessions_all collection first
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
      console.log('[REPORTS] sessions_all not found or error:', err.message);
    }
    
    // Try year-based collections
    const currentYear = new Date().getFullYear();
    const yearCollections = [];
    
    if (year) {
      yearCollections.push(`sessions_${year}`);
      if (year > 2020) yearCollections.push(`sessions_${year - 1}`);
    } else {
      // Get last 3 years of collections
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
        // Collection might not exist, skip silently
      }
    }
    
    console.log(`[REPORTS] Found ${allSessions.length} sessions for lecturer ${lecId}`);
    return allSessions;
  }

  async function getGlobalMinAttendance() {
    return await core().fetchGlobalMinAttendance();
  }
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  async function loadReports() {
    const container = document.getElementById('reports-list');
    if (!container) return;
    
    const myId = await core().getCurrentLecturerId();
    const availableYears = core().getAvailableYears();
    const currentYear = new Date().getFullYear();
    const minAttendance = await getGlobalMinAttendance();
    
    container.innerHTML = `
      <div class="filter-bar" style="margin-bottom: 20px; flex-wrap: wrap;">
        <div style="min-width: 120px;">
          <label class="fl"><i class="fas fa-calendar-alt"></i> Academic Year</label>
          <select id="report-year" class="fi" onchange="SESSION_REPORTS.populateReportCourses()">
            <option value="">Select Year</option>
            ${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </div>
        <div style="min-width: 120px;">
          <label class="fl"><i class="fas fa-layer-group"></i> Semester</label>
          <select id="report-semester" class="fi" onchange="SESSION_REPORTS.populateReportCourses()">
            <option value="">Select Semester</option>
            <option value="1">First Semester</option>
            <option value="2">Second Semester</option>
          </select>
        </div>
        <div style="min-width: 200px;">
          <label class="fl"><i class="fas fa-book"></i> Course</label>
          <select id="report-course" class="fi">
            <option value="">Select Course</option>
          </select>
        </div>
        <div>
          <button class="btn btn-ug" onclick="SESSION_REPORTS.generateReport()"><i class="fas fa-chart-bar"></i> Generate Report</button>
        </div>
        <div>
          <button class="btn btn-secondary" onclick="SESSION_REPORTS.exportReportToExcel()"><i class="fas fa-file-excel"></i> Export Excel</button>
        </div>
      </div>
      <div class="inner-panel" style="margin-bottom: 15px; background: var(--surface2);">
        <p><i class="fas fa-info-circle"></i> <strong>Global Minimum Attendance: ${minAttendance}%</strong> - Set by System Administrator</p>
      </div>
      <div id="report-results"><div class="att-empty"><i class="fas fa-inbox"></i> Select course and click Generate Report</div></div>
    `;
    
    if (document.getElementById('report-year')?.value && document.getElementById('report-semester')?.value) {
      await populateReportCourses();
    }
  }
  
  async function populateReportCourses() {
    const year = document.getElementById('report-year')?.value;
    const semester = document.getElementById('report-semester')?.value;
    const courseSelect = document.getElementById('report-course');
    if (!year || !semester || !courseSelect) return;
    
    courseSelect.innerHTML = '<option value=""><i class="fas fa-spinner fa-pulse"></i> Loading...</option>';
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      const yearInt = parseInt(year);
      const semInt = parseInt(semester);
      const cacheKey = `courses_${myId}_${yearInt}_${semInt}`;
      
      let periodCourses = cachedCourses.find(c => c.key === cacheKey)?.courses;
      
      if (!periodCourses) {
        const coursesSnapshot = await firebase.firestore().collection('courses')
          .where('lecId', '==', myId)
          .get();
        
        periodCourses = [];
        coursesSnapshot.forEach(doc => {
          const course = doc.data();
          if (course.year === yearInt && course.semester === semInt && course.active !== false) {
            periodCourses.push(course);
          }
        });
        
        cachedCourses = cachedCourses.filter(c => c.key !== cacheKey);
        cachedCourses.push({ key: cacheKey, courses: periodCourses, timestamp: Date.now() });
        lastCoursesFetch = Date.now();
      }
      
      if (periodCourses.length === 0) {
        courseSelect.innerHTML = '<option value=""><i class="fas fa-inbox"></i> No courses found for this period</option>';
        return;
      }
      
      let options = '<option value="">Select Course</option>';
      for (const course of periodCourses) {
        options += `<option value="${escapeHtml(course.code)}|${escapeHtml(course.name || course.code)}">${escapeHtml(course.code)} - ${escapeHtml(course.name || course.code)}</option>`;
      }
      courseSelect.innerHTML = options;
      
    } catch(err) { 
      console.error('[REPORTS] Populate courses error:', err);
      courseSelect.innerHTML = '<option value=""><i class="fas fa-exclamation-triangle"></i> Error loading courses</option>'; 
    }
  }
  
  async function generateReport() {
    const year = document.getElementById('report-year')?.value;
    const semester = document.getElementById('report-semester')?.value;
    const courseValue = document.getElementById('report-course')?.value;
    const container = document.getElementById('report-results');
    
    if (!year || !semester || !courseValue) {
      await MODAL.alert('Missing Info', 'Please select Year, Semester, and Course.');
      return;
    }
    
    const [courseCode, courseName] = courseValue.split('|');
    const minAttendance = await getGlobalMinAttendance();
    
    container.innerHTML = `
      <div class="skeleton-wrapper">
        <div class="skeleton" style="height: 150px; margin-bottom: 20px;"></div>
        <div class="skeleton" style="height: 400px;"></div>
      </div>
    `;
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      const yearInt = parseInt(year);
      const semInt = parseInt(semester);
      
      const cacheKey = `report_${myId}_${courseCode}_${yearInt}_${semInt}`;
      const now = Date.now();
      
      if (cachedReportData && cachedReportData.key === cacheKey && (now - lastReportFetch) < REPORT_CACHE_TTL) {
        renderReport(cachedReportData.data, container, courseCode, courseName, yearInt, semInt, minAttendance);
        return;
      }
      
      const coursesSnapshot = await firebase.firestore().collection('courses')
        .where('lecId', '==', myId)
        .where('code', '==', courseCode)
        .where('year', '==', yearInt)
        .where('semester', '==', semInt)
        .limit(1)
        .get();
      
      if (coursesSnapshot.empty) {
        container.innerHTML = `
          <div class="no-rec" style="text-align: center; padding: 40px;">
            <i class="fas fa-inbox"></i> Course ${escapeHtml(courseCode)} not found in your account for ${yearInt} - ${semInt === 1 ? 'First Semester' : 'Second Semester'}.<br><br>
            <button class="btn btn-ug btn-sm" onclick="SESSION_COURSES.showAddCourse()"><i class="fas fa-plus"></i> Add Course</button>
          </div>
        `;
        return;
      }
      
      // FIXED: Use the improved helper function to get all sessions
      const courseSessions = await getAllSessionsForLecturer(myId, yearInt, semInt);
      const filteredSessions = courseSessions.filter(s => s.courseCode === courseCode);
      filteredSessions.sort((a, b) => new Date(a.date) - new Date(b.date));
      const totalSessions = filteredSessions.length;
      
      if (totalSessions === 0) {
        container.innerHTML = `
          <div class="no-rec" style="text-align: center; padding: 40px;">
            <i class="fas fa-inbox"></i> No sessions found for ${escapeHtml(courseCode)} in ${yearInt} - ${semInt === 1 ? 'First Semester' : 'Second Semester'}.<br><br>
            <button class="btn btn-ug btn-sm" onclick="SESSION_SESSIONS.showStartSessionPage('${courseCode}', '${escapeHtml(courseName).replace(/'/g, "\\'")}', ${yearInt}, ${semInt})"><i class="fas fa-play"></i> Start First Session</button>
          </div>
        `;
        return;
      }
      
      const enrollmentsSnapshot = await firebase.firestore().collection('enrollments')
        .where('lecId', '==', myId)
        .where('courseCode', '==', courseCode)
        .where('year', '==', yearInt)
        .where('semester', '==', semInt)
        .get();
      const courseEnrollments = enrollmentsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      const studentMap = new Map();
      
      for (const enrollment of courseEnrollments) {
        studentMap.set(enrollment.studentId, {
          id: enrollment.studentId,
          name: enrollment.studentName || 'Unknown',
          email: enrollment.studentEmail || '',
          presentCount: 0,
          firstCheckInDate: null,
          lastCheckInDate: null
        });
      }
      
      for (const session of filteredSessions) {
        // FIXED: Get records from the correct collection
        let records = [];
        
        // Try sessions_all first
        try {
          const recordsSnapshot = await firebase.firestore()
            .collection('sessions_all')
            .doc(session.id)
            .collection('records')
            .get();
          records = recordsSnapshot.docs.map(doc => doc.data());
        } catch (err) {
          // Try year-based collection
          try {
            const recordsSnapshot = await firebase.firestore()
              .collection(`sessions_${session.year || yearInt}`)
              .doc(session.id)
              .collection('records')
              .get();
            records = recordsSnapshot.docs.map(doc => doc.data());
          } catch (err2) {
            console.warn(`Could not get records for session ${session.id}`);
          }
        }
        
        const sessionDate = session.date;
        
        for (const record of records) {
          const studentId = record.studentId;
          if (!studentMap.has(studentId)) {
            studentMap.set(studentId, {
              id: studentId,
              name: record.studentName || 'Unknown',
              email: record.email || '',
              presentCount: 0,
              firstCheckInDate: null,
              lastCheckInDate: null
            });
          }
          
          const student = studentMap.get(studentId);
          student.presentCount++;
          
          const checkInDate = new Date(sessionDate);
          if (!student.firstCheckInDate || checkInDate < student.firstCheckInDate) {
            student.firstCheckInDate = checkInDate;
          }
          if (!student.lastCheckInDate || checkInDate > student.lastCheckInDate) {
            student.lastCheckInDate = checkInDate;
          }
        }
      }
      
      const studentStats = [];
      for (const student of studentMap.values()) {
        const percentage = totalSessions > 0 ? Math.round((student.presentCount / totalSessions) * 100) : 0;
        
        let statusText = '';
        let statusColor = '';
        let statusIcon = '';
        
        if (percentage >= 80) {
          statusText = 'Excellent';
          statusColor = 'var(--teal)';
          statusIcon = '<i class="fas fa-award"></i>';
        } else if (percentage >= minAttendance) {
          statusText = 'Good Standing';
          statusColor = 'var(--teal)';
          statusIcon = '<i class="fas fa-check-circle"></i>';
        } else if (percentage >= 60) {
          statusText = 'At Risk';
          statusColor = 'var(--amber)';
          statusIcon = '<i class="fas fa-exclamation-triangle"></i>';
        } else {
          statusText = 'Critical';
          statusColor = 'var(--danger)';
          statusIcon = '<i class="fas fa-times-circle"></i>';
        }
        
        studentStats.push({
          id: student.id,
          name: student.name,
          email: student.email,
          presentCount: student.presentCount,
          totalSessions: totalSessions,
          percentage: percentage,
          status: statusText,
          statusIcon: statusIcon,
          statusColor: statusColor,
          firstCheckIn: student.firstCheckInDate ? student.firstCheckInDate.toLocaleDateString() : 'Never',
          lastCheckIn: student.lastCheckInDate ? student.lastCheckInDate.toLocaleDateString() : 'Never'
        });
      }
      
      studentStats.sort((a, b) => b.percentage - a.percentage);
      
      const totalStudents = studentStats.length;
      const totalAttendance = studentStats.reduce((sum, s) => sum + s.presentCount, 0);
      const averageAttendance = totalSessions > 0 && totalStudents > 0 
        ? Math.round((totalAttendance / (totalSessions * totalStudents)) * 100) : 0;
      
      const excellent = studentStats.filter(s => s.percentage >= 80).length;
      const good = studentStats.filter(s => s.percentage >= minAttendance && s.percentage < 80).length;
      const atRisk = studentStats.filter(s => s.percentage >= 60 && s.percentage < minAttendance).length;
      const critical = studentStats.filter(s => s.percentage < 60).length;
      
      const reportData = {
        studentStats,
        totalSessions,
        totalStudents,
        averageAttendance,
        excellent,
        good,
        atRisk,
        critical,
        sessions: filteredSessions,
        minAttendance
      };
      
      cachedReportData = { key: cacheKey, data: reportData };
      lastReportFetch = Date.now();
      
      renderReport(reportData, container, courseCode, courseName, yearInt, semInt, minAttendance);
      
    } catch(err) {
      console.error('[SESSION_REPORTS] Generate report error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${escapeHtml(err.message)}<\/div>`;
    }
  }
  
  function renderReport(reportData, container, courseCode, courseName, yearInt, semInt, minAttendance) {
    const { studentStats, totalSessions, totalStudents, averageAttendance, excellent, good, atRisk, critical, sessions } = reportData;
    
    let html = `
      <style>
        .report-table-container { overflow-x: auto; width: 100%; margin: 15px 0; border-radius: 12px; border: 1px solid var(--border); }
        .report-table { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 700px; }
        .report-table th, .report-table td { padding: 12px 8px; text-align: left; border-bottom: 1px solid var(--border); }
        .report-table th { background: linear-gradient(135deg, var(--ug), #001f5c); color: white; font-weight: 600; position: sticky; top: 0; }
        .report-table tr:hover { background: var(--surface2); }
        .progress-bar-container { width: 80px; background: var(--surface2); border-radius: 10px; overflow: hidden; display: inline-block; }
        .progress-bar-fill { height: 8px; border-radius: 10px; }
        .attendance-cell { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .status-badge { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 20px; font-size: 11px; font-weight: 500; }
        .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; margin-bottom: 20px; }
        .stat-card { background: var(--surface); border-radius: 12px; padding: 15px; text-align: center; border: 1px solid var(--border); }
        .stat-value { font-size: 28px; font-weight: bold; color: var(--ug); }
        .stat-label { font-size: 12px; color: var(--text3); margin-top: 5px; }
        @media (max-width: 768px) {
          .report-table th, .report-table td { padding: 8px 6px; font-size: 11px; }
          .progress-bar-container { width: 50px; }
          .stats-grid { grid-template-columns: repeat(2, 1fr); gap: 10px; }
          .stat-value { font-size: 22px; }
        }
      </style>
      
      <div style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 20px; border-radius: 12px; margin-bottom: 20px;">
        <h3 style="margin: 0; color: white;"><i class="fas fa-chart-line"></i> Cumulative Attendance Report</h3>
        <p style="margin: 5px 0 0; opacity: 0.9;">${escapeHtml(courseCode)} - ${escapeHtml(courseName)}</p>
        <p style="margin: 5px 0 0; opacity: 0.8;"><i class="fas fa-calendar-alt"></i> ${yearInt} - ${semInt === 1 ? 'First Semester' : 'Second Semester'}</p>
        <p style="margin: 5px 0 0; opacity: 0.7;"><i class="fas fa-clock"></i> Generated: ${new Date().toLocaleString()}</p>
        <p style="margin: 5px 0 0; opacity: 0.7;"><i class="fas fa-chart-line"></i> Total Sessions: ${totalSessions} | <i class="fas fa-percent"></i> Global Min Required: ${minAttendance}%</p>
      </div>
      
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-value">${totalSessions}</div><div class="stat-label"><i class="fas fa-clock"></i> Total Sessions</div></div>
        <div class="stat-card"><div class="stat-value">${totalStudents}</div><div class="stat-label"><i class="fas fa-users"></i> Total Students</div></div>
        <div class="stat-card"><div class="stat-value">${averageAttendance}%</div><div class="stat-label"><i class="fas fa-chart-line"></i> Average Attendance</div></div>
        <div class="stat-card"><div class="stat-value">${studentStats.reduce((sum, s) => sum + s.presentCount, 0)}</div><div class="stat-label"><i class="fas fa-check-circle"></i> Total Check-ins</div></div>
      </div>
      
      <details class="inner-panel" style="margin-bottom: 20px;">
        <summary style="cursor: pointer; font-weight: bold; padding: 10px;"><i class="fas fa-chart-pie"></i> Attendance Distribution (Global Min: ${minAttendance}%)</summary>
        <div style="margin-top: 10px;">
          <div class="chart-bar"><span class="chart-label"><i class="fas fa-award"></i> Excellent (80%+)</span><div class="chart-bar-fill" style="width: ${(excellent / Math.max(totalStudents, 1)) * 100}%; background: var(--teal);"></div><span class="chart-value">${excellent} students</span></div>
          <div class="chart-bar"><span class="chart-label"><i class="fas fa-check-circle"></i> Good (${minAttendance}-79%)</span><div class="chart-bar-fill" style="width: ${(good / Math.max(totalStudents, 1)) * 100}%; background: var(--amber);"></div><span class="chart-value">${good} students</span></div>
          <div class="chart-bar"><span class="chart-label"><i class="fas fa-exclamation-triangle"></i> At Risk (60-${minAttendance-1}%)</span><div class="chart-bar-fill" style="width: ${(atRisk / Math.max(totalStudents, 1)) * 100}%; background: #e67e22;"></div><span class="chart-value">${atRisk} students</span></div>
          <div class="chart-bar"><span class="chart-label"><i class="fas fa-times-circle"></i> Critical (<60%)</span><div class="chart-bar-fill" style="width: ${(critical / Math.max(totalStudents, 1)) * 100}%; background: var(--danger);"></div><span class="chart-value">${critical} students</span></div>
        </div>
      </details>
      
      <div class="report-table-container">
        <table class="report-table">
          <thead>
            <tr>
              <th style="width: 50px; text-align: center;"><i class="fas fa-hashtag"></i> #</th>
              <th><i class="fas fa-id-card"></i> Student ID</th>
              <th><i class="fas fa-user"></i> Student Name</th>
              <th style="text-align: center; width: 70px;"><i class="fas fa-check-circle"></i> Present</th>
              <th style="text-align: center; width: 70px;"><i class="fas fa-clock"></i> Total</th>
              <th style="text-align: center; width: 150px;"><i class="fas fa-chart-line"></i> Attendance</th>
              <th style="width: 130px;"><i class="fas fa-tag"></i> Status</th>
              <th style="text-align: center; width: 110px;"><i class="fas fa-calendar-alt"></i> First Check-in</th>
              <th style="text-align: center; width: 110px;"><i class="fas fa-calendar-alt"></i> Last Check-in</th>
              <th style="text-align: center; width: 80px;"><i class="fas fa-eye"></i> Details</th>
            </tr>
          </thead>
          <tbody>
            ${studentStats.map((s, i) => `
              <tr style="border-bottom: 1px solid var(--border);">
                <td style="text-align: center;">${i + 1}<\/td>
                <td><strong>${escapeHtml(s.id)}<\/strong><\/td>
                <td>${escapeHtml(s.name)}<\/td>
                <td style="text-align: center;"><strong>${s.presentCount}<\/strong><\/td>
                <td style="text-align: center;">${s.totalSessions}<\/td>
                <td>
                  <div class="attendance-cell">
                    <div class="progress-bar-container">
                      <div class="progress-bar-fill" style="width: ${s.percentage}%; background: ${s.statusColor};"></div>
                    </div>
                    <strong style="color: ${s.statusColor};">${s.percentage}%<\/strong>
                  </div>
                <\/td>
                <td><span class="status-badge" style="background: ${s.statusColor}20; color: ${s.statusColor};">${s.statusIcon} ${s.status}<\/span><\/td>
                <td style="text-align: center;">${s.firstCheckIn}<\/td>
                <td style="text-align: center;">${s.lastCheckIn}<\/td>
                <td style="text-align: center;">
                  <button class="btn btn-outline btn-sm" onclick="SESSION_REPORTS.showStudentAttendanceDetails('${s.id}', '${courseCode}', ${yearInt}, ${semInt})" style="padding: 4px 8px; font-size: 11px;"><i class="fas fa-eye"></i> View</button>
                <\/td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    
    container.innerHTML = html;
    core().state.currentReportData = reportData;
  }
  
  async function showStudentAttendanceDetails(studentId, courseCode, year, semester) {
    try {
      const myId = await core().getCurrentLecturerId();
      const minAttendance = await getGlobalMinAttendance();
      
      // FIXED: Use the improved helper function
      const courseSessions = await getAllSessionsForLecturer(myId, year, semester);
      const filteredSessions = courseSessions.filter(s => s.courseCode === courseCode);
      filteredSessions.sort((a, b) => new Date(a.date) - new Date(b.date));
      
      const studentDoc = await firebase.firestore().collection('students').doc(studentId).get();
      const student = studentDoc.data();
      const studentName = student?.name || 'Student';
      
      let presentCount = 0;
      let firstCheckInDate = null;
      let lastCheckInDate = null;
      
      const displaySessions = filteredSessions.slice(0, 50);
      const hasMore = filteredSessions.length > 50;
      
      const sessionRows = [];
      for (let i = 0; i < displaySessions.length; i++) {
        const session = displaySessions[i];
        
        // FIXED: Get records from the correct collection
        let records = [];
        try {
          const recordsSnapshot = await firebase.firestore()
            .collection('sessions_all')
            .doc(session.id)
            .collection('records')
            .where('studentId', '==', studentId)
            .limit(1)
            .get();
          records = recordsSnapshot.docs.map(doc => doc.data());
        } catch (err) {
          try {
            const recordsSnapshot = await firebase.firestore()
              .collection(`sessions_${session.year || year}`)
              .doc(session.id)
              .collection('records')
              .where('studentId', '==', studentId)
              .limit(1)
              .get();
            records = recordsSnapshot.docs.map(doc => doc.data());
          } catch (err2) {
            // Ignore
          }
        }
        
        const attended = records.length > 0;
        let checkinTime = '—';
        let verificationMethod = '—';
        
        if (attended && records[0]) {
          checkinTime = formatCheckinTime(records[0].checkedAt);
          verificationMethod = formatVerificationMethod(records[0].verificationMethod);
        }
        
        if (attended) {
          presentCount++;
          const checkInDate = new Date(session.date);
          if (!firstCheckInDate || checkInDate < firstCheckInDate) firstCheckInDate = checkInDate;
          if (!lastCheckInDate || checkInDate > lastCheckInDate) lastCheckInDate = checkInDate;
        }
        
        sessionRows.push(`
          <tr style="border-bottom: 1px solid var(--border); ${attended ? 'background: var(--teal-s);' : ''}">
            <td style="padding: 10px; text-align: center;">${i + 1}<\/td>
            <td style="padding: 10px;">${session.date}<\/td>
            <td style="padding: 10px; text-align: center;">${attended ? 'Present' : 'Absent'}<\/td>
            <td style="padding: 10px; text-align: center;">${checkinTime}<\/td>
            <td style="padding: 10px; text-align: center;">${verificationMethod}<\/td>
          </tr>
        `);
      }
      
      const percentage = filteredSessions.length > 0 ? Math.round((presentCount / filteredSessions.length) * 100) : 0;
      
      let statusColor = percentage >= 80 ? 'var(--teal)' : (percentage >= minAttendance ? 'var(--teal)' : (percentage >= 60 ? 'var(--amber)' : 'var(--danger)'));
      let statusIcon = percentage >= 80 ? '<i class="fas fa-award"></i>' : (percentage >= minAttendance ? '<i class="fas fa-check-circle"></i>' : (percentage >= 60 ? '<i class="fas fa-exclamation-triangle"></i>' : '<i class="fas fa-times-circle"></i>'));
      let statusText = percentage >= 80 ? 'Excellent' : (percentage >= minAttendance ? 'Good Standing' : (percentage >= 60 ? 'At Risk' : 'Critical'));
      
      const modalContent = `
        <style>
          .details-table-container { overflow-x: auto; width: 100%; }
          .details-table { width: 100%; border-collapse: collapse; font-size: 12px; min-width: 500px; }
          .details-table th, .details-table td { padding: 10px 8px; text-align: left; border-bottom: 1px solid var(--border); }
          .details-table th { background: var(--ug); color: white; }
          @media (max-width: 768px) {
            .details-table th, .details-table td { padding: 6px 4px; font-size: 10px; }
          }
        </style>
        <div style="max-height: 60vh; overflow-y: auto;">
          <div style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 15px; border-radius: 12px; margin-bottom: 15px;">
            <h4 style="margin: 0; color: white;"><i class="fas fa-user"></i> ${escapeHtml(studentName)}</h4>
            <p style="margin: 5px 0 0;"><i class="fas fa-id-card"></i> ID: ${escapeHtml(studentId)} | <i class="fas fa-book"></i> Course: ${escapeHtml(courseCode)}</p>
            <p style="margin: 5px 0 0;"><i class="fas fa-chart-line"></i> Attendance: ${presentCount}/${filteredSessions.length} (${percentage}%)</p>
            <p style="margin: 5px 0 0;"><i class="fas fa-calendar-alt"></i> First Check-in: ${firstCheckInDate ? firstCheckInDate.toLocaleDateString() : 'Never'}</p>
            <p style="margin: 5px 0 0;"><i class="fas fa-calendar-alt"></i> Last Check-in: ${lastCheckInDate ? lastCheckInDate.toLocaleDateString() : 'Never'}</p>
            <p style="margin: 5px 0 0;"><i class="fas fa-tag"></i> Status: <span style="color: ${statusColor};">${statusIcon} ${statusText}</span></p>
            <p style="margin: 5px 0 0;"><i class="fas fa-percent"></i> Global Minimum Required: ${minAttendance}%</p>
          </div>
          
          <div class="details-table-container">
            <table class="details-table">
              <thead>
                <tr>
                  <th style="text-align: center; width: 50px;"><i class="fas fa-hashtag"></i> #</th>
                  <th><i class="fas fa-calendar-alt"></i> Session Date</th>
                  <th style="text-align: center; width: 80px;"><i class="fas fa-check-circle"></i> Status</th>
                  <th style="text-align: center; width: 100px;"><i class="fas fa-clock"></i> Check-in Time</th>
                  <th><i class="fas fa-fingerprint"></i> Method</th>
                </tr>
              </thead>
              <tbody>
                ${sessionRows.join('')}
              </tbody>
            </table>
            ${hasMore ? `<p class="note" style="margin-top: 10px; text-align: center;">Showing first 50 of ${filteredSessions.length} sessions.</p>` : ''}
          </div>
        </div>
      `;
      
      await MODAL.alert(`Attendance Details: ${studentName}`, modalContent, { 
        icon: '<i class="fas fa-chart-line"></i>', 
        btnLabel: 'Close', 
        width: '750px' 
      });
      
    } catch(err) {
      console.error('Show student details error:', err);
      await MODAL.error('Error', 'Could not load student attendance details.');
    }
  }
  
  async function exportReportToExcel() {
    if (typeof XLSX === 'undefined') { 
      await MODAL.alert('Library Error', 'Excel export not loaded.'); 
      return; 
    }
    if (!core().state.currentReportData) { 
      await MODAL.alert('No Data', 'Generate a report first.'); 
      return; 
    }
    
    const { studentStats, totalSessions, totalStudents, averageAttendance, excellent, good, atRisk, critical, minAttendance, sessions } = core().state.currentReportData;
    const courseCode = document.getElementById('report-course')?.value?.split('|')[0] || 'Course';
    const year = document.getElementById('report-year')?.value;
    const semester = document.getElementById('report-semester')?.value;
    
    const wsSummary = [
      [`Cumulative Attendance Report - ${courseCode}`],
      [`Academic Year: ${year} - Semester ${semester === '1' ? 'First' : 'Second'}`],
      [`Generated: ${new Date().toLocaleString()}`],
      [`Global Minimum Attendance Required: ${minAttendance}%`],
      [`Total Sessions: ${totalSessions}`, `Total Students: ${totalStudents}`, `Average Attendance: ${averageAttendance}%`],
      [`Distribution: Excellent: ${excellent}, Good: ${good}, At Risk: ${atRisk}, Critical: ${critical}`],
      [],
      [`STUDENT ATTENDANCE SUMMARY`],
      [`#`, `Student ID`, `Student Name`, `Email`, `Present`, `Total Sessions`, `Attendance %`, `Status`, `First Check-in`, `Last Check-in`]
    ];
    
    studentStats.forEach((s, i) => {
      wsSummary.push([i + 1, s.id, s.name, s.email, s.presentCount, s.totalSessions, `${s.percentage}%`, s.status, s.firstCheckIn, s.lastCheckIn]);
    });
    
    const wsSessions = [
      [`SESSION DETAILS - ${courseCode}`],
      [],
      [`#`, `Session Date`, `Students Checked In`]
    ];
    
    const displaySessions = sessions.slice(0, 100);
    for (let i = 0; i < displaySessions.length; i++) {
      const session = displaySessions[i];
      let recordCount = 0;
      
      try {
        const recordsSnapshot = await firebase.firestore()
          .collection('sessions_all')
          .doc(session.id)
          .collection('records')
          .get();
        recordCount = recordsSnapshot.size;
      } catch (err) {
        try {
          const recordsSnapshot = await firebase.firestore()
            .collection(`sessions_${session.year || year}`)
            .doc(session.id)
            .collection('records')
            .get();
          recordCount = recordsSnapshot.size;
        } catch (err2) {
          recordCount = 0;
        }
      }
      
      wsSessions.push([i + 1, session.date, recordCount]);
    }
    
    if (sessions.length > 100) {
      wsSessions.push([`... and ${sessions.length - 100} more sessions`]);
    }
    
    const wb = XLSX.utils.book_new();
    const wsSummarySheet = XLSX.utils.aoa_to_sheet(wsSummary);
    const wsSessionsSheet = XLSX.utils.aoa_to_sheet(wsSessions);
    
    XLSX.utils.book_append_sheet(wb, wsSummarySheet, `Attendance_Summary`);
    XLSX.utils.book_append_sheet(wb, wsSessionsSheet, `Session_Details`);
    
    XLSX.writeFile(wb, `UG_ATT_Report_${courseCode}_${year}_Sem${semester}.xlsx`);
    await MODAL.success('Export Complete', `Report exported with ${studentStats.length} students and ${Math.min(sessions.length, 100)} sessions.`);
  }
  
  return {
    loadReports,
    populateReportCourses,
    generateReport,
    exportReportToExcel,
    showStudentAttendanceDetails
  };
})();

window.SESSION_REPORTS = SESSION_REPORTS;
console.log('[SESSION_REPORTS] Firestore module loaded with fixed session fetching');
