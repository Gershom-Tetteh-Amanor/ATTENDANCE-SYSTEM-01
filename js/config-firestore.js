/* config-firestore.js - Firestore Configuration */
'use strict';

const CONFIG = Object.freeze({
  FIREBASE: Object.freeze({
    apiKey: "AIzaSyBhJeqfFoiiaDZsSXZzyArjj8YZeYzsulE",
    authDomain: "ug-attendance-system.firebaseapp.com",
    databaseURL: "https://ug-attendance-system-default-rtdb.firebaseio.com",
    projectId: "ug-attendance-system",
    storageBucket: "ug-attendance-system.firebasestorage.app",
    messagingSenderId: "616055882943",
    appId: "1:616055882943:web:6c811cf14e230f0a82b20a"
  }),

  // Firestore settings for 65K users
  FIRESTORE_SETTINGS: {
    ignoreUndefinedProperties: true,
    cacheSizeBytes: 100 * 1024 * 1024  // 100MB cache
  },

  // Define ALL collection names here - CRITICAL for db-firestore.js
  COLLECTIONS: {
    USERS: 'users',
    STUDENTS: 'students',
    LECTURERS: 'lecs',
    TAS: 'tas',
    SESSIONS: 'sessions_all',
    ACTIVE_SESSIONS: 'active_sessions',
    ENROLLMENTS: 'enrollments',
    COURSES: 'courses',
    UIDS: 'uids',
    CAS: 'cas',
    NOTIFICATIONS: 'notifications',
    MESSAGES: 'messages_course',
    ANNOUNCEMENTS: 'announcements_course',
    TA_INVITES: 'taInvites',
    BIOMETRIC_RESETS: 'biometricResets',
    BACKUPS: 'backups'
  },

  // HMAC Signature Salt - Used for request authentication
  // NOTE TO ENGINEER: Replace this with a securely generated random string before go-live.
  // Generate using: Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join('')
  HMAC_SALT: 'ug_attendance_hmac_secure_salt_2024_7f8e9a2b3c4d5e6f',

  // Cloudflare Worker URL for audit-log and other API calls via api-service.js
  // NOTE TO ENGINEER: Deploy the audit-log Cloudflare Worker and paste the URL here.
  // Example: 'https://ug-api.your-account.workers.dev'
  API_WORKER_URL: '',

  SITE_URL: (() => {
    if (typeof window === 'undefined') return '/';
    const h = window.location.hostname;
    if (h.includes('github.io')) {
      const pathname = window.location.pathname;
      const match = pathname.match(/^(.+?)(\/index\.html|\/)?$/);
      if (match && match[1]) return window.location.origin + match[1] + '/';
    }
    return window.location.origin + '/';
  })(),

  // UG Departments — used in login/signup dropdowns on index.html (lines ~1248-1255)
  DEPARTMENTS: [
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
    'Optometry',
    'Pharmacology',
    'Philosophy',
    'Physics',
    'Political Science',
    'Population, Family and Reproductive Health',
    'Psychology',
    'Public Administration',
    'Radiology',
    'Religious Studies',
    'Sociology',
    'Statistics',
    'Surgery',
    'Theatre Arts',
    'Zoology'
  ],

  VALIDATION: Object.freeze({
    STUDENT_ID_PATTERN: /^[0-9]{7,10}$/,
    COURSE_CODE_PATTERN: /^[A-Z]{2,6}[0-9]{1,4}[A-Z]?$/,
    UG_EMAIL_PATTERN: /^[a-zA-Z0-9._%+-]+@(st\.ug\.edu\.gh|ug\.edu\.gh)$/i,
    MIN_PASSWORD_LENGTH: 8
  }),

  KEYS: Object.freeze({
    USER_SESSION: 'ugqr7_session',
    THEME: 'ugqr7_theme'
  })
});

// Initialize Firebase (only once)
(function() {
  console.log('[CONFIG] Initializing Firebase...');
  console.log('[CONFIG] Site URL:', CONFIG.SITE_URL);
  console.log('[CONFIG] Collections:', CONFIG.COLLECTIONS);
  console.log('[CONFIG] DEPARTMENTS loaded:', CONFIG.DEPARTMENTS.length);
  console.log('[CONFIG] HMAC Salt configured:', CONFIG.HMAC_SALT ? 'Yes' : 'No');
  console.log('[CONFIG] API_WORKER_URL configured:', CONFIG.API_WORKER_URL ? 'Yes' : 'No (audit-log will be skipped)');

  if (typeof firebase !== 'undefined') {
    if (!firebase.apps || !firebase.apps.length) {
      try {
        firebase.initializeApp(CONFIG.FIREBASE);
        console.log('[CONFIG] Firebase initialized successfully');
      } catch (err) {
        console.error('[CONFIG] Firebase initialization error:', err);
      }
    } else {
      console.log('[CONFIG] Firebase already initialized, apps:', firebase.apps.length);
    }
  } else {
    console.error('[CONFIG] Firebase library not loaded yet!');
  }

  if (typeof firebase !== 'undefined' && firebase.firestore) {
    try {
      const firestore = firebase.firestore();
      firestore.settings(CONFIG.FIRESTORE_SETTINGS);
      console.log('[CONFIG] Firestore settings applied');

      firestore.enablePersistence({ synchronizeTabs: true })
        .then(() => console.log('[CONFIG] Firestore persistence enabled'))
        .catch(err => {
          if (err.code === 'failed-precondition') {
            console.warn('[CONFIG] Multiple tabs open, persistence disabled');
          } else if (err.code === 'unimplemented') {
            console.warn('[CONFIG] Persistence not supported in this browser');
          } else {
            console.warn('[CONFIG] Persistence error:', err.message);
          }
        });

      window._firestore = firestore;
      console.log('[CONFIG] Firestore ready');
    } catch (err) {
      console.error('[CONFIG] Firestore initialization error:', err);
    }
  } else {
    console.error('[CONFIG] Firestore not available');
  }
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CONFIG;
}
