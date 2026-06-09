/* session-courses.js — Course Management with Firestore (Optimized with Caching) */
'use strict';

const SESSION_COURSES = (() => {
  const core = () => window.SESSION_CORE;
  
  let cachedStats = null;
  let lastStatsFetch = 0;
  const STATS_CACHE_TTL = 30000;
  
  // Cache for courses and sessions
  let cachedCourses = new Map();
  let coursesUnsubscribe = null; // real-time listener handle
  let cachedSessions = new Map();
  let cachedEnrollments = new Map();
  
  // Helper to get sessions
  async function getAllSessionsForLecturer(lecId, year = null, semester = null) {
    let allSessions = [];
    const seenIds = new Set();
    
    const cacheKey = `all_sessions_${lecId}_${year || 'all'}_${semester || 'all'}`;
    const cached = cachedSessions.get(cacheKey);
    if (cached) {
      return cached;
    }
    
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
      console.log('[COURSES] sessions_all error:', err.message);
    }
    
    cachedSessions.set(cacheKey, allSessions);
    setTimeout(() => cachedSessions.delete(cacheKey), 60000);
    
    return allSessions;
  }
  
  async function loadDashboardStats() {
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) {
        console.log('[COURSES] No lecturer ID found');
        return;
      }
      
      console.log('[COURSES] Loading stats for lecturer:', myId);
      
      const now = Date.now();
      if (cachedStats && (now - lastStatsFetch) < STATS_CACHE_TTL) {
        updateStatsUI(cachedStats);
        return;
      }
      
      // Get ALL courses (no semester filter)
      const coursesSnapshot = await firebase.firestore().collection('courses')
        .where('lecId', '==', myId)
        .get();
      
      const totalCourses = coursesSnapshot.size;
      console.log('[COURSES] Total courses:', totalCourses);
      
      // Get ALL sessions (no semester filter)
      const allSessions = await getAllSessionsForLecturer(myId);
      const endedSessions = allSessions.filter(s => s.active === false);
      const totalSessions = endedSessions.length;
      console.log('[COURSES] Total sessions:', totalSessions);
      
      // Get ALL enrollments (no semester filter) - THIS IS WHAT TRACKS STUDENTS
      const enrollmentsSnapshot = await firebase.firestore().collection('enrollments')
        .where('lecId', '==', myId)
        .get();
      
      const uniqueStudents = new Set();
      enrollmentsSnapshot.forEach(doc => {
        const enrollment = doc.data();
        if (enrollment.studentId) {
          uniqueStudents.add(enrollment.studentId);
        }
      });
      const totalStudents = uniqueStudents.size;
      console.log('[COURSES] Total students from enrollments:', totalStudents);
      
      // Calculate total checkins across all sessions
      let totalCheckins = 0;
      for (const session of endedSessions) {
        totalCheckins += session.totalCheckins || 0;
      }
      
      // Calculate average attendance
      const totalPossibleCheckins = totalSessions * totalStudents;
      const avgAttendance = totalPossibleCheckins > 0 
        ? Math.round((totalCheckins / totalPossibleCheckins) * 100) 
        : 0;
      
      const stats = {
        coursesCount: totalCourses,
        sessionsCount: totalSessions,
        studentsCount: totalStudents,
        avgAttendance: avgAttendance
      };
      
      console.log('[COURSES] Stats calculated:', stats);
      
      cachedStats = stats;
      lastStatsFetch = now;
      updateStatsUI(stats);
      
      // Update user info in sidebar
      const user = await core().getCurrentUser();
      const sidebarName = document.getElementById('sidebar-name');
      const sidebarDept = document.getElementById('sidebar-dept');
      const lecAvatar = document.getElementById('lec-avatar');
      const lecName = document.getElementById('lec-tb-name');
      
      if (sidebarName) sidebarName.textContent = user?.name || 'Lecturer';
      if (sidebarDept) sidebarDept.textContent = user?.department || '';
      if (lecAvatar) lecAvatar.innerHTML = user?.role === 'ta' ? '<i class="fas fa-users"></i>' : '<i class="fas fa-chalkboard-user"></i>';
      if (lecName) lecName.textContent = user?.name || user?.email;
      
      const taTab = document.getElementById('ta-tab-nav');
      if (taTab) {
        taTab.style.display = user?.role === 'ta' ? 'none' : 'flex';
      }
      
    } catch(err) {
      console.error('[COURSES] Load stats error:', err);
      updateStatsUI({ coursesCount: 0, sessionsCount: 0, studentsCount: 0, avgAttendance: 0 });
    }
  }
  
  function updateStatsUI(stats) {
    console.log('[COURSES] Updating UI with stats:', stats);
    
    const coursesEl = document.getElementById('stat-courses');
    const sessionsEl = document.getElementById('stat-sessions');
    const studentsEl = document.getElementById('stat-students');
    const attendanceEl = document.getElementById('stat-attendance');
    
    if (coursesEl) coursesEl.textContent = stats.coursesCount || 0;
    if (sessionsEl) sessionsEl.textContent = stats.sessionsCount || 0;
    if (studentsEl) studentsEl.textContent = stats.studentsCount || 0;
    if (attendanceEl) attendanceEl.textContent = `${stats.avgAttendance || 0}%`;
  }
  
  // Function to manually refresh stats (call after manual check-in or bulk upload)
  async function refreshStats() {
    cachedStats = null;
    lastStatsFetch = 0;
    await loadDashboardStats();
  }
  
  async function loadMyCoursesGrid() {
    const container = document.getElementById('courses-list-container');
    if (!container) return;
    
    const now = new Date();
    const currentPeriod = core().getAcademicPeriod(now);
    const myId = await core().getCurrentLecturerId();
    const availableYears = core().getAvailableYears();
    
    container.innerHTML = `
      <div class="filter-bar" style="margin-bottom: 20px;">
        <div>
          <label class="fl"><i class="fas fa-calendar-alt"></i> Academic Year</label>
          <select id="grid-year" class="fi" onchange="SESSION_COURSES.viewCoursesGrid()">
            ${availableYears.map(y => `<option value="${y}" ${y === currentPeriod.year ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="fl"><i class="fas fa-layer-group"></i> Semester</label>
          <select id="grid-semester" class="fi" onchange="SESSION_COURSES.viewCoursesGrid()">
            <option value="">All Semesters</option>
            <option value="1">First Semester</option>
            <option value="2">Second Semester</option>
          </select>
        </div>
        <div>
          <button class="btn btn-ug" onclick="SESSION_COURSES.viewCoursesGrid()"><i class="fas fa-search"></i> View Courses</button>
        </div>
        <div>
          <button class="btn btn-secondary" onclick="SESSION_COURSES.showAddCourse()"><i class="fas fa-plus"></i> Add Course</button>
        </div>
      </div>
      <div id="courses-grid-container"></div>
      <div id="add-course-section" style="display:none; margin-top:20px"></div>
    `;
    
    await viewCoursesGrid();
  }
  
  async function viewCoursesGrid() {
    const year = document.getElementById('grid-year')?.value;
    const semester = document.getElementById('grid-semester')?.value;
    const container = document.getElementById('courses-grid-container');
    
    if (!year || !semester) {
      container.innerHTML = '<div class="att-empty"><i class="fas fa-exclamation-triangle"></i> Please select both Year and Semester</div>';
      return;
    }
    
    container.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading courses...</div>';
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      const yearInt = parseInt(year);
      const semInt = parseInt(semester);
      
      const cacheKey = `courses_${myId}_${yearInt}_${semInt}`;
      let periodCourses = cachedCourses.get(cacheKey);
      
      if (!periodCourses) {
        const coursesSnapshot = await firebase.firestore().collection('courses')
          .where('lecId', '==', myId)
          .where('year', '==', yearInt)
          .where('semester', '==', semInt)
          .get();
        
        periodCourses = [];
        coursesSnapshot.forEach(doc => {
          periodCourses.push({ id: doc.id, ...doc.data() });
        });
        
        cachedCourses.set(cacheKey, periodCourses);
        setTimeout(() => cachedCourses.delete(cacheKey), 300000);
      }
      
      if (periodCourses.length === 0) {
        container.innerHTML = `<div class="inner-panel"><div class="no-rec"><i class="fas fa-inbox"></i> No courses found for ${year} - ${semInt === 1 ? 'First Semester' : 'Second Semester'}.<br/>Click "Add Course" to create one.</div></div>`;
        return;
      }
      
      const sessionsCacheKey = `sessions_${myId}_${yearInt}_${semInt}`;
      let periodSessions = cachedSessions.get(sessionsCacheKey);
      
      if (!periodSessions) {
        const sessionsSnapshot = await firebase.firestore().collection('sessions_all')
          .where('lecFbId', '==', myId)
          .where('year', '==', yearInt)
          .where('semester', '==', semInt)
          .get();
        
        periodSessions = sessionsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        cachedSessions.set(sessionsCacheKey, periodSessions);
        setTimeout(() => cachedSessions.delete(sessionsCacheKey), 60000);
      }
      
      const enrollmentsCacheKey = `enrollments_${myId}_${yearInt}_${semInt}`;
      let periodEnrollments = cachedEnrollments.get(enrollmentsCacheKey);
      
      if (!periodEnrollments) {
        const enrollmentsSnapshot = await firebase.firestore().collection('enrollments')
          .where('lecId', '==', myId)
          .where('year', '==', yearInt)
          .where('semester', '==', semInt)
          .get();
        
        periodEnrollments = enrollmentsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        cachedEnrollments.set(enrollmentsCacheKey, periodEnrollments);
        setTimeout(() => cachedEnrollments.delete(enrollmentsCacheKey), 120000);
      }
      
      let html = `<div class="courses-grid">`;
      
      for (const course of periodCourses) {
        const courseSessions = periodSessions.filter(s => s.courseCode === course.code);
        const sessionCount = courseSessions.length;
        
        const courseEnrollments = periodEnrollments.filter(e => e.courseCode === course.code);
        const studentCount = courseEnrollments.length;
        
        let totalCheckins = 0;
        for (const session of courseSessions) {
          totalCheckins += session.totalCheckins || 0;
        }
        
        const totalPossibleCheckins = sessionCount * studentCount;
        const avgAttendance = totalPossibleCheckins > 0 
          ? Math.round((totalCheckins / totalPossibleCheckins) * 100) 
          : 0;
        
        const hasActiveSession = courseSessions.some(s => s.active === true);
        
        const sessionCountDisplay = sessionCount === 0 
          ? '<span style="background: var(--danger); color: white; padding: 4px 12px; border-radius: 20px; font-size: 12px;">0 sessions</span>'
          : `<span style="background: var(--teal); color: white; padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: bold;"><i class="fas fa-chart-bar" style="margin-right: 5px;"></i> ${sessionCount} session${sessionCount !== 1 ? 's' : ''}</span>`;
        
        html += `
          <div class="course-card" style="border-left: 4px solid ${sessionCount > 0 ? 'var(--teal)' : 'var(--danger)'};">
            <div class="course-header" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px;">
              <span class="course-code" style="font-size: 18px; font-weight: 700; color: var(--ug);"><i class="fas fa-book"></i> ${core().escapeHtml(course.code)}</span>
              ${sessionCountDisplay}
            </div>
            <div class="course-name" style="font-size: 15px; margin-bottom: 12px;">${core().escapeHtml(course.name)}</div>
            <div class="course-stats" style="display: flex; flex-wrap: wrap; gap: 16px; margin-bottom: 12px;">
              <span><i class="fas fa-users" style="color: var(--ug);"></i> <strong>${studentCount}</strong> students enrolled</span>
              <span><i class="fas fa-chart-line" style="color: var(--ug);"></i> <strong>${avgAttendance}%</strong> avg attendance</span>
              ${hasActiveSession ? '<span style="color: var(--teal);"><i class="fas fa-play-circle"></i> Active session</span>' : ''}
            </div>
            <div class="progress-bar" style="margin: 12px 0; height: 6px; background: var(--surface2); border-radius: 4px;">
              <div class="progress-fill" style="width: ${avgAttendance}%; background: ${avgAttendance >= 75 ? 'var(--teal)' : 'var(--danger)'}; height: 6px; border-radius: 4px;"></div>
            </div>
            <div class="course-buttons" style="display: flex; gap: 10px; margin-top: 12px;">
              <button class="btn btn-ug btn-sm" onclick="SESSION_SESSIONS.showStartSessionPage('${course.code}', '${core().escapeHtml(course.name).replace(/'/g, "\\'")}', ${course.year}, ${course.semester})" style="flex: 1;"><i class="fas fa-play"></i> Start Session</button>
              <button class="btn btn-outline btn-sm" onclick="SESSION_COURSES.editCourse('${course.code}', '${core().escapeHtml(course.name).replace(/'/g, "\\'")}', ${course.year}, ${course.semester})" style="flex: 1;"><i class="fas fa-edit"></i> Edit</button>
            </div>
          </div>
        `;
      }
      html += `</div>`;
      container.innerHTML = html;
      
    } catch(err) {
      console.error('[COURSES] View courses error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${core().escapeHtml(err.message)}</div>`;
    }
  }
  
  async function loadCourses() {
    const container = document.getElementById('active-courses-list');
    if (!container) return;
    
    const myId = await core().getCurrentLecturerId();
    const availableYears = core().getAvailableYears();
    const currentYear = new Date().getFullYear();
    
    container.innerHTML = `
      <div class="filter-bar" style="margin-bottom: 20px; flex-wrap: wrap;">
        <div style="min-width: 120px;">
          <label class="fl"><i class="fas fa-calendar-alt"></i> Academic Year</label>
          <select id="course-year" class="fi">
            <option value="">Select Year</option>
            ${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </div>
        <div style="min-width: 120px;">
          <label class="fl"><i class="fas fa-layer-group"></i> Semester</label>
          <select id="course-semester" class="fi">
            <option value="">Select Semester</option>
            <option value="1">First Semester</option>
            <option value="2">Second Semester</option>
          </select>
        </div>
        <div>
          <button class="btn btn-ug" onclick="SESSION_COURSES.loadCoursesManagement()"><i class="fas fa-search"></i> Load Courses</button>
        </div>
      </div>
      <div id="active-courses-list-container"><div class="att-empty"><i class="fas fa-inbox"></i> Select Year and Semester to view courses</div></div>
      <div id="archived-courses-list" style="margin-top: 20px;"><h3><i class="fas fa-archive"></i> Archived Courses</h3><div class="att-empty">Select Year and Semester to view archived courses</div></div>
    `;
  }
  
  function _renderCourseLists(activeCourses, archivedCourses, activeContainer, archivedContainer) {
    activeCourses.sort((a,b) => (a.code||"").localeCompare(b.code||""));
    archivedCourses.sort((a,b) => (a.code||"").localeCompare(b.code||""));

    if (!activeContainer) return;
    if (activeCourses.length === 0) {
      activeContainer.innerHTML = '<div class="no-rec"><i class="fas fa-inbox"></i> No active courses found for this period.</div>';
    } else {
      activeContainer.innerHTML = `<div class="courses-grid">${activeCourses.map(c => `
        <div class="course-card">
          <div class="course-header">
            <span class="course-code"><i class="fas fa-book"></i> ${core().escapeHtml(c.code)}</span>
            <span class="badge" style="background: var(--teal);"><i class="fas fa-check-circle"></i> Active</span>
          </div>
          <div class="course-name">${core().escapeHtml(c.name)}</div>
          <div class="course-stats">
            <span><i class="fas fa-users"></i> ${c.enrolledCount || 0} enrolled</span>
            <span><i class="fas fa-layer-group"></i> Sem ${c.semester || "—"}</span>
          </div>
          <div class="course-buttons">
            <button class="btn btn-warning btn-sm" onclick="SESSION_COURSES.disableCourse('${c.code}', ${c.year}, ${c.semester})"><i class="fas fa-archive"></i> Archive Course</button>
          </div>
        </div>
      `).join("")}</div>`;
    }

    if (archivedContainer) {
      if (archivedCourses.length === 0) {
        archivedContainer.innerHTML = '<div class="no-rec"><i class="fas fa-inbox"></i> No archived courses for this period.</div>';
      } else {
        archivedContainer.innerHTML = `<h3><i class="fas fa-archive"></i> Archived Courses</h3><div class="courses-grid">${archivedCourses.map(c => `
          <div class="course-card" style="opacity: 0.85;">
            <div class="course-header">
              <span class="course-code"><i class="fas fa-archive"></i> ${core().escapeHtml(c.code)}</span>
              <span class="badge" style="background: var(--danger);"><i class="fas fa-archive"></i> Archived</span>
            </div>
            <div class="course-name">${core().escapeHtml(c.name)}</div>
            <div class="course-buttons">
              <button class="btn btn-teal btn-sm" onclick="SESSION_COURSES.enableCourse('${c.code}', ${c.year}, ${c.semester})"><i class="fas fa-undo-alt"></i> Restore Course</button>
            </div>
          </div>
        `).join("")}</div>`;
      }
    }
  }

  async function loadCoursesManagement() {
    const year = document.getElementById('course-year')?.value;
    const semester = document.getElementById('course-semester')?.value;
    const activeContainer = document.getElementById('active-courses-list-container');
    const archivedContainer = document.getElementById('archived-courses-list');
    
    if (!year || !semester) {
      await MODAL.alert('Missing Info', '<i class="fas fa-exclamation-triangle"></i> Please select both Year and Semester.');
      return;
    }
    
    activeContainer.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading courses...</div>';
    if (archivedContainer) archivedContainer.innerHTML = '<div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading...</div>';
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      // Cancel previous listener before starting a new one (year/semester changed)
      if (coursesUnsubscribe) { coursesUnsubscribe(); coursesUnsubscribe = null; }

      const yearInt = parseInt(year);
      const semInt = parseInt(semester);

      // Helper: renders both active and archived lists from a snapshot
      function renderFromSnapshot(snapshot) {
        const activeCourses = [];
        const archivedCourses = [];
        snapshot.forEach(doc => {
          const course = doc.data();
          if (course.year === yearInt && course.semester === semInt) {
            if (course.active === true || course.active === undefined) {
              activeCourses.push({ id: doc.id, ...course });
            } else {
              archivedCourses.push({ id: doc.id, ...course });
            }
          }
        });
        return { activeCourses, archivedCourses };
      }

      // Use onSnapshot so the list updates live when courses are added/archived
      await new Promise((resolve, reject) => {
        let firstRun = true;
        coursesUnsubscribe = firebase.firestore().collection('courses')
          .where('lecId', '==', myId)
          .onSnapshot(snapshot => {
            const { activeCourses, archivedCourses } = renderFromSnapshot(snapshot);
            // Render will happen below; reuse existing render logic
            _renderCourseLists(activeCourses, archivedCourses, activeContainer, archivedContainer);
            if (firstRun) { firstRun = false; resolve(); }
          }, err => {
            console.warn('[COURSES] listener error:', err.message);
            if (firstRun) reject(err);
          });
      });

      // courses rendered inline by the listener above — skip the old render block
      return;
      // ↓ dead code kept for reference, never reached
      const activeCourses = [];
      const archivedCourses = [];
      const coursesSnapshot = { forEach: () => {} }; // stub

      
      activeCourses.sort((a,b) => a.code.localeCompare(b.code));
      archivedCourses.sort((a,b) => a.code.localeCompare(b.code));
      
      if (activeCourses.length === 0) {
        activeContainer.innerHTML = '<div class="no-rec"><i class="fas fa-inbox"></i> No active courses found for this period.</div>';
      } else {
        activeContainer.innerHTML = `<div class="courses-grid">${activeCourses.map(c => `
          <div class="course-card">
            <div class="course-header">
              <span class="course-code"><i class="fas fa-book"></i> ${core().escapeHtml(c.code)}</span>
              <span class="badge" style="background: var(--teal);"><i class="fas fa-check-circle"></i> Active</span>
            </div>
            <div class="course-name">${core().escapeHtml(c.name)}</div>
            <div class="course-buttons">
              <button class="btn btn-warning btn-sm" onclick="SESSION_COURSES.disableCourse('${c.code}', ${c.year}, ${c.semester})"><i class="fas fa-archive"></i> Archive Course</button>
            </div>
          </div>
        `).join('')}</div>`;
      }
      
      if (archivedContainer) {
        if (archivedCourses.length === 0) {
          archivedContainer.innerHTML = '<div class="no-rec"><i class="fas fa-inbox"></i> No archived courses for this period.</div>';
        } else {
          archivedContainer.innerHTML = `<div class="courses-grid">${archivedCourses.map(c => `
            <div class="course-card" style="opacity: 0.85;">
              <div class="course-header">
                <span class="course-code"><i class="fas fa-archive"></i> ${core().escapeHtml(c.code)}</span>
                <span class="badge" style="background: var(--danger);"><i class="fas fa-archive"></i> Archived</span>
              </div>
              <div class="course-name">${core().escapeHtml(c.name)}</div>
              <div class="course-buttons">
                <button class="btn btn-teal btn-sm" onclick="SESSION_COURSES.enableCourse('${c.code}', ${c.year}, ${c.semester})"><i class="fas fa-undo-alt"></i> Restore Course</button>
              </div>
            </div>
          `).join('')}</div>`;
        }
      }
    } catch(err) {
      console.error('Load courses error:', err);
      activeContainer.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${core().escapeHtml(err.message)}</div>`;
    }
  }
  
  async function disableCourse(courseCode, year, semester) {
    const confirmed = await MODAL.confirm('Archive Course', `<i class="fas fa-archive"></i> Archive ${courseCode}?`, { confirmLabel: 'Yes, Archive', confirmCls: 'btn-warning' });
    if (!confirmed) return;
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      const coursesSnapshot = await firebase.firestore().collection('courses')
        .where('lecId', '==', myId)
        .where('code', '==', courseCode)
        .where('year', '==', year)
        .where('semester', '==', semester)
        .limit(1)
        .get();
      
      if (!coursesSnapshot.empty) {
        const courseDoc = coursesSnapshot.docs[0];
        await courseDoc.ref.update({ 
          active: false,
          disabledAt: Date.now(),
          status: 'archived'
        });
      }
      
      const cacheKey = `courses_${myId}_${year}_${semester}`;
      cachedCourses.delete(cacheKey);
      
      await MODAL.success('Course Archived', `<i class="fas fa-check-circle"></i> ${courseCode} has been archived.`);
      await loadCoursesManagement();
      await viewCoursesGrid();
      await refreshStats();
      
    } catch(err) {
      await MODAL.error('Error', err.message);
    }
  }
  
  async function enableCourse(courseCode, year, semester) {
    const confirmed = await MODAL.confirm('Restore Course', `<i class="fas fa-undo-alt"></i> Restore ${courseCode}?`, { confirmLabel: 'Yes, Restore', confirmCls: 'btn-teal' });
    if (!confirmed) return;
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      const coursesSnapshot = await firebase.firestore().collection('courses')
        .where('lecId', '==', myId)
        .where('code', '==', courseCode)
        .where('year', '==', year)
        .where('semester', '==', semester)
        .limit(1)
        .get();
      
      if (!coursesSnapshot.empty) {
        const courseDoc = coursesSnapshot.docs[0];
        await courseDoc.ref.update({ 
          active: true,
          enabledAt: Date.now(),
          status: 'active'
        });
      }
      
      const cacheKey = `courses_${myId}_${year}_${semester}`;
      cachedCourses.delete(cacheKey);
      
      await MODAL.success('Course Restored', `<i class="fas fa-check-circle"></i> ${courseCode} is now active.`);
      await loadCoursesManagement();
      await viewCoursesGrid();
      await refreshStats();
      
    } catch(err) {
      await MODAL.error('Error', err.message);
    }
  }
  
  async function editCourse(courseCode, currentName, year, semester) {
    const newName = await MODAL.prompt('Edit Course Name', `<i class="fas fa-edit"></i> Edit name for ${courseCode}:`, { icon: '<i class="fas fa-pen"></i>', placeholder: 'Course name', defVal: currentName });
    if (!newName || newName === currentName) return;
    
    try {
      const myId = await core().getCurrentLecturerId();
      if (!myId) throw new Error('Unable to identify lecturer');
      
      const coursesSnapshot = await firebase.firestore().collection('courses')
        .where('lecId', '==', myId)
        .where('code', '==', courseCode)
        .where('year', '==', year)
        .where('semester', '==', semester)
        .limit(1)
        .get();
      
      if (!coursesSnapshot.empty) {
        const courseDoc = coursesSnapshot.docs[0];
        await courseDoc.ref.update({ 
          name: newName,
          updatedAt: Date.now()
        });
      }
      
      const cacheKey = `courses_${myId}_${year}_${semester}`;
      cachedCourses.delete(cacheKey);
      
      await MODAL.success('Course Updated', `<i class="fas fa-check-circle"></i> ${courseCode} name has been changed.`);
      await viewCoursesGrid();
      
    } catch(err) {
      await MODAL.error('Error', err.message);
    }
  }
  
  function showAddCourse() {
    const section = document.getElementById('add-course-section');
    if (!section) return;
    
    const currentYear = new Date().getFullYear();
    const availableYears = core().getAvailableYears();
    
    section.style.display = 'block';
    section.innerHTML = `
      <div class="inner-panel">
        <h3><i class="fas fa-plus-circle"></i> Add New Course</h3>
        <div class="two-col">
          <div class="field">
            <label class="fl"><i class="fas fa-code"></i> Course Code</label>
            <input type="text" id="new-course-code" class="fi" placeholder="e.g., STAT111" oninput="this.value = this.value.toUpperCase()"/>
          </div>
          <div class="field">
            <label class="fl"><i class="fas fa-book"></i> Course Name</label>
            <input type="text" id="new-course-name" class="fi" placeholder="e.g., Introduction to Statistics"/>
          </div>
        </div>
        <div class="two-col">
          <div class="field">
            <label class="fl"><i class="fas fa-calendar-alt"></i> Academic Year</label>
            <select id="new-course-year" class="fi">
              <option value="">Select Year</option>
              ${availableYears.map(y => `<option value="${y}" ${y === currentYear ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="fl"><i class="fas fa-layer-group"></i> Semester</label>
            <select id="new-course-semester" class="fi">
              <option value="1">First Semester</option>
              <option value="2">Second Semester</option>
            </select>
          </div>
        </div>
        <button class="btn btn-ug" onclick="SESSION_COURSES.addNewCourse()"><i class="fas fa-save"></i> Create Course</button>
        <button class="btn btn-secondary" onclick="SESSION_COURSES.hideAddCourse()"><i class="fas fa-times"></i> Cancel</button>
      </div>
    `;
  }
  
  function hideAddCourse() {
    const section = document.getElementById('add-course-section');
    if (section) section.style.display = 'none';
  }
  
  async function addNewCourse() {
    const code = document.getElementById('new-course-code')?.value.trim().toUpperCase();
    const name = document.getElementById('new-course-name')?.value.trim();
    const year = document.getElementById('new-course-year')?.value;
    const semester = document.getElementById('new-course-semester')?.value;
    
    if (!code || !name) {
      await MODAL.alert('Missing Info', '<i class="fas fa-exclamation-triangle"></i> Please enter course code and name.');
      return;
    }
    if (!year || !semester) {
      await MODAL.alert('Missing Info', '<i class="fas fa-exclamation-triangle"></i> Please select Academic Year and Semester.');
      return;
    }
    
    const yearInt = parseInt(year);
    const semInt = parseInt(semester);
    
    const addBtn = document.querySelector('#add-course-section .btn-ug');
    if (addBtn) UI.btnLoad(addBtn.id || 'add-course-btn', true);
    
    try {
      const user = firebase.auth().currentUser;
      if (!user) throw new Error('Not logged in');
      
      const lecSnapshot = await firebase.firestore().collection('lecs').where('email', '==', user.email).limit(1).get();
      let myId = null;
      
      if (!lecSnapshot.empty) {
        myId = lecSnapshot.docs[0].id;
      }
      
      if (!myId) {
        throw new Error('Could not identify your lecturer account');
      }
      
      const coursesSnapshot = await firebase.firestore().collection('courses')
        .where('lecId', '==', myId)
        .where('code', '==', code)
        .where('year', '==', yearInt)
        .where('semester', '==', semInt)
        .limit(1)
        .get();
      
      if (!coursesSnapshot.empty) {
        await MODAL.alert('Course Exists', `<i class="fas fa-exclamation-triangle"></i> Course ${code} already exists for ${yearInt} Semester ${semInt === 1 ? 'First' : 'Second'}.`);
        if (addBtn) UI.btnLoad(addBtn.id, false, 'Create Course');
        return;
      }
      
      const courseData = {
        code: code,
        name: name,
        year: yearInt,
        semester: semInt,
        active: true,
        status: 'active',
        createdAt: Date.now(),
        lecId: myId,
        lecEmail: user.email
      };
      
      const courseId = `${myId}_${code}_${yearInt}_${semInt}`;
      await firebase.firestore().collection('courses').doc(courseId).set(courseData);
      
      const cacheKey = `courses_${myId}_${yearInt}_${semInt}`;
      cachedCourses.delete(cacheKey);
      
      await MODAL.success('Course Created', `<i class="fas fa-check-circle"></i> ${code} - ${name} has been added.`);
      hideAddCourse();
      await viewCoursesGrid();
      await refreshStats();
      
    } catch(err) {
      console.error('[COURSES] Add course error:', err);
      await MODAL.error('Error', err.message || 'Failed to add course. Please try again.');
    } finally {
      if (addBtn) UI.btnLoad(addBtn.id, false, 'Create Course');
    }
  }
  
  function clearCaches() {
    cachedCourses.clear();
    cachedSessions.clear();
    cachedEnrollments.clear();
    cachedStats = null;
    if (coursesUnsubscribe) { coursesUnsubscribe(); coursesUnsubscribe = null; }
    console.log('[COURSES] All caches cleared');
  }
  
  return {
    loadDashboardStats,
    loadMyCoursesGrid,
    viewCoursesGrid,
    loadCourses,
    loadCoursesManagement,
    disableCourse,
    enableCourse,
    editCourse,
    showAddCourse,
    hideAddCourse,
    addNewCourse,
    clearCaches,
    refreshStats
  };
})();

window.SESSION_COURSES = SESSION_COURSES;
console.log('[SESSION_COURSES] Module loaded with correct calculations');
