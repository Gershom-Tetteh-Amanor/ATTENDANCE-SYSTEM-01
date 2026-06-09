/* admin-co-ids.js — Co-Admin: ID Generation with Dynamic Department Support */
'use strict';

const ADMIN_CO_IDS = (() => {
  const core = () => window.ADMIN_CORE;
  
  async function renderIDs() {
    const container = document.getElementById('cadm-content');
    if (!container) return;
    
    try {
      const deptName = await core().getCoAdminDepartment();
      console.log('[CADM-IDS] Department name:', deptName);
      
      if (!deptName) {
        container.innerHTML = `
          <div class="pg">
            <div class="no-rec" style="text-align: center; padding: 40px;">
              <i class="fas fa-exclamation-triangle"></i> Department not found.<br><br>
              Please contact the system administrator to set up your department.
            </div>
          </div>
        `;
        return;
      }
      
      container.innerHTML = `
        <div class="pg">
          <h2><i class="fas fa-id-card"></i> Generate Unique Lecturer IDs</h2>
          <p class="sub">Department: <strong><i class="fas fa-building"></i> ${escapeHtml(deptName)}</strong></p>
          
          <div class="inner-panel" style="margin-bottom: 20px;">
            <h3><i class="fas fa-plus-circle"></i> Generate New ID</h3>
            <div class="two-col">
              <div class="field">
                <label class="fl"><i class="fas fa-envelope"></i> Lecturer Email</label>
                <input type="email" id="cadm-uid-email" class="fi" placeholder="lecturer@ug.edu.gh">
              </div>
              <div class="field">
                <label class="fl"><i class="fas fa-building"></i> Department</label>
                <select id="cadm-uid-dept" class="fi">
                  <option value="">Loading departments...</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label class="fl"><i class="fas fa-user"></i> Lecturer Name</label>
              <input type="text" id="cadm-uid-name" class="fi" placeholder="Full name">
            </div>
            <button class="btn btn-ug" onclick="ADMIN_CO_IDS.generateUID()">
              <i class="fas fa-magic"></i> Generate ID & Send
            </button>
          </div>
          
          <div id="cadm-uids-list">
            <div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading UIDs...</div>
          </div>
        </div>
      `;
      
      // Populate department dropdown dynamically
      if (typeof DEPARTMENTS !== 'undefined') {
        DEPARTMENTS.populateDepartmentSelect('cadm-uid-dept', '', true);
      }
      
      await refreshUIDList();
      
    } catch(err) {
      console.error('[CADM-IDS] Render error:', err);
      container.innerHTML = `
        <div class="pg">
          <div class="no-rec" style="text-align: center; padding: 40px;">
            <i class="fas fa-exclamation-triangle"></i> Error loading: ${escapeHtml(err.message)}
          </div>
        </div>
      `;
    }
  }

  async function refreshUIDList() {
    const container = document.getElementById('cadm-uids-list');
    if (!container) return;
    
    try {
      const deptName = await core().getCoAdminDepartment();
      console.log('[CADM-IDS] Refreshing UIDs for department:', deptName);
      
      if (!deptName) {
        container.innerHTML = '<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Department not found.</div>';
        return;
      }
      
      let uids = await DB.UID.getAll();
      console.log('[CADM-IDS] Total UIDs from DB:', uids.length);
      
      // Filter by department
      uids = uids.filter(u => u.department === deptName);
      console.log('[CADM-IDS] UIDs in department:', uids.length);
      
      const available = uids.filter(u => u.status === 'available');
      const assigned = uids.filter(u => u.status === 'assigned');
      const revoked = uids.filter(u => u.status === 'revoked');
      
      if (uids.length === 0) {
        container.innerHTML = `
          <div class="no-rec" style="text-align: center; padding: 40px;">
            <i class="fas fa-inbox"></i> No UIDs generated for ${escapeHtml(deptName)} department.<br><br>
            <i class="fas fa-info-circle"></i> Use the form above to generate a Unique ID for a lecturer.
          </div>
        `;
        return;
      }
      
      let html = `
        <div class="stats-grid" style="margin-bottom: 20px;">
          <div class="stat-card">
            <div class="stat-value">${available.length}</div>
            <div class="stat-label"><i class="fas fa-check-circle"></i> Available</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">${assigned.length}</div>
            <div class="stat-label"><i class="fas fa-user-check"></i> Assigned</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">${revoked.length}</div>
            <div class="stat-label"><i class="fas fa-ban"></i> Revoked</div>
          </div>
        </div>
      `;
      
      if (available.length > 0) {
        html += `
          <h3 style="margin-top: 20px; margin-bottom: 10px;"><i class="fas fa-check-circle"></i> Available UIDs</h3>
          <div class="courses-grid">
            ${available.map(u => `
              <div class="course-card" style="border-left: 4px solid var(--teal);">
                <div class="course-header">
                  <span class="course-code"><i class="fas fa-key"></i> ${escapeHtml(u.id)}</span>
                  <span class="badge" style="background: var(--teal);"><i class="fas fa-check-circle"></i> Available</span>
                </div>
                <div class="course-name"><i class="fas fa-user"></i> ${escapeHtml(u.lecturerName) || 'No name'}</div>
                <div class="course-stats">
                  <span><i class="fas fa-envelope"></i> ${escapeHtml(u.email) || 'No email'}</span>
                  <span><i class="fas fa-building"></i> ${escapeHtml(u.department)}</span>
                  <span><i class="fas fa-calendar-alt"></i> Created: ${new Date(u.createdAt).toLocaleDateString()}</span>
                </div>
                <div class="course-buttons">
                  <button class="btn btn-danger btn-sm" onclick="ADMIN_CO_IDS.revokeUID('${u.id}')">
                    <i class="fas fa-ban"></i> Revoke
                  </button>
                  <button class="btn btn-secondary btn-sm" onclick="ADMIN_CO_IDS.resendUID('${u.id}')">
                    <i class="fas fa-paper-plane"></i> Resend
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
      
      if (assigned.length > 0) {
        html += `
          <h3 style="margin-top: 20px; margin-bottom: 10px;"><i class="fas fa-user-check"></i> Assigned UIDs</h3>
          <div class="courses-grid">
            ${assigned.map(u => `
              <div class="course-card" style="border-left: 4px solid var(--amber); opacity: 0.85;">
                <div class="course-header">
                  <span class="course-code"><i class="fas fa-key"></i> ${escapeHtml(u.id)}</span>
                  <span class="badge" style="background: var(--amber);"><i class="fas fa-user-check"></i> Assigned</span>
                </div>
                <div class="course-name"><i class="fas fa-user"></i> To: ${escapeHtml(u.lecturerName || 'Unknown')}</div>
                <div class="course-stats">
                  <span><i class="fas fa-envelope"></i> ${escapeHtml(u.assignedTo || u.email)}</span>
                  <span><i class="fas fa-calendar-alt"></i> Assigned: ${u.assignedAt ? new Date(u.assignedAt).toLocaleDateString() : 'Unknown'}</span>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
      
      if (revoked.length > 0) {
        html += `
          <h3 style="margin-top: 20px; margin-bottom: 10px;"><i class="fas fa-ban"></i> Revoked UIDs</h3>
          <div class="courses-grid">
            ${revoked.map(u => `
              <div class="course-card" style="border-left: 4px solid var(--danger); opacity: 0.7;">
                <div class="course-header">
                  <span class="course-code"><i class="fas fa-key"></i> ${escapeHtml(u.id)}</span>
                  <span class="badge" style="background: var(--danger);"><i class="fas fa-ban"></i> Revoked</span>
                </div>
                <div class="course-name"><i class="fas fa-envelope"></i> ${escapeHtml(u.email) || 'No email'}</div>
                <div class="course-stats">
                  <span><i class="fas fa-calendar-alt"></i> Revoked: ${u.revokedAt ? new Date(u.revokedAt).toLocaleDateString() : 'Unknown'}</span>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
      
      container.innerHTML = html;
      
    } catch(err) {
      console.error('[CADM-IDS] Refresh error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${escapeHtml(err.message)}</div>`;
    }
  }

  async function generateUID() {
    const email = document.getElementById('cadm-uid-email')?.value.trim().toLowerCase();
    const dept = document.getElementById('cadm-uid-dept')?.value;
    const name = document.getElementById('cadm-uid-name')?.value.trim();
    
    if (!email) { 
      await MODAL.alert('Required', '<i class="fas fa-exclamation-triangle"></i> Please enter lecturer email.'); 
      return; 
    }
    if (!dept) { 
      await MODAL.alert('Required', '<i class="fas fa-exclamation-triangle"></i> Please select department.'); 
      return; 
    }
    if (!name) { 
      await MODAL.alert('Required', '<i class="fas fa-exclamation-triangle"></i> Please enter lecturer name.'); 
      return; 
    }
    
    if (!email.endsWith('@ug.edu.gh') && !email.includes('@')) {
      await MODAL.alert('Invalid Email', '<i class="fas fa-exclamation-triangle"></i> Please enter a valid email address.');
      return;
    }
    
    try {
      const myDept = await core().getCoAdminDepartment();
      if (!myDept) {
        await MODAL.error('Error', 'Department not found. Please contact administrator.');
        return;
      }
      
      // If department dropdown has a value, use it; otherwise use co-admin's department
      const selectedDept = dept || myDept;
      
      const uid = 'LEC-' + Math.random().toString(36).substring(2, 12).toUpperCase();
      
      await DB.UID.set(uid, { 
        id: uid, 
        department: selectedDept, 
        email: email,
        lecturerName: name,
        status: 'available', 
        createdAt: Date.now() 
      });
      
      await AUTH._sendUIDEmail(uid, name, email, selectedDept);
      
      await MODAL.success('Generated', `<i class="fas fa-check-circle"></i> ${uid} generated and sent to ${email}`);
      
      // Clear form fields
      document.getElementById('cadm-uid-email').value = '';
      document.getElementById('cadm-uid-name').value = '';
      
      await refreshUIDList();
      
    } catch(err) {
      console.error('[CADM-IDS] Generate error:', err);
      await MODAL.error('Error', err.message || 'Failed to generate UID.');
    }
  }

  async function revokeUID(uid) {
    const confirmed = await MODAL.confirm(
      'Revoke UID', 
      `<i class="fas fa-ban"></i> Are you sure you want to revoke ${uid}? This action cannot be undone.`, 
      { confirmCls: 'btn-danger', confirmLabel: 'Yes, Revoke' }
    );
    if (!confirmed) return;
    
    try {
      await DB.UID.update(uid, { status: 'revoked', revokedAt: Date.now() });
      await MODAL.success('Revoked', `<i class="fas fa-check-circle"></i> ${uid} has been revoked.`);
      await refreshUIDList();
    } catch(err) {
      console.error('[CADM-IDS] Revoke error:', err);
      await MODAL.error('Error', err.message);
    }
  }

  async function resendUID(uid) {
    try {
      const uidData = await DB.UID.get(uid);
      if (!uidData) {
        await MODAL.error('Error', 'UID not found.');
        return;
      }
      
      const deptName = uidData.department;
      const lecturerName = uidData.lecturerName;
      const email = uidData.email || uidData.assignedTo;
      
      if (!email) {
        await MODAL.error('Error', 'No email address associated with this UID.');
        return;
      }
      
      await AUTH._sendUIDEmail(uid, lecturerName, email, deptName);
      
      await MODAL.success('Resent', `<i class="fas fa-check-circle"></i> UID ${uid} has been resent to ${email}`);
      
      await refreshUIDList();
      
    } catch(err) {
      console.error('[CADM-IDS] Resend error:', err);
      await MODAL.error('Error', err.message);
    }
  }

  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return {
    renderIDs,
    refreshUIDList,
    generateUID,
    revokeUID,
    resendUID
  };
})();

window.ADMIN_CO_IDS = ADMIN_CO_IDS;
console.log('[ADMIN_CO_IDS] Module loaded with dynamic department support');
