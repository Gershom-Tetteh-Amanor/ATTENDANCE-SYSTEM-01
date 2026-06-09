/* api-service.js — API service for backend communication */
'use strict';

const API_SERVICE = (() => {

  // Reads API_WORKER_URL from config-firestore.js CONFIG object.
  // If not set, callAPI will silently skip (no 404 errors thrown for audit logs).
  const getWorkerUrl = () => {
    if (typeof CONFIG !== 'undefined' && CONFIG.API_WORKER_URL) {
      return CONFIG.API_WORKER_URL;
    }
    return '';
  };

  async function callAPI(endpoint, data, options = {}) {
    const { retries = 2, timeout = 30000 } = options;
    const WORKER_URL = getWorkerUrl();

    // If no worker URL is configured, skip silently instead of hitting /api/... (404)
    if (!WORKER_URL) {
      console.warn('[API_SERVICE] API_WORKER_URL not configured in CONFIG. Skipping call to:', endpoint);
      return null;
    }

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeout);

        const url = `${WORKER_URL}/${endpoint}`;

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest'
          },
          body: JSON.stringify(data),
          signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          throw new Error(`API error: ${response.status}`);
        }

        return await response.json();

      } catch (error) {
        if (attempt === retries) throw error;
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
  }

  async function logAudit(action, details, severity = 'info') {
    try {
      let user = null;
      if (typeof AUTH !== 'undefined' && AUTH.getSession) {
        user = await AUTH.getSession();
      }
      return await callAPI('audit-log', {
        action,
        userId: user?.id || 'anonymous',
        details,
        severity,
        userAgent: navigator.userAgent,
        timestamp: Date.now()
      });
    } catch (e) {
      console.warn('[AUDIT] Failed to log:', e);
    }
  }

  return { callAPI, logAudit };
})();

window.API_SERVICE = API_SERVICE;
console.log('[API_SERVICE] Loaded');
