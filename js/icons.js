/* icons.js — Professional Icon Mapping */
'use strict';

const ICONS = {
  // Navigation & Actions
  dashboard: '<i class="fas fa-chart-line"></i>',
  courses: '<i class="fas fa-book-open"></i>',
  sessions: '<i class="fas fa-clock"></i>',
  attendance: '<i class="fas fa-check-circle"></i>',
  reports: '<i class="fas fa-chart-bar"></i>',
  announcements: '<i class="fas fa-bullhorn"></i>',
  settings: '<i class="fas fa-cog"></i>',
  backup: '<i class="fas fa-database"></i>',
  help: '<i class="fas fa-question-circle"></i>',
  profile: '<i class="fas fa-user-circle"></i>',
  logout: '<i class="fas fa-sign-out-alt"></i>',
  
  // Status
  active: '<i class="fas fa-play-circle" style="color: #10b981;"></i>',
  ended: '<i class="fas fa-stop-circle" style="color: #6b7280;"></i>',
  success: '<i class="fas fa-check-circle" style="color: #10b981;"></i>',
  warning: '<i class="fas fa-exclamation-triangle" style="color: #f59e0b;"></i>',
  error: '<i class="fas fa-times-circle" style="color: #ef4444;"></i>',
  info: '<i class="fas fa-info-circle" style="color: #3b82f6;"></i>',
  
  // Attendance Status
  good: '<i class="fas fa-check-circle" style="color: #10b981;"></i>',
  attention: '<i class="fas fa-exclamation-triangle" style="color: #f59e0b;"></i>',
  risk: '<i class="fas fa-times-circle" style="color: #ef4444;"></i>',
  
  // User Roles
  student: '<i class="fas fa-user-graduate"></i>',
  lecturer: '<i class="fas fa-chalkboard-user"></i>',
  ta: '<i class="fas fa-users"></i>',
  admin: '<i class="fas fa-shield-alt"></i>',
  coadmin: '<i class="fas fa-user-tie"></i>',
  
  // Actions
  edit: '<i class="fas fa-edit"></i>',
  delete: '<i class="fas fa-trash-alt"></i>',
  view: '<i class="fas fa-eye"></i>',
  download: '<i class="fas fa-download"></i>',
  upload: '<i class="fas fa-upload"></i>',
  refresh: '<i class="fas fa-sync-alt"></i>',
  search: '<i class="fas fa-search"></i>',
  filter: '<i class="fas fa-filter"></i>',
  close: '<i class="fas fa-times"></i>',
  add: '<i class="fas fa-plus"></i>',
  
  // Time & Date
  calendar: '<i class="fas fa-calendar-alt"></i>',
  time: '<i class="fas fa-clock"></i>',
  hourglass: '<i class="fas fa-hourglass-half"></i>',
  
  // Location
  location: '<i class="fas fa-map-marker-alt"></i>',
  directions: '<i class="fas fa-directions"></i>',
  gps: '<i class="fas fa-satellite-dish"></i>',
  
  // Communication
  email: '<i class="fas fa-envelope"></i>',
  message: '<i class="fas fa-comment"></i>',
  notification: '<i class="fas fa-bell"></i>',
  chat: '<i class="fas fa-comments"></i>',
  
  // Security
  lock: '<i class="fas fa-lock"></i>',
  unlock: '<i class="fas fa-unlock-alt"></i>',
  key: '<i class="fas fa-key"></i>',
  fingerprint: '<i class="fas fa-fingerprint"></i>',
  
  // Documents & Data
  file: '<i class="fas fa-file-alt"></i>',
  excel: '<i class="fas fa-file-excel"></i>',
  pdf: '<i class="fas fa-file-pdf"></i>',
  image: '<i class="fas fa-image"></i>',
  
  // Misc
  home: '<i class="fas fa-home"></i>',
  back: '<i class="fas fa-arrow-left"></i>',
  forward: '<i class="fas fa-arrow-right"></i>',
  up: '<i class="fas fa-arrow-up"></i>',
  down: '<i class="fas fa-arrow-down"></i>',
  check: '<i class="fas fa-check"></i>',
  times: '<i class="fas fa-times"></i>',
  star: '<i class="fas fa-star"></i>',
  heart: '<i class="fas fa-heart"></i>',
  
  // QR Code
  qrcode: '<i class="fas fa-qrcode"></i>',
  scan: '<i class="fas fa-camera"></i>',
  
  // Students & Courses
  students: '<i class="fas fa-users"></i>',
  courses: '<i class="fas fa-book"></i>',
  lectures: '<i class="fas fa-chalkboard"></i>',
  exams: '<i class="fas fa-pen"></i>',
  
  // Get icon with custom color
  get: (iconName, color = null) => {
    const icon = ICONS[iconName] || '<i class="fas fa-circle"></i>';
    if (color) {
      return icon.replace('style="', `style="color: ${color}; `);
    }
    return icon;
  }
};

window.ICONS = ICONS;
