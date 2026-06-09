/* admin-main.js — Optimized Main Controller for Super Admin and Co-Admin Dashboards with System Logs */
'use strict';

// ==================== HELPER FUNCTIONS ====================
function escapeHtml(text) {
  if (!text) return '';
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function getCoAdminDepartment() {
  const session = await AUTH.getSession();
  return session?.department || '';
}

// ==================== SKELETON LOADER STYLES ====================
function addSkeletonStyles() {
  if (document.getElementById('admin-skeleton-styles')) return;
  
  const style = document.createElement('style');
  style.id = 'admin-skeleton-styles';
  style.textContent = `
    @keyframes skeleton-pulse {
      0% { opacity: 1; }
      50% { opacity: 0.5; }
      100% { opacity: 1; }
    }
    .skeleton {
      background: linear-gradient(90deg, var(--surface2) 25%, var(--surface) 50%, var(--surface2) 75%);
      background-size: 200% 100%;
      animation: skeleton-pulse 1.5s ease-in-out infinite;
      border-radius: 6px;
    }
    [data-theme="dark"] .skeleton {
      background: linear-gradient(90deg, #2a2a2a 25%, #3a3a3a 50%, #2a2a2a 75%);
      background-size: 200% 100%;
    }
    .content-loaded {
      animation: fadeIn 0.3s ease;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(5px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .skeleton-wrapper {
      transition: opacity 0.2s ease;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 20px;
      margin-bottom: 24px;
    }
    .stat-card {
      background: var(--surface);
      border-radius: 16px;
      padding: 20px;
      text-align: center;
      border: 1px solid var(--border);
    }
    .stat-value {
      font-size: 32px;
      font-weight: 700;
      color: var(--ug);
    }
    .stat-label {
      font-size: 13px;
      color: var(--text3);
      margin-top: 4px;
    }
    .logs-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .logs-table th {
      background: var(--ug);
      color: white;
      padding: 10px;
      position: sticky;
      top: 0;
      white-space: nowrap;
    }
    .logs-table td {
      padding: 8px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .filter-bar {
      display: flex;
      gap: 10px;
      margin-bottom: 20px;
      flex-wrap: wrap;
    }
    .inner-panel {
      background: var(--surface);
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 20px;
      border: 1px solid var(--border);
    }
    .fi {
      width: 100%;
      padding: 8px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface);
    }
    .fl {
      display: block;
      font-size: 11px;
      font-weight: 600;
      margin-bottom: 4px;
      color: var(--text2);
    }
    .btn {
      display: inline-block;
      padding: 8px 16px;
      border-radius: 8px;
      font-weight: 500;
      cursor: pointer;
      border: none;
      transition: all 0.2s;
    }
    .btn-ug { background: #003087; color: white; }
    .btn-secondary { background: var(--surface2); color: var(--text); border: 1px solid var(--border); }
    .btn-outline { background: transparent; border: 1px solid var(--border); color: var(--text); }
    .btn-teal { background: #1d9e75; color: white; }
    .btn-danger { background: #d42b2b; color: white; }
    .btn-sm { padding: 4px 12px; font-size: 12px; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 11px; background: var(--surface2); }
    .pg { padding: 20px; }
  `;
  document.head.appendChild(style);
}

addSkeletonStyles();

// ==================== CACHE HELPER ====================
const AdminCache = {
  cache: new Map(),
  lastFetch: new Map(),
  loadingTabs: new Map(),
  
  async getOrFetch(tabName, fetcher, ttl = 60000) {
    const now = Date.now();
    const lastFetch = this.lastFetch.get(tabName) || 0;
    const isStale = (now - lastFetch) > ttl;
    
    if (!isStale && this.cache.has(tabName)) {
      return this.cache.get(tabName);
    }
    
    if (this.loadingTabs.has(tabName)) {
      return this.loadingTabs.get(tabName);
    }
    
    const promise = fetcher().then(data => {
      this.cache.set(tabName, data);
      this.lastFetch.set(tabName, Date.now());
      this.loadingTabs.delete(tabName);
      return data;
    }).catch(err => {
      this.loadingTabs.delete(tabName);
      throw err;
    });
    
    this.loadingTabs.set(tabName, promise);
    return promise;
  },
  
  invalidate(tabName) {
    this.cache.delete(tabName);
    this.lastFetch.delete(tabName);
  },
  
  clear() {
    this.cache.clear();
    this.lastFetch.clear();
    this.loadingTabs.clear();
  }
};

// ==================== SUPER ADMIN ==================
const SADM = (() => {
  const c = () => document.getElementById('sadm-content');
  let currentTab = null;
  let tabContentCache = new Map();
  let lastTabFetch = new Map();
  const TAB_CACHE_TTL = 60000;
  let refreshInterval = null;
  let isInitialized = false;
  
  function showSkeletonLoader(container, type = 'default') {
    if (!container) return;
    
    if (type === 'logs') {
      container.innerHTML = `
        <div class="skeleton-wrapper">
          <div class="pg">
            <div class="stats-grid" style="margin-bottom: 20px;">
              ${Array(4).fill().map(() => `
                <div class="stat-card">
                  <div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div>
                  <div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div>
                </div>
              `).join('')}
            </div>
            <div class="inner-panel">
              <div class="filter-bar">
                ${Array(5).fill().map(() => '<div class="skeleton" style="height: 40px; flex: 1;"></div>').join('')}
              </div>
              <div class="skeleton" style="height: 400px;"></div>
            </div>
          </div>
        </div>
      `;
    } else {
      container.innerHTML = `
        <div class="skeleton-wrapper">
          <div class="pg">
            <div class="stats-grid" style="margin-bottom: 20px;">
              ${Array(4).fill().map(() => `
                <div class="stat-card">
                  <div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div>
                  <div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div>
                </div>
              `).join('')}
            </div>
            <div class="skeleton" style="height: 400px;"></div>
          </div>
        </div>
      `;
    }
  }
  
  function removeSkeletonWrapper(container) {
    if (container && container.querySelector('.skeleton-wrapper')) {
      const content = container.innerHTML;
      container.innerHTML = content;
      container.classList.add('content-loaded');
      setTimeout(() => container.classList.remove('content-loaded'), 300);
    }
  }
  
  async function tab(name) {
    console.log('[SADM] Switching to tab:', name);
    currentTab = name;
    
    document.querySelectorAll('#view-sadmin .nav-item').forEach(item => {
      const tabName = item.getAttribute('data-tab');
      if (tabName === name) item.classList.add('active');
      else item.classList.remove('active');
    });
    
    const container = c();
    if (!container) return;
    
    const now = Date.now();
    const lastFetch = lastTabFetch.get(name) || 0;
    const isStale = (now - lastFetch) > TAB_CACHE_TTL;
    
    if (tabContentCache.has(name) && !isStale) {
      console.log('[SADM] Using cached content for', name);
      container.innerHTML = tabContentCache.get(name);
      if ((now - lastFetch) > TAB_CACHE_TTL / 2) {
        setTimeout(() => refreshTabInBackground(name), 100);
      }
      return;
    }
    
    showSkeletonLoader(container, name === 'logs' ? 'logs' : 'default');
    
    setTimeout(async () => {
      await loadTabContent(name, container);
    }, 50);
  }
  
  async function loadTabContent(tabName, container) {
    try {
      if (tabName === 'ids' && typeof ADMIN_SUPER_IDS !== 'undefined') {
        await ADMIN_SUPER_IDS.renderIDs();
      } else if (tabName === 'lecturers' && typeof ADMIN_SUPER_USERS !== 'undefined') {
        await ADMIN_SUPER_USERS.renderLecturers();
      } else if (tabName === 'sessions' && typeof ADMIN_SUPER_DATA !== 'undefined') {
        await ADMIN_SUPER_DATA.renderSessions();
      } else if (tabName === 'database' && typeof ADMIN_SUPER_DATA !== 'undefined') {
        await ADMIN_SUPER_DATA.renderDatabase();
      } else if (tabName === 'coadmins' && typeof ADMIN_SUPER_USERS !== 'undefined') {
        await ADMIN_SUPER_USERS.renderCoAdmins();
      } else if (tabName === 'settings' && typeof ADMIN_SUPER_REPORTS !== 'undefined') {
        await ADMIN_SUPER_REPORTS.renderSettings();
      } else if (tabName === 'courses' && typeof ADMIN_SUPER_DATA !== 'undefined') {
        await ADMIN_SUPER_DATA.renderCourses();
      } else if (tabName === 'departments' && typeof DEPARTMENTS !== 'undefined') {
        await DEPARTMENTS.renderDepartmentManager();
      } else if (tabName === 'help') {
        if (typeof ADMIN_CORE !== 'undefined') {
          await ADMIN_CORE.renderHelp('superAdmin');
        } else {
          if (container) container.innerHTML = '<div class="pg"><div class="inner-panel"><h3>Help Guide</h3><p>Contact support for assistance.</p></div></div>';
        }
      } else if (tabName === 'reports' && typeof ADMIN_SUPER_REPORTS !== 'undefined') {
        await ADMIN_SUPER_REPORTS.renderOverallReports();
      } else if (tabName === 'backup') {
        if (typeof ADMIN_BACKUP !== 'undefined') {
          await ADMIN_BACKUP.init();
          await ADMIN_BACKUP.renderBackupPage();
        } else if (container) {
          container.innerHTML = '<div class="pg"><div class="no-rec">Backup module not loaded. Please refresh the page.</div></div>';
        }
      } else if (tabName === 'logs') {
        if (typeof AUDIT_LOGGER !== 'undefined' && AUDIT_LOGGER.renderLogsUI) {
          await AUDIT_LOGGER.renderLogsUI(container);
        } else {
          console.warn('[SADM] AUDIT_LOGGER not available, showing fallback');
          container.innerHTML = `
            <div class="pg">
              <div class="inner-panel" style="text-align: center; padding: 40px;">
                <i class="fas fa-spinner fa-pulse" style="font-size: 48px; margin-bottom: 15px;"></i>
                <h3>Loading Audit Logs...</h3>
                <p>Please wait while the logging system initializes.</p>
              </div>
            </div>
          `;
          setTimeout(async () => {
            if (typeof AUDIT_LOGGER !== 'undefined' && AUDIT_LOGGER.renderLogsUI) {
              await AUDIT_LOGGER.renderLogsUI(container);
            } else if (container) {
              container.innerHTML = `
                <div class="pg">
                  <div class="inner-panel" style="text-align: center; padding: 40px;">
                    <i class="fas fa-exclamation-triangle" style="font-size: 48px; color: var(--danger); margin-bottom: 15px;"></i>
                    <h3>Logs Module Unavailable</h3>
                    <p>The audit logs system could not be loaded. Please refresh the page.</p>
                    <button class="btn btn-ug btn-sm" onclick="location.reload()">Refresh Page</button>
                  </div>
                </div>
              `;
            }
          }, 2000);
        }
      }
      
      setTimeout(() => {
        if (container && container.innerHTML && !container.innerHTML.includes('skeleton')) {
          tabContentCache.set(tabName, container.innerHTML);
          lastTabFetch.set(tabName, Date.now());
          removeSkeletonWrapper(container);
        }
      }, 100);
      
    } catch (err) {
      console.error(`[SADM] Error loading ${tabName}:`, err);
      if (container) {
        container.innerHTML = `<div class="pg"><div class="no-rec">Error loading content. Please refresh the page.</div></div>`;
      }
    }
  }
  
  async function refreshTabInBackground(tabName) {
    console.log('[SADM] Background refresh for', tabName);
    const container = c();
    if (!container) return;
    
    const currentContent = container.innerHTML;
    
    try {
      if (tabName === 'ids' && typeof ADMIN_SUPER_IDS !== 'undefined') {
        await ADMIN_SUPER_IDS.renderIDs();
      } else if (tabName === 'lecturers' && typeof ADMIN_SUPER_USERS !== 'undefined') {
        await ADMIN_SUPER_USERS.renderLecturers();
      } else if (tabName === 'sessions' && typeof ADMIN_SUPER_DATA !== 'undefined') {
        await ADMIN_SUPER_DATA.renderSessions();
      } else if (tabName === 'logs' && typeof AUDIT_LOGGER !== 'undefined' && AUDIT_LOGGER.loadLogs) {
        await AUDIT_LOGGER.loadLogs();
      } else if (tabName === 'departments' && typeof DEPARTMENTS !== 'undefined') {
        await DEPARTMENTS.renderDepartmentManager();
      }
      
      if (container.innerHTML && container.innerHTML !== currentContent && !container.innerHTML.includes('skeleton')) {
        tabContentCache.set(tabName, container.innerHTML);
        lastTabFetch.set(tabName, Date.now());
      }
      
    } catch (err) {
      console.warn('[SADM] Background refresh failed:', err);
      if (currentContent) container.innerHTML = currentContent;
    }
  }
  
  function clearCache() {
    tabContentCache.clear();
    lastTabFetch.clear();
    AdminCache.clear();
    console.log('[SADM] Cache cleared');
  }
  
  function refreshCurrentTab() {
    if (currentTab) {
      tabContentCache.delete(currentTab);
      lastTabFetch.delete(currentTab);
      tab(currentTab);
    }
  }
  
  function startAutoRefresh() {
    if (refreshInterval) clearInterval(refreshInterval);
    refreshInterval = setInterval(() => {
      if (currentTab && document.visibilityState === 'visible') {
        refreshTabInBackground(currentTab);
      }
    }, 900000); // 15 minutes
  }
  
  function stopAutoRefresh() {
    if (refreshInterval) {
      clearInterval(refreshInterval);
      refreshInterval = null;
    }
  }
  
  function getCurrentTab() {
    return currentTab;
  }
  
  // ==================== WRAPPER FUNCTIONS ====================
  function exportSingleSession(sessionId) {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.exportSingleSession(sessionId);
    }
  }
  
  function generateUID() {
    if (typeof ADMIN_SUPER_IDS !== 'undefined') {
      ADMIN_SUPER_IDS.generateUID();
    }
  }
  
  function revokeUID(uid) {
    if (typeof ADMIN_SUPER_IDS !== 'undefined') {
      ADMIN_SUPER_IDS.revokeUID(uid);
    }
  }
  
  function refreshUIDList() {
    if (typeof ADMIN_SUPER_IDS !== 'undefined') {
      ADMIN_SUPER_IDS.refreshUIDList();
    }
  }
  
  function loadLecturers() {
    if (typeof ADMIN_SUPER_USERS !== 'undefined') {
      ADMIN_SUPER_USERS.loadLecturers();
    }
  }
  
  function suspendLecturer(lecId) {
    if (typeof ADMIN_SUPER_USERS !== 'undefined') {
      ADMIN_SUPER_USERS.suspendLecturer(lecId);
    }
  }
  
  function unsuspendLecturer(lecId) {
    if (typeof ADMIN_SUPER_USERS !== 'undefined') {
      ADMIN_SUPER_USERS.unsuspendLecturer(lecId);
    }
  }
  
  function removeLecturer(lecId) {
    if (typeof ADMIN_SUPER_USERS !== 'undefined') {
      ADMIN_SUPER_USERS.removeLecturer(lecId);
    }
  }
  
  function viewLecturerDetails(lecId) {
    if (typeof ADMIN_SUPER_USERS !== 'undefined') {
      ADMIN_SUPER_USERS.viewLecturerDetails(lecId);
    }
  }
  
  function filterSessions() {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.filterSessions();
    }
  }
  
  function exportFilteredSessions() {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.exportFilteredSessions();
    }
  }
  
  function loadSessionLecturers() {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.loadSessionLecturers();
    }
  }
  
  function generateOverallReport() {
    if (typeof ADMIN_SUPER_REPORTS !== 'undefined') {
      ADMIN_SUPER_REPORTS.generateOverallReport();
    }
  }
  
  function exportOverallReportToExcel() {
    if (typeof ADMIN_SUPER_REPORTS !== 'undefined') {
      ADMIN_SUPER_REPORTS.exportOverallReportToExcel();
    }
  }
  
  function downloadOverallReportPDF() {
    if (typeof ADMIN_SUPER_REPORTS !== 'undefined') {
      ADMIN_SUPER_REPORTS.downloadOverallReportPDF();
    }
  }
  
  function loadOverallReportLecturers() {
    if (typeof ADMIN_SUPER_REPORTS !== 'undefined') {
      ADMIN_SUPER_REPORTS.loadOverallReportLecturers();
    }
  }
  
  function updateGlobalMinAttendance() {
    if (typeof ADMIN_SUPER_REPORTS !== 'undefined') {
      ADMIN_SUPER_REPORTS.updateGlobalMinAttendance();
    }
  }
  
  function createBackup() {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.createBackup();
    }
  }
  
  function downloadBackup(backupId) {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.downloadBackup(backupId);
    }
  }
  
  function deleteBackup(backupId) {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.deleteBackup(backupId);
    }
  }
  
  function loadBackups() {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.loadBackups();
    }
  }
  
  function deleteDataByRange() {
    if (typeof ADMIN_SUPER_REPORTS !== 'undefined') {
      ADMIN_SUPER_REPORTS.deleteDataByRange();
    }
  }
  
  function resetAllData() {
    if (typeof ADMIN_SUPER_REPORTS !== 'undefined') {
      ADMIN_SUPER_REPORTS.resetAllData();
    }
  }
  
  function loadSystemStats() {
    if (typeof ADMIN_SUPER_REPORTS !== 'undefined') {
      ADMIN_SUPER_REPORTS.loadSystemStats();
    }
  }
  
  function viewSessionDetails(sessionId) {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.viewSessionDetails(sessionId);
    }
  }
  
  function loadCourses() {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.loadCourses();
    }
  }
  
  function loadCourseLecturers() {
    if (typeof ADMIN_SUPER_DATA !== 'undefined') {
      ADMIN_SUPER_DATA.loadCourseLecturers();
    }
  }
  
  function init() {
    if (isInitialized) return;
    isInitialized = true;
    startAutoRefresh();
    console.log('[SADM] Initialized');
  }
  
  return {
    tab,
    init,
    clearCache,
    refreshCurrentTab,
    getCurrentTab,
    exportSingleSession,
    generateUID,
    revokeUID,
    refreshUIDList,
    loadLecturers,
    suspendLecturer,
    unsuspendLecturer,
    removeLecturer,
    viewLecturerDetails,
    filterSessions,
    exportFilteredSessions,
    loadSessionLecturers,
    generateOverallReport,
    exportOverallReportToExcel,
    downloadOverallReportPDF,
    loadOverallReportLecturers,
    updateGlobalMinAttendance,
    updateSystemMinAttendance: updateGlobalMinAttendance,
    createBackup,
    downloadBackup,
    deleteBackup,
    loadBackups,
    deleteDataByRange,
    resetAllData,
    loadSystemStats,
    renderHelp: () => {
      if (typeof ADMIN_CORE !== 'undefined') {
        ADMIN_CORE.renderHelp('superAdmin');
      }
    },
    viewSessionDetails,
    loadCourses,
    loadCourseLecturers
  };
})();

