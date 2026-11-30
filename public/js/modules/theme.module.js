// =====================================================================
// MODULE: CHẾ ĐỘ HIỂN THỊ SÁNG / TỐI / TỰ ĐỘNG (ĐỒNG BỘ SQLITE)
// =====================================================================

import { $id, state, toast } from '../state.js';
import { apiService } from '../services/api.service.js';

const THEME_ICONS = {
  light: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path stroke-linecap="round" d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4l1.4-1.4"/></svg>',
  dark: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>',
  auto: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path stroke-linecap="round" d="M8 20h8M12 16v4"/></svg>',
};

const MODE_LABELS = {
  light: 'Chế độ Sáng',
  dark: 'Chế độ Tối',
  auto: 'Theo hệ thống',
};

export const themeModule = {
  getMode() {
    return state.currentUser?.theme_mode || localStorage.getItem('novameet_theme') || 'auto';
  },

  apply(animateIcon = false) {
    const mode = this.getMode();
    const dark = mode === 'dark' || (mode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);

    for (const id of ['theme-toggle-btn', 'auth-theme-btn']) {
      const btn = $id(id);
      if (!btn) continue;
      btn.innerHTML = THEME_ICONS[mode];
      btn.title = `Giao diện: ${MODE_LABELS[mode]}`;
      if (animateIcon) {
        btn.classList.remove('theme-icon-anim');
        void btn.offsetWidth;
        btn.classList.add('theme-icon-anim');
      }
    }

    for (const m of ['light', 'dark', 'auto']) {
      const b = $id('th-' + m);
      if (b) {
        b.className = 'px-2 py-1.5 rounded-lg cursor-pointer text-center transition ' +
          (m === mode ? 'bg-blue-600 text-white font-semibold shadow-sm' : 'text-slate-700 hover:bg-white/70');
      }
    }
  },

  async setMode(mode) {
    if (state.currentUser) state.currentUser.theme_mode = mode;
    localStorage.setItem('novameet_theme', mode);
    this.apply(true);
    if (state.isAuthenticated && state.currentUser?.id) {
      apiService.updateProfile(state.currentUser.id, {
        full_name: state.currentUser.full_name,
        theme_mode: mode,
      }).catch(() => {});
    }
    toast(MODE_LABELS[mode]);
  },

  cycle() {
    const next = { light: 'dark', dark: 'auto', auto: 'light' }[this.getMode()] || 'light';
    this.setMode(next);
  },

  init() {
    this.apply(false);
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (this.getMode() === 'auto') this.apply(true);
    });

    let raf = 0;
    window.addEventListener('pointermove', (e) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        document.documentElement.style.setProperty('--mx', e.clientX + 'px');
        document.documentElement.style.setProperty('--my', e.clientY + 'px');
        raf = 0;
      });
    }, { passive: true });
  },
};
