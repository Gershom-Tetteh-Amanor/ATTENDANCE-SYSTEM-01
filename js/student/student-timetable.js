/* student-timetable.js — Timetable and personal study time management with persistent storage */
'use strict';

const STUDENT_TIMETABLE = (() => {
  const core = () => window.STUDENT_CORE;
  const location = () => window.STUDENT_LOCATION;
  
  // Days including Sunday
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const DAYS_ORDER = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 };
  
  function getTimetableKey() {
    const student = core().getCurrentStudentSync();
    if (!student || !student.studentId) return null;
    return `timetable_${student.studentId}_${core().state.currentSelectedYear}_${core().state.currentSelectedSemester}`;
  }
  
  function getStudyKey() {
    const student = core().getCurrentStudentSync();
    if (!student || !student.studentId) return null;
    return `personal_study_${student.studentId}_${core().state.currentSelectedYear}_${core().state.currentSelectedSemester}`;
  }
  
  function timeToMinutes(timeStr) {
    if (!timeStr) return 0;
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 60 + minutes;
  }
  
  function formatTime24(timeStr) {
    if (!timeStr) return '--:--';
    return timeStr;
  }
  
  function formatTime12(timeStr) {
    if (!timeStr) return '--:--';
    const [hours, minutes] = timeStr.split(':').map(Number);
    const ampm = hours < 12 ? 'AM' : 'PM';
    const displayHour = hours === 0 ? 12 : (hours > 12 ? hours - 12 : hours);
    return displayHour + ':' + minutes.toString().padStart(2, '0') + ' ' + ampm;
  }
  
  function doTimesOverlap(start1, end1, start2, end2) {
    const start1Min = timeToMinutes(start1);
    const end1Min = timeToMinutes(end1);
    const start2Min = timeToMinutes(start2);
    const end2Min = timeToMinutes(end2);
    return start1Min < end2Min && start2Min < end1Min;
  }
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  // ==================== LOAD TIMETABLE ====================
  
  async function loadTimetable() {
    const key = getTimetableKey();
    if (!key) {
      core().state.timetable = [];
      return;
    }
    
    try {
      // First try localStorage
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          core().state.timetable = parsed;
          console.log('[TIMETABLE] Loaded from localStorage:', core().state.timetable.length, 'entries');
          return;
        }
      }
      
      // Then try Firestore using direct access
      const student = core().getCurrentStudentSync();
      if (student && student.studentId) {
        const docId = `${student.studentId}_${core().state.currentSelectedYear}_${core().state.currentSelectedSemester}`;
        const sanitizedDocId = docId.replace(/[.#$[\]/]/g, '_');
        
        const doc = await firebase.firestore()
          .collection('user_timetables')
          .doc(sanitizedDocId)
          .get();
        
        if (doc.exists && doc.data().timetable) {
          const cloudData = doc.data();
          if (Array.isArray(cloudData.timetable) && cloudData.timetable.length > 0) {
            core().state.timetable = cloudData.timetable;
            localStorage.setItem(key, JSON.stringify(core().state.timetable));
            console.log('[TIMETABLE] Loaded from Firestore:', core().state.timetable.length, 'entries');
            return;
          }
        }
      }
      
      // Default empty array
      core().state.timetable = [];
      console.log('[TIMETABLE] No timetable found, starting empty');
    } catch(e) {
      console.error('[TIMETABLE] Error loading:', e);
      core().state.timetable = [];
    }
  }
  
  // ==================== SAVE TIMETABLE ====================
  
  async function saveTimetable() {
    const key = getTimetableKey();
    if (!key) return false;
    
    try {
      // Save to localStorage
      localStorage.setItem(key, JSON.stringify(core().state.timetable));
      console.log('[TIMETABLE] Saved to localStorage:', core().state.timetable.length, 'entries');
      
      // Save to Firestore using direct access
      const student = core().getCurrentStudentSync();
      if (student && student.studentId) {
        const docId = `${student.studentId}_${core().state.currentSelectedYear}_${core().state.currentSelectedSemester}`;
        const sanitizedDocId = docId.replace(/[.#$[\]/]/g, '_');
        
        await firebase.firestore()
          .collection('user_timetables')
          .doc(sanitizedDocId)
          .set({
            studentId: student.studentId,
            timetable: core().state.timetable,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            year: core().state.currentSelectedYear,
            semester: core().state.currentSelectedSemester
          }, { merge: true });
        
        console.log('[TIMETABLE] Saved to Firestore, docId:', sanitizedDocId);
      }
      return true;
    } catch(e) {
      console.error('[TIMETABLE] Save error:', e);
      return false;
    }
  }
  
  // ==================== LOAD PERSONAL STUDY TIMES ====================
  
  async function loadPersonalStudyTimes() {
    const key = getStudyKey();
    if (!key) {
      core().state.personalStudyTimes = [];
      return;
    }
    
    try {
      // First try localStorage
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          core().state.personalStudyTimes = parsed;
          console.log('[TIMETABLE] Study times loaded from localStorage:', core().state.personalStudyTimes.length, 'entries');
          return;
        }
      }
      
      // Then try Firestore using direct access
      const student = core().getCurrentStudentSync();
      if (student && student.studentId) {
        const docId = `${student.studentId}_study_${core().state.currentSelectedYear}_${core().state.currentSelectedSemester}`;
        const sanitizedDocId = docId.replace(/[.#$[\]/]/g, '_');
        
        const doc = await firebase.firestore()
          .collection('user_study_times')
          .doc(sanitizedDocId)
          .get();
        
        if (doc.exists && doc.data().studyTimes) {
          const cloudData = doc.data();
          if (Array.isArray(cloudData.studyTimes) && cloudData.studyTimes.length > 0) {
            core().state.personalStudyTimes = cloudData.studyTimes;
            localStorage.setItem(key, JSON.stringify(core().state.personalStudyTimes));
            console.log('[TIMETABLE] Study times loaded from Firestore:', core().state.personalStudyTimes.length, 'entries');
            return;
          }
        }
      }
      
      // Default empty array
      core().state.personalStudyTimes = [];
    } catch(e) {
      console.error('[TIMETABLE] Error loading study times:', e);
      core().state.personalStudyTimes = [];
    }
  }
  
  // ==================== SAVE PERSONAL STUDY TIMES ====================
  
  async function savePersonalStudyTimes() {
    const key = getStudyKey();
    if (!key) return false;
    
    try {
      // Save to localStorage
      localStorage.setItem(key, JSON.stringify(core().state.personalStudyTimes));
      console.log('[TIMETABLE] Study times saved to localStorage:', core().state.personalStudyTimes.length, 'entries');
      
      // Save to Firestore using direct access
      const student = core().getCurrentStudentSync();
      if (student && student.studentId) {
        const docId = `${student.studentId}_study_${core().state.currentSelectedYear}_${core().state.currentSelectedSemester}`;
        const sanitizedDocId = docId.replace(/[.#$[\]/]/g, '_');
        
        await firebase.firestore()
          .collection('user_study_times')
          .doc(sanitizedDocId)
          .set({
            studentId: student.studentId,
            studyTimes: core().state.personalStudyTimes,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            year: core().state.currentSelectedYear,
            semester: core().state.currentSelectedSemester
          }, { merge: true });
        
        console.log('[TIMETABLE] Study times saved to Firestore');
      }
      return true;
    } catch(e) {
      console.error('[TIMETABLE] Save study times error:', e);
      return false;
    }
  }
  
  // ==================== SHOW TIMETABLE EDITOR ====================
  
  async function showTimetableEditor() {
    const periodCourses = core().getEnrolledCourses().filter(c => 
      c.year === core().state.currentSelectedYear && 
      c.semester === core().state.currentSelectedSemester
    );
    
    const availableCourses = periodCourses.map(c => ({ 
      code: c.courseCode, 
      name: c.courseName, 
      lecturer: c.lecturerName, 
      lecId: c.lecId, 
      location: c.location || 'Classroom' 
    }));
    
    const timeSlots = [];
    for (let hour = 0; hour <= 23; hour++) {
      timeSlots.push(`${hour.toString().padStart(2, '0')}:00`);
      if (hour < 23) timeSlots.push(`${hour.toString().padStart(2, '0')}:30`);
    }
    
    let entriesHtml = '';
    if (core().state.timetable && core().state.timetable.length > 0) {
      entriesHtml = `<div class="courses-grid" style="grid-template-columns: 1fr; margin-top: 15px;">`;
      const sortedEntries = [...core().state.timetable].sort((a, b) => {
        if (DAYS_ORDER[a.day] !== DAYS_ORDER[b.day]) return DAYS_ORDER[a.day] - DAYS_ORDER[b.day];
        return a.startTime.localeCompare(b.startTime);
      });
      
      sortedEntries.forEach((entry, index) => {
        entriesHtml += `
          <div class="timetable-item" style="border-left: 3px solid var(--ug); padding: 12px; margin-bottom: 8px; background: var(--surface); border-radius: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; width: 100%;">
              <div><strong>${entry.day}</strong> at ${formatTime12(entry.startTime)} - ${formatTime12(entry.endTime)}</div>
              <div><strong>${escapeHtml(entry.courseCode)}</strong> - ${escapeHtml(entry.courseName)} (${escapeHtml(entry.lecturerName)})</div>
              <div>${escapeHtml(entry.location || 'Classroom')}</div>
              <button class="btn btn-danger btn-sm" onclick="STUDENT_TIMETABLE.removeTimetableEntry(${index})"><i class="fas fa-trash-alt"></i> Remove</button>
            </div>
          </div>
        `;
      });
      entriesHtml += `</div>`;
    } else {
      entriesHtml = '<div class="no-rec" style="margin-top: 15px;">No class entries yet. Add your course schedule above.</div>';
    }
    
    const modalContent = `
      <div style="max-height: 500px; overflow-y: auto;">
        <div class="timetable-editor">
          <h4><i class="fas fa-plus-circle"></i> Add Class Timetable Entry</h4>
          <p class="note" style="margin-bottom: 12px;">Your timetable is saved automatically and will persist across sessions.</p>
          <div class="two-col">
            <div class="field">
              <label class="fl"><i class="fas fa-calendar-day"></i> Day</label>
              <select id="timetable-day" class="fi">${DAYS.map(d => `<option value="${d}">${d}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label class="fl"><i class="fas fa-book"></i> Course</label>
              <select id="timetable-course" class="fi">
                <option value="">Select Course</option>
                ${availableCourses.map(c => `<option value="${c.code}|${c.name}|${c.lecturer}|${c.lecId}|${c.location}">${c.code} - ${c.name} (${c.lecturer})</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="two-col">
            <div class="field">
              <label class="fl"><i class="fas fa-hourglass-start"></i> Start Time (24h)</label>
              <select id="timetable-start" class="fi">${timeSlots.map(t => `<option value="${t}">${formatTime12(t)}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label class="fl"><i class="fas fa-hourglass-end"></i> End Time (24h)</label>
              <select id="timetable-end" class="fi">${timeSlots.map(t => `<option value="${t}">${formatTime12(t)}</option>`).join('')}</select>
            </div>
          </div>
          <div class="field">
            <label class="fl"><i class="fas fa-map-marker-alt"></i> Location / Venue</label>
            <input type="text" id="timetable-location" class="fi" placeholder="e.g., JQB 3, Online, Chemistry Lab">
          </div>
          <button class="btn btn-ug" onclick="STUDENT_TIMETABLE.addTimetableEntry()"><i class="fas fa-save"></i> Add to Timetable</button>
        </div>
        <div class="timetable-editor" style="margin-top: 20px;">
          <h4><i class="fas fa-calendar-alt"></i> Current Class Timetable <span style="font-size: 12px;" class="note">(${core().state.currentSelectedYear} - ${core().state.currentSelectedSemester === 1 ? 'First Semester' : 'Second Semester'})</span></h4>
          ${entriesHtml}
        </div>
      </div>
    `;
    await MODAL.alert('Edit Class Timetable', modalContent, { icon: '<i class="fas fa-calendar-alt"></i>', btnLabel: 'Close', width: '700px' });
  }
  
  // ==================== ADD TIMETABLE ENTRY ====================
  
  async function addTimetableEntry() {
    const day = document.getElementById('timetable-day')?.value;
    const startTime = document.getElementById('timetable-start')?.value;
    const endTime = document.getElementById('timetable-end')?.value;
    const courseValue = document.getElementById('timetable-course')?.value;
    const location = document.getElementById('timetable-location')?.value.trim() || 'Classroom';
    
    if (!day || !startTime || !endTime || !courseValue) {
      await MODAL.alert('Missing Info', 'Please fill all fields.');
      return;
    }
    if (startTime >= endTime) {
      await MODAL.alert('Invalid Time', 'Start time must be before end time.');
      return;
    }
    
    const [courseCode, courseName, lecturerName, lecId] = courseValue.split('|');
    
    // Check for overlapping entries
    const overlappingIndex = core().state.timetable.findIndex(t => 
      t.day === day && doTimesOverlap(startTime, endTime, t.startTime, t.endTime)
    );
    
    if (overlappingIndex !== -1) {
      const replace = await MODAL.confirm('Time Conflict Detected', 
        `<div style="text-align: center;">
           <i class="fas fa-exclamation-triangle" style="font-size: 48px; color: var(--amber); margin-bottom: 15px;"></i>
           <p>This time (${formatTime12(startTime)} - ${formatTime12(endTime)}) overlaps with:</p>
           <div class="inner-panel" style="margin: 10px 0;">
             <strong>${core().state.timetable[overlappingIndex].courseCode}</strong><br>
             ${formatTime12(core().state.timetable[overlappingIndex].startTime)} - ${formatTime12(core().state.timetable[overlappingIndex].endTime)}
           </div>
           <p>Do you want to replace it?</p>
         </div>`, 
        { confirmLabel: 'Yes, Replace', confirmCls: 'btn-warning' });
      if (!replace) return;
      core().state.timetable.splice(overlappingIndex, 1);
    }
    
    core().state.timetable.push({ 
      day, startTime, endTime, courseCode, courseName, lecturerName, lecId, location, 
      addedAt: Date.now(),
      year: core().state.currentSelectedYear,
      semester: core().state.currentSelectedSemester
    });
    
    core().state.timetable.sort((a, b) => {
      if (DAYS_ORDER[a.day] !== DAYS_ORDER[b.day]) return DAYS_ORDER[a.day] - DAYS_ORDER[b.day];
      return a.startTime.localeCompare(b.startTime);
    });
    
    const saved = await saveTimetable();
    if (saved) {
      await MODAL.close();
      await showTimetableEditor();
      if (typeof STUDENT_CALENDAR !== 'undefined') await STUDENT_CALENDAR.loadCalendarView();
      await MODAL.success('Entry Added', `<i class="fas fa-check-circle"></i> ${courseCode} added to your timetable.`);
    } else {
      await MODAL.error('Save Failed', 'Could not save timetable. Please try again.');
    }
  }
  
  // ==================== REMOVE TIMETABLE ENTRY ====================
  
  async function removeTimetableEntry(index) {
    const entry = core().state.timetable[index];
    if (!entry) return;
    
    const confirmed = await MODAL.confirm('Remove Entry', 
      `<div style="text-align: center;">
         <i class="fas fa-trash-alt" style="font-size: 48px; color: var(--danger); margin-bottom: 15px;"></i>
         <p>Remove <strong>${escapeHtml(entry.courseCode)}</strong> from your timetable?</p>
         <p>${entry.day} at ${formatTime12(entry.startTime)} - ${formatTime12(entry.endTime)}</p>
       </div>`, 
      { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    
    core().state.timetable.splice(index, 1);
    await saveTimetable();
    await MODAL.close();
    await showTimetableEditor();
    if (typeof STUDENT_CALENDAR !== 'undefined') await STUDENT_CALENDAR.loadCalendarView();
    await MODAL.success('Entry Removed', 'Timetable entry has been removed.');
  }
  
  // ==================== SHOW PERSONAL STUDY EDITOR ====================
  
  async function showPersonalStudyEditor() {
    const timeSlots = [];
    for (let hour = 0; hour <= 23; hour++) {
      timeSlots.push(`${hour.toString().padStart(2, '0')}:00`);
      if (hour < 23) timeSlots.push(`${hour.toString().padStart(2, '0')}:30`);
    }
    
    let entriesHtml = '';
    if (core().state.personalStudyTimes && core().state.personalStudyTimes.length > 0) {
      entriesHtml = `<div class="courses-grid" style="grid-template-columns: 1fr; margin-top: 15px;">`;
      const sortedEntries = [...core().state.personalStudyTimes].sort((a, b) => {
        if (DAYS_ORDER[a.day] !== DAYS_ORDER[b.day]) return DAYS_ORDER[a.day] - DAYS_ORDER[b.day];
        return a.startTime.localeCompare(b.startTime);
      });
      
      sortedEntries.forEach((entry, index) => {
        const priorityColor = entry.priority === 'urgent' ? '#d42b2b' : (entry.priority === 'important' ? '#b8860b' : '#1d9e75');
        entriesHtml += `
          <div class="timetable-item" style="border-left: 3px solid ${priorityColor}; padding: 12px; margin-bottom: 8px; background: var(--surface); border-radius: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; width: 100%;">
              <div><strong>${entry.day}</strong> at ${formatTime12(entry.startTime)} - ${formatTime12(entry.endTime)}</div>
              <div><strong>${escapeHtml(entry.title || 'Personal Study')}</strong></div>
              <div>${escapeHtml(entry.location || 'Self-study')}</div>
              <div>
                <button class="btn btn-secondary btn-sm" onclick="STUDENT_TIMETABLE.editPersonalStudyEntry(${index})"><i class="fas fa-edit"></i> Edit</button>
                <button class="btn btn-danger btn-sm" onclick="STUDENT_TIMETABLE.removePersonalStudyEntry(${index})"><i class="fas fa-trash-alt"></i> Remove</button>
              </div>
            </div>
          </div>
        `;
      });
      entriesHtml += `</div>`;
    } else {
      entriesHtml = '<div class="no-rec" style="margin-top: 15px;">No personal study times added. Add your study schedule above.</div>';
    }
    
    const modalContent = `
      <div style="max-height: 500px; overflow-y: auto;">
        <div class="timetable-editor">
          <h4><i class="fas fa-book-open"></i> Add Personal Study Time</h4>
          <p class="note" style="margin-bottom: 12px;">Your study schedule is saved automatically.</p>
          <div class="two-col">
            <div class="field">
              <label class="fl"><i class="fas fa-calendar-day"></i> Day</label>
              <select id="personal-day" class="fi">${DAYS.map(d => `<option value="${d}">${d}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label class="fl"><i class="fas fa-heading"></i> Study Title</label>
              <input type="text" id="personal-title" class="fi" placeholder="e.g., Math Review, Lab Report">
            </div>
          </div>
          <div class="two-col">
            <div class="field">
              <label class="fl"><i class="fas fa-hourglass-start"></i> Start Time (24h)</label>
              <select id="personal-start" class="fi">${timeSlots.map(t => `<option value="${t}">${formatTime12(t)}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label class="fl"><i class="fas fa-hourglass-end"></i> End Time (24h)</label>
              <select id="personal-end" class="fi">${timeSlots.map(t => `<option value="${t}">${formatTime12(t)}</option>`).join('')}</select>
            </div>
          </div>
          <div class="two-col">
            <div class="field">
              <label class="fl"><i class="fas fa-map-marker-alt"></i> Location</label>
              <input type="text" id="personal-location" class="fi" placeholder="e.g., Library, Home, Virtual">
            </div>
            <div class="field">
              <label class="fl"><i class="fas fa-flag"></i> Priority</label>
              <select id="personal-priority" class="fi">
                <option value="normal">Normal</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label class="fl"><i class="fas fa-align-left"></i> Description (Optional)</label>
            <textarea id="personal-description" class="fi" rows="2" placeholder="What topics will you cover?"></textarea>
          </div>
          <button class="btn btn-teal" onclick="STUDENT_TIMETABLE.addPersonalStudyEntry()"><i class="fas fa-plus-circle"></i> Add Personal Study Time</button>
        </div>
        <div class="timetable-editor" style="margin-top: 20px;">
          <h4><i class="fas fa-clock"></i> Current Personal Study Schedule</h4>
          ${entriesHtml}
        </div>
      </div>
    `;
    await MODAL.alert('Manage Personal Study Time', modalContent, { icon: '<i class="fas fa-book-open"></i>', btnLabel: 'Close', width: '700px' });
  }
  
  // ==================== ADD PERSONAL STUDY ENTRY ====================
  
  async function addPersonalStudyEntry() {
    const day = document.getElementById('personal-day')?.value;
    const startTime = document.getElementById('personal-start')?.value;
    const endTime = document.getElementById('personal-end')?.value;
    const title = document.getElementById('personal-title')?.value.trim();
    const location = document.getElementById('personal-location')?.value.trim();
    const priority = document.getElementById('personal-priority')?.value;
    const description = document.getElementById('personal-description')?.value.trim();
    
    if (!day || !startTime || !endTime || !title) {
      await MODAL.alert('Missing Info', 'Please fill in day, time, and title.');
      return;
    }
    if (startTime >= endTime) {
      await MODAL.alert('Invalid Time', 'Start time must be before end time.');
      return;
    }
    
    // Check for overlapping with class timetable
    const overlappingClass = core().state.timetable.find(t => 
      t.day === day && doTimesOverlap(startTime, endTime, t.startTime, t.endTime)
    );
    
    if (overlappingClass) {
      const overlapWarning = await MODAL.confirm('Time Conflict', 
        `<div style="text-align: center;">
           <i class="fas fa-exclamation-triangle" style="font-size: 48px; color: var(--amber); margin-bottom: 15px;"></i>
           <p>This time overlaps with your class:</p>
           <div class="inner-panel" style="margin: 10px 0;">
             <strong>${overlappingClass.courseCode}</strong><br>
             ${formatTime12(overlappingClass.startTime)} - ${formatTime12(overlappingClass.endTime)}
           </div>
           <p>Do you still want to add this study time?</p>
         </div>`,
        { confirmLabel: 'Yes, Add Anyway', confirmCls: 'btn-warning' }
      );
      if (!overlapWarning) return;
    }
    
    core().state.personalStudyTimes.push({ 
      day, startTime, endTime, title, location, priority, description, 
      type: 'personal', 
      createdAt: Date.now(),
      year: core().state.currentSelectedYear,
      semester: core().state.currentSelectedSemester
    });
    
    core().state.personalStudyTimes.sort((a, b) => {
      if (DAYS_ORDER[a.day] !== DAYS_ORDER[b.day]) return DAYS_ORDER[a.day] - DAYS_ORDER[b.day];
      return a.startTime.localeCompare(b.startTime);
    });
    
    const saved = await savePersonalStudyTimes();
    if (saved) {
      await MODAL.close();
      await showPersonalStudyEditor();
      if (typeof STUDENT_CALENDAR !== 'undefined') await STUDENT_CALENDAR.loadCalendarView();
      await MODAL.success('Study Time Added', `<i class="fas fa-check-circle"></i> ${escapeHtml(title)} added to your schedule.`);
    } else {
      await MODAL.error('Save Failed', 'Could not save study time. Please try again.');
    }
  }
  
  // ==================== EDIT PERSONAL STUDY ENTRY ====================
  
  async function editPersonalStudyEntry(index) {
    const entry = core().state.personalStudyTimes[index];
    if (!entry) return;
    
    const timeSlots = [];
    for (let hour = 0; hour <= 23; hour++) {
      timeSlots.push(`${hour.toString().padStart(2, '0')}:00`);
      if (hour < 23) timeSlots.push(`${hour.toString().padStart(2, '0')}:30`);
    }
    
    const modalContent = `
      <div>
        <div class="two-col">
          <div class="field">
            <label class="fl">Day</label>
            <select id="edit-personal-day" class="fi">${DAYS.map(d => `<option value="${d}" ${d === entry.day ? 'selected' : ''}>${d}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label class="fl">Study Title</label>
            <input type="text" id="edit-personal-title" class="fi" value="${escapeHtml(entry.title)}">
          </div>
        </div>
        <div class="two-col">
          <div class="field">
            <label class="fl">Start Time (24h)</label>
            <select id="edit-personal-start" class="fi">${timeSlots.map(t => `<option value="${t}" ${t === entry.startTime ? 'selected' : ''}>${formatTime12(t)}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label class="fl">End Time (24h)</label>
            <select id="edit-personal-end" class="fi">${timeSlots.map(t => `<option value="${t}" ${t === entry.endTime ? 'selected' : ''}>${formatTime12(t)}</option>`).join('')}</select>
          </div>
        </div>
        <div class="two-col">
          <div class="field">
            <label class="fl">Location</label>
            <input type="text" id="edit-personal-location" class="fi" value="${escapeHtml(entry.location || '')}">
          </div>
          <div class="field">
            <label class="fl">Priority</label>
            <select id="edit-personal-priority" class="fi">
              <option value="normal" ${entry.priority === 'normal' ? 'selected' : ''}>Normal</option>
              <option value="important" ${entry.priority === 'important' ? 'selected' : ''}>Important</option>
              <option value="urgent" ${entry.priority === 'urgent' ? 'selected' : ''}>Urgent</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label class="fl">Description</label>
          <textarea id="edit-personal-description" class="fi" rows="2">${escapeHtml(entry.description || '')}</textarea>
        </div>
      </div>
    `;
    
    const confirmed = await MODAL.confirm('Edit Personal Study Time', modalContent, { confirmLabel: 'Save Changes', cancelLabel: 'Cancel', width: '500px' });
    if (!confirmed) return;
    
    const newDay = document.getElementById('edit-personal-day')?.value;
    const newStartTime = document.getElementById('edit-personal-start')?.value;
    const newEndTime = document.getElementById('edit-personal-end')?.value;
    const newTitle = document.getElementById('edit-personal-title')?.value.trim();
    const newLocation = document.getElementById('edit-personal-location')?.value.trim();
    const newPriority = document.getElementById('edit-personal-priority')?.value;
    const newDescription = document.getElementById('edit-personal-description')?.value.trim();
    
    if (!newTitle) { 
      await MODAL.alert('Missing Info', 'Please enter a study title.'); 
      return; 
    }
    
    core().state.personalStudyTimes[index] = { 
      ...entry, 
      day: newDay, 
      startTime: newStartTime, 
      endTime: newEndTime, 
      title: newTitle, 
      location: newLocation, 
      priority: newPriority, 
      description: newDescription, 
      updatedAt: Date.now() 
    };
    
    await savePersonalStudyTimes();
    await MODAL.close();
    await showPersonalStudyEditor();
    if (typeof STUDENT_CALENDAR !== 'undefined') await STUDENT_CALENDAR.loadCalendarView();
    await MODAL.success('Study Time Updated', 'Personal study time has been updated.');
  }
  
  // ==================== REMOVE PERSONAL STUDY ENTRY ====================
  
  async function removePersonalStudyEntry(index) {
    const entry = core().state.personalStudyTimes[index];
    if (!entry) return;
    
    const confirmed = await MODAL.confirm('Remove Study Time', 
      `<div style="text-align: center;">
         <i class="fas fa-trash-alt" style="font-size: 48px; color: var(--danger); margin-bottom: 15px;"></i>
         <p>Remove <strong>${escapeHtml(entry.title)}</strong> from your study schedule?</p>
         <p>${entry.day} at ${formatTime12(entry.startTime)} - ${formatTime12(entry.endTime)}</p>
       </div>`, 
      { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    
    core().state.personalStudyTimes.splice(index, 1);
    await savePersonalStudyTimes();
    await MODAL.close();
    await showPersonalStudyEditor();
    if (typeof STUDENT_CALENDAR !== 'undefined') await STUDENT_CALENDAR.loadCalendarView();
    await MODAL.success('Study Time Removed', 'Personal study time has been removed.');
  }
  
  // ==================== SYNC FROM CLOUD ====================
  
  async function syncFromCloud() {
    await loadTimetable();
    await loadPersonalStudyTimes();
  }
  
  // ==================== EXPORTS ====================
  
  return {
    loadTimetable,
    saveTimetable,
    loadPersonalStudyTimes,
    savePersonalStudyTimes,
    showTimetableEditor,
    addTimetableEntry,
    removeTimetableEntry,
    showPersonalStudyEditor,
    addPersonalStudyEntry,
    editPersonalStudyEntry,
    removePersonalStudyEntry,
    archiveTimetableForCourse: async () => {},
    syncFromCloud
  };
})();

window.STUDENT_TIMETABLE = STUDENT_TIMETABLE;
console.log('[STUDENT_TIMETABLE] Module loaded with persistent Firestore storage');
