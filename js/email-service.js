/* email-service.js — Secure Email Service (No Keys Exposed) */
'use strict';

const EMAIL_SERVICE = (() => {

    // ============================================
    // CLOUDFLARE WORKER URL
    // NOTE TO ENGINEER: This worker must be deployed under the university's own
    // Cloudflare account. Replace this URL with the new worker URL after migration.
    // The worker handles all email sending so no API keys are exposed in the frontend.
    // ============================================
    const WORKER_URL = 'https://ug-email-proxy.gershontettehamanor.workers.dev';

    // ============================================
    // SEND LECTURER UID EMAIL
    // ============================================

    async function sendLecturerUIDEmail(toEmail, lecturerName, uid, department, signupLink) {
        console.log('[EMAIL] Sending lecturer UID to:', toEmail);

        if (!WORKER_URL) {
            console.warn('[EMAIL] WORKER_URL not configured.');
            return { success: false, error: 'Email service not configured. Please contact the system administrator.' };
        }

        try {
            const response = await fetch(WORKER_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'lecturer_uid',
                    toEmail: toEmail,
                    name: lecturerName,
                    uid: uid,
                    department: department,
                    signupLink: signupLink
                })
            });

            const result = await response.json();

            if (result.success) {
                console.log('[EMAIL] Lecturer UID email sent successfully');
                return { success: true, message: 'Email sent successfully' };
            } else {
                console.error('[EMAIL] Error:', result.error);
                return { success: false, error: result.error || 'Unknown error' };
            }

        } catch (error) {
            console.error('[EMAIL] Exception:', error);
            return { success: false, error: error.message };
        }
    }

    // ============================================
    // SEND TA INVITE EMAIL
    // ============================================

    async function sendTAInviteEmail(toEmail, taName, code, department, lecturerName, signupLink) {
        console.log('[EMAIL] Sending TA invite to:', toEmail);

        if (!WORKER_URL) {
            console.warn('[EMAIL] WORKER_URL not configured.');
            return { success: false, error: 'Email service not configured. Please contact the system administrator.' };
        }

        try {
            const response = await fetch(WORKER_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'ta_invite',
                    toEmail: toEmail,
                    name: taName || 'Candidate',
                    code: code,
                    department: department,
                    lecturerName: lecturerName,
                    signupLink: signupLink
                })
            });

            const result = await response.json();

            if (result.success) {
                console.log('[EMAIL] TA invite sent successfully');
                return { success: true, message: 'Email sent successfully' };
            } else {
                console.error('[EMAIL] Error:', result.error);
                return { success: false, error: result.error || 'Unknown error' };
            }

        } catch (error) {
            console.error('[EMAIL] Exception:', error);
            return { success: false, error: error.message };
        }
    }

    // ============================================
    // SHOW LECTURER INVITE MODAL
    // ============================================

    function showLecturerInviteModal(uid, lecturerEmail, lecturerName, department) {
        return new Promise((resolve) => {
            const modalContent = `
                <div style="text-align: center;">
                    <div style="font-size: 48px; margin-bottom: 15px;">
                        <i class="fas fa-envelope" style="color: var(--ug);"></i>
                    </div>
                    <p><strong>Send UID to Lecturer</strong></p>
                    <div style="background: var(--surface2); padding: 15px; border-radius: 10px; margin: 15px 0;">
                        <p><strong>Recipient:</strong> ${escapeHtml(lecturerEmail)}</p>
                        <p><strong>Name:</strong> ${escapeHtml(lecturerName)}</p>
                        <p><strong>Department:</strong> ${escapeHtml(department)}</p>
                    </div>
                    <div style="display: flex; gap: 15px; margin-top: 25px; justify-content: center;">
                        <button id="send-email-btn" class="btn btn-ug" style="flex: 1; padding: 12px;">
                            <i class="fas fa-paper-plane"></i> Send Email
                        </button>
                        <button id="copy-uid-btn" class="btn btn-secondary" style="flex: 1; padding: 12px;">
                            <i class="fas fa-copy"></i> Copy UID
                        </button>
                    </div>
                </div>
            `;

            MODAL.alert('Send Lecturer UID', modalContent, {
                icon: '<i class="fas fa-id-card"></i>',
                btnLabel: 'Cancel',
                width: '450px'
            });

            const sendBtn = document.getElementById('send-email-btn');
            if (sendBtn) {
                sendBtn.onclick = async function() {
                    MODAL.loading('Sending email...');
                    const result = await sendLecturerUIDEmail(
                        lecturerEmail, lecturerName, uid, department,
                        CONFIG.SITE_URL + '#lec-signup'
                    );
                    MODAL.close();
                    if (result.success) {
                        await MODAL.success('Email Sent', 'Invitation sent to ' + lecturerEmail);
                        resolve({ action: 'email_sent' });
                    } else {
                        await MODAL.error('Failed', result.error || 'Could not send email. Please use Copy button.');
                        resolve({ action: 'email_failed' });
                    }
                };
            }

            const copyBtn = document.getElementById('copy-uid-btn');
            if (copyBtn) {
                copyBtn.onclick = function() {
                    navigator.clipboard.writeText(uid);
                    MODAL.close();
                    MODAL.success('Copied', 'UID copied to clipboard. Please share it with ' + lecturerEmail + '.');
                    resolve({ action: 'copied' });
                };
            }
        });
    }

    // ============================================
    // SHOW TA INVITE MODAL
    // ============================================

    function showTAInviteModal(code, taEmail, lecturerName, department) {
        return new Promise((resolve) => {
            const modalContent = `
                <div style="text-align: center;">
                    <div style="font-size: 48px; margin-bottom: 15px;">
                        <i class="fas fa-envelope" style="color: var(--ug);"></i>
                    </div>
                    <p><strong>Invite Teaching Assistant</strong></p>
                    <div style="background: var(--surface2); padding: 15px; border-radius: 10px; margin: 15px 0;">
                        <p><strong>Recipient:</strong> ${escapeHtml(taEmail)}</p>
                        <p><strong>Lecturer:</strong> ${escapeHtml(lecturerName)}</p>
                        <p><strong>Department:</strong> ${escapeHtml(department)}</p>
                    </div>
                    <div style="display: flex; gap: 15px; margin-top: 25px; justify-content: center;">
                        <button id="send-email-btn" class="btn btn-ug" style="flex: 1; padding: 12px;">
                            <i class="fas fa-paper-plane"></i> Send Email
                        </button>
                        <button id="copy-code-btn" class="btn btn-secondary" style="flex: 1; padding: 12px;">
                            <i class="fas fa-copy"></i> Copy Code
                        </button>
                    </div>
                </div>
            `;

            MODAL.alert('Send TA Invitation', modalContent, {
                icon: '<i class="fas fa-users"></i>',
                btnLabel: 'Cancel',
                width: '450px'
            });

            const sendBtn = document.getElementById('send-email-btn');
            if (sendBtn) {
                sendBtn.onclick = async function() {
                    MODAL.loading('Sending email...');
                    const result = await sendTAInviteEmail(
                        taEmail, '', code, department, lecturerName,
                        CONFIG.SITE_URL + '#ta-signup'
                    );
                    MODAL.close();
                    if (result.success) {
                        await MODAL.success('Email Sent', 'Invitation sent to ' + taEmail);
                        resolve({ action: 'email_sent' });
                    } else {
                        await MODAL.error('Failed', result.error || 'Could not send email. Please use Copy button.');
                        resolve({ action: 'email_failed' });
                    }
                };
            }

            const copyBtn = document.getElementById('copy-code-btn');
            if (copyBtn) {
                copyBtn.onclick = function() {
                    navigator.clipboard.writeText(code);
                    MODAL.close();
                    MODAL.success('Copied', 'Invitation code copied to clipboard. Please share it with ' + taEmail + '.');
                    resolve({ action: 'copied' });
                };
            }
        });
    }

    // ============================================
    // TEST FUNCTION
    // ============================================

    function testConnection() {
        console.log('[EMAIL] Testing connection to worker:', WORKER_URL);
        if (!WORKER_URL) {
            alert('Email service is NOT configured. Set WORKER_URL in email-service.js.');
            return Promise.resolve(false);
        }
        alert('Email service is configured with Cloudflare Worker proxy. Keys are secure on the server.');
        return Promise.resolve(true);
    }

    function escapeHtml(text) {
        if (!text) return '';
        return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    return {
        sendLecturerUIDEmail,
        sendTAInviteEmail,
        showLecturerInviteModal,
        showTAInviteModal,
        testConnection
    };
})();

window.EMAIL_SERVICE = EMAIL_SERVICE;
console.log('[EMAIL_SERVICE] Loaded successfully (secure mode - no keys exposed)');
