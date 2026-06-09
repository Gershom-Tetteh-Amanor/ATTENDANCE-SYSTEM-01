/* ============================================
   theme.js — Dark/light mode, persisted with professional icons
   ============================================ */
'use strict';

const THEME = (() => {
  const HTML = document.documentElement;
  
  function apply(t) {
    HTML.setAttribute('data-theme', t);
    localStorage.setItem(CONFIG.KEYS.THEME, t);
    
    // Use professional Font Awesome icons instead of emojis
    const icon = t === 'dark' ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
    document.querySelectorAll('.theme-btn, .theme-fab').forEach(btn => { 
      if (btn.tagName === 'BUTTON') {
        btn.innerHTML = icon;
      }
    });
    
    const meta = document.getElementById('theme-color-meta');
    if (meta) meta.content = t === 'dark' ? '#18181b' : '#003087';
  }
  
  function init() {
    const saved = localStorage.getItem(CONFIG.KEYS.THEME);
    const pref  = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    apply(saved || pref);
  }
  
  return {
    init,
    toggle: () => {
      const currentTheme = HTML.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      apply(currentTheme);
    },
    set: t => apply(t),
    get: () => HTML.getAttribute('data-theme') || 'light',
  };
})();