// ==================== CO-ADMIN ==================
const CADM = (() => {
  const c = () => document.getElementById('cadm-content');
  let currentTab = null;
  let tabContentCache = new Map();
  let lastTabFetch = new Map();
  const TAB_CACHE_TTL = 60000;
  let refreshInterval = null;
  let isInitialized = false;
  
  function showSkeletonLoader() {
    const container = c();
    if (!container) return;
    container.innerHTML = `
      <div class="skeleton-wrapper">
        <div class="pg">
          <div class="stats-grid" style="margin-bottom: 20px;">
            ${Array(3).fill().map(() => `
              <div class="stat-card">
                <div class="skeleton" style="height: 32px; width: 50%; margin: 0 auto;"></div>
                <div class="skeleton" style="height: 12px; width: 60%; margin: 8px auto 0;"></div>
              </div>
            `).join('')}
          </div>
          <div class="skeleton" style="height: 400px;"></div>
        </div>
      </div>
    `;
  }
  
  function removeSkeletonWrapper(container) {
    if (container && container.querySelector('.skeleton-wrapper')) {
      const content = container.innerHTML;
      container.innerHTML = content;
      container.classList.add('content-loaded');
      setTimeout(() => container.classList.remove('content-loaded'), 300);
    }
  }
  
  async function tab(name) {
    console.log('[CADM] Switching to tab:', name);
    currentTab = name;
    
    document.querySelectorAll('#view-cadmin .nav-item').forEach(item => {
      const tabName = item.getAttribute('data-tab');
      if (tabName === name) item.classList.add('active');
      else item.classList.remove('active');
    });
    
    const container = c();
    if (!container) return;
    
    const now = Date.now();
    const lastFetch = lastTabFetch.get(name) || 0;
    const isStale = (now - lastFetch) > TAB_CACHE_TTL;
    
    if (tabContentCache.has(name) && !isStale) {
      console.log('[CADM] Using cached content for', name);
      container.innerHTML = tabContentCache.get(name);
      if ((now - lastFetch) > TAB_CACHE_TTL / 2) {
        setTimeout(() => refreshTabInBackground(name), 100);
      }
      return;
    }
    
    showSkeletonLoader();
    
    setTimeout(async () => {
      await loadTabContent(name, container);
    }, 50);
  }
  
  async function loadTabContent(tabName, container) {
    try {
      if (tabName === 'ids' && typeof ADMIN_CO_IDS !== 'undefined') {
        await ADMIN_CO_IDS.renderIDs();
      } else if (tabName === 'lecturers' && typeof ADMIN_CO_LECTURERS !== 'undefined') {
        await ADMIN_CO_LECTURERS.renderLecturers();
      } else if (tabName === 'sessions' && typeof ADMIN_CO_REPORTS !== 'undefined') {
        await ADMIN_CO_REPORTS.renderSessions();
      } else if (tabName === 'database' && typeof ADMIN_CO_REPORTS !== 'undefined') {
        await ADMIN_CO_REPORTS.renderDatabase();
      } else if (tabName === 'courses' && typeof ADMIN_CO_REPORTS !== 'undefined') {
        await ADMIN_CO_REPORTS.renderCourses();
      } else if (tabName === 'backup') {
        if (typeof ADMIN_BACKUP !== 'undefined') {
          await ADMIN_BACKUP.init();
          await ADMIN_BACKUP.renderBackupPage();
        } else if (container) {
          container.innerHTML = '<div class="pg"><div class="no-rec">Backup module not loaded. Please refresh the page.</div></div>';
        }
      } else if (tabName === 'help') {
        if (typeof ADMIN_CORE !== 'undefined') {
          await ADMIN_CORE.renderHelp('coAdmin');
        } else if (container) {
          container.innerHTML = '<div class="pg"><div class="inner-panel"><h3>Help Guide</h3><p>Contact support for assistance.</p></div></div>';
        }
      }
      
      setTimeout(() => {
        if (container && container.innerHTML && !container.innerHTML.includes('skeleton')) {
          tabContentCache.set(tabName, container.innerHTML);
          lastTabFetch.set(tabName, Date.now());
          removeSkeletonWrapper(container);
        }
      }, 100);
      
    } catch (err) {
      console.error(`[CADM] Error loading ${tabName}:`, err);
      if (container) {
        container.innerHTML = `<div class="pg"><div class="no-rec">Error loading content. Please refresh the page.</div></div>`;
      }
    }
  }
  
  async function refreshTabInBackground(tabName) {
    console.log('[CADM] Background refresh for', tabName);
    const container = c();
    if (!container) return;
    
    const currentContent = container.innerHTML;
    
    try {
      if (tabName === 'ids' && typeof ADMIN_CO_IDS !== 'undefined') {
        await ADMIN_CO_IDS.renderIDs();
      } else if (tabName === 'lecturers' && typeof ADMIN_CO_LECTURERS !== 'undefined') {
        await ADMIN_CO_LECTURERS.renderLecturers();
      } else if (tabName === 'sessions' && typeof ADMIN_CO_REPORTS !== 'undefined') {
        await ADMIN_CO_REPORTS.renderSessions();
      }
      
      if (container.innerHTML && container.innerHTML !== currentContent && !container.innerHTML.includes('skeleton')) {
        tabContentCache.set(tabName, container.innerHTML);
        lastTabFetch.set(tabName, Date.now());
      }
      
    } catch (err) {
      console.warn('[CADM] Background refresh failed:', err);
      if (currentContent) container.innerHTML = currentContent;
    }
  }
  
  function clearCache() {
    tabContentCache.clear();
    lastTabFetch.clear();
    console.log('[CADM] Cache cleared');
  }
  
  function startAutoRefresh() {
    if (refreshInterval) clearInterval(refreshInterval);
    refreshInterval = setInterval(() => {
      if (currentTab && document.visibilityState === 'visible') {
        refreshTabInBackground(currentTab);
      }
    }, 60000);
  }
  
  function stopAutoRefresh() {
    if (refreshInterval) {
      clearInterval(refreshInterval);
      refreshInterval = null;
    }
  }
  
  function getCurrentTab() {
    return currentTab;
  }
  
  // Export functions
  function generateUID() {
    if (typeof ADMIN_CO_IDS !== 'undefined') {
      ADMIN_CO_IDS.generateUID();
    }
  }
  
  function sendUID(uid) {
    if (typeof ADMIN_CO_IDS !== 'undefined') {
      ADMIN_CO_IDS.sendUID(uid);
    }
  }
  
  function refreshUIDList() {
    if (typeof ADMIN_CO_IDS !== 'undefined') {
      ADMIN_CO_IDS.refreshUIDList();
    }
  }
  
  function suspendLecturer(lecId) {
    if (typeof ADMIN_CO_LECTURERS !== 'undefined') {
      ADMIN_CO_LECTURERS.suspendLecturer(lecId);
    }
  }
  
  function unsuspendLecturer(lecId) {
    if (typeof ADMIN_CO_LECTURERS !== 'undefined') {
      ADMIN_CO_LECTURERS.unsuspendLecturer(lecId);
    }
  }
  
  function removeLecturer(lecId) {
    if (typeof ADMIN_CO_LECTURERS !== 'undefined') {
      ADMIN_CO_LECTURERS.removeLecturer(lecId);
    }
  }
  
  function filterSessions() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.filterSessions();
    }
  }
  
  function exportSessionsToExcel() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.exportSessionsToExcel();
    }
  }
  
  function generateDepartmentReport() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.generateDepartmentReport();
    }
  }
  
  function exportDepartmentReportToExcel() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.exportDepartmentReportToExcel();
    }
  }
  
  function exportDepartmentReportToPDF() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.exportDepartmentReportToPDF();
    }
  }
  
  function loadDeptReportLecturers() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.loadDeptReportLecturers();
    }
  }
  
  function loadDepartmentCourses() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.loadDepartmentCourses();
    }
  }
  
  function loadDepartmentCourseLecturers() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.loadDepartmentCourseLecturers();
    }
  }
  
  function createDeptBackup() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.createDeptBackup();
    }
  }
  
  function downloadDeptBackup(backupId) {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.downloadDeptBackup(backupId);
    }
  }
  
  function deleteDeptBackup(backupId) {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.deleteDeptBackup(backupId);
    }
  }
  
  function loadDeptBackups() {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.loadDeptBackups();
    }
  }
  
  function renderHelp() {
    if (typeof ADMIN_CORE !== 'undefined') {
      ADMIN_CORE.renderHelp('coAdmin');
    }
  }
  
  function showCourseDetails(courseCode, lecturerId, year, semester) {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.showCourseDetails(courseCode, lecturerId, year, semester);
    }
  }
  
  function filterStudentList(courseCode, lecturerId) {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.filterStudentList(courseCode, lecturerId);
    }
  }
  
  function viewSessionDetails(sessionId) {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.viewSessionDetails(sessionId);
    }
  }
  
  function exportSingleSession(sessionId) {
    if (typeof ADMIN_CO_REPORTS !== 'undefined') {
      ADMIN_CO_REPORTS.exportSingleSession(sessionId);
    }
  }
  
  function init() {
    if (isInitialized) return;
    isInitialized = true;
    startAutoRefresh();
    console.log('[CADM] Initialized');
  }
  
  return {
    tab,
    init,
    clearCache,
    getCurrentTab,
    generateUID,
    sendUID,
    refreshUIDList,
    suspendLecturer,
    unsuspendLecturer,
    removeLecturer,
    filterSessions,
    exportSessionsToExcel,
    generateDepartmentReport,
    exportDepartmentReportToExcel,
    exportDepartmentReportToPDF,
    loadDeptReportLecturers,
    loadDepartmentCourses,
    loadDepartmentCourseLecturers,
    createDeptBackup,
    downloadDeptBackup,
    deleteDeptBackup,
    loadDeptBackups,
    renderHelp,
    showCourseDetails,
    filterStudentList,
    viewSessionDetails,
    exportSingleSession
  };
})();

// ==================== INITIALIZATION ====================
if (typeof window !== 'undefined') {
  const observer = new MutationObserver(() => {
    const sadmView = document.getElementById('view-sadmin');
    if (sadmView && sadmView.classList.contains('active') && !window._sadmInitialized) {
      window._sadmInitialized = true;
      SADM.init();
    }
    
    const cadmView = document.getElementById('view-cadmin');
    if (cadmView && cadmView.classList.contains('active') && !window._cadmInitialized) {
      window._cadmInitialized = true;
      CADM.init();
    }
  });
  
  observer.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['class'] });
}

// ==================== EXPORT TO GLOBAL ====================
window.SADM = SADM;
window.CADM = CADM;

// Export for onclick handlers
window.SADM_tab = (name) => SADM.tab(name);
window.CADM_tab = (name) => CADM.tab(name);
window.SADM_refresh = () => SADM.refreshCurrentTab();
window.CADM_refresh = () => CADM.clearCache();

console.log('[ADMIN] SADM and CADM loaded with System Logs support and Departments tab');
