/* admin-super-data.js — Super Admin: Sessions, Courses, Database, Backups (Optimized) */
'use strict';

const ADMIN_SUPER_DATA = (() => {
  const core = () => window.ADMIN_CORE;
  
  // Cache configuration
  let sessionsCache = [];
  let coursesCache = [];
  let lastSessionsFetch = 0;
  let lastCoursesFetch = 0;
  const CACHE_TTL = 30000; // 30 seconds
  const SESSIONS_PER_PAGE = 50;
  
  // Loading state
  let isLoading = false;
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  // ==================== SKELETON LOADERS ====================
  
  function showSessionsSkeleton(container) {
    if (!container) return;
    container.innerHTML = `
      <div class="stats-grid" style="margin-bottom: 20px;">
        <div class="stat-card"><div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div><div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div></div>
      </div>
      <div style="overflow-x: auto;">
        <table style="width: 100%; border-collapse: collapse;">
          <thead><tr style="background: var(--ug);">${Array(10).fill().map(() => '<th style="padding: 12px;"><div class="skeleton" style="height: 16px; width: 80px;"></div></th>').join('')}</td></thead>
          <tbody>${Array(5).fill().map(() => `<tr>${Array(10).fill().map(() => '<td style="padding: 12px;"><div class="skeleton" style="height: 14px; width: 60px;"></div></td>').join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    `;
  }
  
  function showCoursesSkeleton(container) {
    if (!container) return;
    container.innerHTML = `
      <div class="filter-bar" style="margin-bottom: 20px;">
        ${Array(5).fill().map(() => '<div class="skeleton" style="height: 40px; width: 150px;"></div>').join('')}
      </div>
      <div class="courses-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px;">
        ${Array(6).fill().map(() => `
          <div class="course-card">
            <div class="skeleton" style="height: 20px; width: 60%; margin-bottom: 10px;"></div>
            <div class="skeleton" style="height: 14px; width: 80%; margin-bottom: 8px;"></div>
            <div class="skeleton" style="height: 14px; width: 50%;"></div>
          </div>
        `).join('')}
      </div>
    `;
  }
  
  // ==================== SESSIONS MANAGEMENT ====================
  
  async function renderSessions() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    showSessionsSkeleton(container);
    
    const availableYears = core().getAvailableYears();
    const currentYear = new Date().getFullYear();
    
    const allLecturers = await DB.LEC.getAll();
    const departments = [...new Set(allLecturers.map(l => l.department).filter(d => d))];
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-clock"></i> All Sessions</h2>
        <div class="filter-bar" style="flex-wrap: wrap; gap: 10px; margin-bottom: 20px;">
          <div style="min-width: 100px;"><label class="fl">Year</label><select id="session-year" class="fi"><option value="">All</option>${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
          <div style="min-width: 100px;"><label class="fl">Semester</label><select id="session-semester" class="fi"><option value="">All</option><option value="1">First</option><option value="2">Second</option></select></div>
          <div style="min-width: 180px;"><label class="fl">Department</label><select id="session-dept" class="fi" onchange="ADMIN_SUPER_DATA.loadSessionLecturers()"><option value="">All</option>${departments.map(d => `<option value="${d}">${escapeHtml(d)}</option>`).join('')}</select></div>
          <div style="min-width: 180px;"><label class="fl">Lecturer</label><select id="session-lecturer" class="fi"><option value="">All</option></select></div>
          <div style="min-width: 150px;"><label class="fl">Course</label><select id="session-course" class="fi"><option value="">All</option></select></div>
          <div style="min-width: 150px;"><label class="fl">Search</label><input type="text" id="session-search" class="fi" placeholder="Course code or name"></div>
          <div><button class="btn btn-ug" onclick="ADMIN_SUPER_DATA.filterSessions()"><i class="fas fa-search"></i> Filter</button></div>
          <div><button class="btn btn-secondary" onclick="ADMIN_SUPER_DATA.exportFilteredSessions()"><i class="fas fa-file-excel"></i> Export</button></div>
        </div>
        <div id="sessions-list"><div class="att-empty"><i class="fas fa-inbox"></i> Select filters and click Filter</div></div>
      </div>
    `;
    await loadSessionLecturers();
  }

  async function loadSessionLecturers() {
    const dept = document.getElementById('session-dept')?.value;
    const lecturerSelect = document.getElementById('session-lecturer');
    const courseSelect = document.getElementById('session-course');
    
    if (!dept) { 
      lecturerSelect.innerHTML = '<option value="">Select Department First</option>';
      if (courseSelect) courseSelect.innerHTML = '<option value="">All Courses</option>';
      return; 
    }
    
    lecturerSelect.innerHTML = '<option value="">Loading...</option>';
    
    try {
      const lecturers = await DB.LEC.getAll();
      const deptLecturers = lecturers.filter(l => l.department === dept);
      lecturerSelect.innerHTML = '<option value="">All Lecturers</option>' + 
        deptLecturers.map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('');
      
      if (courseSelect) {
        courseSelect.innerHTML = '<option value="">Loading courses...</option>';
        const allCourses = new Set();
        for (const lecturer of deptLecturers) {
          const courses = await DB.COURSE.getAllForLecturer(lecturer.id);
          for (const course of courses) {
            allCourses.add(JSON.stringify({ code: course.code, name: course.name }));
          }
        }
        const uniqueCourses = Array.from(allCourses).map(c => JSON.parse(c)).sort((a, b) => a.code.localeCompare(b.code));
        courseSelect.innerHTML = '<option value="">All Courses</option>' + 
          uniqueCourses.map(c => `<option value="${c.code}">${c.code} - ${c.name}</option>`).join('');
      }
    } catch (err) {
      console.error('[ADMIN] Load session lecturers error:', err);
      lecturerSelect.innerHTML = '<option value="">Error loading lecturers</option>';
    }
  }

  async function filterSessions() {
    const container = document.getElementById('sessions-list');
    if (!container) return;
    
    const year = document.getElementById('session-year')?.value;
    const semester = document.getElementById('session-semester')?.value;
    const dept = document.getElementById('session-dept')?.value;
    const lecturerId = document.getElementById('session-lecturer')?.value;
    const courseCode = document.getElementById('session-course')?.value;
    const search = document.getElementById('session-search')?.value.toLowerCase();
    
    container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading sessions...</div>';
    
    try {
      let query = firebase.firestore().collection('sessions_all');
      
      if (year) query = query.where('year', '==', parseInt(year));
      if (semester) query = query.where('semester', '==', parseInt(semester));
      if (dept) query = query.where('department', '==', dept);
      if (lecturerId) query = query.where('lecFbId', '==', lecturerId);
      if (courseCode) query = query.where('courseCode', '==', courseCode);
      
      query = query.limit(500);
      
      const snapshot = await query.get();
      let sessions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      if (search) {
        sessions = sessions.filter(s => 
          (s.courseCode && s.courseCode.toLowerCase().includes(search)) || 
          (s.courseName && s.courseName.toLowerCase().includes(search))
        );
      }
      
      sessions.sort((a, b) => new Date(b.date) - new Date(a.date));
      
      if (!sessions.length) { 
        container.innerHTML = '<div class="no-rec">No sessions found for the selected filters.</div>'; 
        return; 
      }
      
      const allLecturers = await DB.LEC.getAll();
      const lecturerMap = new Map();
      for (const lec of allLecturers) {
        lecturerMap.set(lec.id, lec.name);
      }
      
      const displaySessions = sessions.slice(0, SESSIONS_PER_PAGE);
      const hasMore = sessions.length > SESSIONS_PER_PAGE;
      
      container.innerHTML = `
        <div class="stats-grid" style="margin-bottom: 20px;">
          <div class="stat-card"><div class="stat-value">${sessions.length}</div><div class="stat-label">Total Sessions</div></div>
        </div>
        <div style="overflow-x: auto; width: 100%;">
          <table style="width: 100%; border-collapse: collapse; background: var(--surface); border-radius: 8px; font-size: 13px;">
            <thead>
              <tr style="background: var(--ug); color: white; position: sticky; top: 0;">
                <th style="padding: 12px; text-align: left; width: 90px;">Date</th>
                <th style="padding: 12px; text-align: left; width: 100px;">Course Code</th>
                <th style="padding: 12px; text-align: left; width: 180px;">Course Name</th>
                <th style="padding: 12px; text-align: left; width: 150px;">Lecturer</th>
                <th style="padding: 12px; text-align: left; width: 140px;">Department</th>
                <th style="padding: 12px; text-align: center; width: 55px;">Year</th>
                <th style="padding: 12px; text-align: center; width: 75px;">Semester</th>
                <th style="padding: 12px; text-align: center; width: 70px;">Check-ins</th>
                <th style="padding: 12px; text-align: center; width: 75px;">Status</th>
                <th style="padding: 12px; text-align: center; width: 115px;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${displaySessions.map(s => {
                const checkinCount = s.totalCheckins || 0;
                let lecturerName = lecturerMap.get(s.lecFbId) || s.lecturer || 'Unknown';
                lecturerName = lecturerName.replace(/[{}]/g, '').trim();
                let department = s.department || 'Unknown';
                department = department.replace(/[{}]/g, '').trim();
                const sessionIdSafe = s.id.replace(/'/g, "\\'");
                
                return `
                  <tr style="border-bottom: 1px solid var(--border);">
                    <td style="padding: 12px; text-align: left; white-space: nowrap;">${escapeHtml(s.date) || '—'}</td>
                    <td style="padding: 12px; text-align: left; white-space: nowrap;"><strong>${escapeHtml(s.courseCode)}</strong></td>
                    <td style="padding: 12px; text-align: left;">${escapeHtml(s.courseName || '—')}</td>
                    <td style="padding: 12px; text-align: left; white-space: nowrap;">${escapeHtml(lecturerName)}</td>
                    <td style="padding: 12px; text-align: left;">${escapeHtml(department)}</td>
                    <td style="padding: 12px; text-align: center;">${s.year || '—'}</td>
                    <td style="padding: 12px; text-align: center;">${s.semester === 1 ? 'First' : (s.semester === 2 ? 'Second' : '—')}</td>
                    <td style="padding: 12px; text-align: center;"><strong>${checkinCount}</strong></td>
                    <td style="padding: 12px; text-align: center;">
                      ${s.active ? '<span style="background: #1d9e75; color: white; padding: 4px 8px; border-radius: 20px; font-size: 11px;">Active</span>' : '<span style="background: #6c757d; color: white; padding: 4px 8px; border-radius: 20px; font-size: 11px;">Ended</span>'}
                    </td>
                    <td style="padding: 12px; text-align: center;">
                      <button class="btn btn-outline btn-sm" onclick="ADMIN_SUPER_DATA.viewSessionDetails('${sessionIdSafe}')" style="margin-right: 5px; padding: 4px 8px; font-size: 11px;"><i class="fas fa-eye"></i> View</button>
                      <button class="btn btn-teal btn-sm" onclick="ADMIN_SUPER_DATA.exportSingleSession('${sessionIdSafe}')" style="padding: 4px 8px; font-size: 11px;"><i class="fas fa-download"></i> Export</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
          ${hasMore ? `<p class="note" style="margin-top: 12px; text-align: center;">Showing ${SESSIONS_PER_PAGE} of ${sessions.length} sessions. Use filters to narrow down results.</p>` : ''}
        </div>
      `;
      
    } catch(err) { 
      console.error('[ADMIN] Filter sessions error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${escapeHtml(err.message)}</div>`; 
    }
  }

  // FIXED: Modal dialog table - properly aligned columns
  async function viewSessionDetails(sessionId) {
    const sessionDoc = await firebase.firestore().collection('sessions_all').doc(sessionId).get();
    if (!sessionDoc.exists) {
      await MODAL.alert('Error', 'Session not found.');
      return;
    }
    const session = { id: sessionDoc.id, ...sessionDoc.data() };
    
    const recordsSnapshot = await firebase.firestore()
      .collection('sessions_all')
      .doc(sessionId)
      .collection('records')
      .orderBy('checkedAt', 'desc')
      .limit(200)
      .get();
    
    const records = recordsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    const hasMore = records.length >= 200;
    
    let lecturerName = session.lecturer || 'Unknown';
    lecturerName = lecturerName.replace(/[{}]/g, '').trim();
    let department = session.department || 'Unknown';
    department = department.replace(/[{}]/g, '').trim();
    
    // FIXED: Each column now has proper width and alignment
    let tableRows = '';
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const checkinTime = r.checkedAt ? (r.checkedAt.toDate ? r.checkedAt.toDate().toLocaleTimeString() : new Date(r.checkedAt).toLocaleTimeString()) : '—';
      const verifyMethod = r.verificationMethod || '';
const methodLower = String(verifyMethod).toLowerCase();
let method = '—';
if (methodLower === 'manual') {
  method = 'Manual';
} else if (methodLower === 'biometric' || methodLower === 'webauthn') {
  method = 'Biometric';
}
      tableRows += `
        <tr style="border-bottom: 1px solid var(--border);">
          <td style="padding: 10px; text-align: center; width: 50px; vertical-align: middle;">${i + 1}</td>
          <td style="padding: 10px; text-align: left; vertical-align: middle;"><strong>${escapeHtml(r.studentId || '—')}</strong></td>
          <td style="padding: 10px; text-align: left; vertical-align: middle;">${escapeHtml(r.studentName || '—')}</td>
          <td style="padding: 10px; text-align: center; white-space: nowrap; vertical-align: middle;">${checkinTime}</td>
          <td style="padding: 10px; text-align: center; vertical-align: middle;">
            <span class="badge" style="background: ${method === 'Manual' ? 'var(--amber)' : 'var(--teal)'};">${method}</span>
          </td>
          <td style="padding: 10px; text-align: left; vertical-align: middle;">${escapeHtml(r.note || '—')}</td>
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
            <p style="margin: 5px 0 0; opacity: 0.9; font-size: 13px;">${escapeHtml(session.date)} | Duration: ${session.durationMins || 60} minutes</p>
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
                  <th style="padding: 10px; text-align: left; width: 120px;">Student ID</th>
                  <th style="padding: 10px; text-align: left; width: 180px;">Student Name</th>
                  <th style="padding: 10px; text-align: center; width: 100px;">Time</th>
                  <th style="padding: 10px; text-align: center; width: 80px;">Method</th>
                  <th style="padding: 10px; text-align: left;">Note</th>
                </tr>
              </thead>
              <tbody>
                ${tableRows}
              </tbody>
            </table>
            ${hasMore ? '<p class="note" style="margin-top: 10px; text-align: center;">Showing first 200 check-ins. Export to Excel for complete list.</p>' : ''}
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

  async function exportFilteredSessions() {
    if (typeof XLSX === 'undefined') { 
      await MODAL.alert('Error', 'Excel export not loaded.'); 
      return; 
    }
    
    const year = document.getElementById('session-year')?.value;
    const semester = document.getElementById('session-semester')?.value;
    const dept = document.getElementById('session-dept')?.value;
    const lecturerId = document.getElementById('session-lecturer')?.value;
    
    let sessions = await firebase.firestore().collection('sessions_all').get();
    let sessionsData = sessions.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    
    if (year) sessionsData = sessionsData.filter(s => s.year == parseInt(year));
    if (semester) sessionsData = sessionsData.filter(s => s.semester == parseInt(semester));
    if (dept) sessionsData = sessionsData.filter(s => s.department === dept);
    if (lecturerId) sessionsData = sessionsData.filter(s => s.lecFbId === lecturerId);
    sessionsData.sort((a, b) => new Date(b.date) - new Date(a.date));
    
    const allLecturers = await DB.LEC.getAll();
    const lecturerMap = new Map();
    for (const lec of allLecturers) {
      lecturerMap.set(lec.id, lec.name);
    }
    
    const wsData = [['Date', 'Course Code', 'Course Name', 'Lecturer', 'Department', 'Year', 'Semester', 'Check-ins', 'Status', 'Duration (mins)']];
    for (const s of sessionsData.slice(0, 500)) {
      let lecturerName = lecturerMap.get(s.lecFbId) || s.lecturer || 'Unknown';
      lecturerName = lecturerName.replace(/[{}]/g, '').trim();
      let department = s.department || 'Unknown';
      department = department.replace(/[{}]/g, '').trim();
      wsData.push([
        s.date, s.courseCode, s.courseName || '', lecturerName, department, 
        s.year, s.semester, s.totalCheckins || 0, s.active ? 'Active' : 'Ended', s.durationMins || 60
      ]);
    }
    
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sessions');
    XLSX.writeFile(wb, `UG_Sessions_${new Date().toISOString().split('T')[0]}.xlsx`);
    await MODAL.success('Export Complete', `Exported ${wsData.length - 1} sessions.`);
  }

  // ==================== CACHE HELPERS ====================
  
  function getCachedSessions(key) {
    const cached = sessionsCache.find(c => c.key === key);
    if (cached && (Date.now() - cached.timestamp) < CACHE_TTL) {
      console.log('[ADMIN] Cache hit for sessions');
      return cached.data;
    }
    return null;
  }
  
  function cacheSessions(key, data) {
    sessionsCache = sessionsCache.filter(c => c.key !== key);
    sessionsCache.push({ key, data, timestamp: Date.now() });
    if (sessionsCache.length > 20) sessionsCache.shift();
  }
  
  // ==================== COURSES MANAGEMENT ====================
  
  async function renderCourses() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    showCoursesSkeleton(container);
    
    const availableYears = core().getAvailableYears();
    const currentYear = new Date().getFullYear();
    const allLecturers = await DB.LEC.getAll();
    const departments = [...new Set(allLecturers.map(l => l.department).filter(d => d))];
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-book"></i> All Courses</h2>
        <div class="filter-bar" style="margin-bottom: 20px; flex-wrap: wrap; gap: 10px;">
          <div style="min-width: 100px;"><label class="fl">Year</label><select id="course-year" class="fi" onchange="ADMIN_SUPER_DATA.loadCourses()"><option value="">All</option>${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
          <div style="min-width: 100px;"><label class="fl">Semester</label><select id="course-semester" class="fi" onchange="ADMIN_SUPER_DATA.loadCourses()"><option value="">All</option><option value="1">First Semester</option><option value="2">Second Semester</option></select></div>
          <div style="min-width: 180px;"><label class="fl">Department</label><select id="course-dept" class="fi" onchange="ADMIN_SUPER_DATA.loadCourses(); ADMIN_SUPER_DATA.loadCourseLecturers()"><option value="">All</option>${departments.map(d => `<option value="${d}">${escapeHtml(d)}</option>`).join('')}</select></div>
          <div style="min-width: 180px;"><label class="fl">Lecturer</label><select id="course-lecturer" class="fi" onchange="ADMIN_SUPER_DATA.loadCourses()"><option value="">All</option></select></div>
          <div><button class="btn btn-ug" onclick="ADMIN_SUPER_DATA.loadCourses()"><i class="fas fa-search"></i> Filter</button></div>
        </div>
        <div id="courses-list" class="courses-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px;">
          <div class="att-empty">Select filters and click Filter</div>
        </div>
      </div>
    `;
    await loadCourseLecturers();
  }

  async function loadCourseLecturers() {
    const dept = document.getElementById('course-dept')?.value;
    const lecturerSelect = document.getElementById('course-lecturer');
    if (!dept) { 
      lecturerSelect.innerHTML = '<option value="">Select Department First</option>'; 
      return; 
    }
    const lecturers = await DB.LEC.getAll();
    const deptLecturers = lecturers.filter(l => l.department === dept);
    lecturerSelect.innerHTML = '<option value="">All Lecturers</option>' + 
      deptLecturers.map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('');
  }

  async function loadCourses() {
    const container = document.getElementById('courses-list');
    if (!container) return;
    
    const year = document.getElementById('course-year')?.value;
    const semester = document.getElementById('course-semester')?.value;
    const dept = document.getElementById('course-dept')?.value;
    const lecturerId = document.getElementById('course-lecturer')?.value;
    
    container.innerHTML = '<div class="att-empty">Loading courses...</div>';
    
    try {
      let allSessions = await firebase.firestore().collection('sessions_all').get();
      let sessions = allSessions.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      const allLecturers = await DB.LEC.getAll();
      const lecturerMap = new Map();
      for (const lec of allLecturers) {
        lecturerMap.set(lec.id, lec);
      }
      
      for (const session of sessions) {
        if (!session.department || session.department === 'Unknown') {
          const lecturer = lecturerMap.get(session.lecFbId);
          if (lecturer && lecturer.department) {
            session.department = lecturer.department;
          }
        }
      }
      
      if (year) sessions = sessions.filter(s => s.year == parseInt(year));
      if (semester) sessions = sessions.filter(s => s.semester == parseInt(semester));
      if (dept) sessions = sessions.filter(s => s.department === dept);
      if (lecturerId) sessions = sessions.filter(s => s.lecFbId === lecturerId);
      
      if (sessions.length === 0) {
        container.innerHTML = '<div class="att-empty">No courses found for the selected filters.</div>';
        return;
      }
      
      const courseMap = new Map();
      for (const session of sessions) {
        const key = `${session.courseCode}_${session.year}_${session.semester}_${session.lecFbId}`;
        if (!courseMap.has(key)) {
          let lecturerName = lecturerMap.get(session.lecFbId)?.name || session.lecturer || 'Unknown';
          lecturerName = lecturerName.replace(/[{}]/g, '').trim();
          let department = session.department || 'Unknown';
          department = department.replace(/[{}]/g, '').trim();
          
          courseMap.set(key, {
            courseCode: session.courseCode,
            courseName: session.courseName || session.courseCode,
            year: session.year,
            semester: session.semester,
            lecturerId: session.lecFbId,
            lecturerName: lecturerName,
            department: department,
            sessionCount: 1,
            firstSessionDate: session.date
          });
        } else {
          const existing = courseMap.get(key);
          existing.sessionCount++;
        }
      }
      
      const courses = Array.from(courseMap.values()).sort((a, b) => {
        if (a.year !== b.year) return b.year - a.year;
        if (a.semester !== b.semester) return b.semester - a.semester;
        return a.courseCode.localeCompare(b.courseCode);
      });
      
      if (courses.length === 0) {
        container.innerHTML = '<div class="att-empty">No courses found.</div>';
        return;
      }
      
      let html = '';
      for (const course of courses) {
        const semesterText = course.semester === 1 ? 'First Semester' : 'Second Semester';
        html += `
          <div class="course-card" style="background: var(--surface); border-radius: 12px; border: 1px solid var(--border); overflow: hidden;">
            <div style="padding: 16px;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                <span style="font-size: 16px; font-weight: 700; color: var(--ug);">${escapeHtml(course.courseCode)}</span>
                <span class="badge" style="background: var(--teal);">${course.sessionCount} sessions</span>
              </div>
              <div style="font-size: 14px; color: var(--text2); margin-bottom: 12px;">${escapeHtml(course.courseName)}</div>
              <div style="display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 12px; font-size: 12px; color: var(--text3);">
                <span><i class="fas fa-chalkboard-user"></i> ${escapeHtml(course.lecturerName)}</span>
                <span><i class="fas fa-building"></i> ${escapeHtml(course.department)}</span>
                <span>${course.year} - ${semesterText}</span>
              </div>
              <div style="display: flex; gap: 8px; margin-top: 12px;">
                <button class="btn btn-outline btn-sm" onclick="ADMIN_SUPER_DATA.viewCourseSessions('${escapeHtml(course.courseCode)}', '${course.lecturerId}', ${course.year}, ${course.semester})" style="flex: 1;">
                  <i class="fas fa-clock"></i> View Sessions
                </button>
              </div>
            </div>
          </div>
        `;
      }
      
      container.innerHTML = html;
      
    } catch(err) {
      console.error('[ADMIN] Load courses error:', err);
      container.innerHTML = `<div class="no-rec">Error loading courses: ${escapeHtml(err.message)}</div>`;
    }
  }

  async function viewCourseSessions(courseCode, lecturerId, year, semester) {
    let sessions = await firebase.firestore().collection('sessions_all')
      .where('courseCode', '==', courseCode)
      .where('lecFbId', '==', lecturerId)
      .where('year', '==', year)
      .where('semester', '==', semester)
      .get();
    
    let courseSessions = sessions.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    courseSessions.sort((a, b) => new Date(b.date) - new Date(a.date));
    
    if (courseSessions.length === 0) {
      await MODAL.alert('No Sessions', `No sessions found for ${courseCode}.`);
      return;
    }
    
    const lecturer = await DB.LEC.get(lecturerId);
    const lecturerName = lecturer?.name?.replace(/[{}]/g, '').trim() || 'Unknown';
    
    let tableRows = '';
    for (let i = 0; i < courseSessions.length; i++) {
      const s = courseSessions[i];
      const checkinCount = s.totalCheckins || 0;
      tableRows += `
        <tr style="border-bottom: 1px solid #e5e7eb;">
          <td style="padding: 10px; text-align: center; width: 50px;">${i + 1}</td>
          <td style="padding: 10px;">${escapeHtml(s.date)}<\/td>
          <td style="padding: 10px; text-align: center;">${checkinCount}<\/td>
          <td style="padding: 10px; text-align: center;">
            ${s.active ? '<span style="background: #1d9e75; color: white; padding: 4px 8px; border-radius: 20px; font-size: 11px;">Active</span>' : '<span style="background: #6c757d; color: white; padding: 4px 8px; border-radius: 20px; font-size: 11px;">Ended</span>'}
          <\/td>
          <td style="padding: 10px; text-align: center;">
            <button class="btn btn-outline btn-sm" onclick="ADMIN_SUPER_DATA.viewSessionDetails('${s.id}')"><i class="fas fa-eye"></i> View Details</button>
          <\/td>
        </tr>
      `;
    }
    
    const modalOverlay = document.createElement('div');
    modalOverlay.style.cssText = 'position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(0,0,0,0.6); z-index:10000; display:flex; align-items:center; justify-content:center; backdrop-filter:blur(3px);';
    
    const modalContent = document.createElement('div');
    modalContent.style.cssText = 'background: var(--surface, #ffffff); border-radius: 16px; width: 90%; max-width: 800px; max-height: 85vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,0.3);';
    
    modalContent.innerHTML = `
      <div style="background: linear-gradient(135deg, #003087, #001f5c); color: white; padding: 16px 20px; flex-shrink: 0;">
        <h3 style="margin: 0; color: white;">${escapeHtml(courseCode)} - Sessions</h3>
        <p style="margin: 5px 0 0; opacity: 0.9; font-size: 13px;">Lecturer: ${escapeHtml(lecturerName)}</p>
        <p style="margin: 2px 0 0; opacity: 0.8; font-size: 13px;">Year: ${year} | Semester: ${semester === 1 ? 'First' : 'Second'}</p>
        <p style="margin: 2px 0 0; opacity: 0.7; font-size: 13px;">Total Sessions: ${courseSessions.length}</p>
      </div>
      <div style="overflow-y: auto; flex: 1; padding: 20px;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <thead>
            <tr style="background: #003087; color: white; position: sticky; top: 0;">
              <th style="padding: 10px; text-align: center; width: 50px;">#</th>
              <th style="padding: 10px; text-align: left;">Date</th>
              <th style="padding: 10px; text-align: center;">Check-ins</th>
              <th style="padding: 10px; text-align: center;">Status</th>
              <th style="padding: 10px; text-align: center;">Action</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      <div style="display: flex; gap: 12px; justify-content: center; padding: 16px; border-top: 1px solid var(--border, #e5e7eb); flex-shrink: 0;">
        <button id="course-modal-close" class="btn btn-secondary" style="padding: 10px 24px;">Close</button>
      </div>
    `;
    
    modalOverlay.appendChild(modalContent);
    document.body.appendChild(modalOverlay);
    
    document.getElementById('course-modal-close').onclick = () => modalOverlay.remove();
    modalOverlay.onclick = (e) => { if (e.target === modalOverlay) modalOverlay.remove(); };
  }

  // ==================== DATABASE & BACKUPS ====================
  
  async function renderDatabase() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    if (typeof AUTO_BACKUP !== 'undefined' && AUTO_BACKUP.showBackupStatus) {
      await AUTO_BACKUP.showBackupStatus();
    } else {
      container.innerHTML = `
        <div class="pg">
          <h2><i class="fas fa-database"></i> Backup System</h2>
          <div class="inner-panel">
            <p>Backup system is loading...</p>
            <button class="btn btn-ug" onclick="AUTO_BACKUP.showBackupStatus()"><i class="fas fa-database"></i> View Backup Status</button>
          </div>
        </div>
      `;
    }
  }

  async function loadBackups() {
    if (typeof AUTO_BACKUP !== 'undefined' && AUTO_BACKUP.showBackupStatus) {
      await AUTO_BACKUP.showBackupStatus();
    }
  }

  async function createBackup() {
    if (typeof AUTO_BACKUP !== 'undefined' && AUTO_BACKUP.manualBackup) {
      await AUTO_BACKUP.manualBackup();
      await renderDatabase();
    } else {
      await MODAL.alert('Backup System', 'Backup system not available.');
    }
  }

  async function downloadBackup(backupId) {
    if (typeof AUTO_BACKUP !== 'undefined' && AUTO_BACKUP.downloadBackup) {
      await AUTO_BACKUP.downloadBackup();
    } else {
      await MODAL.alert('Download', 'Download function not available.');
    }
  }

  async function deleteBackup(backupId) {
    await MODAL.alert('Delete Backup', 'Backups are managed through the Backup System.');
  }

  // ==================== EXPORTS ====================
  
  return {
    renderSessions,
    loadSessionLecturers,
    filterSessions,
    viewSessionDetails,
    exportSingleSession,
    exportFilteredSessions,
    renderCourses,
    loadCourseLecturers,
    loadCourses,
    viewCourseSessions,
    renderDatabase,
    loadBackups,
    createBackup,
    downloadBackup,
    deleteBackup
  };
})();

window.ADMIN_SUPER_DATA = ADMIN_SUPER_DATA;
console.log('[ADMIN_SUPER_DATA] Optimized module loaded with caching and pagination');
