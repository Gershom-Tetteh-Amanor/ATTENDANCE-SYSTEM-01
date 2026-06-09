/* student-overview.js — Complete Student Dashboard Overview with Correct Calculations */
'use strict';

const STUDENT_OVERVIEW = (() => {
  const core = () => window.STUDENT_CORE;
  
  // Cache configuration
  let cachedOverviewData = null;
  let lastOverviewFetch = 0;
  const OVERVIEW_CACHE_TTL = 30000;
  
  // Loading state
  let isLoading = false;
  let currentLoadPromise = null;
  
  // ==================== HELPER FUNCTIONS ====================
  
  function getCurrentStudent() {
    const student = core().getCurrentStudentSync();
    if (!student) {
      console.warn('[STUDENT_OVERVIEW] No student in sync cache');
    }
    return student;
  }
  
  function formatDate(timestamp) {
    if (!timestamp) return '—';
    try {
      if (typeof timestamp === 'object' && timestamp !== null && typeof timestamp.toDate === 'function') {
        return timestamp.toDate().toLocaleDateString();
      }
      if (timestamp instanceof Date) {
        return timestamp.toLocaleDateString();
      }
      if (typeof timestamp === 'number') {
        return new Date(timestamp).toLocaleDateString();
      }
      return '—';
    } catch(e) {
      return '—';
    }
  }
  
  function formatTime(timestamp) {
    if (!timestamp) return '—';
    try {
      if (typeof timestamp === 'object' && timestamp !== null && typeof timestamp.toDate === 'function') {
        return timestamp.toDate().toLocaleTimeString();
      }
      if (timestamp instanceof Date) {
        return timestamp.toLocaleTimeString();
      }
      if (typeof timestamp === 'number') {
        return new Date(timestamp).toLocaleTimeString();
      }
      return '—';
    } catch(e) {
      return '—';
    }
  }
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  function getAttendanceStatus(percentage) {
    const minAttendance = getGlobalMinAttendance();
    if (percentage >= 80) {
      return { class: 'excellent', text: 'Excellent', color: '#10b981', icon: '<i class="fas fa-award"></i>' };
    } else if (percentage >= minAttendance) {
      return { class: 'good', text: 'Good Standing', color: '#10b981', icon: '<i class="fas fa-check-circle"></i>' };
    } else if (percentage >= 60) {
      return { class: 'warning', text: 'At Risk', color: '#f59e0b', icon: '<i class="fas fa-exclamation-triangle"></i>' };
    } else {
      return { class: 'danger', text: 'Critical', color: '#ef4444', icon: '<i class="fas fa-times-circle"></i>' };
    }
  }
  
  function getGlobalMinAttendance() {
    const saved = localStorage.getItem('global_min_attendance_percentage');
    if (saved && !isNaN(parseInt(saved))) {
      return parseInt(saved);
    }
    return 75;
  }
  
  async function fetchGlobalMinAttendance() {
    try {
      const minDoc = await firebase.firestore().collection('settings').doc('minAttendance').get();
      if (minDoc.exists && minDoc.data().value) {
        const value = parseInt(minDoc.data().value);
        localStorage.setItem('global_min_attendance_percentage', value);
        return value;
      }
    } catch(e) {
      console.warn('[OVERVIEW] Could not fetch min attendance:', e);
    }
    return getGlobalMinAttendance();
  }
  
  function calculateOverallPercentage(courses) {
    let totalSessions = 0;
    let totalAttended = 0;
    for (const course of courses) {
      totalSessions += course.totalSessions || 0;
      totalAttended += course.attendedSessions || 0;
    }
    return totalSessions > 0 ? Math.round((totalAttended / totalSessions) * 100) : 0;
  }
  
  // ==================== SKELETON LOADER ====================
  
  function showSkeletonLoader(container) {
    if (!container) return;
    container.innerHTML = `
      <div class="stats-grid" style="margin-bottom: 20px;">
        <div class="stat-card"><div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div><div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div></div>
        <div class="stat-card"><div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div><div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div></div>
        <div class="stat-card"><div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div><div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div></div>
        <div class="stat-card"><div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div><div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div></div>
      </div>
      <div class="dash-section"><div class="skeleton" style="height: 200px; margin-bottom: 20px;"></div></div>
      <div class="dash-section"><div class="skeleton" style="height: 200px; margin-bottom: 20px;"></div></div>
      <div class="dash-section"><div class="skeleton" style="height: 300px;"></div></div>
    `;
  }
  
  function showEmptyState(container, message) {
    if (!container) return;
    container.innerHTML = `
      <div class="inner-panel" style="text-align: center; padding: 40px;">
        <div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-book-open"></i></div>
        <h3>No Courses Found</h3>
        <p>${message}</p>
        <p class="note">When you check in to a session, your courses will appear here.</p>
        <button class="btn btn-ug btn-sm" onclick="STUDENT_MAIN.switchTab('calendar')" style="margin-top: 15px;">
          <i class="fas fa-calendar-alt"></i> View Schedule
        </button>
      </div>
    `;
  }
  
  // ==================== GET UPCOMING SESSIONS FROM TIMETABLE ====================
  
  function getUpcomingSessionsFromTimetable() {
    const now = new Date();
    const currentDay = core().getCurrentDay();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const upcomingSessions = [];
    const timetable = core().state.timetable || [];
    
    for (const entry of timetable) {
      if (entry.day !== currentDay) continue;
      const entryStartMinutes = core().timeToMinutes(entry.startTime);
      const minutesUntil = entryStartMinutes - currentMinutes;
      
      if (minutesUntil > 0 && minutesUntil <= 30) {
        upcomingSessions.push({
          ...entry,
          minutesUntil: minutesUntil,
          startTimeFormatted: core().formatTime12(entry.startTime),
          endTimeFormatted: core().formatTime12(entry.endTime)
        });
      }
    }
    
    upcomingSessions.sort((a, b) => a.minutesUntil - b.minutesUntil);
    return upcomingSessions;
  }
  
  // ==================== GET ALL SESSIONS FOR CURRENT PERIOD ====================
  
  async function getAllSessionsForCurrentPeriod() {
    const periodCourses = getCoursesForCurrentPeriod();
    const enrolledKeys = new Set(periodCourses.map(c => core().getCourseKey(c.courseCode, c.lecId)));
    
    const allSessions = await firebase.firestore().collection('sessions_all').get();
    const sessions = [];
    
    for (const doc of allSessions.docs) {
      const session = doc.data();
      const sessionKey = core().getCourseKey(session.courseCode, session.lecFbId);
      if (enrolledKeys.has(sessionKey) && 
          session.year === core().state.currentSelectedYear && 
          session.semester === core().state.currentSelectedSemester) {
        
        let attended = false;
        let myRecord = null;
        
        const recordsSnapshot = await doc.ref.collection('records')
          .where('studentId', '==', core().state.currentStudent.studentId)
          .limit(1)
          .get();
        
        if (!recordsSnapshot.empty) {
          attended = true;
          myRecord = recordsSnapshot.docs[0].data();
        }
        
        sessions.push({ 
          id: doc.id,
          ...session, 
          attended, 
          myRecord 
        });
      }
    }
    
    return sessions;
  }
  
  // ==================== LOAD OVERVIEW DATA ====================
  
  async function loadOverviewData(forceRefresh = false) {
    const currentStudent = getCurrentStudent();
    if (!currentStudent) {
      console.log('[STUDENT_OVERVIEW] No student logged in');
      return null;
    }
    
    if (isLoading && currentLoadPromise) {
      console.log('[STUDENT_OVERVIEW] Already loading, returning existing promise');
      return currentLoadPromise;
    }
    
    const now = Date.now();
    if (!forceRefresh && cachedOverviewData && (now - lastOverviewFetch) < OVERVIEW_CACHE_TTL) {
      console.log('[STUDENT_OVERVIEW] Using cached overview data');
      return cachedOverviewData;
    }
    
    isLoading = true;
    const startTime = performance.now();
    
    currentLoadPromise = (async () => {
      const year = core().state.currentSelectedYear;
      const semester = core().state.currentSelectedSemester;
      
      console.log('[STUDENT_OVERVIEW] Loading fresh overview data for:', currentStudent.studentId, year, semester);
      
      try {
        // Get enrollments for this period
        const enrollmentsSnapshot = await firebase.firestore()
          .collection('enrollments')
          .where('studentId', '==', currentStudent.studentId)
          .where('year', '==', year)
          .where('semester', '==', semester)
          .get();
        
        console.log('[DEBUG] Enrollments found:', enrollmentsSnapshot.size);
        
        const enrollments = [];
        for (const doc of enrollmentsSnapshot.docs) {
          const enrollment = doc.data();
          enrollments.push({
            id: doc.id,
            courseCode: enrollment.courseCode,
            courseName: enrollment.courseName,
            lecId: enrollment.lecId,
            year: enrollment.year,
            semester: enrollment.semester,
            lecturerName: enrollment.lecturerName || '—'
          });
        }
        
        if (enrollments.length === 0) {
          console.log('[DEBUG] No enrollments found for this period');
          isLoading = false;
          currentLoadPromise = null;
          return { courses: [], totalCourses: 0, totalSessions: 0, totalCheckins: 0, overallPercentage: 0, overallStatus: { color: '#666', icon: '', text: '' }, criticalCount: 0, warningCount: 0, goodCount: 0, activeSessions: [] };
        }
        
        // Get all sessions for this period
        const allSessionsSnapshot = await firebase.firestore()
          .collection('sessions_all')
          .where('year', '==', year)
          .where('semester', '==', semester)
          .get();
        
        console.log('[DEBUG] Total sessions in period:', allSessionsSnapshot.size);
        
        // Group sessions by course
        const courseSessionMap = new Map();
        for (const doc of allSessionsSnapshot.docs) {
          const session = doc.data();
          const key = `${session.courseCode}_${session.lecFbId}`;
          if (!courseSessionMap.has(key)) {
            courseSessionMap.set(key, []);
          }
          courseSessionMap.get(key).push({ id: doc.id, ...session });
        }
        
        // Get attendance summaries or calculate manually
        const summariesSnapshot = await firebase.firestore()
          .collection('attendance_summaries')
          .where('studentId', '==', currentStudent.studentId)
          .where('year', '==', year)
          .where('semester', '==', semester)
          .get();
        
        const summaryMap = new Map();
        for (const doc of summariesSnapshot.docs) {
          const summary = doc.data();
          summaryMap.set(`${summary.courseCode}_${summary.lecId || ''}`, summary);
        }
        
        const courses = [];
        let totalSessionsAll = 0;
        let totalCheckinsAll = 0;
        
        for (const enrollment of enrollments) {
          const sessions = courseSessionMap.get(`${enrollment.courseCode}_${enrollment.lecId}`) || [];
          const totalSessions = sessions.length;
          totalSessionsAll += totalSessions;
          
          let attendedSessions = 0;
          let lastCheckIn = null;
          
          // Check if student attended each session
          for (const session of sessions) {
            const checkinSnapshot = await firebase.firestore()
              .collection('sessions_all')
              .doc(session.id)
              .collection('checkins')
              .doc(currentStudent.studentId)
              .get();
            
            if (checkinSnapshot.exists) {
              attendedSessions++;
              totalCheckinsAll++;
              const checkinData = checkinSnapshot.data();
              if (checkinData.checkedAt && (!lastCheckIn || checkinData.checkedAt > lastCheckIn)) {
                lastCheckIn = checkinData.checkedAt;
              }
            }
          }
          
          const attendancePercentage = totalSessions > 0 ? Math.round((attendedSessions / totalSessions) * 100) : 0;
          const status = getAttendanceStatus(attendancePercentage);
          
          // Check if there's an active session for this course
          let hasActiveSession = false;
          for (const session of sessions) {
            if (session.active === true && session.expiresAt > Date.now()) {
              hasActiveSession = true;
              break;
            }
          }
          
          courses.push({
            courseCode: enrollment.courseCode,
            courseName: enrollment.courseName,
            lecturerName: enrollment.lecturerName,
            lecId: enrollment.lecId,
            attendedSessions: attendedSessions,
            totalSessions: totalSessions,
            attendancePercentage: attendancePercentage,
            lastCheckIn: lastCheckIn,
            status: status,
            year: enrollment.year,
            semester: enrollment.semester,
            hasActiveSession: hasActiveSession
          });
        }
        
        // Calculate overall stats
        const totalCourses = courses.length;
        const totalSessions = totalSessionsAll;
        const totalCheckins = totalCheckinsAll;
        const overallPercentage = totalSessions > 0 ? Math.round((totalCheckins / totalSessions) * 100) : 0;
        const overallStatus = getAttendanceStatus(overallPercentage);
        
        // Count statuses
        const criticalCount = courses.filter(c => c.status?.class === 'danger').length;
        const warningCount = courses.filter(c => c.status?.class === 'warning').length;
        const goodCount = courses.filter(c => c.status?.class === 'good' || c.status?.class === 'excellent').length;
        
        // Get active sessions
        const activeSessionsList = [];
        const activeSessionsSnapshot = await firebase.firestore().collection('active_sessions').get();
        for (const doc of activeSessionsSnapshot.docs) {
          const session = doc.data();
          if (session.expiresAt > Date.now()) {
            const isEnrolled = courses.some(c => c.courseCode === session.courseCode);
            if (isEnrolled) {
              activeSessionsList.push({
                id: session.id,
                courseCode: session.courseCode,
                expiresAt: session.expiresAt
              });
            }
          }
        }
        
        console.log('[DEBUG] Total Sessions Held:', totalSessions);
        console.log('[DEBUG] Total Check-ins:', totalCheckins);
        console.log('[DEBUG] Overall Percentage:', overallPercentage);
        
        const overviewData = {
          courses: courses,
          totalCourses: totalCourses,
          totalSessions: totalSessions,
          totalCheckins: totalCheckins,
          overallPercentage: overallPercentage,
          overallStatus: overallStatus,
          criticalCount: criticalCount,
          warningCount: warningCount,
          goodCount: goodCount,
          activeSessions: activeSessionsList,
          lastUpdated: Date.now()
        };
        
        cachedOverviewData = overviewData;
        lastOverviewFetch = Date.now();
        
        console.log('[STUDENT_OVERVIEW] Loaded', courses.length, 'courses in', performance.now() - startTime, 'ms');
        return overviewData;
        
      } catch (err) {
        console.error('[STUDENT_OVERVIEW] Error loading overview:', err);
        return null;
      } finally {
        isLoading = false;
        currentLoadPromise = null;
      }
    })();
    
    return currentLoadPromise;
  }
  
  // ==================== RENDER OVERVIEW ====================
  
  async function renderOverview() {
    const container = document.getElementById('overview-view');
    if (!container) return;
    
    const currentStudent = getCurrentStudent();
    if (!currentStudent) {
      container.innerHTML = `
        <div class="inner-panel" style="text-align: center; padding: 40px;">
          <div style="font-size: 48px; margin-bottom: 15px;"><i class="fas fa-user-graduate"></i></div>
          <h3>Please Log In</h3>
          <p>You need to log in to view your attendance dashboard.</p>
          <button class="btn btn-ug" onclick="APP.goToLanding()">Go to Login</button>
        </div>
      `;
      return;
    }
    
    showSkeletonLoader(container);
    
    if (core().state.enrolledCourses.length === 0) {
      await loadStudentData();
    }
    
    // Get fresh min attendance from Firestore
    const minAttendance = await fetchGlobalMinAttendance();
    
    const overviewData = await loadOverviewData(true);
    
    if (!overviewData || overviewData.courses.length === 0) {
      showEmptyState(container, 'No attendance records found. Check in to a session first.');
      return;
    }
    
    const overallStatus = overviewData.overallStatus;
    const year = core().state.currentSelectedYear;
    const semester = core().state.currentSelectedSemester;
    
    // Get available periods for dropdown
    const availablePeriods = [...new Set(core().state.enrolledCourses.map(c => `${c.year}_${c.semester}`))]
      .sort((a, b) => {
        const [yearA, semA] = a.split('_');
        const [yearB, semB] = b.split('_');
        if (yearA !== yearB) return yearB - yearA;
        return semB - semA;
      });
    
    let periodsHtml = '';
    if (availablePeriods.length > 0) {
      periodsHtml = availablePeriods.map(p => {
        const [pYear, pSemester] = p.split('_');
        return '<option value="' + p + '" ' + (parseInt(pYear) === core().state.currentSelectedYear && parseInt(pSemester) === core().state.currentSelectedSemester ? 'selected' : '') + '>' +
          pYear + ' - ' + (pSemester === '1' ? 'First Semester' : 'Second Semester') +
        '</option>';
      }).join('');
    } else {
      const availableYears = core().getAvailableYears();
      const currentYear = new Date().getFullYear();
      periodsHtml = availableYears.map(y => `
        <option value="${y}_1" ${y === core().state.currentSelectedYear && core().state.currentSelectedSemester === 1 ? 'selected' : ''}>${y} - First Semester</option>
        <option value="${y}_2" ${y === core().state.currentSelectedYear && core().state.currentSelectedSemester === 2 ? 'selected' : ''}>${y} - Second Semester</option>
      `).join('');
    }
    
    // Get upcoming sessions from timetable
    const upcomingTimetableSessions = getUpcomingSessionsFromTimetable();
    
    // Sort courses by status (critical first)
    const sortedCourses = [...overviewData.courses].sort((a, b) => {
      const order = { danger: 0, warning: 1, good: 2, excellent: 3 };
      const aStatus = a.status?.class || 'good';
      const bStatus = b.status?.class || 'good';
      return (order[aStatus] || 2) - (order[bStatus] || 2);
    });
    
    // Build courses grid HTML
    let coursesHtml = '<div class="courses-grid" style="grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px;">';
    
    for (const course of sortedCourses) {
      const status = course.status;
      const progressColor = status?.color || 'var(--teal)';
      
      coursesHtml += `
        <div class="course-card" style="border-left: 4px solid ${progressColor};">
          <div class="course-header">
            <span class="course-code"><i class="fas fa-book"></i> ${escapeHtml(course.courseCode)}</span>
            <span class="badge" style="background: ${progressColor};">${status?.icon || '<i class="fas fa-chart-line"></i>'} ${course.attendancePercentage}%</span>
          </div>
          <div class="course-name">${escapeHtml(course.courseName)}</div>
          <div class="course-stats">
            <span><i class="fas fa-chalkboard-user"></i> ${escapeHtml(course.lecturerName)}</span>
            <span><i class="fas fa-check-circle"></i> ${course.attendedSessions}/${course.totalSessions} sessions attended</span>
            <span><i class="fas fa-calendar-alt"></i> ${course.totalSessions} sessions held</span>
          </div>
          <div class="progress-bar" style="margin: 10px 0;">
            <div class="progress-fill" style="width: ${course.attendancePercentage}%; background: ${progressColor};"></div>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 12px;">
            <span>Your Attendance: ${course.attendancePercentage}%</span>
            <span>Required: ${minAttendance}%</span>
          </div>
          ${course.hasActiveSession ? '<div class="checked-in-badge" style="margin-top: 10px; background: var(--teal-s); padding: 6px; border-radius: 6px; text-align: center; font-size: 11px;"><i class="fas fa-play-circle"></i> Active Session Available</div>' : ''}
          ${course.lastCheckIn ? '<div class="note" style="margin-top: 8px; font-size: 10px;">Last check-in: ' + formatDate(course.lastCheckIn) + '</div>' : ''}
          <div class="course-buttons" style="margin-top: 12px;">
            <button class="btn btn-outline btn-sm" onclick="STUDENT_MAIN.switchTab('history')"><i class="fas fa-history"></i> View History</button>
          </div>
        </div>
      `;
    }
    coursesHtml += '</div>';
    
    // Build active sessions HTML
    let activeSessionsHtml = '';
    const activeSessionsList = overviewData.activeSessions || [];
    
    if (activeSessionsList.length > 0) {
      activeSessionsHtml = `
        <div class="dash-section">
          <h3><i class="fas fa-play-circle"></i> Active Sessions (${activeSessionsList.length})</h3>
          <div class="courses-grid" style="grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));">
      `;
      
      for (const session of activeSessionsList.slice(0, 5)) {
        const timeRemaining = Math.max(0, session.expiresAt - Date.now());
        const minutesLeft = Math.floor(timeRemaining / 60000);
        const course = overviewData.courses.find(c => c.courseCode === session.courseCode);
        
        activeSessionsHtml += `
          <div class="course-card" style="border-left: 4px solid #1d9e75;">
            <div class="course-header">
              <span class="course-code"><i class="fas fa-play-circle"></i> ${escapeHtml(session.courseCode)}</span>
              <span class="badge" style="background: #1d9e75;">ACTIVE</span>
            </div>
            <div class="course-name">${escapeHtml(course?.courseName || session.courseCode)}</div>
            <div class="course-stats">
              <span><i class="fas fa-hourglass-half"></i> ${minutesLeft} min left</span>
              <span><i class="fas fa-chalkboard-user"></i> ${escapeHtml(course?.lecturerName || 'Unknown')}</span>
            </div>
            <div class="course-buttons">
              <button class="btn btn-ug btn-sm" onclick="STUDENT_MAIN.directCheckIn('${session.id}')"><i class="fas fa-qrcode"></i> Check In</button>
            </div>
          </div>
        `;
      }
      
      if (activeSessionsList.length > 5) {
        activeSessionsHtml += `<p class="note" style="text-align: center; margin-top: 8px;">+ ${activeSessionsList.length - 5} more active session(s).</p>`;
      }
      
      activeSessionsHtml += `</div></div>`;
    } else {
      activeSessionsHtml = `
        <div class="dash-section">
          <h3><i class="fas fa-play-circle"></i> Active Sessions</h3>
          <div class="no-rec" style="text-align: center; padding: 30px;">
            <i class="fas fa-calendar-times"></i> No active sessions at the moment.
          </div>
        </div>
      `;
    }
    
    // Build upcoming sessions HTML
    let upcomingHtml = '';
    if (upcomingTimetableSessions.length > 0) {
      upcomingHtml = `
        <div class="dash-section">
          <h3><i class="fas fa-clock"></i> Today's Upcoming Sessions (Next 30 minutes)</h3>
          <div class="courses-grid" style="grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));">
      `;
      
      for (const session of upcomingTimetableSessions) {
        upcomingHtml += `
          <div class="course-card" style="border-left: 4px solid var(--amber);">
            <div class="course-header">
              <span class="course-code"><i class="fas fa-clock"></i> ${escapeHtml(session.courseCode)}</span>
              <span class="badge" style="background: var(--amber);">Starts in ${session.minutesUntil} minute${session.minutesUntil !== 1 ? 's' : ''}</span>
            </div>
            <div class="course-name">${escapeHtml(session.courseName)}</div>
            <div class="course-stats">
              <span><i class="fas fa-clock"></i> ${session.startTimeFormatted} - ${session.endTimeFormatted}</span>
              <span><i class="fas fa-chalkboard-user"></i> ${escapeHtml(session.lecturerName)}</span>
              ${session.location ? '<span><i class="fas fa-map-marker-alt"></i> ' + escapeHtml(session.location) + '</span>' : ''}
            </div>
            <div class="course-buttons">
              <button class="btn btn-teal btn-sm" onclick="STUDENT_MAIN.checkInFromTimetable('${session.courseCode}', '${session.lecId}')"><i class="fas fa-qrcode"></i> Check In</button>
            </div>
          </div>
        `;
      }
      
      upcomingHtml += `</div></div>`;
    } else {
      const timetable = core().state.timetable || [];
      const todayEntries = timetable.filter(entry => entry.day === core().getCurrentDay());
      
      if (todayEntries.length > 0) {
        upcomingHtml = `
          <div class="dash-section">
            <h3><i class="fas fa-clock"></i> Today's Upcoming Sessions</h3>
            <div class="no-rec" style="text-align: center; padding: 30px;">
              <i class="fas fa-calendar-check"></i> No classes starting in the next 30 minutes.<br>
              <span style="font-size: 12px;">You have ${todayEntries.length} class(es) scheduled for today, but none start within the next 30 minutes.</span>
            </div>
          </div>
        `;
      } else {
        upcomingHtml = `
          <div class="dash-section">
            <h3><i class="fas fa-clock"></i> Today's Upcoming Sessions</h3>
            <div class="no-rec" style="text-align: center; padding: 30px;">
              <i class="fas fa-calendar-alt"></i> No classes scheduled for today.<br>
              <span style="font-size: 12px;">Add your timetable in the Schedule tab.</span>
            </div>
          </div>
        `;
      }
    }
    
    // Build the complete dashboard
    container.innerHTML = `
      <div class="dash-header">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
          <div>
            <h2><i class="fas fa-chart-line"></i> Welcome, ${escapeHtml(currentStudent.name || 'Student')}</h2>
            <p class="sub">${year} - ${semester === 1 ? 'First Semester' : 'Second Semester'}</p>
          </div>
          <div>
            <select id="overview-year" class="fi" style="width: auto; padding: 6px 10px;" onchange="STUDENT_OVERVIEW.changePeriod()">
              ${periodsHtml}
            </select>
            <button class="btn btn-outline btn-sm" onclick="STUDENT_OVERVIEW.refreshOverview()" style="margin-left: 10px;">
              <i class="fas fa-sync-alt"></i> Refresh
            </button>
          </div>
        </div>
      </div>
      
      <div class="stats-grid" style="margin-bottom: 24px;">
        <div class="stat-card">
          <div class="stat-value">${overviewData.totalCourses}</div>
          <div class="stat-label"><i class="fas fa-book"></i> Courses</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${overviewData.totalSessions}</div>
          <div class="stat-label"><i class="fas fa-clock"></i> Total Sessions Held</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${overviewData.totalCheckins}</div>
          <div class="stat-label"><i class="fas fa-check-circle"></i> Your Check-ins</div>
        </div>
        <div class="stat-card">
          <div class="stat-value" style="color: ${overallStatus.color};">${overviewData.overallPercentage}%</div>
          <div class="stat-label"><i class="fas fa-chart-line"></i> Your Attendance</div>
        </div>
      </div>
      
      <div class="stats-grid" style="margin-bottom: 24px;">
        <div class="stat-card" style="border-left: 4px solid var(--teal); text-align: center;">
          <div class="stat-value" style="color: var(--teal);">${overviewData.goodCount}</div>
          <div class="stat-label"><i class="fas fa-check-circle"></i> Good Standing (≥${minAttendance}%)</div>
        </div>
        <div class="stat-card" style="border-left: 4px solid var(--amber); text-align: center;">
          <div class="stat-value" style="color: var(--amber);">${overviewData.warningCount}</div>
          <div class="stat-label"><i class="fas fa-exclamation-triangle"></i> Needs Attention (60-${minAttendance-1}%)</div>
        </div>
        <div class="stat-card" style="border-left: 4px solid var(--danger); text-align: center;">
          <div class="stat-value" style="color: var(--danger);">${overviewData.criticalCount}</div>
          <div class="stat-label"><i class="fas fa-times-circle"></i> At Risk (&lt;60%)</div>
        </div>
      </div>
      
      ${overviewData.criticalCount > 0 ? `
        <div class="alert-card warning" style="margin-bottom: 20px; background: var(--danger-s); border-left: 4px solid var(--danger); padding: 12px 16px; border-radius: 8px;">
          <i class="fas fa-exclamation-triangle"></i> <strong>Attention Required!</strong> You are at risk in ${overviewData.criticalCount} course(s). Please check your attendance below.
        </div>
      ` : ''}
      
      ${activeSessionsHtml}
      
      ${upcomingHtml}
      
      <div class="dash-section">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
          <h3 style="margin: 0;"><i class="fas fa-book-open"></i> My Courses</h3>
          <button class="btn btn-outline btn-sm" onclick="STUDENT_MAIN.switchTab('history')">
            <i class="fas fa-history"></i> View All History
          </button>
        </div>
        ${coursesHtml}
      </div>
      
      <div class="inner-panel" style="margin-top: 20px; background: var(--surface2);">
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
          <div>
            <strong><i class="fas fa-info-circle"></i> Attendance Policy</strong>
            <p class="note" style="margin: 5px 0 0;">Minimum attendance required: <strong>${minAttendance}%</strong> per course (set by System Administrator)</p>
          </div>
          <button class="btn btn-outline btn-sm" onclick="STUDENT_OVERVIEW.refreshOverview()">
            <i class="fas fa-sync-alt"></i> Refresh
          </button>
        </div>
      </div>
    `;
  }
  
  // ==================== PERIOD CHANGE ====================
  
  async function changePeriod() {
    const select = document.getElementById('overview-year');
    if (select && select.value) {
      const [year, semester] = select.value.split('_');
      core().state.currentSelectedYear = parseInt(year);
      core().state.currentSelectedSemester = parseInt(semester);
      core().state.currentFilterCourseKey = null;
      core().state.currentFilterLecturer = null;
      core().state.currentMessageCourse = null;
      core().state.currentAnnouncementCourse = null;
      core().state.currentHistoryPage = 1;
      
      cachedOverviewData = null;
      lastOverviewFetch = 0;
      
      await renderOverview();
      
      if (typeof STUDENT_CALENDAR !== 'undefined') {
        await STUDENT_CALENDAR.loadCalendarView();
      }
      if (typeof STUDENT_HISTORY !== 'undefined') {
        await STUDENT_HISTORY.loadHistoryView();
      }
    }
  }
  
  // ==================== REFRESH ====================
  
  async function refreshOverview() {
    cachedOverviewData = null;
    lastOverviewFetch = 0;
    if (window._courseCache) {
      window._courseCache = {};
    }
    await renderOverview();
  }
  
  // ==================== LOAD STUDENT DATA ====================
  
  async function loadStudentData() {
    console.log('[STUDENT_OVERVIEW] Loading student data...');
    
    try {
      const currentStudent = getCurrentStudent();
      if (!currentStudent) {
        console.log('[STUDENT_OVERVIEW] No current student found');
        return;
      }
      
      const studentId = currentStudent.studentId;
      console.log('[STUDENT_OVERVIEW] Student ID:', studentId);
      
      const enrollmentsSnapshot = await firebase.firestore()
        .collection('enrollments')
        .where('studentId', '==', studentId)
        .get();
      
      console.log('[STUDENT_OVERVIEW] Enrollments found:', enrollmentsSnapshot.size);
      
      const uniqueCourses = new Map();
      const lecturerIdsNeeded = new Set();
      
      for (const doc of enrollmentsSnapshot.docs) {
        const enrollment = doc.data();
        const key = enrollment.courseCode + '_' + enrollment.lecId;
        
        if (!uniqueCourses.has(key)) {
          uniqueCourses.set(key, {
            courseCode: enrollment.courseCode,
            courseName: enrollment.courseName || enrollment.courseCode,
            lecId: enrollment.lecId,
            lecturerName: enrollment.lecturerName || 'Unknown Lecturer',
            year: enrollment.year,
            semester: enrollment.semester,
            firstCheckedIn: enrollment.enrolledAt || Date.now()
          });
          lecturerIdsNeeded.add(enrollment.lecId);
        }
      }
      
      const lecturerPromises = Array.from(lecturerIdsNeeded).map(async (lecId) => {
        if (!core().cache.lecturers.has(lecId)) {
          try {
            const lecturerDoc = await firebase.firestore().collection('lecs').doc(lecId).get();
            if (lecturerDoc.exists) {
              const lecturer = lecturerDoc.data();
              core().cache.lecturers.set(lecId, {
                name: lecturer.name,
                id: lecId
              });
              for (const [key, course] of uniqueCourses) {
                if (course.lecId === lecId) {
                  course.lecturerName = lecturer.name;
                }
              }
            }
          } catch(e) {
            console.warn('[STUDENT_OVERVIEW] Error fetching lecturer:', lecId, e);
          }
        }
      });
      
      await Promise.all(lecturerPromises);
      
      core().state.enrolledCourses = Array.from(uniqueCourses.values());
      console.log('[STUDENT_OVERVIEW] Enrolled courses loaded:', core().state.enrolledCourses.length);
      
      if (core().state.currentSelectedYear === null && core().state.enrolledCourses.length > 0) {
        const firstCourse = core().state.enrolledCourses[0];
        core().state.currentSelectedYear = firstCourse.year;
        core().state.currentSelectedSemester = firstCourse.semester;
      }
      
      updateSidebarInfo(currentStudent);
      
    } catch(err) {
      console.error('[STUDENT_OVERVIEW] Load error:', err);
      core().state.enrolledCourses = [];
    }
  }
  
  function updateSidebarInfo(student) {
    const sidebarName = document.getElementById('student-sidebar-name');
    const sidebarId = document.getElementById('student-sidebar-id');
    const userName = document.getElementById('student-dash-name');
    const userAvatar = document.getElementById('student-avatar');
    
    if (sidebarName && student) {
      sidebarName.innerHTML = '<i class="fas fa-user-graduate"></i> ' + escapeHtml(student.name || 'Student');
    }
    if (sidebarId && student) {
      sidebarId.innerHTML = 'ID: ' + escapeHtml(student.studentId || '—');
    }
    if (userName && student) {
      userName.textContent = student.name || 'Student';
    }
    if (userAvatar) {
      userAvatar.innerHTML = '<i class="fas fa-user-graduate"></i>';
    }
  }
  
  function getCoursesForCurrentPeriod() {
    const filtered = core().state.enrolledCourses.filter(c => 
      c.year === core().state.currentSelectedYear && 
      c.semester === core().state.currentSelectedSemester
    );
    return filtered;
  }
  
  // ==================== EXPORTS ====================
  
  return {
    loadOverviewData,
    renderOverview,
    refreshOverview,
    changePeriod,
    loadStudentData,
    getCoursesForCurrentPeriod,
    getCurrentStudent,
    getAllSessionsForCurrentPeriod,
    getUpcomingSessionsFromTimetable,
    formatDate,
    formatTime,
    escapeHtml,
    getAttendanceStatus
  };
})();

window.STUDENT_OVERVIEW = STUDENT_OVERVIEW;
console.log('[STUDENT_OVERVIEW] Complete module loaded with correct calculations');
