/* departments.js — Dynamic Department Management */
'use strict';

const DEPARTMENTS = (() => {
  
  const COLLECTION = 'departments';
  let departmentsCache = [];
  let lastFetchTime = 0;
  const CACHE_TTL = 300000; // 5 minutes
  
  // Default departments (fallback if none in database)
  const DEFAULT_DEPARTMENTS = [
    'Accounting',
    'Agricultural Economics and Agribusiness',
    'Agricultural Engineering',
    'Anatomy',
    'Animal Science',
    'Biochemistry, Cell and Molecular Biology',
    'Biomedical Engineering',
    'Botany',
    'Business Administration',
    'Chemistry',
    'Child Health',
    'Civil Engineering',
    'Communication Studies',
    'Community Health',
    'Computer Engineering',
    'Computer Science',
    'Crop Science',
    'Earth Science',
    'Economics',
    'Electrical and Electronic Engineering',
    'English',
    'Epidemiology and Disease Control',
    'Finance',
    'French',
    'Geography and Resource Development',
    'History',
    'Information Studies',
    'Law',
    'Linguistics',
    'Marketing',
    'Mathematics',
    'Mechanical Engineering',
    'Medical Laboratory Sciences',
    'Medicine',
    'Midwifery',
    'Music',
    'Nursing',
    'Obstetrics and Gynaecology',
    'Operations and Management Information Systems',
    'Pharmaceutical Chemistry',
    'Pharmacology and Toxicology',
    'Pharmacognosy and Herbal Medicine',
    'Pharmacy',
    'Philosophy',
    'Physics',
    'Physiology',
    'Physiotherapy',
    'Political Science',
    'Psychology',
    'Public Administration',
    'Public Health',
    'Radiography',
    'Radiology',
    'Sociology',
    'Soil Science',
    'Statistics and Actuarial Science',
    'Surgery',
    'Theatre Arts',
    'Veterinary Medicine',
    'Zoology'
  ];
  
  async function loadDepartments(force = false) {
    const now = Date.now();
    if (!force && departmentsCache.length > 0 && (now - lastFetchTime) < CACHE_TTL) {
      return departmentsCache;
    }
    
    try {
      const snapshot = await firebase.firestore().collection(COLLECTION).orderBy('name').get();
      
      if (snapshot.empty) {
        // Initialize with default departments
        await initializeDefaultDepartments();
        return await loadDepartments(true);
      }
      
      departmentsCache = snapshot.docs.map(doc => ({
        id: doc.id,
        name: doc.data().name,
        active: doc.data().active !== false,
        createdAt: doc.data().createdAt,
        order: doc.data().order || 0
      }));
      
      lastFetchTime = now;
      console.log('[DEPARTMENTS] Loaded', departmentsCache.length, 'departments');
      return departmentsCache;
      
    } catch (err) {
      console.error('[DEPARTMENTS] Load error:', err);
      // Return default departments as fallback
      return DEFAULT_DEPARTMENTS.map((name, index) => ({
        id: `default_${index}`,
        name: name,
        active: true,
        isDefault: true
      }));
    }
  }
  
  async function initializeDefaultDepartments() {
    console.log('[DEPARTMENTS] Initializing default departments...');
    const batch = firebase.firestore().batch();
    
    DEFAULT_DEPARTMENTS.forEach((name, index) => {
      const docRef = firebase.firestore().collection(COLLECTION).doc();
      batch.set(docRef, {
        name: name,
        active: true,
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        order: index,
        isDefault: true
      });
    });
    
    await batch.commit();
    console.log('[DEPARTMENTS] Initialized', DEFAULT_DEPARTMENTS.length, 'departments');
  }
  
  async function addDepartment(name) {
    if (!name || name.trim() === '') {
      throw new Error('Department name is required');
    }
    
    const trimmedName = name.trim();
    
    // Check for duplicates
    const existing = departmentsCache.find(d => d.name.toLowerCase() === trimmedName.toLowerCase());
    if (existing) {
      throw new Error(`Department "${trimmedName}" already exists`);
    }
    
    const docRef = await firebase.firestore().collection(COLLECTION).add({
      name: trimmedName,
      active: true,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      order: departmentsCache.length,
      createdBy: (await AUTH.getSession())?.id || 'unknown'
    });
    
    // Clear cache and reload
    departmentsCache = [];
    await loadDepartments(true);
    
    return { id: docRef.id, name: trimmedName };
  }
  
  async function updateDepartment(id, name) {
    if (!name || name.trim() === '') {
      throw new Error('Department name is required');
    }
    
    const trimmedName = name.trim();
    
    await firebase.firestore().collection(COLLECTION).doc(id).update({
      name: trimmedName,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedBy: (await AUTH.getSession())?.id || 'unknown'
    });
    
    // Clear cache
    departmentsCache = [];
    await loadDepartments(true);
  }
  
  async function deleteDepartment(id) {
    const department = departmentsCache.find(d => d.id === id);
    if (!department) {
      throw new Error('Department not found');
    }
    
    // Soft delete - just mark as inactive
    await firebase.firestore().collection(COLLECTION).doc(id).update({
      active: false,
      deletedAt: firebase.firestore.FieldValue.serverTimestamp(),
      deletedBy: (await AUTH.getSession())?.id || 'unknown'
    });
    
    // Clear cache
    departmentsCache = [];
    await loadDepartments(true);
  }
  
  async function toggleDepartmentStatus(id, active) {
    await firebase.firestore().collection(COLLECTION).doc(id).update({
      active: active,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    
    departmentsCache = [];
    await loadDepartments(true);
  }
  
  async function getActiveDepartments() {
    const all = await loadDepartments();
    return all.filter(d => d.active !== false);
  }
  
  function getDepartmentSelectHtml(selectedValue = '', includeEmpty = true) {
    const departments = departmentsCache.filter(d => d.active !== false);
    
    let html = '';
    if (includeEmpty) {
      html += '<option value="">Select department</option>';
    }
    
    departments.forEach(dept => {
      const selected = selectedValue === dept.name ? 'selected' : '';
      html += `<option value="${escapeHtml(dept.name)}" ${selected}>${escapeHtml(dept.name)}</option>`;
    });
    
    return html;
  }
  
  function populateDepartmentSelect(selectElementId, selectedValue = '', includeEmpty = true) {
    const select = document.getElementById(selectElementId);
    if (!select) return;
    
    const departments = departmentsCache.filter(d => d.active !== false);
    
    select.innerHTML = '';
    if (includeEmpty) {
      select.innerHTML += '<option value="">Select department</option>';
    }
    
    departments.forEach(dept => {
      const option = document.createElement('option');
      option.value = dept.name;
      option.textContent = dept.name;
      if (selectedValue === dept.name) {
        option.selected = true;
      }
      select.appendChild(option);
    });
  }
  
  function escapeHtml(text) {
    if (!text) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  
  // Admin UI for managing departments
  async function renderDepartmentManager() {
    const container = document.getElementById('sadm-content');
    if (!container) return;
    
    await loadDepartments(true);
    const departments = departmentsCache;
    const activeDepartments = departments.filter(d => d.active !== false);
    const inactiveDepartments = departments.filter(d => d.active === false);
    
    let activeHtml = '';
    if (activeDepartments.length === 0) {
      activeHtml = '<div class="no-rec">No active departments. Add one below.</div>';
    } else {
      activeHtml = '<div class="courses-grid" style="grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));">';
      activeDepartments.forEach(dept => {
        activeHtml += `
          <div class="course-card" data-id="${dept.id}">
            <div class="course-header">
              <span class="course-code"><i class="fas fa-building"></i> ${escapeHtml(dept.name)}</span>
              <span class="badge" style="background: var(--teal);">Active</span>
            </div>
            <div class="course-buttons" style="margin-top: 12px;">
              <button class="btn btn-warning btn-sm" onclick="DEPARTMENTS.showEditDepartment('${dept.id}', '${escapeHtml(dept.name)}')"><i class="fas fa-edit"></i> Edit</button>
              <button class="btn btn-danger btn-sm" onclick="DEPARTMENTS.disableDepartment('${dept.id}')"><i class="fas fa-ban"></i> Disable</button>
            </div>
          </div>
        `;
      });
      activeHtml += '</div>';
    }
    
    let inactiveHtml = '';
    if (inactiveDepartments.length > 0) {
      inactiveHtml = '<h3 style="margin-top: 25px;">Disabled Departments</h3><div class="courses-grid" style="grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));">';
      inactiveDepartments.forEach(dept => {
        inactiveHtml += `
          <div class="course-card" style="opacity: 0.7;" data-id="${dept.id}">
            <div class="course-header">
              <span class="course-code"><i class="fas fa-building"></i> ${escapeHtml(dept.name)}</span>
              <span class="badge" style="background: var(--danger);">Disabled</span>
            </div>
            <div class="course-buttons" style="margin-top: 12px;">
              <button class="btn btn-teal btn-sm" onclick="DEPARTMENTS.enableDepartment('${dept.id}')"><i class="fas fa-play"></i> Enable</button>
              <button class="btn btn-danger btn-sm" onclick="DEPARTMENTS.deleteDepartmentPermanent('${dept.id}')"><i class="fas fa-trash-alt"></i> Delete</button>
            </div>
          </div>
        `;
      });
      inactiveHtml += '</div>';
    }
    
    container.innerHTML = `
      <div class="pg">
        <h2><i class="fas fa-building"></i> Department Management</h2>
        <p class="sub">Manage departments for lecturer registration and filtering</p>
        
        <div class="inner-panel">
          <h3><i class="fas fa-plus-circle"></i> Add New Department</h3>
          <div class="two-col">
            <div class="field">
              <label class="fl">Department Name</label>
              <input type="text" id="new-dept-name" class="fi" placeholder="e.g., Computer Science">
            </div>
            <div style="display: flex; align-items: flex-end;">
              <button class="btn btn-ug" onclick="DEPARTMENTS.addNewDepartment()"><i class="fas fa-save"></i> Add Department</button>
            </div>
          </div>
        </div>
        
        <div class="inner-panel">
          <h3><i class="fas fa-list"></i> Active Departments (${activeDepartments.length})</h3>
          ${activeHtml}
        </div>
        
        ${inactiveHtml}
        
        <div class="inner-panel" style="margin-top: 20px; background: var(--amber-s);">
          <div style="display: flex; align-items: center; gap: 12px;">
            <i class="fas fa-info-circle" style="font-size: 24px;"></i>
            <div>
              <strong>Note:</strong> Disabled departments will not appear in dropdowns but existing data remains intact.
            </div>
          </div>
        </div>
      </div>
    `;
  }
  
  async function addNewDepartment() {
    const nameInput = document.getElementById('new-dept-name');
    const name = nameInput?.value.trim();
    
    if (!name) {
      await MODAL.alert('Missing Info', 'Please enter a department name.');
      return;
    }
    
    try {
      await addDepartment(name);
      nameInput.value = '';
      await renderDepartmentManager();
      await MODAL.success('Department Added', `${name} has been added successfully.`);
    } catch (err) {
      await MODAL.error('Error', err.message);
    }
  }
  
  async function showEditDepartment(id, currentName) {
    const newName = await MODAL.prompt('Edit Department', 'Enter new department name:', {
      defVal: currentName,
      placeholder: 'Department name',
      confirmLabel: 'Save'
    });
    
    if (!newName || newName === currentName) return;
    
    try {
      await updateDepartment(id, newName);
      await renderDepartmentManager();
      await MODAL.success('Department Updated', `Department renamed to "${newName}".`);
    } catch (err) {
      await MODAL.error('Error', err.message);
    }
  }
  
  async function disableDepartment(id) {
    const department = departmentsCache.find(d => d.id === id);
    if (!department) return;
    
    const confirmed = await MODAL.confirm('Disable Department', 
      `Disable "${department.name}"? Disabled departments will not appear in dropdowns.`,
      { confirmLabel: 'Yes, Disable', confirmCls: 'btn-warning' }
    );
    
    if (!confirmed) return;
    
    await toggleDepartmentStatus(id, false);
    await renderDepartmentManager();
    await MODAL.success('Department Disabled', `${department.name} has been disabled.`);
  }
  
  async function enableDepartment(id) {
    const department = departmentsCache.find(d => d.id === id);
    if (!department) return;
    
    await toggleDepartmentStatus(id, true);
    await renderDepartmentManager();
    await MODAL.success('Department Enabled', `${department.name} has been enabled.`);
  }
  
  async function deleteDepartmentPermanent(id) {
    const department = departmentsCache.find(d => d.id === id);
    if (!department) return;
    
    const confirmed = await MODAL.confirm('Delete Department', 
      `Permanently delete "${department.name}"? This action cannot be undone.`,
      { confirmLabel: 'Yes, Permanently Delete', confirmCls: 'btn-danger' }
    );
    
    if (!confirmed) return;
    
    try {
      await firebase.firestore().collection(COLLECTION).doc(id).delete();
      departmentsCache = [];
      await loadDepartments(true);
      await renderDepartmentManager();
      await MODAL.success('Department Deleted', `${department.name} has been permanently deleted.`);
    } catch (err) {
      await MODAL.error('Error', err.message);
    }
  }
  
  // Initialize departments on app load
  async function init() {
    await loadDepartments();
    console.log('[DEPARTMENTS] Initialized with', departmentsCache.length, 'departments');
  }
  
  return {
    init,
    loadDepartments,
    getActiveDepartments,
    getDepartmentSelectHtml,
    populateDepartmentSelect,
    addDepartment,
    updateDepartment,
    deleteDepartment: deleteDepartmentPermanent,
    disableDepartment,
    enableDepartment,
    toggleDepartmentStatus,
    renderDepartmentManager,
    addNewDepartment,
    showEditDepartment,
    deleteDepartmentPermanent,
    DEFAULT_DEPARTMENTS
  };
})();

window.DEPARTMENTS = DEPARTMENTS;
console.log('[DEPARTMENTS] Module loaded');
