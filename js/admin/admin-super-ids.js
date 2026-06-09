/* admin-super-ids.js — Super Admin: Unique ID Management with Professional Icons */
'use strict';

const ADMIN_SUPER_IDS = (() => {
  const core = () => window.ADMIN_CORE;
  let currentUidList = [];
  
  async function renderIDs() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-id-card"></i> Generate Unique Lecturer IDs</h2>
        <div class="inner-panel">
          <h3><i class="fas fa-plus-circle"></i> Generate New ID</h3>
          <div class="two-col">
            <div class="field">
              <label class="fl"><i class="fas fa-envelope"></i> Lecturer Email</label>
              <input type="email" id="new-uid-email" class="fi" placeholder="lecturer@ug.edu.gh">
            </div>
            <div class="field">
              <label class="fl"><i class="fas fa-building"></i> Department</label>
              <select id="new-uid-dept" class="fi">
                <option value="">Loading departments...</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label class="fl"><i class="fas fa-user"></i> Lecturer Name</label>
            <input type="text" id="new-uid-name" class="fi" placeholder="Full name of lecturer">
          </div>
          <button class="btn btn-ug" onclick="ADMIN_SUPER_IDS.generateUID()"><i class="fas fa-magic"></i> Generate ID & Send Email</button>
        </div>
        
        <div class="filter-bar" style="margin-top: 20px; margin-bottom: 15px;">
          <div><label class="fl"><i class="fas fa-building"></i> Department</label><select id="filter-uid-dept" class="fi" onchange="ADMIN_SUPER_IDS.refreshUIDList()"><option value="">All</option></select></div>
          <div><label class="fl"><i class="fas fa-tag"></i> Status</label><select id="filter-uid-status" class="fi" onchange="ADMIN_SUPER_IDS.refreshUIDList()"><option value="">All</option><option value="available">Available</option><option value="assigned">Assigned</option><option value="revoked">Revoked</option></select></div>
        </div>
        
        <div id="uids-list">
          <div class="att-empty"><i class="fas fa-spinner fa-pulse"></i> Loading UIDs...</div>
        </div>
      </div>
    `;
    
    // Populate department dropdowns dynamically
    if (typeof DEPARTMENTS !== 'undefined') {
      DEPARTMENTS.populateDepartmentSelect('new-uid-dept', '', true);
      DEPARTMENTS.populateDepartmentSelect('filter-uid-dept', '', true);
    }
    
    await refreshUIDList();
  }

  async function refreshUIDList() {
    const container = document.getElementById('uids-list');
    if (!container) return;
    
    try {
      let uids = await DB.UID.getAll();
      const deptFilter = document.getElementById('filter-uid-dept')?.value;
      const statusFilter = document.getElementById('filter-uid-status')?.value;
      
      if (deptFilter) uids = uids.filter(u => u.department === deptFilter);
      if (statusFilter) uids = uids.filter(u => u.status === statusFilter);
      
      const available = uids.filter(u => u.status === 'available');
      const assigned = uids.filter(u => u.status === 'assigned');
      const revoked = uids.filter(u => u.status === 'revoked');
      currentUidList = uids;
      
      // Stats cards
      let html = `
        <div class="stats-grid" style="margin-bottom: 25px;">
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
      
      // Available UIDs Section (Card format)
      if (available.length > 0) {
        html += `
          <h3 style="margin-top: 20px; margin-bottom: 15px;"><i class="fas fa-check-circle"></i> Available UIDs</h3>
          <div class="courses-grid" style="margin-bottom: 30px;">
            ${available.map(u => `
              <div class="course-card" style="border-left: 4px solid var(--teal);">
                <div class="course-header">
                  <span class="course-code"><i class="fas fa-key"></i> ${core().escapeHtml(u.id)}</span>
                  <span class="badge" style="background: var(--teal);"><i class="fas fa-check-circle"></i> Available</span>
                </div>
                <div class="course-name" style="margin: 8px 0 4px 0;"><i class="fas fa-user"></i> ${core().escapeHtml(u.lecturerName) || 'No name'}</div>
                <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px;">
                  <span><i class="fas fa-envelope"></i> ${core().escapeHtml(u.email) || 'No email'}</span>
                  <span><i class="fas fa-building"></i> ${core().escapeHtml(u.department)}</span>
                  <span><i class="fas fa-calendar-alt"></i> Created: ${new Date(u.createdAt).toLocaleDateString()}</span>
                </div>
                <div class="course-buttons" style="display: flex; gap: 8px; margin-top: 8px;">
                  <button class="btn btn-danger btn-sm" onclick="ADMIN_SUPER_IDS.revokeUID('${u.id}')"><i class="fas fa-ban"></i> Revoke</button>
                  <button class="btn btn-secondary btn-sm" onclick="ADMIN_SUPER_IDS.resendUID('${u.id}')"><i class="fas fa-paper-plane"></i> Resend</button>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
      
      // Assigned UIDs Section (Card format - matching co-admin dashboard)
      if (assigned.length > 0) {
        html += `
          <h3 style="margin-top: 20px; margin-bottom: 15px;"><i class="fas fa-user-check"></i> Assigned UIDs</h3>
          <div class="courses-grid">
            ${assigned.map(u => `
              <div class="course-card" style="border-left: 4px solid var(--amber);">
                <div class="course-header">
                  <span class="course-code"><i class="fas fa-key"></i> ${core().escapeHtml(u.id)}</span>
                  <span class="badge" style="background: var(--amber);"><i class="fas fa-user-check"></i> Assigned</span>
                </div>
                <div class="course-name" style="margin: 8px 0 4px 0;"><i class="fas fa-user"></i> ${core().escapeHtml(u.lecturerName || 'Unknown')}</div>
                <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px;">
                  <span><i class="fas fa-envelope"></i> ${core().escapeHtml(u.assignedTo || u.email)}</span>
                  <span><i class="fas fa-building"></i> ${core().escapeHtml(u.department)}</span>
                  <span><i class="fas fa-calendar-alt"></i> Assigned: ${u.assignedAt ? new Date(u.assignedAt).toLocaleDateString() : 'Unknown'}</span>
                </div>
                <div class="course-buttons" style="display: flex; gap: 8px; margin-top: 8px;">
                  <button class="btn btn-danger btn-sm" onclick="ADMIN_SUPER_IDS.revokeUID('${u.id}')"><i class="fas fa-ban"></i> Revoke</button>
                  <button class="btn btn-secondary btn-sm" onclick="ADMIN_SUPER_IDS.resendUID('${u.id}')"><i class="fas fa-paper-plane"></i> Resend</button>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
      
      // Revoked UIDs Section (Card format)
      if (revoked.length > 0) {
        html += `
          <h3 style="margin-top: 20px; margin-bottom: 15px;"><i class="fas fa-ban"></i> Revoked UIDs</h3>
          <div class="courses-grid">
            ${revoked.map(u => `
              <div class="course-card" style="border-left: 4px solid var(--danger); opacity: 0.8;">
                <div class="course-header">
                  <span class="course-code"><i class="fas fa-key"></i> ${core().escapeHtml(u.id)}</span>
                  <span class="badge" style="background: var(--danger);"><i class="fas fa-ban"></i> Revoked</span>
                </div>
                <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin-top: 12px;">
                  <span><i class="fas fa-envelope"></i> ${core().escapeHtml(u.email) || 'No email'}</span>
                  <span><i class="fas fa-building"></i> ${core().escapeHtml(u.department)}</span>
                  <span><i class="fas fa-calendar-alt"></i> Revoked: ${u.revokedAt ? new Date(u.revokedAt).toLocaleDateString() : 'Unknown'}</span>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
      
      if (uids.length === 0) {
        html += `
          <div class="no-rec" style="text-align: center; padding: 40px;">
            <i class="fas fa-inbox"></i> No UIDs found.<br><br>
            <i class="fas fa-info-circle"></i> Use the form above to generate a Unique ID for a lecturer.
          </div>
        `;
      }
      
      container.innerHTML = html;
      
    } catch(err) { 
      console.error('[ADMIN_SUPER_IDS] Refresh error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${core().escapeHtml(err.message)}</div>`; 
    }
  }

  async function generateUID() {
    const email = document.getElementById('new-uid-email')?.value.trim().toLowerCase();
    const dept = document.getElementById('new-uid-dept')?.value;
    const name = document.getElementById('new-uid-name')?.value.trim();
    
    if (!email) { await MODAL.alert('Required', '<i class="fas fa-exclamation-triangle"></i> Please enter lecturer email.'); return; }
    if (!dept) { await MODAL.alert('Required', '<i class="fas fa-exclamation-triangle"></i> Please select department.'); return; }
    if (!name) { await MODAL.alert('Required', '<i class="fas fa-exclamation-triangle"></i> Please enter lecturer name.'); return; }
    
    if (!email.endsWith('@ug.edu.gh') && !email.includes('@')) {
      await MODAL.alert('Invalid Email', '<i class="fas fa-exclamation-triangle"></i> Please enter a valid email address.');
      return;
    }
    
    const uid = 'LEC-' + Math.random().toString(36).substring(2, 12).toUpperCase();
    
    await DB.UID.set(uid, { 
      id: uid, 
      department: dept, 
      email: email,
      lecturerName: name,
      status: 'available', 
      createdAt: Date.now() 
    });
    
    await AUTH._sendUIDEmail(uid, name, email, dept);
    
    await MODAL.success('Generated', `<i class="fas fa-check-circle"></i> ${uid} generated and sent to ${email}`);
    
    document.getElementById('new-uid-email').value = '';
    document.getElementById('new-uid-name').value = '';
    
    await refreshUIDList();
  }

  async function revokeUID(uid) {
    const confirmed = await MODAL.confirm('Revoke UID', `<i class="fas fa-ban"></i> Are you sure you want to revoke ${uid}? This action cannot be undone.`, { confirmCls: 'btn-danger', confirmLabel: 'Yes, Revoke' });
    if (!confirmed) return;
    await DB.UID.update(uid, { status: 'revoked', revokedAt: Date.now() });
    await MODAL.success('Revoked', `<i class="fas fa-check-circle"></i> ${uid} has been revoked.`);
    await refreshUIDList();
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
      console.error('[ADMIN_SUPER_IDS] Resend error:', err);
      await MODAL.error('Error', err.message);
    }
  }

  return {
    renderIDs,
    refreshUIDList,
    generateUID,
    revokeUID,
    resendUID
  };
})();

window.ADMIN_SUPER_IDS = ADMIN_SUPER_IDS;
console.log('[ADMIN_SUPER_IDS] Module loaded with dynamic department support');
