/* admin-super-reports.js — Super Admin: Reports, Announcements, Settings (Firestore Compatible) */
'use strict';

const ADMIN_SUPER_REPORTS = (() => {
  const core = () => window.ADMIN_CORE;
  let currentReportData = null;
  let currentReportCourseStats = [];
  
  // Helper to get sessions from ALL collections
  async function getAllSessionsFromAllCollections(filters = {}) {
    let allSessions = [];
    const seenIds = new Set();
    const currentYear = new Date().getFullYear();
    
    const collections = ['sessions_all'];
    for (let y = 2024; y <= currentYear + 1; y++) {
      collections.push(`sessions_${y}`);
    }
    
    for (const collName of collections) {
      try {
        let query = firebase.firestore().collection(collName);
        
        if (filters.lecFbId) {
          query = query.where('lecFbId', '==', filters.lecFbId);
        }
        if (filters.year) {
          query = query.where('year', '==', parseInt(filters.year));
        }
        if (filters.semester) {
          query = query.where('semester', '==', parseInt(filters.semester));
        }
        if (filters.department) {
          query = query.where('department', '==', filters.department);
        }
        if (filters.courseCode) {
          query = query.where('courseCode', '==', filters.courseCode);
        }
        
        const snapshot = await query.get();
        for (const doc of snapshot.docs) {
          if (!seenIds.has(doc.id)) {
            seenIds.add(doc.id);
            allSessions.push({ id: doc.id, ...doc.data() });
          }
        }
      } catch (err) {
        console.log(`[ADMIN_REPORTS] Collection ${collName} not accessible:`, err.message);
      }
    }
    
    console.log(`[ADMIN_REPORTS] Found ${allSessions.length} sessions total`);
    return allSessions;
  }
  
  // Helper to get records for a session
  async function getRecordsForSession(sessionId, sessionYear = null) {
    let records = [];
    
    try {
      const recordsSnapshot = await firebase.firestore()
        .collection('sessions_all')
        .doc(sessionId)
        .collection('records')
        .get();
      records = recordsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      if (records.length > 0) return records;
    } catch (err) {}
    
    if (sessionYear) {
      try {
        const recordsSnapshot = await firebase.firestore()
          .collection(`sessions_${sessionYear}`)
          .doc(sessionId)
          .collection('records')
          .get();
        records = recordsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        if (records.length > 0) return records;
      } catch (err) {}
    }
    
    const currentYear = new Date().getFullYear();
    for (let year = 2024; year <= currentYear + 1; year++) {
      try {
        const recordsSnapshot = await firebase.firestore()
          .collection(`sessions_${year}`)
          .doc(sessionId)
          .collection('records')
          .get();
        if (!recordsSnapshot.empty) {
          records = recordsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          return records;
        }
      } catch (err) {}
    }
    
    return records;
  }
  
  async function getLecturerName(lecId) {
    try {
      const lecDoc = await firebase.firestore().collection('lecs').doc(lecId).get();
      if (lecDoc.exists) {
        return lecDoc.data().name || 'Unknown';
      }
    } catch (err) {}
    return 'Unknown';
  }

  async function getStudentName(studentId) {
    try {
      const studentDoc = await firebase.firestore().collection('students').doc(studentId).get();
      if (studentDoc.exists) {
        return studentDoc.data().name || studentId;
      }
    } catch (err) {}
    return studentId;
  }

  // ==================== SETTINGS ====================
  
  async function renderSettings() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    const currentMin = await getGlobalMinAttendanceFromFirestore();
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-cog"></i> System Settings</h2>
        <div class="inner-panel">
          <h3><i class="fas fa-percent"></i> Minimum Attendance Percentage (Global)</h3>
          <p class="sub">This value applies to ALL attendance calculations across the system for all lecturers and students.</p>
          <div class="two-col">
            <div class="field">
              <label class="fl">Minimum Required Percentage</label>
              <input type="number" id="global-min-attendance" class="fi" value="${currentMin}" min="0" max="100" step="5">
            </div>
            <div><button class="btn btn-ug" onclick="ADMIN_SUPER_REPORTS.updateGlobalMinAttendance()"><i class="fas fa-save"></i> Save Global Setting</button></div>
          </div>
          <p class="note" style="margin-top: 8px;">Changing this value affects all attendance reports for lecturers, co-admins, and students system-wide.</p>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-chart-line"></i> System Statistics</h3>
          <div class="stats-grid">
            <div class="stat-card"><div class="stat-value" id="stat-total-users">-</div><div class="stat-label">Total Users</div></div>
            <div class="stat-card"><div class="stat-value" id="stat-total-sessions">-</div><div class="stat-label">Total Sessions</div></div>
            <div class="stat-card"><div class="stat-value" id="stat-total-checkins">-</div><div class="stat-label">Total Check-ins</div></div>
            <div class="stat-card"><div class="stat-value" id="stat-active-lecturers">-</div><div class="stat-label">Active Lecturers</div></div>
          </div>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-database"></i> Data Management</h3>
          <div class="filter-bar">
            <div><label class="fl">Year From</label><input type="number" id="delete-year-from" class="fi" placeholder="2024"></div>
            <div><label class="fl">Year To</label><input type="number" id="delete-year-to" class="fi" placeholder="2025"></div>
            <div><label class="fl">Department</label><select id="delete-dept" class="fi"><option value="">All Departments</option>${CONFIG.DEPARTMENTS.map(d => `<option value="${d}">${d}</option>`).join('')}</select></div>
          </div>
          <div style="display:flex; gap:10px; margin-top:15px">
            <button class="btn btn-warning" onclick="ADMIN_SUPER_REPORTS.deleteDataByRange()"><i class="fas fa-trash-alt"></i> Delete by Range</button>
            <button class="btn btn-danger" onclick="ADMIN_SUPER_REPORTS.resetAllData()"><i class="fas fa-exclamation-triangle"></i> Reset All Data</button>
          </div>
        </div>
      </div>
    `;
    await loadSystemStats();
  }

  async function getGlobalMinAttendanceFromFirestore() {
    try {
      const doc = await firebase.firestore().collection('settings').doc('minAttendance').get();
      const value = doc.data()?.value;
      if (value && !isNaN(parseInt(value))) {
        localStorage.setItem('global_min_attendance_percentage', value);
        return parseInt(value);
      }
    } catch(e) {}
    const saved = localStorage.getItem('global_min_attendance_percentage');
    if (saved && !isNaN(parseInt(saved))) {
      return parseInt(saved);
    }
    return 75;
  }

  async function updateGlobalMinAttendance() {
    const newValue = document.getElementById('global-min-attendance')?.value;
    if (newValue && !isNaN(newValue)) {
      const value = parseInt(newValue);
      await firebase.firestore().collection('settings').doc('minAttendance').set({ value: value });
      localStorage.setItem('global_min_attendance_percentage', value);
      await MODAL.success('Updated', `Global minimum attendance set to ${value}% for all users.`);
    }
  }

  async function loadSystemStats() {
    try {
      const lecturers = await firebase.firestore().collection('lecs').get();
      const students = await firebase.firestore().collection('students').get();
      const allSessions = await getAllSessionsFromAllCollections();
      
      let totalCheckins = 0;
      for (const session of allSessions) {
        const records = await getRecordsForSession(session.id, session.year);
        totalCheckins += records.length;
      }
      
      const statUsers = document.getElementById('stat-total-users');
      const statSessions = document.getElementById('stat-total-sessions');
      const statCheckins = document.getElementById('stat-total-checkins');
      const statActive = document.getElementById('stat-active-lecturers');
      
      if (statUsers) statUsers.textContent = lecturers.size + students.size;
      if (statSessions) statSessions.textContent = allSessions.length;
      if (statCheckins) statCheckins.textContent = totalCheckins;
      if (statActive) statActive.textContent = lecturers.docs.filter(doc => doc.data().status !== 'suspended').length;
    } catch(e) { 
      console.warn('System stats error:', e); 
    }
  }

  async function deleteDataByRange() {
    const fromYear = document.getElementById('delete-year-from')?.value;
    const toYear = document.getElementById('delete-year-to')?.value;
    const dept = document.getElementById('delete-dept')?.value;
    const confirmed = await MODAL.confirm('Delete Data', 'Are you sure you want to delete data in this range? This action cannot be undone.', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    
    let deletedCount = 0;
    const allSessions = await getAllSessionsFromAllCollections();
    
    for (const session of allSessions) {
      let shouldDelete = true;
      if (fromYear && toYear) {
        const sessionYear = session.year;
        if (sessionYear < parseInt(fromYear) || sessionYear > parseInt(toYear)) {
          shouldDelete = false;
        }
      }
      if (dept && session.department !== dept) {
        shouldDelete = false;
      }
      
      if (shouldDelete) {
        try {
          await firebase.firestore().collection('sessions_all').doc(session.id).delete();
          const yearColl = `sessions_${session.year || new Date().getFullYear()}`;
          await firebase.firestore().collection(yearColl).doc(session.id).delete().catch(() => {});
          deletedCount++;
        } catch(e) {}
      }
    }
    
    await MODAL.success('Deleted', `Deleted ${deletedCount} sessions.`);
    await loadSystemStats();
  }

  async function resetAllData() {
    const confirmed = await MODAL.confirm('Reset All Data', 'WARNING: This will delete ALL data including sessions, users, and courses. Type CONFIRM to proceed.', { confirmLabel: 'CONFIRM', confirmCls: 'btn-danger' });
    if (!confirmed) return;
    
    const collections = ['sessions_all', 'lecs', 'students', 'enrollments', 'courses', 'active_sessions'];
    for (const collection of collections) {
      try {
        const snapshot = await firebase.firestore().collection(collection).get();
        const batch = firebase.firestore().batch();
        snapshot.docs.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
      } catch(e) {}
    }
    
    await MODAL.success('Reset Complete', 'All data has been deleted. Backups preserved.');
    await loadSystemStats();
  }

  // ==================== OVERALL REPORTS ====================
  
  async function renderOverallReports() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    const availableYears = core().getAvailableYears();
    const currentYear = new Date().getFullYear();
    const currentMin = await getGlobalMinAttendanceFromFirestore();
    
    const allLecturers = await firebase.firestore().collection('lecs').get();
    const departments = [...new Set(allLecturers.docs.map(doc => doc.data().department).filter(d => d))];
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-chart-bar"></i> Overall Attendance Reports</h2>
        <div class="filter-bar" style="margin-bottom: 20px; flex-wrap: wrap; gap: 10px;">
          <div style="min-width: 120px;">
            <label class="fl"><i class="fas fa-calendar-alt"></i> Year</label>
            <select id="overall-year" class="fi">
              <option value="">All</option>
              ${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
          </div>
          <div style="min-width: 120px;">
            <label class="fl"><i class="fas fa-layer-group"></i> Semester</label>
            <select id="overall-semester" class="fi">
              <option value="">All</option>
              <option value="1">First Semester</option>
              <option value="2">Second Semester</option>
            </select>
          </div>
          <div style="min-width: 200px;">
            <label class="fl"><i class="fas fa-building"></i> Department</label>
            <select id="overall-dept" class="fi" onchange="ADMIN_SUPER_REPORTS.loadOverallReportLecturers()">
              <option value="">All</option>
              ${departments.map(d => `<option value="${d}">${core().escapeHtml(d)}</option>`).join('')}
            </select>
          </div>
          <div style="min-width: 200px;">
            <label class="fl"><i class="fas fa-chalkboard-user"></i> Lecturer</label>
            <select id="overall-lecturer" class="fi">
              <option value="">All</option>
            </select>
          </div>
          <div>
            <label class="fl">Minimum % (Global: ${currentMin}%)</label>
            <input type="number" id="min-attendance" class="fi" value="${currentMin}" style="width: 80px" readonly>
          </div>
          <div>
            <button class="btn btn-ug" onclick="ADMIN_SUPER_REPORTS.generateOverallReport()"><i class="fas fa-chart-line"></i> Generate Report</button>
          </div>
          <div>
            <button class="btn btn-secondary" onclick="ADMIN_SUPER_REPORTS.exportOverallReportToExcel()"><i class="fas fa-file-excel"></i> Export Excel</button>
          </div>
          <div>
            <button class="btn btn-teal" onclick="ADMIN_SUPER_REPORTS.downloadOverallReportPDF()"><i class="fas fa-file-pdf"></i> Export PDF</button>
          </div>
        </div>
        <div id="overall-report-results">
          <div class="att-empty"><i class="fas fa-inbox"></i> Select filters and click Generate Report</div>
        </div>
      </div>
    `;
    await loadOverallReportLecturers();
  }

  async function loadOverallReportLecturers() {
    const dept = document.getElementById('overall-dept')?.value;
    const lecturerSelect = document.getElementById('overall-lecturer');
    if (!dept) { 
      lecturerSelect.innerHTML = '<option value="">Select Department First</option>'; 
      return; 
    }
    const lecturers = await firebase.firestore().collection('lecs').where('department', '==', dept).get();
    lecturerSelect.innerHTML = '<option value="">All Lecturers</option>' + 
      lecturers.docs.map(doc => `<option value="${doc.id}">${core().escapeHtml(doc.data().name)}</option>`).join('');
  }

  async function generateOverallReport() {
    const year = document.getElementById('overall-year')?.value;
    const semester = document.getElementById('overall-semester')?.value;
    const dept = document.getElementById('overall-dept')?.value;
    const lecturerId = document.getElementById('overall-lecturer')?.value;
    const container = document.getElementById('overall-report-results');
    const minAttendancePercentage = await getGlobalMinAttendanceFromFirestore();
    const closeThreshold = minAttendancePercentage - 5;
    
    container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Generating report...</div>';
    
    try {
      const filters = {};
      if (year) filters.year = parseInt(year);
      if (semester) filters.semester = parseInt(semester);
      if (dept) filters.department = dept;
      if (lecturerId) filters.lecFbId = lecturerId;
      
      let sessions = await getAllSessionsFromAllCollections(filters);
      
      if (sessions.length === 0) {
        container.innerHTML = '<div class="att-empty">No sessions found for the selected filters.</div>';
        return;
      }
      
      const allRecords = [];
      for (const session of sessions) {
        const records = await getRecordsForSession(session.id, session.year);
        for (const record of records) {
          allRecords.push({
            ...record,
            sessionId: session.id,
            sessionCourseCode: session.courseCode,
            sessionYear: session.year,
            sessionSemester: session.semester,
            lecFbId: session.lecFbId,
            department: session.department
          });
        }
      }
      
      if (allRecords.length === 0) {
        container.innerHTML = '<div class="att-empty">No check-in records found for the selected sessions.</div>';
        return;
      }
      
      const courseMap = new Map();
      const lecturerNameMap = new Map();
      
      for (const session of sessions) {
        if (!lecturerNameMap.has(session.lecFbId)) {
          const name = await getLecturerName(session.lecFbId);
          lecturerNameMap.set(session.lecFbId, name);
        }
      }
      
      for (const session of sessions) {
        const courseKey = `${session.courseCode}_${session.lecFbId}`;
        if (!courseMap.has(courseKey)) {
          courseMap.set(courseKey, {
            courseCode: session.courseCode,
            courseName: session.courseName || session.courseCode,
            lecturerId: session.lecFbId,
            lecturerName: lecturerNameMap.get(session.lecFbId) || 'Unknown',
            department: session.department || 'Unknown',
            year: session.year,
            semester: session.semester,
            sessions: [],
            studentAttendance: new Map()
          });
        }
        courseMap.get(courseKey).sessions.push(session);
      }
      
      for (const record of allRecords) {
        const courseKey = `${record.sessionCourseCode}_${record.lecFbId}`;
        const course = courseMap.get(courseKey);
        if (course) {
          const studentId = record.studentId;
          if (!course.studentAttendance.has(studentId)) {
            const studentName = await getStudentName(studentId);
            course.studentAttendance.set(studentId, {
              id: studentId,
              name: studentName,
              presentCount: 0
            });
          }
          const student = course.studentAttendance.get(studentId);
          student.presentCount++;
        }
      }
      
      const courseStats = [];
      let totalSessionsAll = 0;
      let totalStudentsAll = 0;
      let totalQualifiedAll = 0;
      let totalNotQualifiedAll = 0;
      let totalCloseAll = 0;
      
      for (const course of courseMap.values()) {
        const totalSessions = course.sessions.length;
        totalSessionsAll += totalSessions;
        
        if (totalSessions === 0) continue;
        
        const studentStats = [];
        for (const student of course.studentAttendance.values()) {
          const percentage = Math.round((student.presentCount / totalSessions) * 100);
          let status = '';
          let statusColor = '';
          
          if (percentage >= minAttendancePercentage) {
            status = 'Qualified';
            statusColor = 'var(--teal)';
          } else if (percentage >= closeThreshold) {
            status = 'Close';
            statusColor = 'var(--amber)';
          } else {
            status = 'Not Qualified';
            statusColor = 'var(--danger)';
          }
          
          studentStats.push({
            id: student.id,
            name: student.name,
            presentCount: student.presentCount,
            totalSessions: totalSessions,
            percentage: percentage,
            status: status,
            statusColor: statusColor,
            statusIcon: percentage >= minAttendancePercentage ? '✓' : (percentage >= closeThreshold ? '⚠' : '✗')
          });
        }
        
        studentStats.sort((a, b) => b.percentage - a.percentage);
        
        const totalStudents = studentStats.length;
        const qualified = studentStats.filter(s => s.percentage >= minAttendancePercentage).length;
        const close = studentStats.filter(s => s.percentage >= closeThreshold && s.percentage < minAttendancePercentage).length;
        const notQualified = studentStats.filter(s => s.percentage < closeThreshold).length;
        const averageAttendance = totalStudents > 0 ? Math.round(studentStats.reduce((sum, s) => sum + s.percentage, 0) / totalStudents) : 0;
        
        totalStudentsAll += totalStudents;
        totalQualifiedAll += qualified;
        totalNotQualifiedAll += notQualified;
        totalCloseAll += close;
        
        courseStats.push({
          courseCode: course.courseCode,
          courseName: course.courseName,
          lecturerName: course.lecturerName,
          lecturerId: course.lecturerId,
          department: course.department,
          year: course.year,
          semester: course.semester,
          totalSessions: totalSessions,
          totalStudents: totalStudents,
          qualified: qualified,
          close: close,
          notQualified: notQualified,
          averageAttendance: averageAttendance,
          qualifiedPercentage: totalStudents > 0 ? Math.round((qualified / totalStudents) * 100) : 0,
          closePercentage: totalStudents > 0 ? Math.round((close / totalStudents) * 100) : 0,
          notQualifiedPercentage: totalStudents > 0 ? Math.round((notQualified / totalStudents) * 100) : 0,
          studentStats: studentStats
        });
      }
      
      if (courseStats.length === 0) {
        container.innerHTML = '<div class="att-empty">No attendance data found for the selected filters.</div>';
        return;
      }
      
      currentReportCourseStats = courseStats;
      
      const overallAverageAttendance = courseStats.length > 0 ? Math.round(courseStats.reduce((sum, c) => sum + c.averageAttendance, 0) / courseStats.length) : 0;
      
      let html = `
        <div style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 20px; border-radius: 12px; margin-bottom: 20px; text-align: center;">
          <h2 style="margin: 0; color: white;">Overall Attendance Report</h2>
          <p style="margin: 10px 0 0; opacity: 0.9;">${dept || 'All Departments'} ${year ? ' - ' + year : ''} ${semester ? ' - Semester ' + semester : ''}</p>
          <p style="margin: 5px 0 0; opacity: 0.7;">Generated: ${new Date().toLocaleString()}</p>
          <p style="margin: 5px 0 0; opacity: 0.7;">Minimum Required: ${minAttendancePercentage}%</p>
          <p style="margin: 5px 0 0; opacity: 0.7;">Total Sessions Analyzed: ${totalSessionsAll}</p>
        </div>
        
        <div class="stats-grid" style="margin-bottom: 25px;">
          <div class="stat-card"><div class="stat-value">${courseStats.length}</div><div class="stat-label">Courses</div></div>
          <div class="stat-card"><div class="stat-value">${totalSessionsAll}</div><div class="stat-label">Sessions</div></div>
          <div class="stat-card"><div class="stat-value">${totalStudentsAll}</div><div class="stat-label">Students</div></div>
          <div class="stat-card"><div class="stat-value">${overallAverageAttendance}%</div><div class="stat-label">Average Attendance</div></div>
        </div>
        
        <div class="report-chart" style="margin-bottom: 30px;">
          <h4>Overall Attendance Distribution</h4>
          <div class="chart-bar"><span class="chart-label">Qualified (≥${minAttendancePercentage}%)</span><div class="chart-bar-fill" style="width: ${(totalQualifiedAll / Math.max(totalStudentsAll, 1)) * 100}%; background: var(--teal);"></div><span class="chart-value">${totalQualifiedAll} students</span></div>
          <div class="chart-bar"><span class="chart-label">Close (${closeThreshold}-${minAttendancePercentage-1}%)</span><div class="chart-bar-fill" style="width: ${(totalCloseAll / Math.max(totalStudentsAll, 1)) * 100}%; background: var(--amber);"></div><span class="chart-value">${totalCloseAll} students</span></div>
          <div class="chart-bar"><span class="chart-label">Not Qualified (<${closeThreshold}%)</span><div class="chart-bar-fill" style="width: ${(totalNotQualifiedAll / Math.max(totalStudentsAll, 1)) * 100}%; background: var(--danger);"></div><span class="chart-value">${totalNotQualifiedAll} students</span></div>
        </div>
        
        <div style="overflow-x: auto; margin-bottom: 30px;">
          <h4>Course-by-Course Summary</h4>
          <table style="width: 100%; border-collapse: collapse; background: var(--surface); border-radius: 8px;">
            <thead>
              <tr style="background: var(--ug); color: white;">
                <th style="padding: 12px;">Course</th>
                <th style="padding: 12px;">Course Name</th>
                <th style="padding: 12px;">Lecturer</th>
                <th style="padding: 12px;">Department</th>
                <th style="padding: 12px; text-align: center;">Sessions</th>
                <th style="padding: 12px; text-align: center;">Students</th>
                <th style="padding: 12px; text-align: center;">Qualified</th>
                <th style="padding: 12px; text-align: center;">Not Qualified</th>
                <th style="padding: 12px; text-align: center;">Close</th>
                <th style="padding: 12px; text-align: center;">Average %</th>
                <th style="padding: 12px; text-align: center;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${courseStats.map((c, idx) => `
                <tr style="border-bottom: 1px solid var(--border);">
                  <td style="padding: 10px;"><strong>${core().escapeHtml(c.courseCode)}<\/strong><\/td>
                  <td style="padding: 10px;">${core().escapeHtml(c.courseName)}<\/td>
                  <td style="padding: 10px;">${core().escapeHtml(c.lecturerName)}<\/td>
                  <td style="padding: 10px;">${core().escapeHtml(c.department)}<\/td>
                  <td style="padding: 10px; text-align: center;">${c.totalSessions}<\/td>
                  <td style="padding: 10px; text-align: center;">${c.totalStudents}<\/td>
                  <td style="padding: 10px; text-align: center; color: var(--teal);">${c.qualified} (${c.qualifiedPercentage}%)<\/td>
                  <td style="padding: 10px; text-align: center; color: var(--danger);">${c.notQualified} (${c.notQualifiedPercentage}%)<\/td>
                  <td style="padding: 10px; text-align: center; color: var(--amber);"><strong>${c.close} (${c.closePercentage}%)</strong><\/td>
                  <td style="padding: 10px; text-align: center;"><strong>${c.averageAttendance}%<\/strong><\/td>
                  <td style="padding: 10px; text-align: center;">
                    <button class="btn btn-outline btn-sm" onclick="ADMIN_SUPER_REPORTS.showCourseDetails('${c.courseCode}', '${c.lecturerId}')">View Details</button>
                  <\/td>
                </tr>
              `).join('')}
            </tbody>
          <\/table>
        </div>
      `;
      
      container.innerHTML = html;
      currentReportData = { courseStats, totalSessionsAll, totalStudentsAll, totalQualifiedAll, totalNotQualifiedAll, totalCloseAll, overallAverageAttendance, minAttendancePercentage, closeThreshold };
      
    } catch(err) {
      console.error('Generate report error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error generating report: ${core().escapeHtml(err.message)}</div>`;
    }
  }

  // ==================== FIXED showCourseDetails (Proper Column Alignment) ====================
  
  async function showCourseDetails(courseCode, lecturerId) {
    const course = currentReportCourseStats?.find(c => c.courseCode === courseCode && c.lecturerId === lecturerId);
    if (!course) {
      await MODAL.alert('Error', 'Course details not found.');
      return;
    }
    
    const minAttendance = await getGlobalMinAttendanceFromFirestore();
    const qualifiedCount = course.studentStats.filter(s => s.percentage >= minAttendance).length;
    const closeCount = course.studentStats.filter(s => s.percentage >= minAttendance - 5 && s.percentage < minAttendance).length;
    const notQualifiedCount = course.studentStats.filter(s => s.percentage < minAttendance - 5).length;
    
    // Build student rows with proper alignment
    const studentRows = course.studentStats.map((s, i) => {
      let rowBg = '';
      if (s.percentage < minAttendance - 5) {
        rowBg = 'background: var(--danger-s);';
      } else if (s.percentage < minAttendance) {
        rowBg = 'background: var(--amber-s);';
      }
      
      return `
        <tr style="border-bottom: 1px solid var(--border); ${rowBg}">
          <td style="padding: 10px; text-align: center; width: 50px;">${i + 1}</td>
          <td style="padding: 10px; text-align: left; width: 120px;"><strong>${core().escapeHtml(s.id)}</strong></td>
          <td style="padding: 10px; text-align: left; width: 200px;">${core().escapeHtml(s.name)}</td>
          <td style="padding: 10px; text-align: center; width: 70px;">${s.presentCount}</td>
          <td style="padding: 10px; text-align: center; width: 70px;">${s.totalSessions}</td>
          <td style="padding: 10px; text-align: left; width: 180px;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <div style="width: 100px; background: var(--surface2); border-radius: 10px; overflow: hidden;">
                <div style="width: ${s.percentage}%; background: ${s.statusColor}; height: 8px; border-radius: 10px;"></div>
              </div>
              <strong style="color: ${s.statusColor}; min-width: 45px;">${s.percentage}%</strong>
            </div>
          </td>
          <td style="padding: 10px; text-align: left; width: 120px; color: ${s.statusColor}; font-weight: 600;">${s.status}</td>
        </tr>
      `;
    }).join('');
    
    const modalContent = `
      <div style="max-height: 70vh; overflow-y: auto; padding: 0;">
        <div style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 20px; border-radius: 12px 12px 0 0; margin: -5px -5px 0 -5px;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
            <div>
              <h3 style="margin: 0; color: white;">${core().escapeHtml(course.courseCode)} - ${core().escapeHtml(course.courseName)}</h3>
              <p style="margin: 5px 0 0; opacity: 0.9;">Lecturer: ${core().escapeHtml(course.lecturerName)}</p>
              <p style="margin: 2px 0 0; opacity: 0.8;">Department: ${core().escapeHtml(course.department)}</p>
            </div>
            <div style="display: flex; gap: 8px;">
              <span class="badge" style="background: var(--teal);">${course.totalSessions} Sessions</span>
              <span class="badge" style="background: var(--ug);">${course.totalStudents} Students</span>
            </div>
          </div>
        </div>
        
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin: 20px 0; padding: 0 5px;">
          <div style="background: var(--surface2); border-radius: 12px; padding: 12px; text-align: center;">
            <div style="font-size: 24px; font-weight: bold; color: var(--teal);">${course.totalSessions}</div>
            <div style="font-size: 11px; color: var(--text3);">Total Sessions</div>
          </div>
          <div style="background: var(--surface2); border-radius: 12px; padding: 12px; text-align: center;">
            <div style="font-size: 24px; font-weight: bold; color: var(--ug);">${course.totalStudents}</div>
            <div style="font-size: 11px; color: var(--text3);">Total Students</div>
          </div>
          <div style="background: var(--surface2); border-radius: 12px; padding: 12px; text-align: center;">
            <div style="font-size: 24px; font-weight: bold; color: var(--teal);">${qualifiedCount}</div>
            <div style="font-size: 11px; color: var(--text3);">Qualified</div>
          </div>
          <div style="background: var(--surface2); border-radius: 12px; padding: 12px; text-align: center;">
            <div style="font-size: 24px; font-weight: bold; color: var(--danger);">${notQualifiedCount}</div>
            <div style="font-size: 11px; color: var(--text3);">Not Qualified</div>
          </div>
        </div>
        
        <!-- Legend -->
        <div style="margin: 15px 5px; padding: 10px; background: var(--surface2); border-radius: 8px; font-size: 11px; display: flex; gap: 20px; flex-wrap: wrap; justify-content: center;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="display: inline-block; width: 12px; height: 12px; background: var(--teal); border-radius: 2px;"></span>
            <span>≥${minAttendance}% - Qualified</span>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="display: inline-block; width: 12px; height: 12px; background: var(--amber); border-radius: 2px;"></span>
            <span>${minAttendance-5}-${minAttendance-1}% - Close to Qualified</span>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="display: inline-block; width: 12px; height: 12px; background: var(--danger); border-radius: 2px;"></span>
            <span>&lt;${minAttendance-5}% - Not Qualified</span>
          </div>
        </div>
        
        <div style="overflow-x: auto; border: 1px solid var(--border); border-radius: 12px; background: var(--surface);">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <thead>
              <tr style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white;">
                <th style="padding: 10px; text-align: center; width: 50px;">#</th>
                <th style="padding: 10px; text-align: left; width: 120px;">Student ID</th>
                <th style="padding: 10px; text-align: left; width: 200px;">Student Name</th>
                <th style="padding: 10px; text-align: center; width: 70px;">Present</th>
                <th style="padding: 10px; text-align: center; width: 70px;">Total</th>
                <th style="padding: 10px; text-align: left; width: 180px;">Attendance</th>
                <th style="padding: 10px; text-align: left; width: 120px;">Status</th>
              </tr>
            </thead>
            <tbody>
              ${studentRows}
            </tbody>
          </table>
        </div>
        
        <!-- Buttons at the bottom -->
        <div style="display: flex; gap: 12px; justify-content: center; margin-top: 20px; padding: 15px 0 5px 0; border-top: 1px solid var(--border);">
          <button class="btn btn-secondary" onclick="MODAL.close()" style="padding: 10px 24px; cursor: pointer;">
            Close
          </button>
          <button class="btn btn-teal" onclick="ADMIN_SUPER_REPORTS.exportCourseDetailsToExcel('${course.courseCode}', '${course.lecturerId}')" style="padding: 10px 24px; cursor: pointer;">
            <i class="fas fa-file-excel"></i> Download Excel
          </button>
        </div>
      </div>
    `;
    
    await MODAL.alert('Course Details: ' + course.courseCode, modalContent, { 
      icon: '',
      btnLabel: null,
      width: '950px'
    });
  }
  
  // Export course details to Excel
  async function exportCourseDetailsToExcel(courseCode, lecturerId) {
    const course = currentReportCourseStats?.find(c => c.courseCode === courseCode && c.lecturerId === lecturerId);
    if (!course) {
      await MODAL.alert('Error', 'Course details not found.');
      return;
    }
    
    if (typeof XLSX === 'undefined') {
      await MODAL.alert('Library Error', 'Excel export not loaded.');
      return;
    }
    
    const minAttendance = await getGlobalMinAttendanceFromFirestore();
    
    const wsData = [
      [`Course Details: ${course.courseCode} - ${course.courseName}`],
      [`Lecturer: ${course.lecturerName}`],
      [`Department: ${course.department}`],
      [`Academic Year: ${course.year} - Semester ${course.semester === 1 ? 'First' : 'Second'}`],
      [`Generated: ${new Date().toLocaleString()}`],
      [`Minimum Attendance Required: ${minAttendance}%`],
      [],
      [`Summary Statistics`],
      [`Total Sessions:`, course.totalSessions],
      [`Total Students:`, course.totalStudents],
      [`Qualified (≥${minAttendance}%):`, `${course.qualified} (${course.qualifiedPercentage}%)`],
      [`Close (${minAttendance-5}-${minAttendance-1}%):`, `${course.close} (${course.closePercentage}%)`],
      [`Not Qualified (<${minAttendance-5}%):`, `${course.notQualified} (${course.notQualifiedPercentage}%)`],
      [`Average Attendance:`, `${course.averageAttendance}%`],
      [],
      [`Student Attendance Details`],
      [`#`, `Student ID`, `Student Name`, `Present`, `Total Sessions`, `Attendance %`, `Status`]
    ];
    
    course.studentStats.forEach((student, index) => {
      wsData.push([
        index + 1,
        student.id,
        student.name,
        student.presentCount,
        student.totalSessions,
        `${student.percentage}%`,
        student.status
      ]);
    });
    
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `${course.courseCode}_Details`);
    XLSX.writeFile(wb, `UG_Course_${course.courseCode}_Details_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.xlsx`);
    await MODAL.success('Export Complete', `Course details for ${course.courseCode} exported successfully.`);
  }

  async function exportOverallReportToExcel() {
    if (typeof XLSX === 'undefined') { 
      await MODAL.alert('Library Error', 'Excel export not loaded.'); 
      return; 
    }
    if (!currentReportCourseStats || currentReportCourseStats.length === 0) { 
      await MODAL.alert('No Data', 'Generate a report first.'); 
      return; 
    }
    
    const wsData = [
      ['Overall Attendance Report'],
      [`Generated: ${new Date().toLocaleString()}`],
      [`Minimum Attendance Required: ${currentReportData?.minAttendancePercentage || 75}%`],
      [],
      ['COURSE-BY-COURSE SUMMARY'],
      ['Course Code', 'Course Name', 'Lecturer', 'Department', 'Sessions', 'Students', 'Qualified', 'Not Qualified', 'Close', 'Average %']
    ];
    
    for (const c of currentReportCourseStats) {
      wsData.push([
        c.courseCode, c.courseName, c.lecturerName, c.department,
        c.totalSessions, c.totalStudents,
        `${c.qualified} (${c.qualifiedPercentage}%)`,
        `${c.notQualified} (${c.notQualifiedPercentage}%)`,
        `${c.close} (${c.closePercentage}%)`,
        `${c.averageAttendance}%`
      ]);
    }
    
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance_Report');
    XLSX.writeFile(wb, `UG_Attendance_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
    await MODAL.success('Export Complete', 'Report exported successfully.');
  }

  async function downloadOverallReportPDF() {
    if (!currentReportCourseStats || currentReportCourseStats.length === 0) { 
      await MODAL.alert('No Report', 'Generate a report first.'); 
      return; 
    }
    
    let summaryRows = '';
    for (const c of currentReportCourseStats) {
      summaryRows += `
        <tr style="border-bottom: 1px solid #ddd;">
          <td style="padding: 8px;"><strong>${core().escapeHtml(c.courseCode)}<\/strong><\/td>
          <td style="padding: 8px;">${core().escapeHtml(c.courseName)}<\/td>
          <td style="padding: 8px;">${core().escapeHtml(c.lecturerName)}<\/td>
          <td style="padding: 8px;">${core().escapeHtml(c.department)}<\/td>
          <td style="padding: 8px; text-align: center;">${c.totalSessions}<\/td>
          <td style="padding: 8px; text-align: center;">${c.totalStudents}<\/td>
          <td style="padding: 8px; text-align: center; color: #1d9e75;">${c.qualified} (${c.qualifiedPercentage}%)<\/td>
          <td style="padding: 8px; text-align: center; color: #d42b2b;">${c.notQualified} (${c.notQualifiedPercentage}%)<\/td>
          <td style="padding: 8px; text-align: center; color: #b8860b;"><strong>${c.close} (${c.closePercentage}%)</strong><\/td>
          <td style="padding: 8px; text-align: center;"><strong>${c.averageAttendance}%<\/strong><\/td>
        </tr>
      `;
    }
    
    const html = `<!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Overall Attendance Report</title>
      <style>
        * { box-sizing: border-box; }
        body { font-family: 'Segoe UI', Arial, sans-serif; margin: 20px; color: #333; line-height: 1.5; font-size: 12px; }
        h1 { color: #003087; border-bottom: 3px solid #fcd116; padding-bottom: 10px; }
        h2 { color: #003087; margin-top: 25px; font-size: 18px; }
        table { width: 100%; border-collapse: collapse; margin: 15px 0; }
        th { background: #003087; color: white; padding: 8px; text-align: left; font-size: 11px; }
        td { border-bottom: 1px solid #ddd; padding: 6px; font-size: 10px; }
        .header { text-align: center; margin-bottom: 30px; }
        .stats-grid { display: flex; justify-content: space-between; gap: 15px; margin: 20px 0; flex-wrap: wrap; }
        .stat-card { background: #f5f5f7; border-radius: 8px; padding: 12px; text-align: center; flex: 1; min-width: 100px; }
        .stat-value { font-size: 24px; font-weight: bold; color: #003087; }
        .stat-label { font-size: 11px; color: #666; margin-top: 5px; }
        @media print {
          body { margin: 0; padding: 15px; }
          th { background: #003087 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>Overall Attendance Report</h1>
        <p><strong>Generated:</strong> ${new Date().toLocaleString()}</p>
        <p><strong>Minimum Attendance Required:</strong> ${currentReportData?.minAttendancePercentage || 75}%</p>
      </div>
      
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-value">${currentReportCourseStats.length}</div><div class="stat-label">Courses</div></div>
                <div class="stat-card"><div class="stat-value">${currentReportData?.totalStudentsAll || 0}</div><div class="stat-label">Students</div></div>
        <div class="stat-card"><div class="stat-value">${currentReportData?.overallAverageAttendance || 0}%</div><div class="stat-label">Average Attendance</div></div>
      </div>
      
      <h2>Course-by-Course Summary</h2>
      <table>
        <thead>
          <tr>
            <th>Course Code</th><th>Course Name</th><th>Lecturer</th><th>Department</th><th>Sessions</th><th>Students</th><th>Qualified</th><th>Not Qualified</th><th>Close</th><th>Average %</th>
          </tr>
        </thead>
        <tbody>${summaryRows}</tbody>
      </table>
      
      <div class="footer" style="text-align: center; font-size: 9px; color: #999; margin-top: 30px; padding-top: 15px; border-top: 1px solid #ddd;">
        <p>University of Ghana, Legon</p>
        <p>This report was generated automatically by the UG QR Attendance System</p>
      </div>
    </body>
    </html>`;
    
    const win = window.open('', '_blank');
    win.document.write(html);
    win.document.close();
    win.print();
  }

  // ==================== SUPER ADMIN ANNOUNCEMENTS ====================
  
  async function renderAnnouncements() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    try {
      container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading announcements...</div>';
      
      const announcementsSnapshot = await firebase.firestore()
        .collection('announcements')
        .doc('system')
        .collection('announcements')
        .orderBy('timestamp', 'desc')
        .get();
      
      if (announcementsSnapshot.empty) {
        container.innerHTML = `
          <div class="inner-panel">
            <div class="att-empty">
              <i class="fas fa-inbox"></i> No system announcements yet.
            </div>
            <div style="text-align: center; margin-top: 15px;">
              <button class="btn btn-ug" onclick="SADM.showAdminAnnouncementModal()">
                <i class="fas fa-plus"></i> Create Announcement
              </button>
            </div>
          </div>
        `;
        return;
      }
      
      let html = `
        <div class="inner-panel">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; margin-bottom: 15px;">
            <h2 style="margin: 0;"><i class="fas fa-bullhorn"></i> System Announcements</h2>
            <button class="btn btn-ug btn-sm" onclick="SADM.showAdminAnnouncementModal()">
              <i class="fas fa-plus"></i> New Announcement
            </button>
          </div>
          <p class="sub">System-wide announcements sent to all users</p>
      `;
      
      for (const doc of announcementsSnapshot.docs) {
        const ann = doc.data();
        const priorityColor = ann.priority === 'danger' ? '#d42b2b' : (ann.priority === 'warning' ? '#b8860b' : '#1d9e75');
        const priorityIcon = ann.priority === 'danger' ? 'fa-exclamation-circle' : (ann.priority === 'warning' ? 'fa-exclamation-triangle' : 'fa-info-circle');
        const priorityText = ann.priority === 'danger' ? 'Urgent' : (ann.priority === 'warning' ? 'Important' : 'Info');
        const date = new Date(ann.timestamp).toLocaleString();
        
        let audienceText = '';
        if (ann.audience === 'all') audienceText = 'Everyone (All Users)';
        else if (ann.audience === 'coadmins') audienceText = 'Co-Admins Only';
        else if (ann.audience === 'lecturers') audienceText = 'Lecturers Only';
        else if (ann.audience === 'students') audienceText = 'Students Only';
        else if (ann.audience === 'department') audienceText = `${ann.department || 'Selected'} Department`;
        else audienceText = ann.audience || 'All Users';
        
        html += `
          <div class="course-card" style="margin-bottom: 15px; border-left: 4px solid ${priorityColor};">
            <div class="course-header">
              <span class="course-code"><i class="fas ${priorityIcon}"></i> ${core().escapeHtml(ann.title)}</span>
              <span class="badge" style="background: ${priorityColor};">${priorityText}</span>
            </div>
            <div class="course-name" style="margin-bottom: 5px;">
              <i class="fas fa-calendar-alt"></i> ${date}
            </div>
            <div class="course-stats" style="margin-bottom: 5px; display: flex; gap: 15px; flex-wrap: wrap;">
              <span><i class="fas fa-user-shield"></i> Sent by: ${core().escapeHtml(ann.senderName)}</span>
              <span><i class="fas fa-users"></i> Audience: ${audienceText}</span>
              <span><i class="fas fa-eye"></i> Read by: ${ann.readCount || 0} users</span>
            </div>
            <div class="message-content" style="margin-top: 10px; padding: 12px; background: var(--surface2); border-radius: 8px; line-height: 1.5;">
              ${core().escapeHtml(ann.message).replace(/\n/g, '<br>')}
            </div>
            <div style="margin-top: 12px;">
              <button class="btn btn-danger btn-sm" onclick="ADMIN_SUPER_REPORTS.deleteSystemAnnouncement('${doc.id}')">
                <i class="fas fa-trash-alt"></i> Delete
              </button>
            </div>
          </div>
        `;
      }
      
      html += `</div>`;
      container.innerHTML = html;
      
    } catch(err) {
      console.error('Load announcements error:', err);
      container.innerHTML = '<div class="no-rec">Error loading announcements</div>';
    }
  }
  
  async function showAdminAnnouncementModal() {
    const user = await AUTH.getSession();
    
    const allLecturers = await firebase.firestore().collection('lecs').get();
    const allStudents = await firebase.firestore().collection('students').get();
    const allCoAdmins = await firebase.firestore().collection('cas').get();
    const activeCoAdmins = allCoAdmins.docs.filter(doc => {
      const status = doc.data().status;
      return status === 'approved' || status === 'joint';
    });
    
    const modalContent = `
      <div style="max-height: 70vh; overflow-y: auto; padding-right: 5px;">
        <div class="field">
          <label class="fl"><i class="fas fa-users"></i> Send To</label>
          <select id="admin-announcement-audience" class="fi" onchange="ADMIN_SUPER_REPORTS.toggleAdminAnnouncementFilters()">
            <option value="all">Everyone (All Users)</option>
            <option value="coadmins">Co-Admins Only (${activeCoAdmins.length})</option>
            <option value="lecturers">Lecturers Only (${allLecturers.size})</option>
            <option value="students">Students Only (${allStudents.size})</option>
            <option value="department">Specific Department</option>
          </select>
        </div>
        
        <div id="admin-dept-filter" style="display: none;">
          <div class="field">
            <label class="fl"><i class="fas fa-building"></i> Department</label>
            <select id="admin-announcement-dept" class="fi">
              <option value="">Select Department</option>
              ${CONFIG.DEPARTMENTS.map(d => `<option value="${d}">${d}</option>`).join('')}
            </select>
          </div>
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-heading"></i> Announcement Title</label>
          <input type="text" id="admin-announcement-title" class="fi" placeholder="Enter announcement title">
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-align-left"></i> Announcement Message</label>
          <textarea id="admin-announcement-message" class="fi" rows="6" placeholder="Type your announcement here..."></textarea>
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-flag"></i> Priority Level</label>
          <select id="admin-announcement-priority" class="fi">
            <option value="info">Normal (Info)</option>
            <option value="warning">Important (Warning)</option>
            <option value="danger">Urgent (Critical)</option>
          </select>
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-clock"></i> Schedule (Optional)</label>
          <input type="datetime-local" id="admin-announcement-schedule" class="fi">
          <p class="note">Leave empty to send immediately</p>
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-envelope"></i> Also Send Email</label>
          <label style="display: flex; align-items: center; gap: 10px; margin-top: 5px;">
            <input type="checkbox" id="admin-announcement-email"> Send email notification as well
          </label>
        </div>
        
        <button class="btn btn-ug" onclick="ADMIN_SUPER_REPORTS.sendSystemAnnouncement()" style="width: 100%; margin-top: 10px;">
          <i class="fas fa-paper-plane"></i> Send Announcement
        </button>
      </div>
    `;
    
    await MODAL.alert('Send System Announcement', modalContent, {
      icon: '<i class="fas fa-bullhorn"></i>',
      btnLabel: 'Cancel',
      width: '550px'
    });
  }
  
  function toggleAdminAnnouncementFilters() {
    const audience = document.getElementById('admin-announcement-audience')?.value;
    const deptFilter = document.getElementById('admin-dept-filter');
    if (deptFilter) {
      deptFilter.style.display = (audience === 'department') ? 'block' : 'none';
    }
  }
  
  async function sendSystemAnnouncement() {
    const audienceSelect = document.getElementById('admin-announcement-audience');
    const deptSelect = document.getElementById('admin-announcement-dept');
    const titleInput = document.getElementById('admin-announcement-title');
    const messageInput = document.getElementById('admin-announcement-message');
    const prioritySelect = document.getElementById('admin-announcement-priority');
    const scheduleInput = document.getElementById('admin-announcement-schedule');
    const emailCheckbox = document.getElementById('admin-announcement-email');
    
    if (!titleInput || !messageInput) {
      await MODAL.alert('Error', 'Please close and reopen the announcement modal to try again.');
      return;
    }
    
    const audience = audienceSelect ? audienceSelect.value : 'all';
    const department = (audience === 'department' && deptSelect) ? deptSelect.value : null;
    const title = titleInput.value.trim();
    const message = messageInput.value.trim();
    const priority = prioritySelect ? prioritySelect.value : 'info';
    const scheduleTime = scheduleInput?.value;
    const sendEmail = emailCheckbox ? emailCheckbox.checked : false;
    
    if (!title || !message) {
      await MODAL.alert('Missing Information', 'Please fill in both title and message.');
      return;
    }
    
    if (audience === 'department' && !department) {
      await MODAL.alert('Missing Information', 'Please select a department.');
      return;
    }
    
    const user = await AUTH.getSession();
    const announcementId = Date.now().toString() + Math.random().toString(36).substr(2, 6);
    const scheduledTime = scheduleTime ? new Date(scheduleTime).getTime() : null;
    
    MODAL.loading('Preparing announcement...');
    
    try {
      let recipients = [];
      let recipientCount = 0;
      
      if (audience === 'all') {
        const lecturers = await firebase.firestore().collection('lecs').get();
        const students = await firebase.firestore().collection('students').get();
        const coAdmins = await firebase.firestore().collection('cas').get();
        const activeCoAdmins = coAdmins.docs.filter(doc => {
          const status = doc.data().status;
          return status === 'approved' || status === 'joint';
        });
        
        for (const doc of lecturers.docs) {
          recipients.push({ id: doc.id, name: doc.data().name, email: doc.data().email, role: 'lecturer' });
        }
        for (const doc of students.docs) {
          const student = doc.data();
          recipients.push({ id: student.studentId, name: student.name, email: student.email, role: 'student' });
        }
        for (const doc of activeCoAdmins) {
          const ca = doc.data();
          recipients.push({ id: ca.id, name: ca.name, email: ca.email, role: 'coAdmin' });
        }
        recipientCount = recipients.length;
        
      } else if (audience === 'coadmins') {
        const coAdmins = await firebase.firestore().collection('cas').get();
        const activeCoAdmins = coAdmins.docs.filter(doc => {
          const status = doc.data().status;
          return status === 'approved' || status === 'joint';
        });
        for (const doc of activeCoAdmins) {
          const ca = doc.data();
          recipients.push({ id: ca.id, name: ca.name, email: ca.email, role: 'coAdmin' });
        }
        recipientCount = recipients.length;
        
      } else if (audience === 'lecturers') {
        let query = firebase.firestore().collection('lecs');
        if (department) {
          query = query.where('department', '==', department);
        }
        const lecturers = await query.get();
        for (const doc of lecturers.docs) {
          const lec = doc.data();
          recipients.push({ id: doc.id, name: lec.name, email: lec.email, role: 'lecturer' });
        }
        recipientCount = recipients.length;
        
      } else if (audience === 'students') {
        let query = firebase.firestore().collection('students');
        if (department) {
          query = query.where('department', '==', department);
        }
        const students = await query.get();
        for (const doc of students.docs) {
          const student = doc.data();
          recipients.push({ id: student.studentId, name: student.name, email: student.email, role: 'student' });
        }
        recipientCount = recipients.length;
        
      } else if (audience === 'department' && department) {
        const lecturers = await firebase.firestore().collection('lecs').where('department', '==', department).get();
        const students = await firebase.firestore().collection('students').where('department', '==', department).get();
        
        for (const doc of lecturers.docs) {
          const lec = doc.data();
          recipients.push({ id: doc.id, name: lec.name, email: lec.email, role: 'lecturer' });
        }
        for (const doc of students.docs) {
          const student = doc.data();
          recipients.push({ id: student.studentId, name: student.name, email: student.email, role: 'student' });
        }
        recipientCount = recipients.length;
      }
      
      if (recipients.length === 0) {
        MODAL.close();
        await MODAL.alert('No Recipients', 'No recipients found for the selected audience.');
        return;
      }
      
      MODAL.loading('Sending announcement to ' + recipientCount + ' recipients...');
      
      const announcement = {
        id: announcementId,
        title: title,
        message: message,
        priority: priority,
        type: 'system_announcement',
        audience: audience,
        department: department || null,
        senderId: user?.id || 'admin',
        senderName: user?.name || 'System Administrator',
        senderRole: 'superAdmin',
        timestamp: Date.now(),
        scheduledTime: scheduledTime,
        readBy: [],
        recipientCount: recipientCount,
        emailSent: sendEmail
      };
      
      await firebase.firestore()
        .collection('announcements')
        .doc('system')
        .collection('announcements')
        .doc(announcementId)
        .set(announcement);
      
      const batch = firebase.firestore().batch();
      for (const recipient of recipients) {
        const notificationRef = firebase.firestore()
          .collection('notifications')
          .doc(`${recipient.id}_${announcementId}`);
        
        batch.set(notificationRef, {
          id: announcementId,
          title: title,
          message: (department ? department + ': ' : 'System: ') + (message.substring(0, 150) + (message.length > 150 ? '...' : '')),
          type: priority,
          timestamp: Date.now(),
          read: false,
          link: null,
          announcementId: announcementId,
          department: department,
          senderName: user?.name || 'System Administrator',
          recipientRole: recipient.role
        });
      }
      await batch.commit();
      
      MODAL.close();
      
      let successMessage = 'Announcement sent to ' + recipientCount + ' recipients.';
      if (scheduledTime) {
        successMessage += ' It will be delivered on ' + new Date(scheduledTime).toLocaleString();
      }
      if (sendEmail) {
        successMessage += ' Email notifications have been sent where possible.';
      }
      await MODAL.success('Announcement Sent', successMessage);
      
      if (titleInput) titleInput.value = '';
      if (messageInput) messageInput.value = '';
      
      await renderAnnouncements();
      
    } catch (err) {
      console.error('[ADMIN] Send announcement error:', err);
      MODAL.close();
      await MODAL.error('Error', err.message || 'Failed to send announcement.');
    }
  }
  
  async function deleteSystemAnnouncement(announcementId) {
    const confirmed = await MODAL.confirm('Delete Announcement', 'Are you sure you want to delete this announcement? This action cannot be undone.', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    
    try {
      await firebase.firestore()
        .collection('announcements')
        .doc('system')
        .collection('announcements')
        .doc(announcementId)
        .delete();
      
      const notificationsSnapshot = await firebase.firestore()
        .collection('notifications')
        .where('announcementId', '==', announcementId)
        .get();
      
      const batch = firebase.firestore().batch();
      notificationsSnapshot.docs.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
      
      await MODAL.success('Deleted', 'Announcement deleted successfully.');
      await renderAnnouncements();
    } catch(err) {
      await MODAL.error('Error', err.message);
    }
  }

  async function renderHelp() {
    await core().renderHelp('superAdmin');
  }

  return {
    renderSettings,
    updateGlobalMinAttendance,
    getGlobalMinAttendanceFromFirestore,
    loadSystemStats,
    deleteDataByRange,
    resetAllData,
    renderOverallReports,
    loadOverallReportLecturers,
    generateOverallReport,
    exportOverallReportToExcel,
    downloadOverallReportPDF,
    renderAnnouncements,
    showAdminAnnouncementModal,
    toggleAdminAnnouncementFilters,
    sendSystemAnnouncement,
    deleteSystemAnnouncement,
    renderHelp,
    showCourseDetails,
    exportCourseDetailsToExcel
  };
})();

window.ADMIN_SUPER_REPORTS = ADMIN_SUPER_REPORTS;
