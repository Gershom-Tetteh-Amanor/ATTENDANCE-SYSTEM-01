/* admin-co-reports.js — Co-Admin: Department Reports, Sessions, Backups, and Announcements */
'use strict';

const ADMIN_CO_REPORTS = (() => {
  const core = () => window.ADMIN_CORE;
  let currentDeptReportData = null;
  let currentReportCourseStats = [];
  let chartInstances = {};
  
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

  // Helper function to format date safely
  function formatDate(dateValue) {
    if (!dateValue) return 'Never';
    try {
      if (typeof dateValue === 'object' && dateValue !== null && typeof dateValue.toDate === 'function') {
        return dateValue.toDate().toLocaleDateString();
      }
      if (dateValue instanceof Date) {
        return dateValue.toLocaleDateString();
      }
      if (typeof dateValue === 'number') {
        const d = new Date(dateValue);
        if (!isNaN(d.getTime())) {
          return d.toLocaleDateString();
        }
      }
      if (typeof dateValue === 'string') {
        const d = new Date(dateValue);
        if (!isNaN(d.getTime())) {
          return d.toLocaleDateString();
        }
      }
      return '—';
    } catch(e) {
      return '—';
    }
  }

  // Helper function to get actual student count for a session
  async function getSessionStudentCount(sessionId) {
    try {
      const recordsSnapshot = await firebase.firestore()
        .collection('sessions_all')
        .doc(sessionId)
        .collection('records')
        .get();
      return recordsSnapshot.size;
    } catch (err) {
      console.warn(`[CADM] Could not get records for session ${sessionId}:`, err.message);
      return 0;
    }
  }

  // ==================== SESSIONS ====================
  async function renderSessions() {
    const container = document.getElementById('cadm-content');
    if (!container) return;
    
    try {
      const deptName = await core().getCoAdminDepartment();
      console.log('[CADM] Department name for sessions:', deptName);
      
      const availableYears = core().getAvailableYears();
      const currentYear = new Date().getFullYear();
      
      const allLecturers = await DB.LEC.getAll();
      const deptLecturers = allLecturers.filter(l => l.department === deptName);
      console.log('[CADM] Department lecturers for sessions:', deptLecturers.length);
      
      const allSessions = await DB.SESSION.getAll();
      const deptSessions = allSessions.filter(s => deptLecturers.some(l => l.id === s.lecFbId));
      const courses = [...new Set(deptSessions.map(s => s.courseCode))].sort();
      
      container.innerHTML = `
        <div class="pg">
          <h2><i class="fas fa-clock"></i> Sessions - ${escapeHtml(deptName)}</h2>
          <div class="filter-bar" style="margin-bottom: 20px; flex-wrap: wrap; gap: 10px;">
            <div style="min-width: 120px;"><label class="fl"><i class="fas fa-calendar-alt"></i> Year</label><select id="co-session-year" class="fi"><option value="">All</option>${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
            <div style="min-width: 120px;"><label class="fl"><i class="fas fa-layer-group"></i> Semester</label><select id="co-session-semester" class="fi"><option value="">All</option><option value="1">First Semester</option><option value="2">Second Semester</option></select></div>
            <div style="min-width: 200px;"><label class="fl"><i class="fas fa-book"></i> Course</label><select id="co-session-course" class="fi"><option value="">All Courses</option>${courses.map(c => `<option value="${c}">${c}</option>`).join('')}</select></div>
            <div style="min-width: 200px;"><label class="fl"><i class="fas fa-chalkboard-user"></i> Lecturer</label><select id="co-session-lecturer" class="fi"><option value="">All Lecturers</option>${deptLecturers.map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('')}</select></div>
            <div><button class="btn btn-ug" onclick="ADMIN_CO_REPORTS.filterSessions()"><i class="fas fa-search"></i> Filter</button></div>
            <div><button class="btn btn-secondary" onclick="ADMIN_CO_REPORTS.exportSessionsToExcel()"><i class="fas fa-file-excel"></i> Export to Excel</button></div>
          </div>
          <div id="co-sessions-list"><div class="att-empty"><i class="fas fa-inbox"></i> Click Filter to view sessions</div></div>
        </div>
      `;
    } catch(err) {
      console.error('[CADM] Render sessions error:', err);
      container.innerHTML = `<div class="pg"><div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error loading sessions: ${escapeHtml(err.message)}</div></div>`;
    }
  }

  async function filterSessions() {
    const year = document.getElementById('co-session-year')?.value;
    const semester = document.getElementById('co-session-semester')?.value;
    const courseCode = document.getElementById('co-session-course')?.value;
    const lecturerId = document.getElementById('co-session-lecturer')?.value;
    const container = document.getElementById('co-sessions-list');
    
    try {
      const deptName = await core().getCoAdminDepartment();
      console.log('[CADM] Filter sessions for department:', deptName);
      
      if (!deptName) {
        container.innerHTML = '<div class="no-rec">Department not found. Please contact administrator.</div>';
        return;
      }
      
      container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading sessions...</div>';
      
      const allLecturers = await DB.LEC.getAll();
      const deptLecturers = allLecturers.filter(l => l.department === deptName);
      const deptLecturerIds = deptLecturers.map(l => l.id);
      
      let sessions = await DB.SESSION.getAll();
      sessions = sessions.filter(s => deptLecturerIds.includes(s.lecFbId));
      
      console.log('[CADM] Total department sessions before filter:', sessions.length);
      
      if (year) sessions = sessions.filter(s => s.year == parseInt(year));
      if (semester) sessions = sessions.filter(s => s.semester == parseInt(semester));
      if (courseCode) sessions = sessions.filter(s => s.courseCode === courseCode);
      if (lecturerId) sessions = sessions.filter(s => s.lecFbId === lecturerId);
      
      sessions.sort((a, b) => new Date(b.date) - new Date(a.date));
      
      if (!sessions.length) { 
        container.innerHTML = '<div class="no-rec">No sessions found for the selected filters.</div>'; 
        return; 
      }
      
      const lecturerNameMap = new Map();
      for (const lec of deptLecturers) {
        lecturerNameMap.set(lec.id, lec.name);
      }
      
      // Get actual student counts for each session
      const sessionsWithCounts = [];
      for (const session of sessions) {
        let studentCount = await getSessionStudentCount(session.id);
        sessionsWithCounts.push({
          ...session,
          actualStudentCount: studentCount
        });
      }
      
      const totalStudentsAll = sessionsWithCounts.reduce((sum, s) => sum + s.actualStudentCount, 0);
      
      // FIX: Removed all fixed column widths - table now fits naturally
      let html = `
        <div class="stats-grid" style="margin-bottom: 20px;">
          <div class="stat-card"><div class="stat-value">${sessionsWithCounts.length}</div><div class="stat-label">Total Sessions</div></div>
          <div class="stat-card"><div class="stat-value">${sessionsWithCounts.filter(s => s.active).length}</div><div class="stat-label">Active Sessions</div></div>
          <div class="stat-card"><div class="stat-value">${totalStudentsAll}</div><div class="stat-label">Total Check-ins</div></div>
        </div>
        <div style="overflow-x: auto; width: 100%;">
          <table style="width: 100%; border-collapse: collapse; background: var(--surface); border-radius: 8px;">
            <thead>
              <tr style="background: var(--ug); color: white;">
                <th style="padding: 12px; text-align: left;">Date</th>
                <th style="padding: 12px; text-align: left;">Course Code</th>
                <th style="padding: 12px; text-align: left;">Course Name</th>
                <th style="padding: 12px; text-align: left;">Lecturer</th>
                <th style="padding: 12px; text-align: left;">Department</th>
                <th style="padding: 12px; text-align: center;">Year</th>
                <th style="padding: 12px; text-align: center;">Semester</th>
                <th style="padding: 12px; text-align: center;">Students</th>
                <th style="padding: 12px; text-align: center;">Status</th>
                <th style="padding: 12px; text-align: center;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${sessionsWithCounts.map(s => {
                const studentCount = s.actualStudentCount;
                const statusBadge = s.active ? '<span style="background: #1d9e75; color: white; padding: 4px 10px; border-radius: 20px; font-size: 11px; display: inline-block;">Active</span>' : '<span style="background: #6c757d; color: white; padding: 4px 10px; border-radius: 20px; font-size: 11px; display: inline-block;">Ended</span>';
                let lecturerName = lecturerNameMap.get(s.lecFbId) || s.lecturer || 'Unknown';
                lecturerName = lecturerName.replace(/[{}]/g, '').trim();
                let department = s.department || (deptLecturers.find(l => l.id === s.lecFbId)?.department) || 'Unknown';
                department = department.replace(/[{}]/g, '').trim();
                const sessionIdSafe = s.id.replace(/'/g, "\\'");
                return `
                  <tr style="border-bottom: 1px solid var(--border);">
                    <td style="padding: 12px;">${escapeHtml(s.date) || '—'}<\/td>
                    <td style="padding: 12px;"><strong>${escapeHtml(s.courseCode)}<\/strong><\/td>
                    <td style="padding: 12px;">${escapeHtml(s.courseName || '—')}<\/td>
                    <td style="padding: 12px;">${escapeHtml(lecturerName)}<\/td>
                    <td style="padding: 12px;">${escapeHtml(department)}<\/td>
                    <td style="padding: 12px; text-align: center;">${s.year || '—'}<\/td>
                    <td style="padding: 12px; text-align: center;">${s.semester === 1 ? 'First' : (s.semester === 2 ? 'Second' : '—')}<\/td>
                    <td style="padding: 12px; text-align: center; font-weight: 600;">${studentCount}<\/td>
                    <td style="padding: 12px; text-align: center;">${statusBadge}<\/td>
                    <td style="padding: 12px; text-align: center;">
                      <button class="btn btn-outline btn-sm" onclick="ADMIN_CO_REPORTS.viewSessionDetails('${sessionIdSafe}')" style="margin-right: 5px; padding: 4px 8px; font-size: 11px;"><i class="fas fa-eye"></i> View</button>
                      <button class="btn btn-teal btn-sm" onclick="ADMIN_CO_REPORTS.exportSingleSession('${sessionIdSafe}')" style="padding: 4px 8px; font-size: 11px;"><i class="fas fa-download"></i> Export</button>
                    <\/td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${sessionsWithCounts.length > 100 ? '<p class="note" style="margin-top: 12px; text-align: center;">Showing first 100 of ' + sessionsWithCounts.length + ' sessions. Use filters to narrow down results.</p>' : ''}
      `;
      container.innerHTML = html;
      
    } catch(err) { 
      console.error('[CADM] Filter sessions error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${escapeHtml(err.message)}</div>`; 
    }
  }

  async function viewSessionDetails(sessionId) {
    const session = await DB.SESSION.get(sessionId);
    if (!session) {
      await MODAL.alert('Error', 'Session not found.');
      return;
    }
    
    const recordsSnapshot = await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .collection('records')
      .get();
    
    const records = recordsSnapshot.docs.map(doc => doc.data());
    records.sort((a, b) => (b.checkedAt || 0) - (a.checkedAt || 0));
    
    let lecturerName = session.lecturer || 'Unknown';
    lecturerName = lecturerName.replace(/[{}]/g, '').trim();
    let department = session.department || 'Unknown';
    department = department.replace(/[{}]/g, '').trim();
    
    const maxDisplayRecords = 500;
    const displayRecords = records.slice(0, maxDisplayRecords);
    const hasMore = records.length > maxDisplayRecords;
    
    let tableRows = '';
    for (let i = 0; i < displayRecords.length; i++) {
      const r = displayRecords[i];
      let checkinTime = '—';
      if (r.checkedAt) {
        if (r.checkedAt.toDate) {
          checkinTime = r.checkedAt.toDate().toLocaleTimeString();
        } else if (typeof r.checkedAt === 'number') {
          checkinTime = new Date(r.checkedAt).toLocaleTimeString();
        } else if (typeof r.checkedAt === 'string') {
          checkinTime = new Date(r.checkedAt).toLocaleTimeString();
        }
      } else if (r.time) {
        checkinTime = r.time;
      }
      
      let method = '—';
const verifyMethod = r.verificationMethod || r.authMethod || '';
const methodLower = String(verifyMethod).toLowerCase();

if (methodLower === 'manual') {
  method = 'Manual';
} else if (methodLower === 'biometric' || methodLower === 'webauthn') {
  method = 'Biometric';
}
      
      tableRows += `
        <tr style="border-bottom: 1px solid var(--border);">
          <td style="padding: 10px; text-align: center; width: 50px; vertical-align: middle;">${i + 1}<\/td>
          <td style="padding: 10px; text-align: left; vertical-align: middle;"><strong>${escapeHtml(r.studentId || '—')}<\/strong><\/td>
          <td style="padding: 10px; text-align: left; vertical-align: middle;">${escapeHtml(r.studentName || r.name || '—')}<\/td>
          <td style="padding: 10px; text-align: center; white-space: nowrap; vertical-align: middle;">${checkinTime}<\/td>
          <td style="padding: 10px; text-align: center; vertical-align: middle;">
            ${method === 'Biometric' ? '<span class="badge" style="background: var(--teal);">Biometric</span>' : 
              (method === 'Manual' ? '<span class="badge" style="background: var(--amber);">Manual</span>' : 
              '<span class="badge" style="background: var(--gray-b);">—</span>')}
          <\/td>
          <td style="padding: 10px; text-align: left; vertical-align: middle;">${escapeHtml(r.note || r.locNote || '—')}<\/td>
        </tr>
      `;
    }
    
    const modalOverlay = document.createElement('div');
    modalOverlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0, 0, 0, 0.6);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(3px);
    `;
    
    const modalContent = document.createElement('div');
    modalContent.style.cssText = `
      background: var(--surface, #ffffff);
      border-radius: 16px;
      width: 95%;
      max-width: 1100px;
      height: 85vh;
      max-height: 85vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
      animation: modalFadeIn 0.2s ease;
    `;
    
    modalContent.innerHTML = `
      <div style="background: linear-gradient(135deg, #003087, #001f5c); color: white; padding: 16px 20px; flex-shrink: 0;">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
          <div>
            <h3 style="margin: 0; color: white; font-size: 18px;">${escapeHtml(session.courseCode)} - ${escapeHtml(session.courseName || 'Course')}</h3>
            <p style="margin: 5px 0 0; opacity: 0.9; font-size: 13px;">${escapeHtml(session.date)} | ${session.durationMins || 60} minutes</p>
            <p style="margin: 2px 0 0; opacity: 0.8; font-size: 13px;">Lecturer: ${escapeHtml(lecturerName)} | Department: ${escapeHtml(department)}</p>
          </div>
          <div style="background: ${session.active ? '#1d9e75' : '#6c757d'}; padding: 5px 12px; border-radius: 20px; font-size: 12px; font-weight: 600;">
            ${session.active ? 'ACTIVE' : 'ENDED'}
          </div>
        </div>
      </div>
      
      <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; padding: 16px 20px; background: var(--surface2, #f0f2f5); border-bottom: 1px solid var(--border, #e5e7eb); flex-shrink: 0;">
        <div style="background: var(--surface, #ffffff); border-radius: 8px; padding: 10px; text-align: center;">
          <div style="font-size: 24px; font-weight: bold; color: #003087;">${records.length}</div>
          <div style="font-size: 11px; color: #6b7280;">Total Check-ins</div>
        </div>
        <div style="background: var(--surface, #ffffff); border-radius: 8px; padding: 10px; text-align: center;">
          <div style="font-size: 24px; font-weight: bold; color: #003087;">${session.year || '—'}</div>
          <div style="font-size: 11px; color: #6b7280;">Academic Year</div>
        </div>
        <div style="background: var(--surface, #ffffff); border-radius: 8px; padding: 10px; text-align: center;">
          <div style="font-size: 24px; font-weight: bold; color: #003087;">${session.semester === 1 ? 'First' : (session.semester === 2 ? 'Second' : '—')}</div>
          <div style="font-size: 11px; color: #6b7280;">Semester</div>
        </div>
      </div>
      
      <div style="flex: 1; overflow-y: auto; padding: 20px;">
        ${records.length === 0 ? 
          '<div style="text-align: center; padding: 40px; color: #6b7280;">No check-ins for this session.</div>' : 
          `<div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse; font-size: 13px; min-width: 700px;">
              <thead>
                <tr style="background: #003087; color: white; position: sticky; top: 0;">
                  <th style="padding: 10px; text-align: center; width: 50px;">#</th>
                  <th style="padding: 10px; text-align: left; min-width: 120px;">Student ID</th>
                  <th style="padding: 10px; text-align: left; min-width: 150px;">Student Name</th>
                  <th style="padding: 10px; text-align: center; width: 100px;">Time</th>
                  <th style="padding: 10px; text-align: center; width: 80px;">Method</th>
                  <th style="padding: 10px; text-align: left; min-width: 150px;">Note</th>
                </tr>
              </thead>
              <tbody>
                ${tableRows}
              </tbody>
            </table>
            ${hasMore ? '<p class="note" style="margin-top: 10px; text-align: center;">Showing first ' + maxDisplayRecords + ' of ' + records.length + ' check-ins. Export to Excel for complete list.</p>' : ''}
          </div>`
        }
      </div>
      
      <div style="display: flex; gap: 12px; justify-content: center; padding: 16px 20px; border-top: 1px solid var(--border, #e5e7eb); flex-shrink: 0;">
        <button id="modal-close-btn" class="btn btn-secondary" style="padding: 10px 28px; cursor: pointer;">Close</button>
        <button id="modal-export-btn" class="btn btn-teal" style="padding: 10px 28px; cursor: pointer;">Export to Excel</button>
      </div>
    `;
    
    modalOverlay.appendChild(modalContent);
    document.body.appendChild(modalOverlay);
    
    document.getElementById('modal-close-btn').onclick = () => modalOverlay.remove();
    document.getElementById('modal-export-btn').onclick = () => exportSingleSession(sessionId);
    modalOverlay.onclick = (e) => { if (e.target === modalOverlay) modalOverlay.remove(); };
  }

  async function exportSingleSession(sessionId) {
    await core().exportSingleSessionHelper(sessionId);
  }

  async function exportSessionsToExcel() {
    if (typeof XLSX === 'undefined') { await MODAL.alert('Error', 'Excel not loaded.'); return; }
    
    try {
      const year = document.getElementById('co-session-year')?.value;
      const semester = document.getElementById('co-session-semester')?.value;
      const courseCode = document.getElementById('co-session-course')?.value;
      const lecturerId = document.getElementById('co-session-lecturer')?.value;
      const deptName = await core().getCoAdminDepartment();
      
      const allLecturers = await DB.LEC.getAll();
      const deptLecturerIds = allLecturers.filter(l => l.department === deptName).map(l => l.id);
      
      let sessions = await DB.SESSION.getAll();
      sessions = sessions.filter(s => deptLecturerIds.includes(s.lecFbId));
      if (year) sessions = sessions.filter(s => s.year == parseInt(year));
      if (semester) sessions = sessions.filter(s => s.semester == parseInt(semester));
      if (courseCode) sessions = sessions.filter(s => s.courseCode === courseCode);
      if (lecturerId) sessions = sessions.filter(s => s.lecFbId === lecturerId);
      sessions.sort((a, b) => new Date(b.date) - new Date(a.date));
      
      const wsData = [['Date', 'Course Code', 'Course Name', 'Lecturer', 'Department', 'Year', 'Semester', 'Students Count', 'Status']];
      for (const s of sessions) {
        let lecturerName = s.lecturer || 'Unknown';
        lecturerName = lecturerName.replace(/[{}]/g, '').trim();
        let department = s.department || (allLecturers.find(l => l.id === s.lecFbId)?.department) || 'Unknown';
        department = department.replace(/[{}]/g, '').trim();
        
        let studentCount = await getSessionStudentCount(s.id);
        
        wsData.push([s.date, s.courseCode, s.courseName || '', lecturerName, department, s.year, s.semester, studentCount, s.active ? 'Active' : 'Ended']);
      }
      
      const ws = XLSX.utils.aoa_to_sheet(wsData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sessions');
      XLSX.writeFile(wb, `UG_Dept_Sessions_${new Date().toISOString().split('T')[0]}.xlsx`);
      await MODAL.success('Exported', 'Sessions exported.');
    } catch(err) {
      console.error('Export error:', err);
      await MODAL.error('Export Failed', err.message);
    }
  }

  // ==================== DEPARTMENT REPORT ====================
  async function renderDatabase() {
    const container = document.getElementById('cadm-content');
    if (!container) return;
    
    try {
      const deptName = await core().getCoAdminDepartment();
      console.log('[CADM] Department name for reports:', deptName);
      
      const availableYears = core().getAvailableYears();
      const currentYear = new Date().getFullYear();
      
      const allLecturers = await DB.LEC.getAll();
      const deptLecturers = allLecturers.filter(l => l.department === deptName);
      
      container.innerHTML = `
        <div class="pg">
          <h2><i class="fas fa-chart-bar"></i> Department Attendance Report</h2>
          <p class="sub">Cumulative attendance from all sessions in ${escapeHtml(deptName)} department</p>
          <div class="filter-bar" style="margin-bottom: 20px; flex-wrap: wrap;">
            <div style="min-width: 120px;"><label class="fl"><i class="fas fa-calendar-alt"></i> Academic Year</label><select id="dept-report-year" class="fi"><option value="">Select Year</option>${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
            <div style="min-width: 120px;"><label class="fl"><i class="fas fa-layer-group"></i> Semester</label><select id="dept-report-semester" class="fi"><option value="">Select Semester</option><option value="1">First Semester</option><option value="2">Second Semester</option></select></div>
            <div style="min-width: 200px;"><label class="fl"><i class="fas fa-chalkboard-user"></i> Lecturer</label><select id="dept-report-lecturer" class="fi"><option value="">All Lecturers</option>${deptLecturers.map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('')}</select></div>
            <div><button class="btn btn-ug" onclick="ADMIN_CO_REPORTS.generateDepartmentReport()"><i class="fas fa-chart-line"></i> Generate Report</button></div>
            <div><button class="btn btn-secondary" onclick="ADMIN_CO_REPORTS.exportDepartmentReportToExcel()"><i class="fas fa-file-excel"></i> Export Excel</button></div>
            <div><button class="btn btn-teal" onclick="ADMIN_CO_REPORTS.exportDepartmentReportToPDF()"><i class="fas fa-file-pdf"></i> Export PDF</button></div>
          </div>
          <div id="dept-report-results"><div class="att-empty"><i class="fas fa-inbox"></i> Select Year, Semester, and Lecturer to generate report</div></div>
        </div>
      `;
    } catch(err) {
      console.error('[CADM] Render database error:', err);
      container.innerHTML = `<div class="pg"><div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error loading: ${escapeHtml(err.message)}</div></div>`;
    }
  }

  async function generateDepartmentReport() {
    const year = document.getElementById('dept-report-year')?.value;
    const semester = document.getElementById('dept-report-semester')?.value;
    const lecturerId = document.getElementById('dept-report-lecturer')?.value;
    const container = document.getElementById('dept-report-results');
    
    try {
      const deptName = await core().getCoAdminDepartment();
      console.log('[CADM] Generate department report - Dept:', deptName, 'Year:', year, 'Semester:', semester);
      
      if (!deptName) {
        container.innerHTML = '<div class="no-rec">Department not found. Please contact administrator.</div>';
        return;
      }
      
      if (!year || !semester) { 
        await MODAL.alert('Missing Information', 'Please select both Year and Semester.'); 
        return; 
      }
      
      container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Generating cumulative attendance report from sessions...</div>';
      
      const yearInt = parseInt(year);
      const semInt = parseInt(semester);
      const minAttendancePercentage = getGlobalMinAttendance();
      const closeThreshold = minAttendancePercentage - 5;
      
      console.log('[CADM] Report params - Year:', yearInt, 'Semester:', semInt, 'Min Attendance:', minAttendancePercentage);
      
      const allLecturers = await DB.LEC.getAll();
      const deptLecturers = allLecturers.filter(l => l.department === deptName);
      
      let targetLecturerIds = deptLecturers.map(l => l.id);
      if (lecturerId && lecturerId !== '') {
        targetLecturerIds = [lecturerId];
      }
      
      console.log('[CADM] Target lecturer IDs count:', targetLecturerIds.length);
      
      const allSessions = await DB.SESSION.getAll();
      const periodSessions = allSessions.filter(s => 
        targetLecturerIds.includes(s.lecFbId) &&
        s.year == yearInt &&
        s.semester == semInt
      );
      
      console.log('[CADM] Sessions after filtering:', periodSessions.length);
      
      if (periodSessions.length === 0) {
        container.innerHTML = `
          <div class="no-rec" style="text-align: center; padding: 40px;">
            No sessions found for ${yearInt} - ${semInt === 1 ? 'First Semester' : 'Second Semester'}.<br><br>
            <button class="btn btn-outline btn-sm" onclick="location.reload()">Refresh</button>
          </div>
        `;
        return;
      }
      
      const courseMap = new Map();
      for (const session of periodSessions) {
        const courseKey = `${session.courseCode}_${session.lecFbId}`;
        if (!courseMap.has(courseKey)) {
          courseMap.set(courseKey, {
            courseCode: session.courseCode,
            courseName: session.courseName,
            lecturerId: session.lecFbId,
            lecturerName: deptLecturers.find(l => l.id === session.lecFbId)?.name || session.lecturer || 'Unknown',
            sessions: []
          });
        }
        courseMap.get(courseKey).sessions.push(session);
      }
      
      const courseStats = [];
      
      for (const [key, course] of courseMap) {
        const sessions = course.sessions;
        const totalSessions = sessions.length;
        const studentAttendance = new Map();
        
        for (const session of sessions) {
          const recordsSnapshot = await firebase.firestore()
            .collection('sessions_all')
            .doc(session.id)
            .collection('records')
            .get();
          
          const records = recordsSnapshot.docs.map(doc => doc.data());
          
          for (const record of records) {
            const studentId = record.studentId;
            if (!studentAttendance.has(studentId)) {
              studentAttendance.set(studentId, {
                id: studentId,
                name: record.studentName || record.name || 'Unknown',
                presentCount: 0,
                firstCheckIn: null,
                lastCheckIn: null
              });
            }
            const student = studentAttendance.get(studentId);
            student.presentCount++;
            const checkInTime = record.checkedAt || Date.now();
            if (typeof checkInTime === 'object' && checkInTime.toDate) {
              const date = checkInTime.toDate();
              if (!student.firstCheckIn || date < student.firstCheckIn) student.firstCheckIn = date;
              if (!student.lastCheckIn || date > student.lastCheckIn) student.lastCheckIn = date;
            } else {
              const date = new Date(checkInTime);
              if (!isNaN(date.getTime())) {
                if (!student.firstCheckIn || date < student.firstCheckIn) student.firstCheckIn = date;
                if (!student.lastCheckIn || date > student.lastCheckIn) student.lastCheckIn = date;
              }
            }
          }
        }
        
        const studentDetails = [];
        for (const student of studentAttendance.values()) {
          const percentage = totalSessions > 0 ? Math.round((student.presentCount / totalSessions) * 100) : 0;
          let status = percentage >= minAttendancePercentage ? 'Qualified' : (percentage >= closeThreshold ? 'Close' : 'Not Qualified');
          let statusColor = percentage >= minAttendancePercentage ? 'var(--teal)' : (percentage >= closeThreshold ? 'var(--amber)' : 'var(--danger)');
          let statusIcon = percentage >= minAttendancePercentage ? '✓' : (percentage >= closeThreshold ? '⚠' : '✗');
          
          studentDetails.push({
            id: student.id,
            name: student.name,
            presentCount: student.presentCount,
            totalSessions: totalSessions,
            percentage: percentage,
            status: status,
            statusColor: statusColor,
            statusIcon: statusIcon,
            firstCheckIn: student.firstCheckIn,
            lastCheckIn: student.lastCheckIn
          });
        }
        
        studentDetails.sort((a, b) => b.percentage - a.percentage);
        
        const totalStudents = studentDetails.length;
        const qualified = studentDetails.filter(s => s.percentage >= minAttendancePercentage).length;
        const close = studentDetails.filter(s => s.percentage >= closeThreshold && s.percentage < minAttendancePercentage).length;
        const notQualified = studentDetails.filter(s => s.percentage < closeThreshold).length;
        const averageAttendance = totalStudents > 0 ? Math.round(studentDetails.reduce((sum, s) => sum + s.percentage, 0) / totalStudents) : 0;
        
        if (totalStudents > 0) {
          courseStats.push({
            courseCode: course.courseCode,
            courseName: course.courseName,
            lecturerName: course.lecturerName.replace(/[{}]/g, '').trim(),
            lecturerId: course.lecturerId,
            totalSessions: totalSessions,
            totalStudents: totalStudents,
            qualified: qualified,
            close: close,
            notQualified: notQualified,
            averageAttendance: averageAttendance,
            qualifiedPercentage: Math.round((qualified / totalStudents) * 100),
            closePercentage: Math.round((close / totalStudents) * 100),
            notQualifiedPercentage: Math.round((notQualified / totalStudents) * 100),
            studentDetails: studentDetails
          });
        }
      }
      
      if (courseStats.length === 0) {
        container.innerHTML = `<div class="no-rec">Found ${periodSessions.length} sessions but no student check-in records.</div>`;
        return;
      }
      
      currentReportCourseStats = courseStats;
      
      const totalStudents = courseStats.reduce((sum, c) => sum + c.totalStudents, 0);
      const totalQualified = courseStats.reduce((sum, c) => sum + c.qualified, 0);
      const totalNotQualified = courseStats.reduce((sum, c) => sum + c.notQualified, 0);
      const totalClose = courseStats.reduce((sum, c) => sum + c.close, 0);
      const overallAverageAttendance = courseStats.length > 0 ? Math.round(courseStats.reduce((sum, c) => sum + c.averageAttendance, 0) / courseStats.length) : 0;
      
      let html = `
        <div style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 20px; border-radius: 12px; margin-bottom: 20px; text-align: center;">
          <h2 style="margin: 0; color: white;">Cumulative Attendance Report</h2>
          <p style="margin: 10px 0 0; opacity: 0.9;">${escapeHtml(deptName)} Department</p>
          <p style="margin: 5px 0 0; opacity: 0.8;">${yearInt} - ${semInt === 1 ? 'First Semester' : 'Second Semester'}</p>
          <p style="margin: 5px 0 0; opacity: 0.7;">Generated: ${new Date().toLocaleString()}</p>
          <p style="margin: 5px 0 0; opacity: 0.7;">Minimum Required: ${minAttendancePercentage}%</p>
          <p style="margin: 5px 0 0; opacity: 0.7;">Total Sessions: ${periodSessions.length}</p>
        </div>
        
        <div class="stats-grid" style="margin-bottom: 25px;">
          <div class="stat-card"><div class="stat-value">${courseStats.length}</div><div class="stat-label">Courses</div></div>
          <div class="stat-card"><div class="stat-value">${periodSessions.length}</div><div class="stat-label">Sessions</div></div>
          <div class="stat-card"><div class="stat-value">${totalStudents}</div><div class="stat-label">Students</div></div>
          <div class="stat-card"><div class="stat-value">${overallAverageAttendance}%</div><div class="stat-label">Average Attendance</div></div>
        </div>
        
        <div class="report-chart" style="margin-bottom: 30px;">
          <h4>Overall Attendance Distribution</h4>
          <div class="chart-bar"><span class="chart-label">Qualified (≥${minAttendancePercentage}%)</span><div class="chart-bar-fill" style="width: ${(totalQualified / Math.max(totalStudents, 1)) * 100}%; background: var(--teal);"></div><span class="chart-value">${totalQualified} students</span></div>
          <div class="chart-bar"><span class="chart-label">Close (${closeThreshold}-${minAttendancePercentage-1}%)</span><div class="chart-bar-fill" style="width: ${(totalClose / Math.max(totalStudents, 1)) * 100}%; background: var(--amber);"></div><span class="chart-value">${totalClose} students</span></div>
          <div class="chart-bar"><span class="chart-label">Not Qualified (<${closeThreshold}%)</span><div class="chart-bar-fill" style="width: ${(totalNotQualified / Math.max(totalStudents, 1)) * 100}%; background: var(--danger);"></div><span class="chart-value">${totalNotQualified} students</span></div>
        </div>
        
        <div style="overflow-x: auto; margin-bottom: 30px;">
          <h4>Course-by-Course Summary</h4>
          <table style="width: 100%; border-collapse: collapse; background: var(--surface); border-radius: 8px;">
            <thead>
              <tr style="background: var(--ug); color: white;">
                <th style="padding: 12px;">Course</th>
                <th style="padding: 12px;">Course Name</th>
                <th style="padding: 12px;">Lecturer</th>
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
                  <td style="padding: 10px;"><strong>${escapeHtml(c.courseCode)}<\/strong><\/td>
                  <td style="padding: 10px;">${escapeHtml(c.courseName)}<\/td>
                  <td style="padding: 10px;">${escapeHtml(c.lecturerName)}<\/td>
                  <td style="padding: 10px; text-align: center;">${c.totalSessions}<\/td>
                  <td style="padding: 10px; text-align: center;">${c.totalStudents}<\/td>
                  <td style="padding: 10px; text-align: center; color: var(--teal);">${c.qualified} (${c.qualifiedPercentage}%)<\/td>
                  <td style="padding: 10px; text-align: center; color: var(--danger);">${c.notQualified} (${c.notQualifiedPercentage}%)<\/td>
                  <td style="padding: 10px; text-align: center; color: var(--amber);"><strong>${c.close} (${c.closePercentage}%)</strong><\/td>
                  <td style="padding: 10px; text-align: center;"><strong>${c.averageAttendance}%<\/strong><\/td>
                  <td style="padding: 10px; text-align: center;">
                    <button class="btn btn-outline btn-sm" onclick="ADMIN_CO_REPORTS.showCourseDetails('${c.courseCode}', '${c.lecturerId}', ${yearInt}, ${semInt})">View Details</button>
                  <\/td>
                </tr>
              `).join('')}
            </tbody>
          <\/table>
        </div>
      `;
      
      container.innerHTML = html;
      currentDeptReportData = { courseStats, year: yearInt, semester: semInt, totalStudents, totalQualified, totalNotQualified, totalClose, overallAverageAttendance, minAttendancePercentage, closeThreshold, totalSessions: periodSessions.length };
      
    } catch(err) { 
      console.error('[CADM] Generate report error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${escapeHtml(err.message)}</div>`; 
    }
  }

  async function showCourseDetails(courseCode, lecturerId, year, semester) {
    const course = currentReportCourseStats?.find(c => c.courseCode === courseCode && c.lecturerId === lecturerId);
    if (!course) { 
      await MODAL.alert('Error', 'Course details not found.'); 
      return; 
    }
    
    const minAttendance = getGlobalMinAttendance();
    const qualifiedCount = course.studentDetails.filter(s => s.percentage >= minAttendance).length;
    const closeCount = course.studentDetails.filter(s => s.percentage >= minAttendance - 5 && s.percentage < minAttendance).length;
    const notQualifiedCount = course.studentDetails.filter(s => s.percentage < minAttendance - 5).length;
    
    const studentRows = course.studentDetails.map((s, i) => {
      let rowBg = '';
      if (s.percentage < minAttendance - 5) {
        rowBg = 'background: var(--danger-s);';
      } else if (s.percentage < minAttendance) {
        rowBg = 'background: var(--amber-s);';
      }
      
      const firstCheckIn = formatDate(s.firstCheckIn);
      const lastCheckIn = formatDate(s.lastCheckIn);
      
      return `
        <tr style="border-bottom: 1px solid var(--border); ${rowBg}">
          <td style="padding: 12px; text-align: center; width: 50px; vertical-align: middle;">${i + 1}<\/td>
          <td style="padding: 12px; text-align: left; width: 120px; vertical-align: middle;"><strong>${escapeHtml(s.id)}<\/strong><\/td>
          <td style="padding: 12px; text-align: left; vertical-align: middle;">${escapeHtml(s.name)}<\/td>
          <td style="padding: 12px; text-align: center; width: 70px; vertical-align: middle;">${s.presentCount}<\/td>
          <td style="padding: 12px; text-align: center; width: 70px; vertical-align: middle;">${s.totalSessions}<\/td>
          <td style="padding: 12px; text-align: left; width: 180px; vertical-align: middle;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <div style="width: 100px; background: var(--surface2); border-radius: 10px; overflow: hidden;">
                <div style="width: ${s.percentage}%; background: ${s.statusColor}; height: 8px; border-radius: 10px;"></div>
              </div>
              <strong style="color: ${s.statusColor}; min-width: 45px;">${s.percentage}%</strong>
            </div>
          <\/td>
          <td style="padding: 12px; text-align: left; width: 140px; vertical-align: middle; color: ${s.statusColor}; font-weight: 600;">${s.statusIcon} ${s.status}<\/td>
          <td style="padding: 12px; text-align: center; width: 110px; vertical-align: middle;">${firstCheckIn}<\/td>
          <td style="padding: 12px; text-align: center; width: 110px; vertical-align: middle;">${lastCheckIn}<\/td>
        </tr>
      `;
    }).join('');
    
    const modalOverlay = document.createElement('div');
    modalOverlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0, 0, 0, 0.6);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(3px);
    `;
    
    const modalContent = document.createElement('div');
    modalContent.style.cssText = `
      background: var(--surface, #ffffff);
      border-radius: 16px;
      width: 95%;
      max-width: 1200px;
      height: 85vh;
      max-height: 85vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
      animation: modalFadeIn 0.2s ease;
    `;
    
    modalContent.innerHTML = `
      <div style="background: linear-gradient(135deg, #003087, #001f5c); color: white; padding: 16px 20px; flex-shrink: 0;">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
          <div>
            <h3 style="margin: 0; color: white; font-size: 18px;">${escapeHtml(courseCode)} - ${escapeHtml(course.courseName)}</h3>
            <p style="margin: 5px 0 0; opacity: 0.9;">${escapeHtml(course.lecturerName)}</p>
            <p style="margin: 5px 0 0; opacity: 0.8;">${year} - ${semester === 1 ? 'First Semester' : 'Second Semester'}</p>
          </div>
          <div style="display: flex; gap: 8px;">
            <span class="badge" style="background: var(--teal);">${course.totalSessions} Sessions</span>
            <span class="badge" style="background: var(--ug);">${course.totalStudents} Students</span>
          </div>
        </div>
      </div>
      
      <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; padding: 16px 20px; background: var(--surface2); border-bottom: 1px solid var(--border); flex-shrink: 0;">
        <div style="background: var(--surface); border-radius: 8px; padding: 10px; text-align: center;">
          <div style="font-size: 24px; font-weight: bold; color: var(--teal);">${course.totalSessions}</div>
          <div style="font-size: 11px; color: var(--text3);">Total Sessions</div>
        </div>
        <div style="background: var(--surface); border-radius: 8px; padding: 10px; text-align: center;">
          <div style="font-size: 24px; font-weight: bold; color: var(--ug);">${course.totalStudents}</div>
          <div style="font-size: 11px; color: var(--text3);">Total Students</div>
        </div>
        <div style="background: var(--surface); border-radius: 8px; padding: 10px; text-align: center;">
          <div style="font-size: 24px; font-weight: bold; color: var(--teal);">${qualifiedCount}</div>
          <div style="font-size: 11px; color: var(--text3);">Qualified</div>
        </div>
        <div style="background: var(--surface); border-radius: 8px; padding: 10px; text-align: center;">
          <div style="font-size: 24px; font-weight: bold; color: var(--danger);">${notQualifiedCount}</div>
          <div style="font-size: 11px; color: var(--text3);">Not Qualified</div>
        </div>
      </div>
      
      <div style="flex: 1; overflow-y: auto; padding: 20px;">
        <div style="overflow-x: auto;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px; min-width: 900px;">
            <thead>
              <tr style="background: var(--ug); color: white; position: sticky; top: 0;">
                <th style="padding: 12px; text-align: center; width: 50px;">#</th>
                <th style="padding: 12px; text-align: left; width: 120px;">Student ID</th>
                <th style="padding: 12px; text-align: left;">Student Name</th>
                <th style="padding: 12px; text-align: center; width: 70px;">Present</th>
                <th style="padding: 12px; text-align: center; width: 70px;">Total</th>
                <th style="padding: 12px; text-align: left; width: 180px;">Attendance</th>
                <th style="padding: 12px; text-align: left; width: 140px;">Status</th>
                <th style="padding: 12px; text-align: center; width: 110px;">First Check-in</th>
                <th style="padding: 12px; text-align: center; width: 110px;">Last Check-in</th>
              </tr>
            </thead>
            <tbody>
              ${studentRows}
            </tbody>
          </table>
        </div>
        
        <div style="margin-top: 15px; padding: 12px; background: var(--surface2); border-radius: 8px; font-size: 11px; display: flex; gap: 20px; flex-wrap: wrap; justify-content: center;">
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
            <span><${minAttendance-5}% - Not Qualified</span>
          </div>
        </div>
      </div>
      
      <div style="display: flex; gap: 12px; justify-content: center; padding: 16px 20px; border-top: 1px solid var(--border); flex-shrink: 0;">
        <button id="course-modal-close" class="btn btn-secondary" style="padding: 10px 28px; cursor: pointer;">Close</button>
      </div>
    `;
    
    modalOverlay.appendChild(modalContent);
    document.body.appendChild(modalOverlay);
    
    document.getElementById('course-modal-close').onclick = () => modalOverlay.remove();
    modalOverlay.onclick = (e) => { if (e.target === modalOverlay) modalOverlay.remove(); };
  }

  async function filterStudentList(courseCode, lecturerId) {
    const filter = document.getElementById(`student-filter-${courseCode}`)?.value;
    const course = currentReportCourseStats?.find(c => c.courseCode === courseCode && c.lecturerId === lecturerId);
    const minAttendance = getGlobalMinAttendance();
    if (!course) return;
    
    let filteredStudents = [];
    switch(filter) {
      case 'qualified': 
        filteredStudents = course.studentDetails.filter(s => s.percentage >= minAttendance); 
        break;
      case 'close': 
        filteredStudents = course.studentDetails.filter(s => s.percentage >= (minAttendance - 5) && s.percentage < minAttendance); 
        break;
      case 'notqualified': 
        filteredStudents = course.studentDetails.filter(s => s.percentage < (minAttendance - 5)); 
        break;
      default: 
        filteredStudents = course.studentDetails;
    }
    
    filteredStudents.sort((a, b) => b.percentage - a.percentage);
    
    const studentRows = filteredStudents.map((s, i) => {
      let rowBg = '';
      if (s.percentage < minAttendance - 5) {
        rowBg = 'background: var(--danger-s);';
      } else if (s.percentage < minAttendance) {
        rowBg = 'background: var(--amber-s);';
      }
      
      const firstCheckIn = formatDate(s.firstCheckIn);
      const lastCheckIn = formatDate(s.lastCheckIn);
      
      return `
        <tr style="border-bottom: 1px solid var(--border); ${rowBg}">
          <td style="padding: 12px; text-align: center; width: 50px; vertical-align: middle;">${i + 1}<\/td>
          <td style="padding: 12px; text-align: left; width: 120px; vertical-align: middle;"><strong>${escapeHtml(s.id)}<\/strong><\/td>
          <td style="padding: 12px; text-align: left; vertical-align: middle;">${escapeHtml(s.name)}<\/td>
          <td style="padding: 12px; text-align: center; width: 70px; vertical-align: middle;">${s.presentCount}<\/td>
          <td style="padding: 12px; text-align: center; width: 70px; vertical-align: middle;">${s.totalSessions}<\/td>
          <td style="padding: 12px; text-align: left; width: 180px; vertical-align: middle;">
            <div style="display: flex; align-items: center; gap: 10px;">
              <div style="width: 100px; background: var(--surface2); border-radius: 10px; overflow: hidden;">
                <div style="width: ${s.percentage}%; background: ${s.statusColor}; height: 8px; border-radius: 10px;"></div>
              </div>
              <strong style="color: ${s.statusColor}; min-width: 45px;">${s.percentage}%</strong>
            </div>
          <\/td>
          <td style="padding: 12px; text-align: left; width: 140px; vertical-align: middle; color: ${s.statusColor}; font-weight: 600;">${s.statusIcon} ${s.status}<\/td>
          <td style="padding: 12px; text-align: center; width: 110px; vertical-align: middle;">${firstCheckIn}<\/td>
          <td style="padding: 12px; text-align: center; width: 110px; vertical-align: middle;">${lastCheckIn}<\/td>
        </tr>
      `;
    }).join('');
    
    const tableBody = document.getElementById(`student-table-body-${courseCode}`);
    if (tableBody) {
      tableBody.innerHTML = studentRows;
    }
  }

  async function exportDepartmentReportToExcel() {
    if (typeof XLSX === 'undefined') { await MODAL.alert('Library Error', 'Excel export not loaded.'); return; }
    if (!currentDeptReportData || !currentReportCourseStats.length) { await MODAL.alert('No Data', 'Generate a report first.'); return; }
    
    const { year, semester, totalStudents, totalQualified, totalNotQualified, totalClose, overallAverageAttendance, minAttendancePercentage, closeThreshold, totalSessions } = currentDeptReportData;
    const courseStats = currentReportCourseStats;
    const deptName = await core().getCoAdminDepartment();
    
    const wsData = [
      [`Cumulative Attendance Report - ${escapeHtml(deptName)} Department`], 
      [`Academic Year: ${year} - Semester ${semester === 1 ? 'First' : 'Second'}`],
      [`Generated: ${new Date().toLocaleString()}`], 
      [`Minimum Attendance Required: ${minAttendancePercentage}%`],
      [`Total Sessions Analyzed: ${totalSessions}`], 
      [], 
      ['SUMMARY STATISTICS'], 
      [`Total Courses:`, courseStats.length], 
      [`Total Students:`, totalStudents], 
      [`Qualified Students (≥${minAttendancePercentage}%):`, `${totalQualified} (${Math.round((totalQualified / Math.max(totalStudents, 1)) * 100)}%)`],
      [`Close to Threshold (${closeThreshold}-${minAttendancePercentage-1}%):`, `${totalClose} (${Math.round((totalClose / Math.max(totalStudents, 1)) * 100)}%)`],
      [`Not Qualified Students (<${closeThreshold}%):`, `${totalNotQualified} (${Math.round((totalNotQualified / Math.max(totalStudents, 1)) * 100)}%)`],
      [`Overall Average Attendance:`, `${overallAverageAttendance}%`], 
      [], 
      ['COURSE-BY-COURSE DETAILS'],
      ['Course Code', 'Course Name', 'Lecturer', 'Sessions', 'Students', 'Qualified', 'Not Qualified', 'Close', 'Average %']
    ];
    
    for (const c of courseStats) { 
      wsData.push([c.courseCode, c.courseName, c.lecturerName, c.totalSessions, c.totalStudents, `${c.qualified} (${c.qualifiedPercentage}%)`, `${c.notQualified} (${c.notQualifiedPercentage}%)`, `${c.close} (${c.closePercentage}%)`, `${c.averageAttendance}%`]); 
    }
    
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `${deptName}_Attendance_Report`);
    XLSX.writeFile(wb, `UG_${deptName}_Attendance_Report_${year}_Sem${semester}.xlsx`);
    await MODAL.success('Export Complete', 'Report exported to Excel.');
  }

  async function exportDepartmentReportToPDF() {
    if (!currentDeptReportData || !currentReportCourseStats.length) { 
      await MODAL.alert('No Report', 'Generate a report first.'); 
      return; 
    }
    
    const { year, semester, totalStudents, totalQualified, totalNotQualified, totalClose, overallAverageAttendance, minAttendancePercentage, closeThreshold, totalSessions } = currentDeptReportData;
    const courseStats = currentReportCourseStats;
    const deptName = await core().getCoAdminDepartment();
    
    let summaryRows = '';
    for (const c of courseStats) {
      summaryRows += `
        <tr>
          <td style="padding: 8px;"><strong>${escapeHtml(c.courseCode)}<\/strong><\/td>
          <td style="padding: 8px;">${escapeHtml(c.courseName)}<\/td>
          <td style="padding: 8px;">${escapeHtml(c.lecturerName)}<\/td>
          <td style="padding: 8px; text-align: center;">${c.totalSessions}<\/td>
          <td style="padding: 8px; text-align: center;">${c.totalStudents}<\/td>
          <td style="padding: 8px; text-align: center; color: #1d9e75;">${c.qualified} (${c.qualifiedPercentage}%)<\/td>
          <td style="padding: 8px; text-align: center; color: #d42b2b;">${c.notQualified} (${c.notQualifiedPercentage}%)<\/td>
          <td style="padding: 8px; text-align: center; color: #b8860b;"><strong>${c.close} (${c.closePercentage}%)</strong><\/td>
          <td style="padding: 8px; text-align: center;"><strong>${c.averageAttendance}%<\/strong><\/td>
         <\/td>
      `;
    }
    
    const html = `<!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>${deptName} Department Cumulative Attendance Report</title>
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
        <h1>Cumulative Attendance Report</h1>
        <h2>${escapeHtml(deptName)} Department</h2>
        <p><strong>Academic Year:</strong> ${year} - ${semester === 1 ? 'First Semester' : 'Second Semester'}</p>
        <p><strong>Generated:</strong> ${new Date().toLocaleString()}</p>
        <p><strong>Minimum Attendance Required:</strong> ${minAttendancePercentage}%</p>
        <p><strong>Total Sessions Analyzed:</strong> ${totalSessions}</p>
      </div>
      
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-value">${courseStats.length}</div><div class="stat-label">Courses</div></div>
        <div class="stat-card"><div class="stat-value">${courseStats.reduce((sum, c) => sum + c.totalSessions, 0)}</div><div class="stat-label">Sessions</div></div>
        <div class="stat-card"><div class="stat-value">${totalStudents}</div><div class="stat-label">Students</div></div>
        <div class="stat-card"><div class="stat-value">${overallAverageAttendance}%</div><div class="stat-label">Average Attendance</div></div>
      </div>
      
      <h2>Course-by-Course Summary</h2>
      <table>
        <thead>
          <tr>
            <th>Course Code</th><th>Course Name</th><th>Lecturer</th><th>Sessions</th><th>Students</th><th>Qualified</th><th>Not Qualified</th><th>Close</th><th>Average %</th>
          </tr>
        </thead>
        <tbody>${summaryRows}</tbody>
      </table>
      
      <div class="footer" style="text-align: center; font-size: 9px; color: #999; margin-top: 30px; padding-top: 15px; border-top: 1px solid #ddd;">
        <p>University of Ghana, Legon - ${escapeHtml(deptName)} Department</p>
        <p>This report was generated automatically by the UG QR Attendance System</p>
      </div>
    </body>
    </html>`;
    
    const win = window.open('', '_blank');
    win.document.write(html);
    win.document.close();
    win.print();
  }

  // ==================== COURSES ====================
  async function renderCourses() {
    const container = document.getElementById('cadm-content');
    if (!container) return;
    
    try {
      const deptName = await core().getCoAdminDepartment();
      const availableYears = core().getAvailableYears();
      const currentYear = new Date().getFullYear();
      
      const allLecturers = await DB.LEC.getAll();
      const deptLecturers = allLecturers.filter(l => l.department === deptName);
      
      container.innerHTML = `
        <div class="pg">
          <h2><i class="fas fa-book"></i> Courses - ${escapeHtml(deptName)}</h2>
          <div class="filter-bar">
            <div><label class="fl"><i class="fas fa-calendar-alt"></i> Year</label><select id="co-course-year" class="fi" onchange="ADMIN_CO_REPORTS.loadDepartmentCourses()"><option value="">All</option>${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
            <div><label class="fl"><i class="fas fa-layer-group"></i> Semester</label><select id="co-course-semester" class="fi" onchange="ADMIN_CO_REPORTS.loadDepartmentCourses()"><option value="">All</option><option value="1">First Semester</option><option value="2">Second Semester</option></select></div>
            <div><label class="fl"><i class="fas fa-chalkboard-user"></i> Lecturer</label><select id="co-course-lecturer" class="fi" onchange="ADMIN_CO_REPORTS.loadDepartmentCourses()"><option value="">All</option>${deptLecturers.map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('')}</select></div>
            <div><button class="btn btn-ug" onclick="ADMIN_CO_REPORTS.loadDepartmentCourses()"><i class="fas fa-search"></i> Filter</button></div>
          </div>
          <div id="co-courses-list"><div class="att-empty"><i class="fas fa-inbox"></i> Select filters and click Filter</div></div>
        </div>
      `;
    } catch(err) {
      console.error('[CADM] Render courses error:', err);
      container.innerHTML = `<div class="pg"><div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${escapeHtml(err.message)}</div></div>`;
    }
  }

  async function loadDepartmentCourses() {
    const container = document.getElementById('co-courses-list');
    const year = document.getElementById('co-course-year')?.value;
    const semester = document.getElementById('co-course-semester')?.value;
    const lecturerId = document.getElementById('co-course-lecturer')?.value;
    
    try {
      const deptName = await core().getCoAdminDepartment();
      
      if (!deptName) {
        container.innerHTML = '<div class="no-rec">Department not found.</div>';
        return;
      }
      
      container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading courses...</div>';
      
      const allSessions = await DB.SESSION.getAll();
      const allLecturers = await DB.LEC.getAll();
      const deptLecturerIds = allLecturers.filter(l => l.department === deptName).map(l => l.id);
      
      let filteredSessions = allSessions.filter(s => deptLecturerIds.includes(s.lecFbId));
      if (year) filteredSessions = filteredSessions.filter(s => s.year == parseInt(year));
      if (semester) filteredSessions = filteredSessions.filter(s => s.semester == parseInt(semester));
      if (lecturerId) filteredSessions = filteredSessions.filter(s => s.lecFbId === lecturerId);
      
      const courseMap = new Map();
      for (const session of filteredSessions) {
        const key = `${session.courseCode}_${session.year}_${session.semester}`;
        if (!courseMap.has(key)) {
          let lecturerName = allLecturers.find(l => l.id === session.lecFbId)?.name || session.lecturer || 'Unknown';
          lecturerName = lecturerName.replace(/[{}]/g, '').trim();
          courseMap.set(key, {
            courseCode: session.courseCode,
            courseName: session.courseName,
            year: session.year,
            semester: session.semester,
            lecturerId: session.lecFbId,
            lecturerName: lecturerName,
            sessionCount: 1
          });
        } else {
          courseMap.get(key).sessionCount++;
        }
      }
      
      const courses = Array.from(courseMap.values()).sort((a, b) => a.courseCode.localeCompare(b.courseCode));
      
      if (courses.length === 0) {
        container.innerHTML = '<div class="no-rec">No courses found.</div>';
        return;
      }
      
      let html = `<div class="courses-grid">`;
      for (const course of courses) {
        html += `
          <div class="course-card">
            <div class="course-header">
              <span class="course-code"><i class="fas fa-book"></i> ${escapeHtml(course.courseCode)}</span>
              <span class="badge">${course.sessionCount} sessions</span>
            </div>
            <div class="course-name">${escapeHtml(course.courseName)}</div>
            <div class="course-stats">
              <span><i class="fas fa-chalkboard-user"></i> ${escapeHtml(course.lecturerName)}</span>
              <span><i class="fas fa-calendar-alt"></i> ${course.year} - ${course.semester === 1 ? 'First Semester' : 'Second Semester'}</span>
            </div>
          </div>
        `;
      }
      html += `</div>`;
      container.innerHTML = html;
      
    } catch(err) { 
      console.error('[CADM] Load courses error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${escapeHtml(err.message)}</div>`; 
    }
  }

  // ==================== BACKUP ====================
  async function renderBackup() {
    const container = document.getElementById('cadm-content');
    if (!container) return;
    
    if (typeof ADMIN_BACKUP !== 'undefined') {
      await ADMIN_BACKUP.init();
      await ADMIN_BACKUP.renderBackupPage();
    } else {
      const deptName = await core().getCoAdminDepartment();
      container.innerHTML = `
        <div class="pg">
          <h2><i class="fas fa-database"></i> Department Backups - ${escapeHtml(deptName)}</h2>
          <button class="btn btn-ug" onclick="ADMIN_CO_REPORTS.createDeptBackup()"><i class="fas fa-save"></i> Create Backup</button>
          <div id="dept-backups-list" style="margin-top:20px"></div>
        </div>
      `;
      await loadDeptBackups();
    }
  }

  async function loadDeptBackups() {
    const container = document.getElementById('dept-backups-list');
    if (!container) return;
    
    try {
      const deptName = await core().getCoAdminDepartment();
      const backups = await DB.BACKUP.getAll();
      const deptBackups = backups.filter(b => b.department === deptName);
      if (!deptBackups.length) { container.innerHTML = '<div class="no-rec">No backups</div>'; return; }
      container.innerHTML = deptBackups.sort((a,b) => b.createdAt - a.createdAt).map(b => `
        <div style="display:flex; justify-content:space-between; padding:10px; border-bottom:1px solid var(--border); flex-wrap:wrap; gap:10px;">
          <div><strong>${new Date(b.createdAt).toLocaleString()}</strong><div>${b.sessionCount || 0} sessions</div></div>
          <div><button class="btn btn-secondary btn-sm" onclick="ADMIN_CO_REPORTS.downloadDeptBackup('${b.id}')"><i class="fas fa-download"></i> Download</button> <button class="btn btn-danger btn-sm" onclick="ADMIN_CO_REPORTS.deleteDeptBackup('${b.id}')"><i class="fas fa-trash-alt"></i> Delete</button></div>
        </div>
      `).join('');
    } catch(err) { 
      console.error('[CADM] Load backups error:', err);
      container.innerHTML = '<div class="no-rec">Error loading backups</div>'; 
    }
  }

  async function createDeptBackup() {
    try {
      const myDept = await core().getCoAdminDepartment();
      const allLecturers = await DB.LEC.getAll();
      const deptLecturerIds = allLecturers.filter(l => l.department === myDept).map(l => l.id);
      
      const allSessions = await DB.SESSION.getAll();
      const deptSessions = allSessions.filter(s => deptLecturerIds.includes(s.lecFbId));
      
      const backup = { 
        id: `dept_backup_${myDept.replace(/\s/g, '_')}_${Date.now()}`, 
        createdAt: Date.now(), 
        department: myDept, 
        sessions: deptSessions, 
        sessionCount: deptSessions.length 
      };
      await DB.BACKUP.save(backup.id, backup);
      await MODAL.success('Backup Created', `${deptSessions.length} sessions backed up.`);
      await loadDeptBackups();
    } catch(err) { 
      console.error('[CADM] Create backup error:', err);
      await MODAL.error('Failed', err.message); 
    }
  }

  async function downloadDeptBackup(backupId) {
    const backup = await DB.BACKUP.get(backupId);
    if (!backup) { await MODAL.error('Error', 'Backup not found.'); return; }
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `UG_Dept_Backup_${backup.department}_${new Date(backup.createdAt).toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    await MODAL.success('Downloaded', 'Backup downloaded.');
  }

  async function deleteDeptBackup(backupId) {
    const confirmed = await MODAL.confirm('Delete', 'Delete this backup?', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    await DB.BACKUP.delete(backupId);
    await MODAL.success('Deleted', 'Backup deleted.');
    await loadDeptBackups();
  }

  // ==================== CO-ADMIN ANNOUNCEMENTS (FIXED) ====================
  
  async function showCoAdminAnnouncementModal() {
    const myDept = await core().getCoAdminDepartment();
    const user = await AUTH.getSession();
    
    console.log('[CADM] Opening announcement modal for department:', myDept);
    
    const allLecturers = await DB.LEC.getAll();
    const deptLecturers = allLecturers.filter(l => l.department === myDept);
    const deptLecturerIds = deptLecturers.map(l => l.id);
    
    const allSessions = await DB.SESSION.getAll();
    const deptSessions = allSessions.filter(s => deptLecturerIds.includes(s.lecFbId));
    
    const studentIds = new Set();
    for (const session of deptSessions) {
      try {
        const recordsSnapshot = await firebase.firestore()
          .collection('sessions_all')
          .doc(session.id)
          .collection('records')
          .get();
        for (const doc of recordsSnapshot.docs) {
          const record = doc.data();
          if (record.studentId) studentIds.add(record.studentId);
        }
      } catch(err) {}
    }
    
    const allTAs = await DB.TA.getAll();
    const deptTAs = allTAs.filter(ta => {
      if (!ta.lecturers) return false;
      return ta.lecturers.some(lecId => deptLecturerIds.includes(lecId));
    });
    
    const studentCount = studentIds.size;
    const lecturerCount = deptLecturers.length;
    const taCount = deptTAs.length;
    
    const modalContent = `
      <div style="max-height: 70vh; overflow-y: auto; padding-right: 5px;">
        <div style="background: var(--surface2); padding: 12px; border-radius: 8px; margin-bottom: 15px;">
          <p><i class="fas fa-building"></i> <strong>Department:</strong> ${escapeHtml(myDept)}</p>
          <p><i class="fas fa-chalkboard-user"></i> <strong>Lecturers:</strong> ${lecturerCount}</p>
          <p><i class="fas fa-user-graduate"></i> <strong>Students:</strong> ${studentCount}</p>
          <p><i class="fas fa-users"></i> <strong>Teaching Assistants:</strong> ${taCount}</p>
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-users"></i> Send To</label>
          <select id="coadmin-announcement-audience" class="fi">
            <option value="all">All Department Members</option>
            <option value="lecturers">Lecturers Only</option>
            <option value="students">Students Only</option>
            <option value="tas">Teaching Assistants Only</option>
          </select>
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-heading"></i> Announcement Title</label>
          <input type="text" id="coadmin-announcement-title" class="fi" placeholder="Enter announcement title">
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-align-left"></i> Announcement Message</label>
          <textarea id="coadmin-announcement-message" class="fi" rows="6" placeholder="Type your announcement here..."></textarea>
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-flag"></i> Priority Level</label>
          <select id="coadmin-announcement-priority" class="fi">
            <option value="info">Normal (Info)</option>
            <option value="warning">Important (Warning)</option>
            <option value="danger">Urgent (Critical)</option>
          </select>
        </div>
        
        <div class="field">
          <label class="fl"><i class="fas fa-clock"></i> Schedule (Optional)</label>
          <input type="datetime-local" id="coadmin-announcement-schedule" class="fi">
          <p class="note">Leave empty to send immediately</p>
        </div>
      </div>
    `;
    
    await MODAL.alert('Send Department Announcement', modalContent, {
      icon: '<i class="fas fa-bullhorn"></i>',
      btnLabel: 'Cancel',
      width: '550px'
    });
  }

  async function sendDepartmentAnnouncement() {
    const audienceSelect = document.getElementById('coadmin-announcement-audience');
    const titleInput = document.getElementById('coadmin-announcement-title');
    const messageInput = document.getElementById('coadmin-announcement-message');
    const prioritySelect = document.getElementById('coadmin-announcement-priority');
    const scheduleInput = document.getElementById('coadmin-announcement-schedule');
    
    const audience = audienceSelect ? audienceSelect.value : 'all';
    const title = titleInput ? titleInput.value.trim() : '';
    const message = messageInput ? messageInput.value.trim() : '';
    const priority = prioritySelect ? prioritySelect.value : 'info';
    const scheduleTime = scheduleInput?.value;
    
    if (!title || !message) {
      await MODAL.alert('Missing Information', 'Please fill in both title and message.');
      return;
    }
    
    const myDept = await core().getCoAdminDepartment();
    const user = await AUTH.getSession();
    const announcementId = Date.now().toString() + Math.random().toString(36).substr(2, 6);
    const scheduledTimeStamp = scheduleTime ? new Date(scheduleTime).getTime() : null;
    
    MODAL.loading('Preparing announcement...');
    
    try {
      const allLecturers = await DB.LEC.getAll();
      const deptLecturers = allLecturers.filter(l => l.department === myDept);
      const deptLecturerIds = deptLecturers.map(l => l.id);
      
      const allSessions = await DB.SESSION.getAll();
      const deptSessions = allSessions.filter(s => deptLecturerIds.includes(s.lecFbId));
      
      const studentMap = new Map();
      for (const session of deptSessions) {
        try {
          const recordsSnapshot = await firebase.firestore()
            .collection('sessions_all')
            .doc(session.id)
            .collection('records')
            .get();
          for (const doc of recordsSnapshot.docs) {
            const record = doc.data();
            if (record.studentId && !studentMap.has(record.studentId)) {
              studentMap.set(record.studentId, {
                id: record.studentId,
                name: record.studentName || record.name || record.studentId,
                department: myDept
              });
            }
          }
        } catch(err) {}
      }
      
      const allTAs = await DB.TA.getAll();
      const deptTAs = allTAs.filter(ta => {
        if (!ta.lecturers) return false;
        return ta.lecturers.some(lecId => deptLecturerIds.includes(lecId));
      });
      
      const recipients = [];
      
      if (audience === 'all' || audience === 'lecturers') {
        for (const lecturer of deptLecturers) {
          recipients.push({ id: lecturer.id, name: lecturer.name, role: 'lecturer' });
        }
      }
      
      if (audience === 'all' || audience === 'students') {
        for (const student of studentMap.values()) {
          recipients.push({ id: student.id, name: student.name, role: 'student' });
        }
      }
      
      if (audience === 'all' || audience === 'tas') {
        for (const ta of deptTAs) {
          recipients.push({ id: ta.id, name: ta.name, role: 'ta' });
        }
      }
      
      if (recipients.length === 0) {
        MODAL.close();
        await MODAL.alert('No Recipients', 'No recipients found for this department.');
        return;
      }
      
      MODAL.loading('Sending announcement to ' + recipients.length + ' recipients...');
      
      const announcement = {
        id: announcementId,
        title: title,
        message: message,
        priority: priority,
        audience: audience,
        department: myDept,
        senderId: user?.id,
        senderName: user?.name || 'Co-Administrator',
        senderRole: 'coAdmin',
        timestamp: Date.now(),
        scheduledTime: scheduledTimeStamp,
        readBy: {},
        recipientCount: recipients.length
      };
      
      await firebase.firestore()
        .collection('announcements')
        .doc('department')
        .collection(myDept)
        .doc(announcementId)
        .set(announcement);
      
      let notifiedCount = 0;
      let currentBatch = firebase.firestore().batch();
      let batchCount = 0;
      
      for (const recipient of recipients) {
        const notificationRef = firebase.firestore()
          .collection('notifications')
          .doc(recipient.role)
          .collection(recipient.id)
          .doc(announcementId);
        
        currentBatch.set(notificationRef, {
          id: announcementId,
          title: title,
          message: myDept + ': ' + (message.substring(0, 150) + (message.length > 150 ? '...' : '')),
          type: priority,
          timestamp: Date.now(),
          scheduledTime: scheduledTimeStamp,
          read: false,
          link: null,
          announcementId: announcementId,
          department: myDept,
          senderName: announcement.senderName,
          senderRole: 'coAdmin'
        });
        
        notifiedCount++;
        batchCount++;
        
        if (batchCount >= 500) {
          await currentBatch.commit();
          currentBatch = firebase.firestore().batch();
          batchCount = 0;
        }
      }
      
      if (batchCount > 0) {
        await currentBatch.commit();
      }
      
      MODAL.close();
      
      let successMessage = 'Announcement sent to ' + notifiedCount + ' recipients in ' + myDept + ' department.';
      if (scheduledTimeStamp) {
        successMessage += ' It will be delivered on ' + new Date(scheduledTimeStamp).toLocaleString();
      }
      await MODAL.success('Announcement Sent', successMessage);
      
      if (titleInput) titleInput.value = '';
      if (messageInput) messageInput.value = '';
      
      await renderAnnouncements();
      
    } catch (err) {
      console.error('[CADM] Send announcement error:', err);
      MODAL.close();
      await MODAL.error('Error', err.message || 'Failed to send announcement.');
    }
  }
  
  async function renderAnnouncements() {
    const container = document.getElementById('cadm-content');
    if (!container) return;
    
    try {
      const myDept = await core().getCoAdminDepartment();
      
      if (!myDept) {
        container.innerHTML = '<div class="att-empty">Department not found.</div>';
        return;
      }
      
      container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading announcements...</div>';
      
      // Get department announcements
      const deptAnnouncementsSnapshot = await firebase.firestore()
        .collection('announcements')
        .doc('department')
        .collection(myDept)
        .get();
      
      // Get system announcements
      const sysAnnouncementsSnapshot = await firebase.firestore()
        .collection('announcements')
        .doc('system')
        .collection('announcements')
        .get();
      
      const allAnnouncements = [];
      
      for (const doc of deptAnnouncementsSnapshot.docs) {
        const ann = doc.data();
        if (ann && typeof ann === 'object') {
          allAnnouncements.push({
            ...ann,
            sourceType: 'department',
            sourceName: myDept + ' Department',
            icon: 'fa-building',
            badgeColor: '#b8860b'
          });
        }
      }
      
      for (const doc of sysAnnouncementsSnapshot.docs) {
        const ann = doc.data();
        if (ann && typeof ann === 'object') {
          let isRelevant = false;
          if (ann.audience === 'all') isRelevant = true;
          else if (ann.audience === 'coadmins') isRelevant = true;
          else if (ann.audience === 'department' && ann.department === myDept) isRelevant = true;
          
          if (isRelevant) {
            allAnnouncements.push({
              ...ann,
              sourceType: 'system',
              sourceName: 'System Administrator',
              icon: 'fa-globe',
              badgeColor: '#003087'
            });
          }
        }
      }
      
      if (allAnnouncements.length === 0) {
        container.innerHTML = `
          <div class="inner-panel">
            <div class="att-empty">
              <i class="fas fa-inbox"></i> No announcements found for ${escapeHtml(myDept)} department.
            </div>
            <div style="text-align: center; margin-top: 15px;">
              <button class="btn btn-ug" onclick="CADM.showCoAdminAnnouncementModal()">
                <i class="fas fa-plus"></i> Create Announcement
              </button>
            </div>
          </div>
        `;
        return;
      }
      
      allAnnouncements.sort((a, b) => b.timestamp - a.timestamp);
      
      let html = `
        <div class="inner-panel">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; margin-bottom: 15px;">
            <h2 style="margin: 0;"><i class="fas fa-bullhorn"></i> Announcements</h2>
            <button class="btn btn-ug btn-sm" onclick="CADM.showCoAdminAnnouncementModal()">
              <i class="fas fa-plus"></i> New Announcement
            </button>
          </div>
          <p class="sub">Announcements from department co-administrators and system administrators</p>
      `;
      
      for (const ann of allAnnouncements) {
        const priorityColor = ann.priority === 'danger' ? '#d42b2b' : (ann.priority === 'warning' ? '#b8860b' : (ann.sourceType === 'system' ? '#003087' : '#1d9e75'));
        const priorityIcon = ann.priority === 'danger' ? 'fa-exclamation-circle' : (ann.priority === 'warning' ? 'fa-exclamation-triangle' : 'fa-info-circle');
        const priorityText = ann.priority === 'danger' ? 'Urgent' : (ann.priority === 'warning' ? 'Important' : 'Info');
        const date = new Date(ann.timestamp).toLocaleString();
        
        let audienceText = '';
        if (ann.audience === 'lecturers') audienceText = 'Lecturers Only';
        else if (ann.audience === 'students') audienceText = 'Students Only';
        else if (ann.audience === 'tas') audienceText = 'Teaching Assistants Only';
        else if (ann.audience === 'coadmins') audienceText = 'Co-Admins Only';
        else audienceText = 'All Department Members';
        
        let sourceBadge = '';
        if (ann.sourceType === 'department') {
          sourceBadge = '<span class="badge" style="background: #b8860b;"><i class="fas fa-building"></i> Department Announcement</span>';
        } else if (ann.sourceType === 'system') {
          sourceBadge = '<span class="badge" style="background: #003087;"><i class="fas fa-globe"></i> System Announcement</span>';
        }
        
        html += `
          <div class="course-card" style="margin-bottom: 15px; border-left: 4px solid ${priorityColor};">
            <div class="course-header">
              <span class="course-code"><i class="fas ${priorityIcon}"></i> ${escapeHtml(ann.title)}</span>
              <span class="badge" style="background: ${priorityColor};">${priorityText}</span>
              ${sourceBadge}
            </div>
            <div class="course-name" style="margin-bottom: 5px;">
              <i class="fas fa-calendar-alt"></i> ${date}
            </div>
            <div class="course-stats" style="margin-bottom: 5px; display: flex; gap: 15px; flex-wrap: wrap;">
              <span><i class="fas fa-user-shield"></i> From: ${escapeHtml(ann.senderName)} (${ann.senderRole === 'coAdmin' ? 'Co-Administrator' : (ann.senderRole === 'superAdmin' ? 'System Administrator' : ann.senderRole)})</span>
              <span><i class="fas fa-users"></i> To: ${audienceText}</span>
              <span><i class="fas fa-eye"></i> Recipients: ${ann.recipientCount || 0}</span>
            </div>
            <div class="message-content" style="margin-top: 10px; padding: 12px; background: var(--surface2); border-radius: 8px; line-height: 1.5;">
              ${escapeHtml(ann.message).replace(/\n/g, '<br>')}
            </div>
            <div style="margin-top: 12px;">
              <button class="btn btn-danger btn-sm" onclick="ADMIN_CO_REPORTS.deleteDepartmentAnnouncement('${ann.id}')">
                <i class="fas fa-trash-alt"></i> Delete
              </button>
            </div>
          </div>
        `;
      }
      
      html += `</div>`;
      container.innerHTML = html;
      
    } catch(err) {
      console.error('[CADM] Load announcements error:', err);
      container.innerHTML = '<div class="no-rec">Error loading announcements</div>';
    }
  }
  
  async function deleteDepartmentAnnouncement(announcementId) {
    const confirmed = await MODAL.confirm('Delete Announcement', 'Are you sure you want to delete this announcement? This action cannot be undone.', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    
    try {
      const myDept = await core().getCoAdminDepartment();
      await firebase.firestore()
        .collection('announcements')
        .doc('department')
        .collection(myDept)
        .doc(announcementId)
        .delete();
        
      await MODAL.success('Deleted', 'Announcement deleted successfully.');
      await renderAnnouncements();
    } catch(err) {
      await MODAL.error('Error', err.message);
    }
  }

  // ==================== HELP ====================
  async function renderHelp() {
    await core().renderHelp('coAdmin');
  }

  async function loadDeptReportLecturers() {
    const dept = await core().getCoAdminDepartment();
    const lecturerSelect = document.getElementById('dept-report-lecturer');
    if (!lecturerSelect) return;
    
    const lecturers = await DB.LEC.getAll();
    const deptLecturers = lecturers.filter(l => l.department === dept);
    lecturerSelect.innerHTML = '<option value="">All Lecturers</option>' + 
      deptLecturers.map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('');
  }

  async function loadDepartmentCourseLecturers() {
    const dept = await core().getCoAdminDepartment();
    const select = document.getElementById('co-course-lecturer');
    if (!select) return;
    
    const lecturers = await DB.LEC.getAll();
    const deptLecturers = lecturers.filter(l => l.department === dept);
    select.innerHTML = '<option value="">All Lecturers</option>' + 
      deptLecturers.map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('');
  }

  // ==================== EXPORTS ====================
  return {
    renderSessions,
    filterSessions,
    viewSessionDetails,
    exportSingleSession,
    exportSessionsToExcel,
    renderDatabase,
    generateDepartmentReport,
    exportDepartmentReportToExcel,
    exportDepartmentReportToPDF,
    renderCourses,
    loadDepartmentCourses,
    renderBackup,
    createDeptBackup,
    downloadDeptBackup,
    deleteDeptBackup,
    loadDeptBackups,
    renderHelp,
    showCoAdminAnnouncementModal,
    sendDepartmentAnnouncement,
    renderAnnouncements,
    deleteDepartmentAnnouncement,
    showCourseDetails,
    filterStudentList,
    loadDeptReportLecturers,
    loadDepartmentCourseLecturers
  };
})();

window.ADMIN_CO_REPORTS = ADMIN_CO_REPORTS;
