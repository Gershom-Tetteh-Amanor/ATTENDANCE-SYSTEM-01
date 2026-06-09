/* student-messages.js — Course messages and announcements for Student Dashboard (FIXED ANNOUNCEMENT LOADING) */
'use strict';

const STUDENT_MESSAGES = (() => {
  const core = () => window.STUDENT_CORE;
  const overview = () => window.STUDENT_OVERVIEW;
  
  let currentReplyToMessageId = null;
  let currentReplyToMessageSender = null;
  let currentReplyToMessageText = null;
  let messageRefreshInterval = null;
  let announcementRefreshInterval = null;
  let isRefreshing = false;
  let shouldStayAtBottom = true;
  let announcementListeners = [];
  
  let announcementFilters = {
    sourceType: 'all',
    priority: 'all',
    searchText: '',
    dateRange: 'all'
  };
  
  let allAnnouncementsCache = [];
  let isLoadingAnnouncements = false;
  let lastAnnouncementLoad = 0;
  const ANNOUNCEMENT_CACHE_TTL = 30000;
  
  function addChatStyles() {
    if (document.getElementById('student-chat-styles')) return;
    
    const style = document.createElement('style');
    style.id = 'student-chat-styles';
    style.textContent = `
      .chat-messages-container { flex: 1; overflow-y: auto; padding: 20px; scroll-behavior: smooth; }
      .message-bubble { margin-bottom: 20px; display: flex; flex-direction: column; width: 100%; }
      .message-bubble.sent { align-items: flex-end; }
      .message-bubble.received { align-items: flex-start; }
      .message-content { max-width: 75%; border-radius: 18px; padding: 12px 16px; position: relative; }
      .message-bubble.sent .message-content { background: var(--ug); color: white; }
      .message-bubble.received .message-content { background: var(--surface2); color: var(--text); }
      .reactions-container { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
      .reaction-badge { display: inline-flex; align-items: center; gap: 4px; background: var(--surface3); border-radius: 20px; padding: 2px 8px; font-size: 12px; cursor: pointer; transition: all 0.2s; border: 1px solid transparent; }
      .reaction-badge.active { background: var(--ug); color: white; border-color: var(--ug); }
      .emoji-picker { position: absolute; bottom: 100%; left: 0; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 8px; display: flex; gap: 8px; flex-wrap: wrap; z-index: 100; box-shadow: 0 4px 12px rgba(0,0,0,0.15); margin-bottom: 8px; max-width: 200px; }
      .emoji-option { font-size: 20px; cursor: pointer; padding: 4px 8px; border-radius: 8px; transition: all 0.2s; }
      .reply-reference { margin-bottom: 6px; padding: 6px 10px; background: rgba(0,0,0,0.1); border-radius: 12px; font-size: 11px; cursor: pointer; display: inline-block; max-width: 90%; }
      .message-actions { display: flex; gap: 8px; margin-top: 4px; opacity: 0; transition: opacity 0.2s; }
      .message-bubble:hover .message-actions { opacity: 1; }
      .action-btn { background: none; border: none; font-size: 12px; color: var(--text4); cursor: pointer; padding: 2px 6px; border-radius: 12px; }
      .action-btn:hover { background: var(--surface2); color: var(--teal); }
      .chat-input-area { padding: 16px 20px; border-top: 1px solid var(--border); background: var(--surface); }
      .chat-input-wrapper { display: flex; gap: 12px; align-items: flex-end; width: 100%; }
      .chat-input-wrapper textarea { flex: 1; resize: none; font-family: inherit; font-size: 14px; padding: 12px; min-height: 44px; max-height: 120px; line-height: 1.4; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); }
      .chat-input-wrapper textarea:focus { outline: none; border-color: var(--ug); }
      .chat-input-wrapper button { padding: 0 20px; height: 44px; min-width: 70px; font-size: 14px; border-radius: 8px; cursor: pointer; background: var(--ug); color: white; border: none; }
      .reply-indicator { display: none; font-size: 12px; padding: 8px 12px; background: var(--teal-s); border-radius: 8px; margin-bottom: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
      .announcement-card { background: var(--surface); border-radius: 12px; margin-bottom: 16px; overflow: hidden; transition: all 0.2s; border: 1px solid var(--border); cursor: pointer; }
      .announcement-card.unread { background: var(--primary-s); border-left: 4px solid var(--ug); }
      .announcement-card:hover { transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
      .announcement-priority-danger { border-left: 4px solid #d42b2b; }
      .announcement-priority-warning { border-left: 4px solid #b8860b; }
      .announcement-priority-info { border-left: 4px solid #1d9e75; }
      .filter-group { display: flex; flex-wrap: wrap; gap: 15px; align-items: flex-end; }
      .filter-item { flex: 1; min-width: 140px; }
      .filter-item label { display: block; font-size: 11px; font-weight: 600; margin-bottom: 4px; color: var(--text3); }
      .filter-item select, .filter-item input { width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); font-size: 13px; }
      .filter-actions { display: flex; gap: 8px; }
      .filter-badge { display: inline-flex; align-items: center; gap: 6px; background: var(--surface); padding: 4px 10px; border-radius: 20px; font-size: 11px; margin-right: 8px; margin-bottom: 8px; border: 1px solid var(--border); cursor: pointer; }
      .active-filters { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); }
      .skeleton-announcement { background: var(--surface2); border-radius: 12px; padding: 16px; margin-bottom: 16px; }
      .skeleton-title { height: 20px; width: 60%; background: linear-gradient(90deg, var(--surface2) 25%, var(--surface) 50%, var(--surface2) 75%); background-size: 200% 100%; animation: skeleton-loading 1.5s infinite; border-radius: 4px; margin-bottom: 12px; }
      .skeleton-text { height: 14px; width: 90%; background: linear-gradient(90deg, var(--surface2) 25%, var(--surface) 50%, var(--surface2) 75%); background-size: 200% 100%; animation: skeleton-loading 1.5s infinite; border-radius: 4px; margin-bottom: 8px; }
      @keyframes skeleton-loading { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
    `;
    document.head.appendChild(style);
  }
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  function formatDate(timestamp) {
    if (!timestamp) return 'Unknown date';
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return days + ' days ago';
    return date.toLocaleDateString();
  }
  
  function formatTimeAgo(timestamp) {
    if (!timestamp) return 'Just now';
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return minutes + ' min ago';
    if (hours < 24) return hours + ' hour' + (hours > 1 ? 's' : '') + ' ago';
    return days + ' day' + (days > 1 ? 's' : '') + ' ago';
  }
  
  // ==================== ANNOUNCEMENT FUNCTIONS - FIXED ====================
  
  async function loadAllAnnouncements(forceRefresh = false) {
    const container = document.getElementById('all-announcements-container');
    
    const now = Date.now();
    if (!forceRefresh && allAnnouncementsCache.length > 0 && (now - lastAnnouncementLoad) < ANNOUNCEMENT_CACHE_TTL) {
      console.log('[STUDENT] Using cached announcements, count:', allAnnouncementsCache.length);
      await renderFilteredAnnouncements();
      return;
    }
    
    if (isLoadingAnnouncements) {
      console.log('[STUDENT] Announcements already loading');
      return;
    }
    
    isLoadingAnnouncements = true;
    if (container) {
      container.innerHTML = `
        <div class="skeleton-announcement">
          <div class="skeleton-title"></div>
          <div class="skeleton-text"></div>
          <div class="skeleton-text" style="width: 70%;"></div>
        </div>
        <div class="skeleton-announcement">
          <div class="skeleton-title"></div>
          <div class="skeleton-text"></div>
          <div class="skeleton-text" style="width: 70%;"></div>
        </div>
      `;
    }
    
    try {
      const currentStudent = await core().getCurrentStudent();
      if (!currentStudent) {
        if (container) container.innerHTML = '<div class="att-empty">Please log in to view announcements</div>';
        isLoadingAnnouncements = false;
        return;
      }
      
      const studentId = currentStudent.studentId;
      const studentDepartment = currentStudent.department || '';
      const periodCourses = overview().getCoursesForCurrentPeriod();
      
      console.log('[STUDENT] Loading announcements for student:', studentId);
      const startTime = performance.now();
      
      let allAnnouncements = [];
      
      // ============================================
      // SOURCE 1: student_notifications collection
      // ============================================
      try {
        const notificationsSnapshot = await firebase.firestore()
          .collection('student_notifications')
          .doc(studentId)
          .collection('items')
          .orderBy('timestamp', 'desc')
          .get();
        
        for (const doc of notificationsSnapshot.docs) {
          const ann = doc.data();
          allAnnouncements.push({
            id: doc.id,
            title: ann.title,
            message: ann.message,
            priority: ann.type || ann.priority || 'info',
            timestamp: ann.timestamp,
            read: ann.read || false,
            courseCode: ann.courseCode,
            courseName: ann.courseName,
            lecturerName: ann.lecturerName,
            lecturerId: ann.lecturerId,
            sourceType: 'course',
            senderName: ann.lecturerName || ann.senderName,
            senderRole: ann.senderRole || 'lecturer'
          });
        }
        console.log('[STUDENT] Found', notificationsSnapshot.size, 'announcements in student_notifications');
      } catch (err) {
        console.warn('[STUDENT] Error loading from student_notifications:', err.message);
      }
      
      // ============================================
      // SOURCE 2: lecturer_announcements collection (lecturer sent)
      // ============================================
      try {
        // Get unique lecturer IDs from enrolled courses
        const lecturerIds = [...new Set(periodCourses.map(c => c.lecId))];
        
        for (const lecturerId of lecturerIds) {
          const lecturerAnnouncementsSnapshot = await firebase.firestore()
            .collection('lecturer_announcements')
            .where('lecturerId', '==', lecturerId)
            .orderBy('timestamp', 'desc')
            .get();
          
          for (const doc of lecturerAnnouncementsSnapshot.docs) {
            const ann = doc.data();
            // Check if student is enrolled in this course
            const isEnrolled = periodCourses.some(c => c.courseCode === ann.courseCode && c.lecId === ann.lecturerId);
            
            if (isEnrolled && !allAnnouncements.some(a => a.id === doc.id)) {
              let isRead = false;
              if (ann.readBy && ann.readBy[studentId]) {
                isRead = true;
              }
              allAnnouncements.push({
                id: doc.id,
                title: ann.title,
                message: ann.message,
                priority: ann.priority || 'info',
                timestamp: ann.timestamp,
                read: isRead,
                courseCode: ann.courseCode,
                courseName: ann.courseName,
                lecturerName: ann.lecturerName,
                lecturerId: ann.lecturerId,
                sourceType: 'course',
                senderName: ann.lecturerName,
                senderRole: 'lecturer'
              });
            }
          }
        }
        console.log('[STUDENT] Loaded from lecturer_announcements');
      } catch (err) {
        console.warn('[STUDENT] Error loading from lecturer_announcements:', err.message);
      }
      
      // ============================================
      // SOURCE 3: announcements/course collection
      // ============================================
      try {
        for (const course of periodCourses) {
          const courseAnnouncementsRef = firebase.firestore()
            .collection('announcements')
            .doc('course')
            .collection(course.lecId)
            .doc(course.courseCode + '_' + course.year + '_' + course.semester);
          
          const doc = await courseAnnouncementsRef.get();
          if (doc.exists) {
            const announcements = doc.data();
            for (const [annId, ann] of Object.entries(announcements)) {
              if (ann && typeof ann === 'object' && !allAnnouncements.some(a => a.id === annId)) {
                let isRead = false;
                if (ann.readBy && ann.readBy[studentId]) {
                  isRead = true;
                }
                allAnnouncements.push({
                  id: annId,
                  title: ann.title,
                  message: ann.message,
                  priority: ann.priority || 'info',
                  timestamp: ann.timestamp,
                  read: isRead,
                  courseCode: course.courseCode,
                  courseName: course.courseName,
                  lecturerName: ann.senderName,
                  lecturerId: ann.senderId,
                  sourceType: 'course',
                  senderName: ann.senderName,
                  senderRole: ann.senderRole || 'lecturer'
                });
              }
            }
          }
        }
        console.log('[STUDENT] Loaded from announcements/course collection');
      } catch (err) {
        console.warn('[STUDENT] Error loading from announcements/course:', err.message);
      }
      
      // ============================================
      // SOURCE 4: Department announcements (co-admins)
      // ============================================
      if (studentDepartment) {
        try {
          const deptAnnouncementsSnapshot = await firebase.firestore()
            .collection('announcements')
            .doc('department')
            .collection(studentDepartment)
            .get();
          
          for (const doc of deptAnnouncementsSnapshot.docs) {
            const ann = doc.data();
            if (ann && typeof ann === 'object') {
              // Check if announcement is for students
              let isRelevant = false;
              if (ann.audience === 'all') isRelevant = true;
              else if (ann.audience === 'students') isRelevant = true;
              else if (ann.audience === 'both') isRelevant = true;
              
              if (isRelevant && !allAnnouncements.some(a => a.id === doc.id)) {
                let isRead = false;
                if (ann.readBy) {
                  if (Array.isArray(ann.readBy)) {
                    isRead = ann.readBy.includes(studentId);
                  } else if (typeof ann.readBy === 'object') {
                    isRead = ann.readBy[studentId] === true;
                  }
                }
                
                allAnnouncements.push({
                  id: doc.id,
                  title: ann.title,
                  message: ann.message,
                  priority: ann.priority || 'info',
                  timestamp: ann.timestamp,
                  read: isRead,
                  sourceType: 'department',
                  department: studentDepartment,
                  senderName: ann.senderName,
                  senderRole: ann.senderRole || 'coAdmin',
                  courseCode: null
                });
              }
            }
          }
          console.log('[STUDENT] Loaded department announcements');
        } catch (err) {
          console.warn('[STUDENT] Error loading department announcements:', err.message);
        }
      }
      
      // ============================================
      // SOURCE 5: System announcements (super admin)
      // ============================================
      try {
        const sysAnnouncementsSnapshot = await firebase.firestore()
          .collection('announcements')
          .doc('system')
          .collection('announcements')
          .get();
        
        for (const doc of sysAnnouncementsSnapshot.docs) {
          const ann = doc.data();
          if (ann && typeof ann === 'object') {
            // Check if announcement is for students
            let isRelevant = false;
            if (ann.audience === 'all') isRelevant = true;
            else if (ann.audience === 'students') isRelevant = true;
            else if (ann.audience === 'both') isRelevant = true;
            else if (ann.audience === 'department' && ann.department === studentDepartment) isRelevant = true;
            
            if (isRelevant && !allAnnouncements.some(a => a.id === doc.id)) {
              let isRead = false;
              if (ann.readBy) {
                if (Array.isArray(ann.readBy)) {
                  isRead = ann.readBy.includes(studentId);
                } else if (typeof ann.readBy === 'object') {
                  isRead = ann.readBy[studentId] === true;
                }
              }
              
              allAnnouncements.push({
                id: doc.id,
                title: ann.title,
                message: ann.message,
                priority: ann.priority || 'info',
                timestamp: ann.timestamp,
                read: isRead,
                sourceType: 'system',
                senderName: ann.senderName,
                senderRole: ann.senderRole || 'superAdmin',
                courseCode: null
              });
            }
          }
        }
        console.log('[STUDENT] Loaded system announcements');
      } catch (err) {
        console.warn('[STUDENT] Error loading system announcements:', err.message);
      }
      
      // Remove duplicates by ID
      const uniqueAnnouncements = [];
      const seenIds = new Set();
      for (const ann of allAnnouncements) {
        if (!seenIds.has(ann.id)) {
          seenIds.add(ann.id);
          uniqueAnnouncements.push(ann);
        }
      }
      
      uniqueAnnouncements.sort((a, b) => b.timestamp - a.timestamp);
      allAnnouncementsCache = uniqueAnnouncements;
      lastAnnouncementLoad = Date.now();
      
      console.log('[STUDENT] Total announcements loaded:', allAnnouncementsCache.length);
      
      // Update notification badge
      const unreadCount = allAnnouncementsCache.filter(a => !a.read).length;
      const badge = document.querySelector('.notification-badge');
      if (badge) {
        if (unreadCount > 0) {
          badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
          badge.style.display = 'block';
        } else {
          badge.style.display = 'none';
        }
      }
      
      if (typeof NOTIFICATIONS !== 'undefined') {
        await NOTIFICATIONS.refresh();
      }
      
      await renderFilteredAnnouncements();
      
    } catch(err) {
      console.error('[STUDENT] Load announcements error:', err);
      if (container) {
        container.innerHTML = '<div class="att-empty">Error loading announcements. Please refresh the page.</div>';
      }
    } finally {
      isLoadingAnnouncements = false;
    }
  }
  
  function filterAnnouncements(announcements) {
    return announcements.filter(ann => {
      if (announcementFilters.sourceType !== 'all' && ann.sourceType !== announcementFilters.sourceType) {
        return false;
      }
      if (announcementFilters.priority !== 'all' && ann.priority !== announcementFilters.priority) {
        return false;
      }
      if (announcementFilters.searchText) {
        const searchLower = announcementFilters.searchText.toLowerCase();
        const titleMatch = ann.title && ann.title.toLowerCase().includes(searchLower);
        const messageMatch = ann.message && ann.message.toLowerCase().includes(searchLower);
        const senderMatch = ann.senderName && ann.senderName.toLowerCase().includes(searchLower);
        const courseMatch = ann.courseCode && ann.courseCode.toLowerCase().includes(searchLower);
        if (!titleMatch && !messageMatch && !senderMatch && !courseMatch) {
          return false;
        }
      }
      if (announcementFilters.dateRange !== 'all') {
        const now = Date.now();
        const oneDay = 86400000;
        if (announcementFilters.dateRange === 'today') {
          const todayStart = new Date().setHours(0, 0, 0, 0);
          if (ann.timestamp < todayStart) return false;
        } else if (announcementFilters.dateRange === 'week') {
          if (now - ann.timestamp > oneDay * 7) return false;
        } else if (announcementFilters.dateRange === 'month') {
          if (now - ann.timestamp > oneDay * 30) return false;
        }
      }
      return true;
    });
  }
  
  async function renderFilteredAnnouncements() {
    const container = document.getElementById('all-announcements-container');
    if (!container) return;
    
    const filteredAnnouncements = filterAnnouncements(allAnnouncementsCache);
    
    if (filteredAnnouncements.length === 0) {
      container.innerHTML = `
        <div class="att-empty">
          <i class="fas fa-inbox"></i> No announcements found.<br>
          <span class="note">When announcements are sent, they will appear here.</span>
        </div>
      `;
      return;
    }
    
    const today = [];
    const yesterday = [];
    const older = [];
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStart = todayStart - 86400000;
    
    for (const ann of filteredAnnouncements) {
      if (ann.timestamp >= todayStart) {
        today.push(ann);
      } else if (ann.timestamp >= yesterdayStart) {
        yesterday.push(ann);
      } else {
        older.push(ann);
      }
    }
    
    let html = '';
    
    if (today.length > 0) {
      html += '<div style="margin-bottom: 20px;"><h4 style="color: var(--text3); font-size: 12px; margin-bottom: 12px; letter-spacing: 0.5px;">TODAY</h4>';
      for (const ann of today) {
        html += renderAnnouncementCard(ann);
      }
      html += '</div>';
    }
    
    if (yesterday.length > 0) {
      html += '<div style="margin-bottom: 20px;"><h4 style="color: var(--text3); font-size: 12px; margin-bottom: 12px; letter-spacing: 0.5px;">YESTERDAY</h4>';
      for (const ann of yesterday) {
        html += renderAnnouncementCard(ann);
      }
      html += '</div>';
    }
    
    if (older.length > 0) {
      html += '<div style="margin-bottom: 20px;"><h4 style="color: var(--text3); font-size: 12px; margin-bottom: 12px; letter-spacing: 0.5px;">OLDER</h4>';
      for (const ann of older.slice(0, 50)) {
        html += renderAnnouncementCard(ann);
      }
      if (older.length > 50) {
        html += '<p class="note" style="text-align: center; margin-top: 10px;">Showing 50 of ' + older.length + ' older announcements</p>';
      }
      html += '</div>';
    }
    
    container.innerHTML = html;
  }
  
  function renderAnnouncementCard(ann) {
    const priorityColor = ann.priority === 'danger' ? '#d42b2b' : (ann.priority === 'warning' ? '#b8860b' : '#1d9e75');
    const priorityIcon = ann.priority === 'danger' ? 'fa-exclamation-circle' : (ann.priority === 'warning' ? 'fa-exclamation-triangle' : 'fa-info-circle');
    const priorityText = ann.priority === 'danger' ? 'Urgent' : (ann.priority === 'warning' ? 'Important' : 'Info');
    const dateStr = formatDate(ann.timestamp);
    const timeAgo = formatTimeAgo(ann.timestamp);
    const readClass = ann.read ? '' : 'unread';
    
    let senderRoleText = '';
    if (ann.senderRole === 'lecturer') senderRoleText = 'Lecturer';
    else if (ann.senderRole === 'ta') senderRoleText = 'Teaching Assistant';
    else if (ann.senderRole === 'coAdmin') senderRoleText = 'Co-Administrator';
    else if (ann.senderRole === 'superAdmin') senderRoleText = 'System Administrator';
    else senderRoleText = ann.senderRole || 'Administrator';
    
    let sourceBadge = '';
    if (ann.sourceType === 'course') {
      sourceBadge = '<span class="badge" style="background: #1d9e75;"><i class="fas fa-book"></i> Course: ' + escapeHtml(ann.courseCode || 'Course') + '</span>';
    } else if (ann.sourceType === 'department') {
      sourceBadge = '<span class="badge" style="background: #b8860b;"><i class="fas fa-building"></i> Department Announcement</span>';
    } else if (ann.sourceType === 'system') {
      sourceBadge = '<span class="badge" style="background: #003087;"><i class="fas fa-globe"></i> System Announcement</span>';
    }
    
    return `
      <div class="announcement-card ${readClass} announcement-priority-${ann.priority || 'info'}" data-id="${ann.id}" onclick="STUDENT_MESSAGES.markAnnouncementRead('${ann.id}')">
        <div style="padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <i class="fas ${priorityIcon}" style="color: ${priorityColor};"></i>
              <strong style="font-size: 15px;">${escapeHtml(ann.title)}</strong>
              <span class="badge" style="background: ${priorityColor};">${priorityText}</span>
              ${sourceBadge}
              ${!ann.read ? '<span class="badge" style="background: var(--teal);">New</span>' : ''}
            </div>
            <span style="font-size: 11px; color: var(--text3);" title="${new Date(ann.timestamp).toLocaleString()}">
              <i class="fas fa-clock"></i> ${dateStr}
            </span>
          </div>
          <div style="margin-bottom: 8px; font-size: 12px; color: var(--text3);">
            <span><i class="fas fa-user-shield"></i> From: ${escapeHtml(ann.senderName || 'Unknown')} (${senderRoleText})</span>
          </div>
          <div style="background: var(--surface2); padding: 12px; border-radius: 8px; margin-top: 8px; line-height: 1.5;">
            ${escapeHtml(ann.message).replace(/\n/g, '<br>')}
          </div>
          ${!ann.read ? `
            <div style="margin-top: 12px; text-align: right;">
              <button class="btn btn-sm btn-outline" onclick="event.stopPropagation(); STUDENT_MESSAGES.markAnnouncementRead('${ann.id}')">
                <i class="fas fa-check"></i> Mark as Read
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }
  
  async function markAnnouncementRead(announcementId) {
    try {
      const currentStudent = await core().getCurrentStudent();
      if (!currentStudent) return;
      
      const studentId = currentStudent.studentId;
      
      // Update in cache
      const announcement = allAnnouncementsCache.find(a => a.id === announcementId);
      if (announcement && !announcement.read) {
        announcement.read = true;
        
        // Try to update in all possible locations
        try {
          // Try student_notifications
          const notificationRef = firebase.firestore()
            .collection('student_notifications')
            .doc(studentId)
            .collection('items')
            .doc(announcementId);
          await notificationRef.update({ read: true, readAt: Date.now() });
        } catch (err) {}
        
        try {
          // Try lecturer_announcements
          const announcementRef = firebase.firestore()
            .collection('lecturer_announcements')
            .doc(announcementId);
          const updateData = {};
          updateData[`readBy.${studentId}`] = true;
          await announcementRef.update(updateData);
        } catch (err) {}
        
        try {
          // Try announcements/course
          const periodCourses = overview().getCoursesForCurrentPeriod();
          for (const course of periodCourses) {
            const courseAnnouncementsRef = firebase.firestore()
              .collection('announcements')
              .doc('course')
              .collection(course.lecId)
              .doc(course.courseCode + '_' + course.year + '_' + course.semester);
            
            const updateData = {};
            updateData[`${announcementId}.readBy.${studentId}`] = true;
            await courseAnnouncementsRef.update(updateData);
          }
        } catch (err) {}
        
        await renderFilteredAnnouncements();
        
        // Update badge count
        const unreadCount = allAnnouncementsCache.filter(a => !a.read).length;
        const badge = document.querySelector('.notification-badge');
        if (badge) {
          if (unreadCount > 0) {
            badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
            badge.style.display = 'block';
          } else {
            badge.style.display = 'none';
          }
        }
        
        if (typeof NOTIFICATIONS !== 'undefined') {
          await NOTIFICATIONS.refresh();
        }
      }
    } catch (err) {
      console.error('[STUDENT] Mark read error:', err);
    }
  }
  
  async function refreshAnnouncements() {
    allAnnouncementsCache = [];
    lastAnnouncementLoad = 0;
    await loadAllAnnouncements(true);
  }
  
  async function setFilter(key, value) {
    announcementFilters[key] = value;
    
    const sourceSelect = document.getElementById('filter-source');
    const prioritySelect = document.getElementById('filter-priority');
    const dateSelect = document.getElementById('filter-date');
    const searchInput = document.getElementById('filter-search');
    
    if (sourceSelect) sourceSelect.value = announcementFilters.sourceType;
    if (prioritySelect) prioritySelect.value = announcementFilters.priority;
    if (dateSelect) dateSelect.value = announcementFilters.dateRange;
    if (searchInput) searchInput.value = announcementFilters.searchText;
    
    await renderFilteredAnnouncements();
  }
  
  async function clearFilters() {
    announcementFilters = {
      sourceType: 'all',
      priority: 'all',
      searchText: '',
      dateRange: 'all'
    };
    
    const sourceSelect = document.getElementById('filter-source');
    const prioritySelect = document.getElementById('filter-priority');
    const dateSelect = document.getElementById('filter-date');
    const searchInput = document.getElementById('filter-search');
    
    if (sourceSelect) sourceSelect.value = 'all';
    if (prioritySelect) prioritySelect.value = 'all';
    if (dateSelect) dateSelect.value = 'all';
    if (searchInput) searchInput.value = '';
    
    await renderFilteredAnnouncements();
  }
  
  async function loadAnnouncementsView() {
    const container = document.getElementById('announcements-view');
    if (!container) return;
    
    addChatStyles();
    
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
        const [year, semester] = p.split('_');
        return `<option value="${p}" ${parseInt(year) === core().state.currentSelectedYear && parseInt(semester) === core().state.currentSelectedSemester ? 'selected' : ''}>
          ${year} - ${semester === '1' ? 'First Semester' : 'Second Semester'}
        </option>`;
      }).join('');
    } else {
      const availableYears = core().getAvailableYears();
      const currentYear = new Date().getFullYear();
      periodsHtml = availableYears.map(year => `
        <option value="${year}_1" ${year === core().state.currentSelectedYear && core().state.currentSelectedSemester === 1 ? 'selected' : ''}>
          ${year} - First Semester
        </option>
        <option value="${year}_2" ${year === core().state.currentSelectedYear && core().state.currentSelectedSemester === 2 ? 'selected' : ''}>
          ${year} - Second Semester
        </option>
      `).join('');
    }
    
    container.innerHTML = `
      <div class="inner-panel" style="padding: 0; overflow: hidden;">
        <div style="padding: 20px; border-bottom: 1px solid var(--border);">
          <h3 style="margin: 0;"><i class="fas fa-bullhorn"></i> Announcements</h3>
          <p class="sub">Important updates from your lecturers and administrators</p>
        </div>
        
        <div class="filter-bar" style="margin-bottom: 16px; padding: 0 20px; margin-top: 16px;">
          <div style="min-width: 150px;">
            <label class="fl"><i class="fas fa-calendar-alt"></i> Academic Period</label>
            <select id="announcement-period" class="fi" onchange="STUDENT_MESSAGES.changeAnnouncementPeriod()">
              ${periodsHtml}
            </select>
          </div>
          <div>
            <button class="btn btn-outline btn-sm" onclick="STUDENT_MESSAGES.refreshAnnouncements()">
              <i class="fas fa-sync-alt"></i> Refresh
            </button>
          </div>
        </div>
        
        <div class="filter-group" style="margin: 0 20px 16px 20px;">
          <div class="filter-item">
            <label><i class="fas fa-flag"></i> Priority</label>
            <select id="filter-priority" class="fi" onchange="STUDENT_MESSAGES.setFilter('priority', this.value)">
              <option value="all">All Priorities</option>
              <option value="info">Normal</option>
              <option value="warning">Important</option>
              <option value="danger">Urgent</option>
            </select>
          </div>
          <div class="filter-item">
            <label><i class="fas fa-calendar"></i> Date</label>
            <select id="filter-date" class="fi" onchange="STUDENT_MESSAGES.setFilter('dateRange', this.value)">
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
            </select>
          </div>
          <div class="filter-item" style="flex: 2;">
            <label><i class="fas fa-search"></i> Search</label>
            <input type="text" id="filter-search" class="fi" placeholder="Search announcements..." 
                   onkeyup="if(event.key === 'Enter') STUDENT_MESSAGES.setFilter('searchText', this.value)">
          </div>
          <div class="filter-actions">
            <button class="btn btn-outline btn-sm" onclick="STUDENT_MESSAGES.setFilter('searchText', document.getElementById('filter-search').value)">
              <i class="fas fa-search"></i> Search
            </button>
            <button class="btn btn-secondary btn-sm" onclick="STUDENT_MESSAGES.clearFilters()">
              <i class="fas fa-eraser"></i> Clear
            </button>
          </div>
        </div>
        
        <div id="all-announcements-container" style="padding: 20px; max-height: 55vh; overflow-y: auto;">
          <div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading announcements...</div>
        </div>
      </div>
    `;
    
    await loadAllAnnouncements();
    
    // Set up real-time listener for new announcements
    setupAnnouncementListener();
    
    // Start auto-refresh for announcements
    if (announcementRefreshInterval) clearInterval(announcementRefreshInterval);
    announcementRefreshInterval = setInterval(() => {
      const announcementsTab = document.getElementById('announcements-view');
      if (announcementsTab && announcementsTab.style.display !== 'none') {
        loadAllAnnouncements(true);
      }
    }, 900000); // 15 minutes
  }
  
  function setupAnnouncementListener() {
    if (announcementListeners.length) {
      announcementListeners.forEach(listener => {
        if (listener && typeof listener === 'function') listener();
      });
      announcementListeners = [];
    }
    
    (async () => {
      const currentStudent = await core().getCurrentStudent();
      if (!currentStudent) return;
      
      const studentId = currentStudent.studentId;
      
      // Listen to student_notifications
      const listener = firebase.firestore()
        .collection('student_notifications')
        .doc(studentId)
        .collection('items')
        .onSnapshot((snapshot) => {
          console.log('[STUDENT] New announcement detected in student_notifications, refreshing...');
          refreshAnnouncements();
        }, (err) => {
          console.warn('[STUDENT] Announcement listener error:', err.message);
        });
      
      announcementListeners.push(listener);
    })();
  }
  
  async function changeAnnouncementPeriod() {
    const periodSelect = document.getElementById('announcement-period');
    if (periodSelect && periodSelect.value) {
      const [year, semester] = periodSelect.value.split('_');
      core().state.currentSelectedYear = parseInt(year);
      core().state.currentSelectedSemester = parseInt(semester);
      
      await overview().loadStudentData();
      allAnnouncementsCache = [];
      lastAnnouncementLoad = 0;
      await loadAllAnnouncements(true);
    }
  }
  
  async function loadCourseAnnouncements() {
    await loadAllAnnouncements(true);
  }
  
  // ==================== MESSAGE FUNCTIONS ====================
  
  async function loadMessagesView() {
    const container = document.getElementById('messages-view');
    if (!container) return;
    
    addChatStyles();
    
    if (messageRefreshInterval) clearInterval(messageRefreshInterval);
    
    const periodCourses = overview().getCoursesForCurrentPeriod();
    
    if (periodCourses.length === 0) {
      container.innerHTML = '<div class="inner-panel"><div class="att-empty"><i class="fas fa-inbox"></i> No courses found. Check in to a session first.</div></div>';
      return;
    }
    
    container.innerHTML = `
      <div class="inner-panel" style="display: flex; flex-direction: column; height: calc(100vh - 200px); min-height: 500px; padding: 0; overflow: hidden;">
        <div style="padding: 20px 20px 0 20px; border-bottom: 1px solid var(--border);">
          <h3 style="margin: 0 0 10px 0;"><i class="fas fa-comments"></i> Course Messages</h3>
          <div class="filter-bar" style="margin-bottom: 16px; flex-wrap: wrap; gap: 10px;">
            <div style="min-width: 250px;">
              <label class="fl"><i class="fas fa-book"></i> Course</label>
              <select id="message-course-select" class="fi" onchange="STUDENT_MESSAGES.loadCourseMessages()">
                <option value="">-- Select --</option>
                ${periodCourses.map(course => '<option value="' + course.courseCode + '_' + course.year + '_' + course.semester + '_' + course.lecId + '">' + course.courseCode + ' - ' + course.courseName + '</option>').join('')}
              </select>
            </div>
            <div>
              <button class="btn btn-outline btn-sm" id="refresh-messages-btn"><i class="fas fa-sync-alt"></i> Refresh</button>
            </div>
          </div>
        </div>
        
        <div id="course-messages-container" class="chat-messages-container">
          <div class="att-empty"><i class="fas fa-inbox"></i> Select a course to start chatting</div>
        </div>
        
        <div id="message-input-area" class="chat-input-area" style="display: none;">
          <div id="reply-indicator" class="reply-indicator">
            <span><i class="fas fa-reply"></i> Replying to <strong id="reply-to-name"></strong></span>
            <button onclick="STUDENT_MESSAGES.cancelReply()"><i class="fas fa-times"></i> Cancel</button>
          </div>
          <div class="chat-input-wrapper">
            <textarea id="new-message-text" rows="1" placeholder="Type your message here... (Ctrl+Enter to send)"></textarea>
            <button id="send-message-btn"><i class="fas fa-paper-plane"></i> Send</button>
          </div>
        </div>
      </div>
    `;
    
    const refreshBtn = document.getElementById('refresh-messages-btn');
    if (refreshBtn) {
      refreshBtn.onclick = () => {
        if (core().state.currentMessageCourse) {
          refreshMessages();
        }
      };
    }
    
    const sendBtn = document.getElementById('send-message-btn');
    if (sendBtn) {
      sendBtn.onclick = () => sendCourseMessage();
    }
    
    const textarea = document.getElementById('new-message-text');
    if (textarea) {
      textarea.onkeydown = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          sendCourseMessage();
        }
      };
    }
    
    messageRefreshInterval = setInterval(() => {
      if (core().state.currentMessageCourse && document.getElementById('messages-view')?.style.display !== 'none') {
        refreshMessages();
      }
    }, 120000); // 2 minutes
  }
  
  async function refreshMessages() {
    if (isRefreshing) return;
    isRefreshing = true;
    await loadCourseMessages();
    isRefreshing = false;
  }
  
  function cancelReply() {
    currentReplyToMessageId = null;
    currentReplyToMessageSender = null;
    currentReplyToMessageText = null;
    const indicator = document.getElementById('reply-indicator');
    if (indicator) indicator.style.display = 'none';
    const textarea = document.getElementById('new-message-text');
    if (textarea) {
      textarea.placeholder = 'Type your message here... (Ctrl+Enter to send)';
      textarea.style.height = '44px';
    }
  }
  
  async function loadCourseMessages() {
    const courseSelect = document.getElementById('message-course-select');
    const container = document.getElementById('course-messages-container');
    const inputArea = document.getElementById('message-input-area');
    const selectedValue = courseSelect?.value;
    
    if (!selectedValue) {
      container.innerHTML = '<div class="att-empty"><i class="fas fa-inbox"></i> Select a course</div>';
      if (inputArea) inputArea.style.display = 'none';
      core().state.currentMessageCourse = null;
      return;
    }
    
    const parts = selectedValue.split('_');
    if (parts.length < 4) return;
    
    const courseCode = parts[0];
    const year = parseInt(parts[1]);
    const semester = parseInt(parts[2]);
    const lecId = parts[3];
    
    core().state.currentMessageCourse = { courseCode, year, semester, lecId };
    
    if (inputArea) inputArea.style.display = 'block';
    
    container.innerHTML = '<div style="text-align: center; padding: 40px;"><i class="fas fa-spinner fa-pulse"></i> Loading messages...</div>';
    
    try {
      const path = `messages/course/${lecId}/${courseCode}_${year}_${semester}`;
      const messages = await DB.get(path);
      
      if (!messages || Object.keys(messages).length === 0) {
        container.innerHTML = '<div class="att-empty"><i class="fas fa-inbox"></i> No messages yet. Be the first to send a message!</div>';
        return;
      }
      
      const messageList = Object.values(messages).sort((a, b) => b.timestamp - a.timestamp);
      const reversedMessages = [...messageList].reverse();
      const studentId = core().state.currentStudent.studentId;
      
      let messagesHtml = '';
      
      for (const msg of reversedMessages) {
        const isSentByMe = msg.senderId === studentId;
        
        messagesHtml += `
          <div class="message-bubble ${isSentByMe ? 'sent' : 'received'}" data-message-id="${msg.id}">
            <div class="message-content">
              <div style="font-size: 12px; font-weight: 600; margin-bottom: 4px;">
                <i class="fas ${isSentByMe ? 'fa-user' : 'fa-user-circle'}"></i> ${isSentByMe ? 'You' : escapeHtml(msg.senderName)}
                ${msg.senderId === lecId ? '<span class="badge" style="font-size: 10px; margin-left: 6px;"><i class="fas fa-chalkboard-user"></i> Lecturer</span>' : ''}
              </div>
              <div style="font-size: 14px; line-height: 1.5; word-wrap: break-word;">
                ${escapeHtml(msg.message)}
              </div>
              <div style="font-size: 10px; margin-top: 8px; text-align: right; color: ${isSentByMe ? 'rgba(255,255,255,0.7)' : 'var(--text4)'};">
                ${formatTimeAgo(msg.timestamp)}
              </div>
            </div>
          </div>
        `;
      }
      
      container.innerHTML = messagesHtml;
      
      const containerDiv = document.getElementById('course-messages-container');
      if (containerDiv) {
        containerDiv.scrollTop = containerDiv.scrollHeight;
      }
      
    } catch(err) {
      console.error('[STUDENT] Load messages error:', err);
      container.innerHTML = '<div class="att-empty">Error loading messages. Please refresh.</div>';
    }
  }
  
  async function sendCourseMessage() {
    const messageText = document.getElementById('new-message-text')?.value.trim();
    const courseInfo = core().state.currentMessageCourse;
    
    if (!courseInfo) {
      await MODAL.alert('Error', 'Select a course first');
      return;
    }
    if (!messageText) return;
    
    const { courseCode, year, semester, lecId } = courseInfo;
    const sendBtn = document.getElementById('send-message-btn');
    const textarea = document.getElementById('new-message-text');
    
    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.innerHTML = '<i class="fas fa-spinner fa-pulse"></i>';
    }
    
    try {
      const messageId = Date.now().toString() + Math.random().toString(36).substr(2, 6);
      
      const message = {
        id: messageId,
        senderId: core().state.currentStudent.studentId,
        senderName: core().state.currentStudent.name,
        message: messageText,
        timestamp: Date.now(),
        replies: []
      };
      
      await DB.set(`messages/course/${lecId}/${courseCode}_${year}_${semester}/${messageId}`, message);
      
      await DB.set(`notifications/lecturer/${lecId}/messages/${messageId}`, {
        id: messageId,
        title: 'New Message: ' + courseCode,
        message: core().state.currentStudent.name + ': ' + messageText.substring(0, 100),
        type: 'info',
        timestamp: Date.now(),
        read: false
      });
      
      if (textarea) {
        textarea.value = '';
        textarea.style.height = '44px';
      }
      
      await refreshMessages();
      
    } catch(err) {
      console.error('[STUDENT] Send message error:', err);
      await MODAL.error('Error', err.message);
    } finally {
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = '<i class="fas fa-paper-plane"></i> Send';
      }
    }
  }
  
  function cleanup() {
    if (messageRefreshInterval) {
      clearInterval(messageRefreshInterval);
      messageRefreshInterval = null;
    }
    if (announcementRefreshInterval) {
      clearInterval(announcementRefreshInterval);
      announcementRefreshInterval = null;
    }
    if (announcementListeners.length) {
      announcementListeners.forEach(listener => {
        if (listener && typeof listener === 'function') listener();
      });
      announcementListeners = [];
    }
  }
  
  return {
    loadMessagesView,
    loadCourseMessages,
    sendCourseMessage,
    cancelReply,
    refreshMessages,
    loadAnnouncementsView,
    loadAllAnnouncements,
    refreshAnnouncements,
    markAnnouncementRead,
    setFilter,
    clearFilters,
    changeAnnouncementPeriod,
    loadCourseAnnouncements,
    cleanup
  };
})();

window.STUDENT_MESSAGES = STUDENT_MESSAGES;
console.log('[STUDENT_MESSAGES] Module loaded with fixed announcement loading from all sources');
