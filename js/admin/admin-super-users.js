/* admin-super-users.js — Super Admin: Lecturers and Co-Admins Management with Dynamic Departments */
'use strict';

const ADMIN_SUPER_USERS = (() => {
  const core = () => window.ADMIN_CORE;
  
  // ==================== LECTURERS MANAGEMENT ====================
  async function renderLecturers() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-chalkboard-user"></i> Lecturers</h2>
        <div class="filter-bar">
          <div><label class="fl"><i class="fas fa-building"></i> Department</label><select id="filter-lec-dept" class="fi" onchange="ADMIN_SUPER_USERS.loadLecturers()"><option value="">All</option></select></div>
          <div><label class="fl"><i class="fas fa-tag"></i> Status</label><select id="filter-lec-status" class="fi" onchange="ADMIN_SUPER_USERS.loadLecturers()"><option value="">All</option><option value="active">Active</option><option value="suspended">Suspended</option></select></div>
          <div><button class="btn btn-secondary" onclick="ADMIN_SUPER_USERS.loadLecturers()"><i class="fas fa-sync-alt"></i> Refresh</button></div>
        </div>
        <div id="lecturers-list"></div>
      </div>
    `;
    
    // Populate department dropdown dynamically
    if (typeof DEPARTMENTS !== 'undefined') {
      DEPARTMENTS.populateDepartmentSelect('filter-lec-dept', '', true);
    }
    
    await loadLecturers();
  }

  async function loadLecturers() {
    const container = document.getElementById('lecturers-list');
    if (!container) return;
    
    try {
      let lecturers = await DB.LEC.getAll();
      const deptFilter = document.getElementById('filter-lec-dept')?.value;
      const statusFilter = document.getElementById('filter-lec-status')?.value;
      
      if (deptFilter) lecturers = lecturers.filter(l => l.department === deptFilter);
      if (statusFilter) lecturers = lecturers.filter(l => (statusFilter === 'active' ? l.status !== 'suspended' : l.status === 'suspended'));
      
      if (!lecturers.length) { 
        container.innerHTML = '<div class="no-rec"><i class="fas fa-inbox"></i> No lecturers found.</div>'; 
        return; 
      }
      
      const activeLecturers = lecturers.filter(l => l.status !== 'suspended');
      const suspendedLecturers = lecturers.filter(l => l.status === 'suspended');
      
      let html = `
        <div class="stats-grid" style="margin-bottom: 25px;">
          <div class="stat-card"><div class="stat-value">${lecturers.length}</div><div class="stat-label">Total Lecturers</div></div>
          <div class="stat-card"><div class="stat-value">${activeLecturers.length}</div><div class="stat-label">Active</div></div>
          <div class="stat-card"><div class="stat-value">${suspendedLecturers.length}</div><div class="stat-label">Suspended</div></div>
        </div>
      `;
      
      if (activeLecturers.length > 0) {
        html += `
          <h3 style="margin-top: 20px; margin-bottom: 15px;">Active Lecturers</h3>
          <div class="courses-grid">
            ${activeLecturers.map(lec => `
              <div class="course-card" style="border-left: 4px solid var(--teal);">
                <div class="course-header">
                  <span class="course-code"><i class="fas fa-chalkboard-user"></i> ${core().escapeHtml(lec.name)}</span>
                  <span class="badge" style="background: var(--teal);">Active</span>
                </div>
                <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin: 8px 0 12px 0;">
                  <span><i class="fas fa-envelope"></i> ${core().escapeHtml(lec.email)}</span>
                  <span><i class="fas fa-key"></i> ID: ${core().escapeHtml(lec.lecId || 'N/A')}</span>
                  <span><i class="fas fa-building"></i> ${core().escapeHtml(lec.department || 'N/A')}</span>
                  <span>Joined: ${new Date(lec.createdAt).toLocaleDateString()}</span>
                </div>
                <div class="course-buttons" style="display: flex; gap: 8px; margin-top: 8px;">
                  <button class="btn btn-warning btn-sm" onclick="ADMIN_SUPER_USERS.suspendLecturer('${lec.id}')"><i class="fas fa-pause"></i> Suspend</button>
                  <button class="btn btn-danger btn-sm" onclick="ADMIN_SUPER_USERS.removeLecturer('${lec.id}')"><i class="fas fa-trash-alt"></i> Remove</button>
                  <button class="btn btn-secondary btn-sm" onclick="ADMIN_SUPER_USERS.viewLecturerDetails('${lec.id}')"><i class="fas fa-info-circle"></i> Details</button>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
      
      if (suspendedLecturers.length > 0) {
        html += `
          <h3 style="margin-top: 20px; margin-bottom: 15px;">Suspended Lecturers</h3>
          <div class="courses-grid">
            ${suspendedLecturers.map(lec => `
              <div class="course-card" style="border-left: 4px solid var(--danger); opacity: 0.85;">
                <div class="course-header">
                  <span class="course-code"><i class="fas fa-chalkboard-user"></i> ${core().escapeHtml(lec.name)}</span>
                  <span class="badge" style="background: var(--danger);">Suspended</span>
                </div>
                <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin: 8px 0 12px 0;">
                  <span><i class="fas fa-envelope"></i> ${core().escapeHtml(lec.email)}</span>
                  <span><i class="fas fa-key"></i> ID: ${core().escapeHtml(lec.lecId || 'N/A')}</span>
                  <span><i class="fas fa-building"></i> ${core().escapeHtml(lec.department || 'N/A')}</span>
                  <span>Suspended: ${lec.suspendedAt ? new Date(lec.suspendedAt).toLocaleDateString() : 'Unknown'}</span>
                </div>
                <div class="course-buttons" style="display: flex; gap: 8px; margin-top: 8px;">
                  <button class="btn btn-teal btn-sm" onclick="ADMIN_SUPER_USERS.unsuspendLecturer('${lec.id}')"><i class="fas fa-play"></i> Unsuspend</button>
                  <button class="btn btn-danger btn-sm" onclick="ADMIN_SUPER_USERS.removeLecturer('${lec.id}')"><i class="fas fa-trash-alt"></i> Remove</button>
                </div>
              </div>
            `).join('')}
          </div>
        `;
      }
      
      container.innerHTML = html;
      
    } catch(err) { 
      console.error('[ADMIN_SUPER_USERS] Load lecturers error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error: ${core().escapeHtml(err.message)}</div>`; 
    }
  }

  async function suspendLecturer(lecId) {
    const confirmed = await MODAL.confirm('Suspend Lecturer', 'Suspend this lecturer? They will not be able to start new sessions.', { confirmCls: 'btn-warning' });
    if (!confirmed) return;
    await DB.LEC.update(lecId, { status: 'suspended', suspendedAt: Date.now() });
    await MODAL.success('Lecturer Suspended', 'Lecturer has been suspended.');
    await loadLecturers();
  }

  async function unsuspendLecturer(lecId) {
    const confirmed = await MODAL.confirm('Unsuspend Lecturer', 'Unsuspend this lecturer? They will be able to start sessions again.', { confirmCls: 'btn-teal' });
    if (!confirmed) return;
    await DB.LEC.update(lecId, { status: 'active', unsuspendedAt: Date.now() });
    await MODAL.success('Lecturer Unsuspended', 'Lecturer has been reactivated.');
    await loadLecturers();
  }

  async function removeLecturer(lecId) {
    const confirmed = await MODAL.confirm('Remove Lecturer', 'Permanently remove this lecturer? This action cannot be undone.', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    await DB.LEC.delete(lecId);
    await MODAL.success('Lecturer Removed', 'Lecturer has been removed from the system.');
    await loadLecturers();
  }

  async function viewLecturerDetails(lecId) {
    const lec = await DB.LEC.get(lecId);
    if (!lec) return;
    const sessions = await DB.SESSION.byLec(lecId);
    const totalStudents = sessions.reduce((sum, s) => sum + (s.records ? Object.values(s.records).length : 0), 0);
    
    const modalContent = `
      <div style="max-height: 60vh; overflow-y: auto;">
        <div style="background: linear-gradient(135deg, var(--ug), #001f5c); color: white; padding: 15px; border-radius: 12px; margin-bottom: 15px;">
          <h3 style="margin: 0; color: white;"><i class="fas fa-chalkboard-user"></i> ${core().escapeHtml(lec.name)}</h3>
          <p style="margin: 5px 0 0; opacity: 0.9;"><i class="fas fa-envelope"></i> ${core().escapeHtml(lec.email)}</p>
        </div>
        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 15px;">
          <div style="background: var(--surface2); border-radius: 8px; padding: 10px; text-align: center;">
            <div style="font-size: 20px; font-weight: bold; color: var(--ug);">${sessions.length}</div>
            <div style="font-size: 11px; color: var(--text3);">Total Sessions</div>
          </div>
          <div style="background: var(--surface2); border-radius: 8px; padding: 10px; text-align: center;">
            <div style="font-size: 20px; font-weight: bold; color: var(--teal);">${totalStudents}</div>
            <div style="font-size: 11px; color: var(--text3);">Total Check-ins</div>
          </div>
          <div style="background: var(--surface2); border-radius: 8px; padding: 10px; text-align: center;">
            <div style="font-size: 20px; font-weight: bold; color: ${lec.status === 'suspended' ? 'var(--danger)' : 'var(--teal)'};">${lec.status === 'suspended' ? 'Suspended' : 'Active'}</div>
            <div style="font-size: 11px; color: var(--text3);">Status</div>
          </div>
        </div>
        <div class="field">
          <label class="fl"><i class="fas fa-key"></i> Lecturer ID</label>
          <input type="text" class="fi" value="${core().escapeHtml(lec.lecId || 'N/A')}" readonly>
        </div>
        <div class="field">
          <label class="fl"><i class="fas fa-building"></i> Department</label>
          <input type="text" class="fi" value="${core().escapeHtml(lec.department || 'N/A')}" readonly>
        </div>
        <div class="field">
          <label class="fl"><i class="fas fa-calendar-alt"></i> Registered On</label>
          <input type="text" class="fi" value="${new Date(lec.createdAt).toLocaleString()}" readonly>
        </div>
        ${lec.status === 'suspended' && lec.suspendedAt ? `
          <div class="field">
            <label class="fl"><i class="fas fa-ban"></i> Suspended On</label>
            <input type="text" class="fi" value="${new Date(lec.suspendedAt).toLocaleString()}" readonly>
          </div>
        ` : ''}
      </div>
    `;
    
    await MODAL.alert(`Lecturer Details: ${core().escapeHtml(lec.name)}`, modalContent, { 
      icon: '<i class="fas fa-chalkboard-user"></i>', 
      btnLabel: 'Close', 
      width: '450px' 
    });
  }

  // ==================== CO-ADMINS MANAGEMENT ====================
  
  async function renderCoAdmins() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-user-tie"></i> Co-Administrators</h2>
        <div class="inner-panel">
          <h3><i class="fas fa-user-plus"></i> Add Joint Administrator (Maximum 3)</h3>
          <div class="two-col">
            <div class="field"><label class="fl"><i class="fas fa-user"></i> Full Name</label><input type="text" id="joint-name" class="fi"/></div>
            <div class="field"><label class="fl"><i class="fas fa-envelope"></i> Email Address</label><input type="email" id="joint-email" class="fi"/></div>
          </div>
          <div class="field"><label class="fl"><i class="fas fa-building"></i> Department</label><select id="joint-dept" class="fi"><option value="">Select Department</option></select></div>
          <button class="btn btn-ug" onclick="ADMIN_SUPER_USERS.addJointAdmin()"><i class="fas fa-user-plus"></i> Add Joint Administrator</button>
          <p class="note" style="margin-top: 10px;">Joint administrators have full co-admin access and do not require email verification.</p>
        </div>
        <div class="filter-bar" style="margin-top: 20px;">
          <div><label class="fl"><i class="fas fa-building"></i> Department</label><select id="filter-ca-dept" class="fi" onchange="ADMIN_SUPER_USERS.loadCoAdmins()"><option value="">All Departments</option></select></div>
          <div><label class="fl"><i class="fas fa-tag"></i> Status</label><select id="filter-ca-status" class="fi" onchange="ADMIN_SUPER_USERS.loadCoAdmins()"><option value="">All Status</option><option value="pending">Pending Approval</option><option value="approved">Approved</option><option value="revoked">Revoked</option><option value="joint">Joint Administrator</option></select></div>
          <div><button class="btn btn-secondary btn-sm" onclick="ADMIN_SUPER_USERS.loadCoAdmins()"><i class="fas fa-sync-alt"></i> Refresh</button></div>
        </div>
        <div id="coadmins-list"></div>
      </div>
    `;
    
    // Populate department dropdowns dynamically
    if (typeof DEPARTMENTS !== 'undefined') {
      DEPARTMENTS.populateDepartmentSelect('joint-dept', '', true);
      DEPARTMENTS.populateDepartmentSelect('filter-ca-dept', '', true);
    }
    
    await loadCoAdmins();
  }

  async function loadCoAdmins() {
    const container = document.getElementById('coadmins-list');
    if (!container) return;
    
    try {
      let cas = await DB.CA.getAll();
      const deptFilter = document.getElementById('filter-ca-dept')?.value;
      const statusFilter = document.getElementById('filter-ca-status')?.value;
      if (deptFilter) cas = cas.filter(c => c.department === deptFilter);
      if (statusFilter) cas = cas.filter(c => c.status === statusFilter);
      
      const pending = cas.filter(c => c.status === 'pending');
      const approved = cas.filter(c => c.status === 'approved');
      const joint = cas.filter(c => c.status === 'joint');
      const revoked = cas.filter(c => c.status === 'revoked');
      
      let html = `<div class="stats-grid" style="margin-bottom: 25px;">
        <div class="stat-card"><div class="stat-value">${pending.length}</div><div class="stat-label">Pending Approval</div></div>
        <div class="stat-card"><div class="stat-value">${approved.length}</div><div class="stat-label">Approved</div></div>
        <div class="stat-card"><div class="stat-value">${joint.length}</div><div class="stat-label">Joint Admins</div></div>
        <div class="stat-card"><div class="stat-value">${revoked.length}</div><div class="stat-label">Revoked</div></div>
      </div>`;
      
      // Pending Approval - Shows Approve button
      if (pending.length) html += `<div class="inner-panel"><h3><i class="fas fa-clock"></i> Pending Applications</h3><p class="sub">These applicants are waiting for admin approval.</p><div class="courses-grid">${pending.map(ca => `
        <div class="course-card" style="border-left: 4px solid var(--amber);">
          <div class="course-header">
            <span class="course-code"><i class="fas fa-user"></i> ${core().escapeHtml(ca.name)}</span>
            <span class="badge" style="background: var(--amber);">Pending</span>
          </div>
          <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin: 8px 0 12px 0;">
            <span><i class="fas fa-envelope"></i> ${core().escapeHtml(ca.email)}</span>
            <span><i class="fas fa-building"></i> ${core().escapeHtml(ca.department)}</span>
            <span>Applied: ${new Date(ca.createdAt).toLocaleDateString()}</span>
          </div>
          <div class="course-buttons" style="display: flex; gap: 8px;">
            <button class="btn btn-teal btn-sm" onclick="ADMIN_SUPER_USERS.approveCA('${ca.id}')"><i class="fas fa-check"></i> Approve</button>
            <button class="btn btn-danger btn-sm" onclick="ADMIN_SUPER_USERS.rejectCA('${ca.id}')"><i class="fas fa-times"></i> Reject</button>
          </div>
        </div>
      `).join('')}</div></div>`;
      
      // Approved Co-Admins
      if (approved.length) html += `<div class="inner-panel"><h3><i class="fas fa-check-circle"></i> Approved Co-Admins</h3><div class="courses-grid">${approved.map(ca => `
        <div class="course-card" style="border-left: 4px solid var(--teal);">
          <div class="course-header">
            <span class="course-code"><i class="fas fa-user"></i> ${core().escapeHtml(ca.name)}</span>
            <span class="badge" style="background: var(--teal);">Approved</span>
          </div>
          <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin: 8px 0 12px 0;">
            <span><i class="fas fa-envelope"></i> ${core().escapeHtml(ca.email)}</span>
            <span><i class="fas fa-building"></i> ${core().escapeHtml(ca.department)}</span>
            <span>Approved: ${ca.approvedAt ? new Date(ca.approvedAt).toLocaleDateString() : 'N/A'}</span>
          </div>
          <div class="course-buttons"><button class="btn btn-warning btn-sm" onclick="ADMIN_SUPER_USERS.revokeCA('${ca.id}')"><i class="fas fa-ban"></i> Revoke Access</button></div>
        </div>
      `).join('')}</div></div>`;
      
      // Joint Administrators
      if (joint.length) html += `<div class="inner-panel"><h3><i class="fas fa-users"></i> Joint Administrators (${joint.length}/3)</h3><p class="sub">Joint administrators are added directly by the Super Admin and do not require email verification.</p><div class="courses-grid">${joint.map(ca => `
        <div class="course-card" style="border-left: 4px solid var(--ug);">
          <div class="course-header">
            <span class="course-code"><i class="fas fa-user-tie"></i> ${core().escapeHtml(ca.name)}</span>
            <span class="badge" style="background: var(--ug);">Joint Admin</span>
          </div>
          <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin: 8px 0 12px 0;">
            <span><i class="fas fa-envelope"></i> ${core().escapeHtml(ca.email)}</span>
            <span><i class="fas fa-building"></i> ${core().escapeHtml(ca.department)}</span>
          </div>
          <div class="course-buttons"><button class="btn btn-danger btn-sm" onclick="ADMIN_SUPER_USERS.removeJointAdmin('${ca.id}')"><i class="fas fa-user-minus"></i> Remove</button></div>
        </div>
      `).join('')}</div></div>`;
      
      // Revoked/Rejected
      if (revoked.length && (statusFilter === 'all' || statusFilter === 'revoked')) html += `<div class="inner-panel"><h3><i class="fas fa-ban"></i> Revoked Applications</h3><div class="courses-grid">${revoked.map(ca => `
        <div class="course-card" style="border-left: 4px solid var(--danger); opacity: 0.7;">
          <div class="course-header">
            <span class="course-code"><i class="fas fa-user"></i> ${core().escapeHtml(ca.name)}</span>
            <span class="badge" style="background: var(--danger);">Revoked</span>
          </div>
          <div class="course-stats" style="display: flex; flex-direction: column; gap: 4px; margin: 8px 0 12px 0;">
            <span><i class="fas fa-envelope"></i> ${core().escapeHtml(ca.email)}</span>
            <span><i class="fas fa-building"></i> ${core().escapeHtml(ca.department)}</span>
            <span>Revoked: ${ca.revokedAt ? new Date(ca.revokedAt).toLocaleDateString() : 'N/A'}</span>
          </div>
        </div>
      `).join('')}</div></div>`;
      
      container.innerHTML = html;
    } catch(err) { 
      console.error('[ADMIN_SUPER_USERS] Load coadmins error:', err);
      container.innerHTML = `<div class="no-rec"><i class="fas fa-exclamation-triangle"></i> Error loading co-admins: ${core().escapeHtml(err.message)}</div>`; 
    }
  }

  async function addJointAdmin() {
    const name = document.getElementById('joint-name')?.value.trim();
    const email = document.getElementById('joint-email')?.value.trim().toLowerCase();
    const dept = document.getElementById('joint-dept')?.value;
    
    if (!name || !email || !dept) { 
      await MODAL.alert('Missing Information', 'Please fill in all fields.'); 
      return; 
    }
    
    if (!email.includes('@') || !email.includes('.')) {
      await MODAL.alert('Invalid Email', 'Please enter a valid email address.');
      return;
    }
    
    const all = await DB.CA.getAll();
    if (all.filter(c => c.status === 'joint').length >= 3) { 
      await MODAL.error('Limit Reached', 'Maximum of 3 joint administrators allowed.'); 
      return; 
    }
    
    const id = 'joint_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
    const tempPassword = Math.random().toString(36).substring(2, 12) + 'A1!';
    const hashedPassword = await UI.hashPw(tempPassword);
    
    try {
      const userCredential = await firebase.auth().createUserWithEmailAndPassword(email, tempPassword);
      await userCredential.user.updateProfile({ displayName: name });
      
      await DB.CA.set(userCredential.user.uid, { 
        id: userCredential.user.uid,
        name: name, 
        email: email, 
        department: dept, 
        pwHash: hashedPassword, 
        status: 'joint', 
        createdAt: Date.now(),
        emailVerified: true,
        firebaseUid: userCredential.user.uid
      });
      
      await firebase.firestore().collection('userRoles').doc(userCredential.user.uid).set({
        role: 'coAdmin',
        entityId: userCredential.user.uid,
        email: email,
        createdAt: Date.now(),
        emailVerified: true
      });
      
      await MODAL.success(
        'Joint Administrator Added', 
        `<div style="text-align: center;">
           <i class="fas fa-check-circle" style="font-size: 48px; color: var(--teal); margin-bottom: 15px;"></i>
           <p><strong>${core().escapeHtml(name)}</strong> has been added as a Joint Administrator.</p>
           <p>Email: <strong>${core().escapeHtml(email)}</strong></p>
           <p>A temporary password has been set. Please share it securely with the new admin.</p>
           <div class="inner-panel" style="margin-top: 15px; background: var(--amber-s);">
             <p><strong>Temporary Password:</strong> <code style="font-size: 16px;">${tempPassword}</code></p>
             <p class="note">They will be prompted to change their password on first login.</p>
           </div>
         </div>`
      );
      
      document.getElementById('joint-name').value = '';
      document.getElementById('joint-email').value = '';
      document.getElementById('joint-dept').value = '';
      await loadCoAdmins();
      
    } catch (err) {
      console.error('[ADMIN] Add joint admin error:', err);
      await MODAL.error('Error', err.message || 'Failed to add joint administrator.');
    }
  }

  async function removeJointAdmin(id) {
    const confirmed = await MODAL.confirm('Remove Joint Administrator', 'Remove this joint administrator? This action cannot be undone.', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    await DB.CA.delete(id);
    await MODAL.success('Joint Administrator Removed', 'Joint administrator has been removed.');
    await loadCoAdmins();
  }

  async function approveCA(id) {
    console.log('[ADMIN] Approving co-admin:', id);
    
    try {
      const caDoc = await firebase.firestore().collection('cas').doc(id).get();
      const ca = caDoc.data();
      
      if (!ca) {
        await MODAL.error('Error', 'Co-admin application not found.');
        return;
      }
      
      const confirmed = await MODAL.confirm(
        'Approve Co-Administrator', 
        `<div style="text-align: center;">
           <i class="fas fa-user-check" style="font-size: 48px; color: var(--teal); margin-bottom: 15px;"></i>
           <p>Approve <strong>${core().escapeHtml(ca.name)}</strong> as a Co-Administrator?</p>
           <p>Email: <strong>${core().escapeHtml(ca.email)}</strong></p>
           <p>Department: <strong>${core().escapeHtml(ca.department)}</strong></p>
         </div>`,
        { confirmLabel: 'Yes, Approve', confirmCls: 'btn-ug' }
      );
      
      if (!confirmed) return;
      
      await firebase.firestore().collection('cas').doc(id).update({ 
        status: 'approved', 
        approvedAt: Date.now(),
        approvedBy: firebase.auth().currentUser?.uid
      });
      
      await firebase.firestore().collection('userRoles').doc(id).set({
        role: 'coAdmin',
        entityId: id,
        email: ca.email,
        createdAt: Date.now(),
        approvedAt: Date.now()
      }, { merge: true });
      
      let emailSent = false;
      try {
        const siteUrl = CONFIG.SITE_URL;
        const continueUrl = siteUrl.endsWith('/') ? siteUrl.slice(0, -1) : siteUrl;
        
        await firebase.auth().sendPasswordResetEmail(ca.email, {
          url: continueUrl,
          handleCodeInApp: false
        });
        emailSent = true;
      } catch (emailErr) {
        console.warn('[ADMIN] Could not send password reset email:', emailErr.message);
      }
      
      let message = `<div style="text-align: center;">
         <i class="fas fa-check-circle" style="font-size: 48px; color: var(--teal); margin-bottom: 15px;"></i>
         <p><strong>${core().escapeHtml(ca.name)}</strong> has been approved as a Co-Administrator.</p>`;
      
      if (emailSent) {
        message += `<p>A password setup email has been sent to <strong>${core().escapeHtml(ca.email)}</strong>.</p>`;
      } else {
        message += `<div class="strip-amber" style="margin-top: 15px; padding: 12px; border-radius: 8px;">
           <p><strong>Note:</strong> Could not send automatic email.</p>
           <p>The new co-admin should use the "Forgot Password" link on the login page to set up their password using their email: <strong>${core().escapeHtml(ca.email)}</strong></p>
         </div>`;
      }
      
      message += `</div>`;
      
      await MODAL.success('Co-Admin Approved', message);
      await loadCoAdmins();
      
    } catch(err) {
      console.error('[ADMIN] Approve CA error:', err);
      
      let errorMessage = err.message || 'Failed to approve co-admin.';
      
      if (err.code === 'auth/invalid-continue-uri') {
        errorMessage = 'The application URL is not properly configured. The co-admin can still log in using the "Forgot Password" link.';
      } else if (err.code === 'auth/missing-continue-uri') {
        errorMessage = 'Missing continue URL. The co-admin can still log in using the "Forgot Password" link.';
      }
      
      await MODAL.error('Error', errorMessage);
    }
  }
  
  async function rejectCA(id) { 
    const confirmed = await MODAL.confirm('Reject Application', 'Reject this co-admin application? The applicant will be notified.', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    await DB.CA.update(id, { status: 'revoked', revokedAt: Date.now(), revokedReason: 'rejected_by_admin' }); 
    await MODAL.success('Application Rejected', 'Application has been rejected.'); 
    await loadCoAdmins(); 
  }
  
  async function revokeCA(id) { 
    const confirmed = await MODAL.confirm('Revoke Access', 'Revoke this co-administrator access? They will no longer be able to log in.', { confirmCls: 'btn-danger' });
    if (!confirmed) return;
    await DB.CA.update(id, { status: 'revoked', revokedAt: Date.now(), revokedReason: 'revoked_by_admin' }); 
    await MODAL.success('Access Revoked', 'Co-administrator access has been revoked.'); 
    await loadCoAdmins(); 
  }

  return {
    renderLecturers,
    loadLecturers,
    suspendLecturer,
    unsuspendLecturer,
    removeLecturer,
    viewLecturerDetails,
    renderCoAdmins,
    loadCoAdmins,
    addJointAdmin,
    removeJointAdmin,
    approveCA,
    rejectCA,
    revokeCA
  };
})();

window.ADMIN_SUPER_USERS = ADMIN_SUPER_USERS;
console.log('[ADMIN_SUPER_USERS] Module loaded with dynamic department support');
