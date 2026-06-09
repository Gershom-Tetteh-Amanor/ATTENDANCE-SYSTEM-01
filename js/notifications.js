/* notifications.js — Complete notification system for all user activities */
'use strict';

const NOTIFICATIONS = (() => {
  
  let notifications = [];
  let unreadCount = 0;
  let listeners = [];
  let currentUser = null;
  let panelCreated = false;
  let notificationListener = null;
  let panelOpen = false;
  let isLoading = false;
  let lastLoadTime = 0;
  const CACHE_TTL = 30000;
  let audioContext = null;
  let notificationPermissionGranted = false;
  let isInitialized = false;
  
  // Track sent notifications to prevent duplicates
  let sentNotifications = new Set();
  
  // Firestore listeners for real-time activity
  let activeSessionListeners = [];
  let sessionEndListeners = [];
  let checkinListeners = [];
  let resetListeners = [];
  let timetableChecker = null;
  
  // ==================== SOUND ====================
  
  async function playNotificationSound() {
    try {
      if (!audioContext && typeof Audio !== 'undefined') {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioContext) {
        if (audioContext.state === 'suspended') {
          await audioContext.resume();
        }
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        oscillator.frequency.value = 880;
        gainNode.gain.value = 0.3;
        oscillator.start();
        gainNode.gain.exponentialRampToValueAtTime(0.00001, audioContext.currentTime + 1.5);
        oscillator.stop(audioContext.currentTime + 1.5);
        setTimeout(() => {
          const osc2 = audioContext.createOscillator();
          const gain2 = audioContext.createGain();
          osc2.connect(gain2);
          gain2.connect(audioContext.destination);
          osc2.frequency.value = 880;
          gain2.gain.value = 0.3;
          osc2.start();
          gain2.gain.exponentialRampToValueAtTime(0.00001, audioContext.currentTime + 1);
          osc2.stop(audioContext.currentTime + 1);
        }, 800);
      }
    } catch(e) { console.warn('Could not play sound:', e); }
  }

  async function playUrgentSound() {
    try {
      if (!audioContext && typeof Audio !== 'undefined') {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioContext) {
        if (audioContext.state === 'suspended') {
          await audioContext.resume();
        }
        for (let i = 0; i < 3; i++) {
          setTimeout(() => {
            const oscillator = audioContext.createOscillator();
            const gainNode = audioContext.createGain();
            oscillator.connect(gainNode);
            gainNode.connect(audioContext.destination);
            oscillator.frequency.value = 1046.50;
            gainNode.gain.value = 0.4;
            oscillator.start();
            gainNode.gain.exponentialRampToValueAtTime(0.00001, audioContext.currentTime + 0.8);
            oscillator.stop(audioContext.currentTime + 0.8);
          }, i * 300);
        }
      }
    } catch(e) { console.warn('Could not play urgent sound:', e); }
  }

  // ==================== PERMISSIONS ====================
  
  async function requestNotificationPermission() {
    if (!("Notification" in window)) {
      console.log('Browser does not support notifications');
      return false;
    }
    
    if (Notification.permission === 'granted') {
      notificationPermissionGranted = true;
      return true;
    }
    
    if (Notification.permission !== 'denied') {
      const permission = await Notification.requestPermission();
      notificationPermissionGranted = permission === 'granted';
      return notificationPermissionGranted;
    }
    
    return false;
  }

  async function showBrowserNotification(title, body, type = 'info', link = null) {
    if (!notificationPermissionGranted && !(await requestNotificationPermission())) {
      return;
    }
    
    if (document.hasFocus() && !localStorage.getItem('notifications_always_show')) {
      return;
    }
    
    try {
      const notification = new Notification(title, {
        body: body,
        icon: '/uo_ghana.png',
        badge: '/uo_ghana.png',
        tag: `ug_notification_${Date.now()}`,
        requireInteraction: type === 'danger',
        silent: false
      });
      
      notification.onclick = () => {
        window.focus();
        if (link) {
          window.location.href = link;
        }
        notification.close();
      };
      
      setTimeout(() => notification.close(), 10000);
      
      if (type === 'danger') {
        await playUrgentSound();
      } else {
        await playNotificationSound();
      }
      
    } catch(err) {
      console.warn('Browser notification error:', err);
    }
  }

  // ==================== ADD NOTIFICATION ====================
  
  async function add(notification) {
    if (!currentUser) return null;
    
    const userId = currentUser.id || currentUser.studentId;
    if (!userId) return null;
    
    // Prevent duplicates within 5 minutes
    const duplicateKey = `${notification.type}_${notification.courseCode || ''}_${notification.title}`;
    const lastSent = localStorage.getItem(`notif_${duplicateKey}`);
    if (lastSent && (Date.now() - parseInt(lastSent)) < 300000) {
      console.log('[NOTIFICATIONS] Duplicate prevented:', duplicateKey);
      return null;
    }
    
    const newNotification = {
      id: Date.now().toString() + '_' + Math.random().toString(36).substr(2, 6),
      title: notification.title,
      message: notification.message,
      type: notification.type || 'info',
      link: notification.link || null,
      timestamp: Date.now(),
      read: false,
      courseCode: notification.courseCode || null,
      sessionId: notification.sessionId || null
    };
    
    const path = `notifications/${currentUser.role}/${userId}`;
    const existing = await safeGet(path) || {};
    existing[newNotification.id] = newNotification;
    await safeSet(path, existing);
    
    localStorage.setItem(`notif_${duplicateKey}`, Date.now().toString());
    
    await showBrowserNotification(newNotification.title, newNotification.message, newNotification.type);
    await loadAllNotifications(true);
    
    return newNotification;
  }

  // ==================== ACTIVITY NOTIFICATIONS (AUTO-TRIGGERED) ====================
  
  async function notifySessionStarted(courseCode, courseName, sessionId, expiresAt) {
    if (!currentUser || currentUser.role !== 'student') return;
    
    const enrolledCourses = currentUser.enrolledCourses || [];
    const isEnrolled = enrolledCourses.some(c => c.courseCode === courseCode);
    
    if (!isEnrolled) return;
    
    await add({
      title: 'Session Started',
      message: `${courseCode} session started at ${new Date().toLocaleTimeString()}. You can now check in.`,
      type: 'info',
      courseCode: courseCode,
      sessionId: sessionId,
      link: '/student-dashboard'
    });
  }
  
  async function notifySessionEndingSoon(courseCode, sessionId, minutesLeft) {
    if (!currentUser || currentUser.role !== 'student') return;
    
    const enrolledCourses = currentUser.enrolledCourses || [];
    const isEnrolled = enrolledCourses.some(c => c.courseCode === courseCode);
    
    if (!isEnrolled) return;
    
    await add({
      title: 'Session Ending Soon',
      message: `${courseCode} session ends in ${minutesLeft} minutes. Last chance to check in.`,
      type: 'warning',
      courseCode: courseCode,
      sessionId: sessionId,
      link: '/student-dashboard'
    });
  }
  
  async function notifySessionEnded(courseCode, totalCheckins, sessionId) {
    if (!currentUser) return;
    
    if (currentUser.role === 'student') {
      const enrolledCourses = currentUser.enrolledCourses || [];
      const isEnrolled = enrolledCourses.some(c => c.courseCode === courseCode);
      if (!isEnrolled) return;
      
      await add({
        title: 'Session Ended',
        message: `${courseCode} session has ended. Total check-ins: ${totalCheckins}.`,
        type: 'info',
        courseCode: courseCode,
        sessionId: sessionId
      });
    } else if (currentUser.role === 'lecturer') {
      await add({
        title: 'Session Ended',
        message: `${courseCode} session ended. Total check-ins: ${totalCheckins}.`,
        type: 'info',
        courseCode: courseCode,
        sessionId: sessionId
      });
    }
  }
  
  async function notifyCheckinSuccess(courseCode, courseName, verificationMethod, sessionId) {
    if (!currentUser || currentUser.role !== 'student') return;
    
    const methodText = verificationMethod === 'webauthn' ? 'biometric' : 
                      (verificationMethod === 'Manual' ? 'manual' : 'QR code');
    
    await add({
      title: 'Check-in Successful',
      message: `You checked in to ${courseCode} at ${new Date().toLocaleTimeString()} using ${methodText}.`,
      type: 'success',
      courseCode: courseCode,
      sessionId: sessionId,
      link: '/student-dashboard'
    });
  }
  
  async function notifyManualCheckin(courseCode, studentName, lecturerName, sessionId) {
    if (!currentUser) return;
    
    if (currentUser.role === 'student' && currentUser.name === studentName) {
      await add({
        title: 'Manual Check-in',
        message: `You were manually checked in to ${courseCode} by ${lecturerName}.`,
        type: 'info',
        courseCode: courseCode,
        sessionId: sessionId,
        link: '/student-dashboard'
      });
    } else if (currentUser.role === 'lecturer') {
      await add({
        title: 'Manual Check-in Performed',
        message: `You manually checked in ${studentName} to ${courseCode}.`,
        type: 'success',
        courseCode: courseCode,
        sessionId: sessionId
      });
    }
  }
  
  async function notifyUpcomingClass(courseCode, courseName, location, startTime) {
    if (!currentUser || currentUser.role !== 'student') return;
    
    const locationText = location || 'your venue';
    const timeText = startTime ? ` at ${startTime}` : '';
    
    await add({
      title: 'Upcoming Class',
      message: `${courseCode} starts in 15 minutes${timeText} at ${locationText}.`,
      type: 'warning',
      courseCode: courseCode
    });
  }
  
  async function notifyBiometricReset(studentName) {
    if (!currentUser) return;
    
    if (currentUser.role === 'student' && currentUser.name === studentName) {
      await add({
        title: 'Passkey Reset',
        message: 'Your biometric passkey has been reset. Please register a new one using the link sent to your email.',
        type: 'danger'
      });
    }
  }

  // ==================== REAL-TIME LISTENERS ====================
  
  function setupRealtimeListeners() {
    if (!currentUser) return;
    
    // Clean up existing listeners
    for (const listener of activeSessionListeners) {
      if (listener && typeof listener === 'function') listener();
    }
    activeSessionListeners = [];
    
    if (currentUser.role === 'student') {
      setupStudentListeners();
    } else if (currentUser.role === 'lecturer') {
      setupLecturerListeners();
    } else if (currentUser.role === 'ta') {
      setupTAListeners();
    }
    
    // Start timetable checker for students
    if (currentUser.role === 'student') {
      startTimetableChecker();
    }
    
    // Start session ending checker for everyone
    startSessionEndingChecker();
  }
  
  function setupStudentListeners() {
    const enrolledCourses = currentUser.enrolledCourses || [];
    
    for (const course of enrolledCourses) {
      // Listen for new active sessions for this course
      const listener = firebase.firestore()
        .collection('active_sessions')
        .where('courseCode', '==', course.courseCode)
        .onSnapshot((snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const session = change.doc.data();
              notifySessionStarted(course.courseCode, course.courseName, session.id, session.expiresAt);
            }
          });
        });
      activeSessionListeners.push(listener);
      
      // Listen for check-in records
      const checkinListener = firebase.firestore()
        .collection('sessions_all')
        .where('courseCode', '==', course.courseCode)
        .onSnapshot(() => {
          checkForNewCheckins();
        });
      activeSessionListeners.push(checkinListener);
    }
    
    // Listen for biometric resets
    const resetListener = firebase.firestore()
      .collection('biometricResets')
      .where('studentId', '==', currentUser.studentId)
      .onSnapshot((snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const reset = change.doc.data();
            notifyBiometricReset(reset.studentName);
          }
        });
      });
    activeSessionListeners.push(resetListener);
  }
  
  function setupLecturerListeners() {
    // Listen for session ends
    const sessionEndListener = firebase.firestore()
      .collection('sessions_all')
      .where('lecFbId', '==', currentUser.id)
      .onSnapshot((snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'modified') {
            const session = change.doc.data();
            if (!session.active && session.endedAt && !session._notifiedEnd) {
              notifySessionEnded(session.courseCode, session.totalCheckins || 0, session.id);
              change.doc.ref.update({ _notifiedEnd: true }).catch(() => {});
            }
          }
        });
      });
    activeSessionListeners.push(sessionEndListener);
  }
  
  function setupTAListeners() {
    // Similar to lecturer but for assigned courses
    const assignedLecturers = currentUser.lecturers || [];
    
    for (const lecturerId of assignedLecturers) {
      const listener = firebase.firestore()
        .collection('active_sessions')
        .where('lecFbId', '==', lecturerId)
        .onSnapshot((snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const session = change.doc.data();
              if (session.lecFbId === lecturerId) {
                add({
                  title: 'Session Started',
                  message: `${session.courseCode} session started. You can assist with check-ins.`,
                  type: 'info',
                  courseCode: session.courseCode,
                  sessionId: session.id
                });
              }
            }
          });
        });
      activeSessionListeners.push(listener);
    }
  }
  
  async function checkForNewCheckins() {
    const lastCheck = localStorage.getItem(`last_checkin_check_${currentUser.studentId}`) || 0;
    if (Date.now() - lastCheck < 10000) return;
    
    const activeSessions = await firebase.firestore().collection('active_sessions').get();
    
    for (const doc of activeSessions.docs) {
      const session = doc.data();
      const recordsSnapshot = await firebase.firestore()
        .collection('sessions_all')
        .doc(session.id)
        .collection('records')
        .where('studentId', '==', currentUser.studentId)
        .orderBy('checkedAt', 'desc')
        .limit(1)
        .get();
      
      if (!recordsSnapshot.empty) {
        const record = recordsSnapshot.docs[0].data();
        const notifiedKey = `notified_checkin_${session.id}_${currentUser.studentId}`;
        
        if (!localStorage.getItem(notifiedKey)) {
          await notifyCheckinSuccess(session.courseCode, session.courseName, record.verificationMethod, session.id);
          localStorage.setItem(notifiedKey, Date.now().toString());
        }
      }
    }
    
    localStorage.setItem(`last_checkin_check_${currentUser.studentId}`, Date.now().toString());
  }
  
  function startSessionEndingChecker() {
    if (sessionEndListeners.length) return;
    
    const interval = setInterval(async () => {
      const activeSessions = await firebase.firestore().collection('active_sessions').get();
      
      for (const doc of activeSessions.docs) {
        const session = doc.data();
        const timeRemaining = session.expiresAt - Date.now();
        const minutesRemaining = Math.floor(timeRemaining / 60000);
        
        if (minutesRemaining === 5 || minutesRemaining === 2) {
          const notifiedKey = `notified_ending_${session.id}`;
          if (!localStorage.getItem(notifiedKey)) {
            await notifySessionEndingSoon(session.courseCode, session.id, minutesRemaining);
            localStorage.setItem(notifiedKey, Date.now().toString());
          }
        }
      }
    }, 60000);
    
    sessionEndListeners.push(interval);
  }
  
  function startTimetableChecker() {
    if (timetableChecker) clearInterval(timetableChecker);
    
    timetableChecker = setInterval(() => {
      const timetable = currentUser?.timetable || [];
      const now = new Date();
      const currentDay = getCurrentDay();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      
      for (const classItem of timetable) {
        if (classItem.day !== currentDay) continue;
        
        const classStartMinutes = timeToMinutes(classItem.startTime);
        const minutesUntil = classStartMinutes - currentMinutes;
        
        if (minutesUntil === 15) {
          const notifiedKey = `notified_upcoming_${classItem.courseCode}_${classItem.startTime}`;
          if (!localStorage.getItem(notifiedKey)) {
            notifyUpcomingClass(classItem.courseCode, classItem.courseName, classItem.location, classItem.startTime);
            localStorage.setItem(notifiedKey, Date.now().toString());
          }
        }
      }
    }, 60000);
  }
  
  function getCurrentDay() {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[new Date().getDay()];
  }
  
  function timeToMinutes(timeStr) {
    if (!timeStr) return 0;
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 60 + minutes;
  }
  
  // ==================== STORAGE HELPERS ====================
  
  async function safeGet(path, timeout = 5000) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);
      const result = await DB.get(path);
      clearTimeout(timeoutId);
      return result;
    } catch (err) {
      console.warn('[NOTIFICATIONS] DB.get error for', path, ':', err.message);
      return null;
    }
  }
  
  async function safeSet(path, data) {
    try {
      if (typeof DB !== 'undefined' && DB.set) {
        return await DB.set(path, data);
      }
      return null;
    } catch (err) {
      console.warn('[NOTIFICATIONS] DB.set error:', err);
      return null;
    }
  }
  
  // ==================== CORE NOTIFICATION FUNCTIONS ====================
  
  async function init(user) {
    if (!user) return;
    if (isInitialized) return;
    
    currentUser = user;
    console.log('[NOTIFICATIONS] Initialized for:', user.role);
    
    await requestNotificationPermission();
    
    // Load existing notifications
    await loadAllNotifications();
    
    // Setup real-time listeners for activities
    setupRealtimeListeners();
    
    // Setup UI
    setTimeout(() => {
      setupUI();
      setupOutsideClickListener();
    }, 500);
    
    isInitialized = true;
  }
  
  async function loadAllNotifications(force = false) {
    if (!currentUser) return;
    
    const now = Date.now();
    if (!force && lastLoadTime && (now - lastLoadTime) < CACHE_TTL && notifications.length > 0) {
      return;
    }
    
    if (isLoading) return;
    isLoading = true;
    
    const userId = currentUser.id || currentUser.studentId;
    if (!userId) {
      isLoading = false;
      return;
    }
    
    try {
      const path = `notifications/${currentUser.role}/${userId}`;
      const data = await safeGet(path, 3000);
      
      const allNotifications = [];
      if (data && typeof data === 'object') {
        for (const key in data) {
          const notif = data[key];
          if (notif && typeof notif === 'object' && notif.title) {
            allNotifications.push(notif);
          }
        }
      }
      
      allNotifications.sort((a, b) => b.timestamp - a.timestamp);
      notifications = allNotifications.slice(0, 100);
      unreadCount = notifications.filter(n => n.read === false).length;
      
      notifyListeners();
      updateBadge();
      lastLoadTime = now;
      
    } catch (err) {
      console.error('[NOTIFICATIONS] Load error:', err);
    } finally {
      isLoading = false;
    }
  }
  
  async function markAsRead(notificationId) {
    const notification = notifications.find(n => n.id === notificationId);
    if (!notification || notification.read) return;
    
    notification.read = true;
    unreadCount = Math.max(0, unreadCount - 1);
    
    const userId = currentUser.id || currentUser.studentId;
    if (userId) {
      const path = `notifications/${currentUser.role}/${userId}`;
      const data = await safeGet(path);
      if (data && data[notificationId]) {
        data[notificationId].read = true;
        data[notificationId].readAt = Date.now();
        await safeSet(path, data);
      }
    }
    
    notifyListeners();
    updateBadge();
    
    if (panelOpen) {
      renderNotifications();
    }
  }
  
  async function markAllAsRead() {
    for (const notification of notifications) {
      if (!notification.read) {
        await markAsRead(notification.id);
      }
    }
  }
  
  async function deleteNotification(notificationId) {
    const userId = currentUser.id || currentUser.studentId;
    if (userId) {
      const path = `notifications/${currentUser.role}/${userId}`;
      const data = await safeGet(path);
      if (data && data[notificationId]) {
        delete data[notificationId];
        await safeSet(path, data);
      }
    }
    
    notifications = notifications.filter(n => n.id !== notificationId);
    unreadCount = notifications.filter(n => n.read === false).length;
    notifyListeners();
    updateBadge();
    
    if (panelOpen) {
      renderNotifications();
    }
  }
  
  // ==================== UI FUNCTIONS ====================
  
  function setupUI() {
    if (panelCreated) return;
    
    let panel = document.querySelector('.notification-panel');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'notification-panel';
      panel.innerHTML = `
        <div class="notification-header">
          <h4><i class="fas fa-bell"></i> Notifications</h4>
          <button class="mark-all-read" onclick="NOTIFICATIONS.markAllAsRead()"><i class="fas fa-check-double"></i> Mark all as read</button>
        </div>
        <div class="notification-list">
          <div style="padding:20px; text-align:center; color:var(--text3);"><i class="fas fa-spinner fa-pulse"></i> Loading...</div>
        </div>
      `;
      document.body.appendChild(panel);
    }
    
    setupBellClickListeners();
    panelCreated = true;
  }
  
  function setupBellClickListeners() {
    const bells = document.querySelectorAll('.notification-bell');
    bells.forEach(bell => {
      const newBell = bell.cloneNode(true);
      bell.parentNode.replaceChild(newBell, bell);
      newBell.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        togglePanel();
      };
    });
  }
  
  function setupOutsideClickListener() {
    if (window._notificationOutsideHandler) {
      document.removeEventListener('click', window._notificationOutsideHandler);
    }
    
    window._notificationOutsideHandler = (event) => {
      const panel = document.querySelector('.notification-panel');
      const bell = document.querySelector('.notification-bell');
      
      if (panel && panel.classList.contains('open')) {
        const isClickInsidePanel = panel.contains(event.target);
        const isClickOnBell = bell && bell.contains(event.target);
        
        if (!isClickInsidePanel && !isClickOnBell) {
          closePanel();
        }
      }
    };
    
    document.addEventListener('click', window._notificationOutsideHandler);
  }
  
  function togglePanel() {
    const panel = document.querySelector('.notification-panel');
    if (!panel) return;
    
    if (panel.classList.contains('open')) {
      closePanel();
    } else {
      panel.classList.add('open');
      panelOpen = true;
      renderNotifications();
    }
  }
  
  function closePanel() {
    const panel = document.querySelector('.notification-panel');
    if (panel && panel.classList.contains('open')) {
      panel.classList.remove('open');
      panelOpen = false;
    }
  }
  
  function renderNotifications() {
    const list = document.querySelector('.notification-list');
    if (!list) return;
    
    if (notifications.length === 0) {
      list.innerHTML = '<div class="notification-item" style="text-align:center; color:var(--text3);"><i class="fas fa-inbox"></i> No notifications</div>';
      return;
    }
    
    const today = [];
    const yesterday = [];
    const older = [];
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStart = todayStart - 86400000;
    
    for (const notification of notifications) {
      if (notification.timestamp >= todayStart) {
        today.push(notification);
      } else if (notification.timestamp >= yesterdayStart) {
        yesterday.push(notification);
      } else {
        older.push(notification);
      }
    }
    
    let html = '';
    
    if (today.length > 0) {
      html += `<div style="padding: 8px 16px; background: var(--surface2); font-size: 11px; font-weight: 600; color: var(--text3);">TODAY</div>`;
      html += today.map(n => renderNotificationItem(n)).join('');
    }
    
    if (yesterday.length > 0) {
      html += `<div style="padding: 8px 16px; background: var(--surface2); font-size: 11px; font-weight: 600; color: var(--text3);">YESTERDAY</div>`;
      html += yesterday.map(n => renderNotificationItem(n)).join('');
    }
    
    if (older.length > 0) {
      html += `<div style="padding: 8px 16px; background: var(--surface2); font-size: 11px; font-weight: 600; color: var(--text3);">OLDER</div>`;
      html += older.map(n => renderNotificationItem(n)).join('');
    }
    
    list.innerHTML = html;
    
    document.querySelectorAll('.notification-item').forEach(item => {
      item.onclick = (e) => {
        if (e.target.classList.contains('delete-notif') || e.target.closest('.delete-notif')) return;
        const id = item.dataset.id;
        if (id) handleNotificationClick(id);
      };
    });
    
    document.querySelectorAll('.delete-notif').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        if (id) deleteNotification(id);
      };
    });
  }
  
  function renderNotificationItem(notification) {
    const typeIcon = notification.type === 'danger' ? '<i class="fas fa-exclamation-circle"></i>' : 
                     (notification.type === 'warning' ? '<i class="fas fa-exclamation-triangle"></i>' : 
                     (notification.type === 'success' ? '<i class="fas fa-check-circle"></i>' : '<i class="fas fa-info-circle"></i>'));
    const typeClass = notification.type === 'danger' ? 'notification-danger' : 
                      (notification.type === 'warning' ? 'notification-warning' : '');
    const readClass = notification.read ? '' : 'unread';
    
    let courseInfo = '';
    if (notification.courseCode) {
      courseInfo = `<div class="notification-course"><i class="fas fa-book"></i> Course: ${escapeHtml(notification.courseCode)}</div>`;
    }
    
    return `
      <div class="notification-item ${readClass} ${typeClass}" data-id="${notification.id}">
        <div class="notification-title">${typeIcon} ${escapeHtml(notification.title)}</div>
        <div class="notification-message">${escapeHtml(notification.message)}</div>
        ${courseInfo}
        <div class="notification-time"><i class="fas fa-clock"></i> ${formatTime(notification.timestamp)}</div>
        <button class="delete-notif" data-id="${notification.id}"><i class="fas fa-times"></i></button>
      </div>
    `;
  }
  
  function formatTime(timestamp) {
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
    return `${days} day${days > 1 ? 's' : ''} ago`;
  }
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  async function handleNotificationClick(notificationId) {
    const notification = notifications.find(n => n.id === notificationId);
    if (notification) {
      await markAsRead(notificationId);
      if (notification.link) {
        window.location.href = notification.link;
      }
    }
    closePanel();
  }
  
  function updateBadge() {
    const badge = document.querySelector('.notification-badge');
    if (badge) {
      if (unreadCount > 0) {
        badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
        badge.style.display = 'block';
      } else {
        badge.style.display = 'none';
      }
    }
  }
  
  function notifyListeners() {
    listeners.forEach(cb => cb({ notifications, unreadCount }));
  }
  
  function subscribe(callback) {
    listeners.push(callback);
    callback({ notifications, unreadCount });
    return () => { listeners = listeners.filter(cb => cb !== callback); };
  }
  
  function cleanup() {
    for (const listener of activeSessionListeners) {
      if (listener && typeof listener === 'function') listener();
    }
    for (const listener of sessionEndListeners) {
      if (listener) clearInterval(listener);
    }
    if (timetableChecker) clearInterval(timetableChecker);
    activeSessionListeners = [];
    sessionEndListeners = [];
    timetableChecker = null;
    isInitialized = false;
  }
  
  async function refresh() {
    await loadAllNotifications(true);
  }
  
  function getUnreadCount() {
    return unreadCount;
  }
  
  function getNotifications() {
    return notifications;
  }
  
  // ==================== PUBLIC API ====================
  
  return {
    init,
    add,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    subscribe,
    togglePanel,
    closePanel,
    refresh,
    getUnreadCount,
    getNotifications,
    cleanup,
    // Activity notification triggers (for external calls)
    notifySessionStarted,
    notifySessionEndingSoon,
    notifySessionEnded,
    notifyCheckinSuccess,
    notifyManualCheckin,
    notifyUpcomingClass,
    notifyBiometricReset
  };
})();

window.NOTIFICATIONS = NOTIFICATIONS;
console.log('[NOTIFICATIONS] Module loaded with activity-based notifications');
