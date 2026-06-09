/* admin-core.js — Core utilities and helpers for Admin Dashboards with Professional Icons */
'use strict';

const ADMIN_CORE = (() => {
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function getAvailableYears() {
    const currentYear = new Date().getFullYear();
    const startYear = 2020;
    const years = [];
    for (let year = startYear; year <= currentYear; year++) {
      years.push(year);
    }
    return years;
  }

  let GLOBAL_MIN_ATTENDANCE_PERCENTAGE = 75;

  function getGlobalMinAttendance() {
    const saved = localStorage.getItem('global_min_attendance_percentage');
    if (saved && !isNaN(parseInt(saved))) {
      GLOBAL_MIN_ATTENDANCE_PERCENTAGE = parseInt(saved);
    } else {
      DB.get('settings/minAttendance').then(val => {
        if (val && !isNaN(parseInt(val))) {
          GLOBAL_MIN_ATTENDANCE_PERCENTAGE = parseInt(val);
          localStorage.setItem('global_min_attendance_percentage', GLOBAL_MIN_ATTENDANCE_PERCENTAGE);
        }
      }).catch(() => {});
    }
    return GLOBAL_MIN_ATTENDANCE_PERCENTAGE;
  }

  async function setGlobalMinAttendance(value) {
    GLOBAL_MIN_ATTENDANCE_PERCENTAGE = parseInt(value);
    localStorage.setItem('global_min_attendance_percentage', GLOBAL_MIN_ATTENDANCE_PERCENTAGE);
    await DB.set('settings/minAttendance', GLOBAL_MIN_ATTENDANCE_PERCENTAGE);
  }

  async function exportSingleSessionHelper(sessionId) {
    if (typeof XLSX === 'undefined') {
      await MODAL.alert('Library Error', 'Excel export not loaded.');
      return;
    }
    
    try {
      const session = await DB.SESSION.get(sessionId);
      if (!session) {
        await MODAL.alert('Error', 'Session not found.');
        return;
      }
      
      const records = session.records ? Object.values(session.records) : [];
      
      const wsData = [
        [`Attendance Records - ${session.courseCode} - ${session.courseName}`],
        [`Session Date: ${session.date}`],
        [`Lecturer: ${session.lecturer || 'Unknown'}`],
        [`Department: ${session.department || 'Unknown'}`],
        [`Academic Year: ${session.year} - Semester ${session.semester === 1 ? 'First' : 'Second'}`],
        [`Generated: ${new Date().toLocaleString()}`],
        [`Total Check-ins: ${records.length}`],
        [],
        ['#', 'Student ID', 'Student Name', 'Check-in Time', 'Verification Method', 'Distance', 'Location Note']
      ];
      
      records.forEach((r, i) => {
        wsData.push([
          i + 1,
          r.studentId || '',
          r.name || '',
          r.time || new Date(r.checkedAt).toLocaleTimeString(),
          r.authMethod === 'webauthn' ? 'Biometric' : (r.authMethod === 'manual' ? 'Manual' : '—'),
          r.distanceMeters ? r.distanceMeters + 'm' : (r.locNote || '—'),
          r.locNote || ''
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

  async function calculateCourseAttendanceStats(courseCode, lecId, year, semester) {
    try {
      const allSessions = await DB.SESSION.getAll();
      const courseSessions = allSessions.filter(s => 
        s.lecFbId === lecId &&
        s.courseCode === courseCode && 
        s.year === year && 
        s.semester === semester &&
        s.active === false
      );
      
      const totalSessions = courseSessions.length;
      if (totalSessions === 0) return null;
      
      const allEnrollments = await DB.ENROLLMENT.getAll();
      const courseEnrollments = allEnrollments.filter(e => 
        e.lecId === lecId &&
        e.courseCode === courseCode && 
        e.year === year && 
        e.semester === semester
      );
      
      const studentStats = [];
      for (const enrollment of courseEnrollments) {
        const student = await DB.STUDENTS.byStudentId(enrollment.studentId);
        if (!student) continue;
        
        let presentCount = 0;
        for (const session of courseSessions) {
          if (session.records) {
            const records = Object.values(session.records);
            const attended = records.some(r => r.studentId === enrollment.studentId);
            if (attended) presentCount++;
          }
        }
        
        const minAttendancePercentage = getGlobalMinAttendance();
        const percentage = totalSessions > 0 ? Math.round((presentCount / totalSessions) * 100) : 0;
        studentStats.push({
          id: student.studentId,
          name: student.name,
          email: student.email,
          presentCount,
          totalSessions,
          percentage
        });
      }
      
      const minAttendance = getGlobalMinAttendance();
      const closeThreshold = minAttendance - 5;
      
      const qualified = studentStats.filter(s => s.percentage >= minAttendance).length;
      const notQualified = studentStats.filter(s => s.percentage < closeThreshold).length;
      const closeToQualified = studentStats.filter(s => s.percentage >= closeThreshold && s.percentage < minAttendance).length;
      const averageAttendance = studentStats.length > 0 
        ? Math.round(studentStats.reduce((sum, s) => sum + s.percentage, 0) / studentStats.length) 
        : 0;
      
      const course = await DB.COURSE.get(lecId, courseCode, year, semester);
      
      return {
        courseCode,
        courseName: course?.name || courseCode,
        lecturerId: lecId,
        totalSessions,
        totalStudents: studentStats.length,
        qualified,
        notQualified,
        closeToQualified,
        averageAttendance,
        studentStats,
        qualifiedPercentage: studentStats.length > 0 ? Math.round((qualified / studentStats.length) * 100) : 0,
        notQualifiedPercentage: studentStats.length > 0 ? Math.round((notQualified / studentStats.length) * 100) : 0,
        closeToQualifiedPercentage: studentStats.length > 0 ? Math.round((closeToQualified / studentStats.length) * 100) : 0
      };
    } catch(err) {
      console.error('Error calculating course stats:', err);
      return null;
    }
  }

  // FIXED: getCoAdminDepartment - properly gets department from session
  async function getCoAdminDepartment() {
    try {
      // Try to get from AUTH session first
      const session = await AUTH.getSession();
      if (session && session.department) {
        console.log('[ADMIN_CORE] Department from AUTH session:', session.department);
        return session.department;
      }
      
      // Fallback to localStorage
      const sessionData = localStorage.getItem(CONFIG.KEYS.USER_SESSION);
      if (sessionData) {
        const parsed = JSON.parse(sessionData);
        if (parsed && parsed.department) {
          console.log('[ADMIN_CORE] Department from localStorage:', parsed.department);
          return parsed.department;
        }
      }
      
      console.log('[ADMIN_CORE] No department found for co-admin');
      return '';
    } catch(err) {
      console.error('[ADMIN_CORE] Error getting co-admin department:', err);
      return '';
    }
  }

  // ==================== HELP RENDER FUNCTION ====================
  
  async function renderHelp(role = 'superAdmin') {
    const minAttendance = getGlobalMinAttendance();
    const container = role === 'superAdmin' ? document.getElementById('sadm-content') : document.getElementById('cadm-content');
    if (!container) return;
    
    const isSuperAdmin = role === 'superAdmin';
    const user = await AUTH.getSession();
    const userName = user?.name || 'Administrator';
    
    const helpSections = {
      superAdmin: `
        <div class="inner-panel">
          <h3><i class="fas fa-chart-line"></i> System Overview</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-percent"></i> <strong>Global Minimum Attendance:</strong> <strong style="color:var(--ug)">${minAttendance}%</strong> (set by System Admin in Settings)</li>
            <li><i class="fas fa-info-circle"></i> <strong>Close Definition:</strong> Students within 5% of the minimum attendance (${minAttendance-5}-${minAttendance-1}% when minimum is ${minAttendance}%)</li>
            <li><i class="fas fa-bullhorn"></i> <strong>Announcements:</strong> Send system-wide announcements to all users or specific roles/departments</li>
            <li><i class="fas fa-id-card"></i> <strong>Unique IDs:</strong> Generate lecturer registration IDs with email</li>
            <li><i class="fas fa-chalkboard-user"></i> <strong>Lecturers:</strong> View, suspend, remove</li>
            <li><i class="fas fa-user-tie"></i> <strong>Co-Admins:</strong> Approve applications, add joint admins (max 3)</li>
            <li><i class="fas fa-clock"></i> <strong>Sessions:</strong> Filter by year, semester, department, lecturer, course - Download individual session Excel</li>
            <li><i class="fas fa-chart-bar"></i> <strong>Reports:</strong> Generate reports with charts, PDF, set min attendance (global setting)</li>
            <li><i class="fas fa-database"></i> <strong>Backups:</strong> Create/download system backups</li>
            <li><i class="fas fa-cog"></i> <strong>Settings:</strong> Set global minimum attendance, delete data by range, reset system</li>
            <li><i class="fas fa-book"></i> <strong>Courses:</strong> View grouped by year/semester/dept/lecturer</li>
          </ul>
        </div>
      `,
      coAdmin: `
        <div class="inner-panel">
          <h3><i class="fas fa-chart-line"></i> Department Overview</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-id-card"></i> <strong>Generate IDs:</strong> Create unique registration IDs for lecturers in your department</li>
            <li><i class="fas fa-chalkboard-user"></i> <strong>Lecturers:</strong> View, suspend, or remove lecturers in your department</li>
            <li><i class="fas fa-clock"></i> <strong>Sessions:</strong> Filter sessions by Year, Semester, Course, and Lecturer</li>
            <li><i class="fas fa-chart-bar"></i> <strong>Reports:</strong> Generate department reports with charts, export Excel/PDF</li>
            <li><i class="fas fa-book"></i> <strong>Courses:</strong> View all courses in your department with filters</li>
            <li><i class="fas fa-database"></i> <strong>Backup:</strong> Create department data backups</li>
          </ul>
        </div>
      `
    };
    
    const html = `
      <div class="pg">
        <div class="inner-panel" style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; margin-bottom: 20px;">
          <div style="display: flex; align-items: center; gap: 15px; flex-wrap: wrap;">
            <div style="font-size: 48px;"><i class="fas fa-question-circle"></i></div>
            <div>
              <h2 style="margin: 0; color: white;">Help & Support Center</h2>
              <p style="margin: 5px 0 0; opacity: 0.9;">${isSuperAdmin ? 'Super Administrator' : 'Co-Administrator'} Dashboard Guide</p>
              <p style="margin: 5px 0 0; opacity: 0.8;"><i class="fas fa-user"></i> Welcome, ${escapeHtml(userName)}</p>
            </div>
          </div>
        </div>
        
        ${helpSections[role] || helpSections.superAdmin}
        
        <div class="inner-panel">
          <h3><i class="fas fa-question-circle"></i> Quick Tips</h3>
          <ul style="margin-left: 20px; line-height: 1.8;">
            <li><i class="fas fa-search"></i> Use the filter bars to narrow down data</li>
            <li><i class="fas fa-download"></i> Click Export buttons to download data as Excel</li>
            <li><i class="fas fa-sync-alt"></i> Refresh the page if data doesn't load immediately</li>
            <li><i class="fas fa-moon"></i> Toggle dark/light mode using the moon/sun icon in topbar</li>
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
          <h3><i class="fas fa-clock"></i> Office Hours</h3>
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
      </div>
    `;
    
    container.innerHTML = html;
  }

  return {
    escapeHtml,
    getAvailableYears,
    getGlobalMinAttendance,
    setGlobalMinAttendance,
    exportSingleSessionHelper,
    calculateCourseAttendanceStats,
    getCoAdminDepartment,
    renderHelp
  };
})();

window.ADMIN_CORE = ADMIN_CORE;
console.log('[ADMIN_CORE] Module loaded');
