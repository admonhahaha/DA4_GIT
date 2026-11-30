// =====================================================================
// MODULE: TRUNG TÂM TÀI KHOẢN (LƯU TRỮ VĨNH VIỄN TRONG SQLITE)
// =====================================================================

import { $id, PRESENCE_META, applyAvatarToEl, esc, getSavedAccounts, initials, persistCurrentUser, removeSavedAccount, state, toast } from '../state.js';
import { apiService } from '../services/api.service.js';
import { themeModule } from './theme.module.js';

export const accountModule = {
  syncHeader(onRoomRefresh) {
    const u = state.currentUser;
    if (!u || !u.id) return;
    const pm = PRESENCE_META[u.presence_status || 'online'] || PRESENCE_META.online;
    document.getElementById('hdr-name').textContent = u.full_name;
    document.getElementById('hdr-role').textContent = `${u.mssv || 'Thành viên'} • ${pm.label}`;
    document.getElementById('hdr-status-dot').className = `w-2.5 h-2.5 rounded-full ring-2 ring-white absolute -bottom-0.5 -right-0.5 ${pm.dot}`;
    document.getElementById('menu-name').textContent = u.full_name;
    document.getElementById('menu-email').textContent = u.email;

    applyAvatarToEl(document.getElementById('hdr-avatar'), u);
    applyAvatarToEl(document.getElementById('menu-avatar'), u);
    applyAvatarToEl(document.getElementById('lobby-avatar'), u);

    // Sync persisted user media preferences to controls
    const optNoise = document.getElementById('opt-noise');
    const optMirror = document.getElementById('opt-mirror');
    const optFx = document.getElementById('opt-fx');
    const mOptFx = document.getElementById('m-opt-fx');
    const optQuality = document.getElementById('opt-quality');
    if (optNoise) optNoise.checked = u.noise_suppression !== false;
    if (optMirror) optMirror.checked = u.mirror_cam !== false;
    if (optFx) optFx.value = u.camera_effect || 'fx-none';
    if (mOptFx) mOptFx.value = u.camera_effect || 'fx-none';
    if (optQuality) optQuality.value = String(u.video_quality || 720);

    themeModule.apply();
    onRoomRefresh?.();
  },

  async setPresence(status, onRoomRefresh) {
    const updated = await apiService.updateProfile(state.currentUser.id, {
      full_name: state.currentUser.full_name,
      presence_status: status,
    });
    persistCurrentUser(updated);
    this.syncHeader(onRoomRefresh);
    toast('Trạng thái: ' + PRESENCE_META[status].label);
  },

  async openModal(tab = 'profile') {
    document.getElementById('account-menu').classList.add('hidden');
    const u = state.currentUser;
    document.getElementById('prof-name').value = u.full_name || '';
    document.getElementById('prof-mssv').value = u.mssv || '';
    document.getElementById('prof-dept').value = u.department || '';
    document.getElementById('prof-title').value = u.job_title || '';
    document.getElementById('sec-2fa').checked = Boolean(u.two_fa);
    applyAvatarToEl(document.getElementById('prof-preview-av'), u);

    this.switchTab(tab);
    document.getElementById('modal-account').classList.remove('hidden');
    await Promise.all([this.loadSessions(), this.loadAccountsList()]);
  },

  closeModal() {
    document.getElementById('modal-account').classList.add('hidden');
  },

  switchTab(tab) {
    ['profile', 'security', 'switch'].forEach((t) => {
      document.getElementById('apanel-' + t).classList.toggle('hidden', t !== tab);
      document.getElementById('atab-' + t).className = t === tab
        ? 'py-3 border-b-2 border-blue-600 text-blue-600 cursor-pointer'
        : 'py-3 border-b-2 border-transparent text-slate-500 cursor-pointer';
    });
  },

  handleAvatarUpload(e, onRoomRefresh) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const updated = await apiService.updateProfile(state.currentUser.id, {
        full_name: state.currentUser.full_name,
        avatar_data: reader.result,
      });
      persistCurrentUser(updated);
      applyAvatarToEl(document.getElementById('prof-preview-av'), updated);
      this.syncHeader(onRoomRefresh);
      toast('Đã lưu ảnh đại diện vĩnh viễn vào SQLite');
    };
    reader.readAsDataURL(file);
  },

  async removeAvatarImage(onRoomRefresh) {
    const updated = await apiService.updateProfile(state.currentUser.id, {
      full_name: state.currentUser.full_name,
      avatar_data: null,
    });
    persistCurrentUser(updated);
    applyAvatarToEl(document.getElementById('prof-preview-av'), updated);
    this.syncHeader(onRoomRefresh);
  },

  pickColor(color) {
    state.currentUser.avatar_color = color;
    state.currentUser.avatar_data = null;
    applyAvatarToEl(document.getElementById('prof-preview-av'), state.currentUser);
  },

  async saveProfile(onRoomRefresh) {
    try {
      const updated = await apiService.updateProfile(state.currentUser.id, {
        full_name: document.getElementById('prof-name').value.trim() || state.currentUser.full_name,
        mssv: document.getElementById('prof-mssv').value.trim(),
        department: document.getElementById('prof-dept').value.trim(),
        job_title: document.getElementById('prof-title').value.trim(),
        avatar_color: state.currentUser.avatar_color,
        avatar_data: state.currentUser.avatar_data,
      });
      persistCurrentUser(updated);
      this.syncHeader(onRoomRefresh);
      this.closeModal();
      toast('Đã lưu hồ sơ vĩnh viễn vào SQLite');
    } catch (err) {
      toast(err.message);
    }
  },

  checkPwStrength(pw) {
    const bar = document.getElementById('pw-bar');
    const lbl = document.getElementById('pw-label');
    if (!pw) { bar.style.width = '0%'; lbl.textContent = 'Chưa nhập'; return; }
    let s = 0;
    if (pw.length >= 6) s++;
    if (/[A-Z0-9]/.test(pw)) s++;
    if (pw.length >= 10 && /[^A-Za-z0-9]/.test(pw)) s++;
    const st = [
      { w: '33%', c: 'bg-red-500', t: 'Yếu' },
      { w: '66%', c: 'bg-amber-500', t: 'Trung bình' },
      { w: '100%', c: 'bg-emerald-500', t: 'Mạnh' },
    ][Math.min(2, s)];
    bar.style.width = st.w;
    bar.className = 'h-full transition-all ' + st.c;
    lbl.textContent = st.t;
  },

  async savePassword() {
    try {
      await apiService.changePassword(state.currentUser.id, {
        current_password: document.getElementById('sec-old-pw').value,
        new_password: document.getElementById('sec-new-pw').value,
      });
      document.getElementById('sec-old-pw').value = '';
      document.getElementById('sec-new-pw').value = '';
      this.checkPwStrength('');
      toast('Đã đổi mật khẩu trong CSDL SQLite');
    } catch (err) {
      toast(err.message);
    }
  },

  async toggle2FA(enabled) {
    const updated = await apiService.setTwoFA(state.currentUser.id, enabled);
    persistCurrentUser(updated);
    toast(enabled ? 'Đã bật xác thực 2 lớp (2FA)' : 'Đã tắt 2FA');
  },

  async loadSessions() {
    const box = document.getElementById('sessions-list');
    try {
      const list = await apiService.listSessions(state.currentUser.id);
      box.innerHTML = list.map((s) => {
        const isCurrent = s.token === state.token;
        return `
          <div class="p-2.5 rounded-xl bg-white/50 border border-white/80 flex items-center justify-between">
            <div>
              <div class="font-semibold text-slate-800">${s.device_info}</div>
              <div class="text-[11px] text-slate-500">${s.ip_location}</div>
            </div>
            <span class="px-2 py-0.5 rounded-full text-[11px] ${isCurrent ? 'bg-emerald-500/15 text-emerald-700 font-semibold' : 'bg-slate-200/70 text-slate-600'}">
              ${isCurrent ? 'Hiện tại' : 'Hoạt động'}
            </span>
          </div>
        `;
      }).join('');
    } catch {}
  },

  async revokeOtherSessions() {
    await apiService.revokeSessions(state.currentUser.id, state.token);
    await this.loadSessions();
    toast('Đã thu hồi các phiên khác trong SQLite');
  },

  loadAccountsList() {
    const box = $id('accounts-list');
    const saved = getSavedAccounts();
    if (!saved.length) {
      box.innerHTML = `<div class="p-3 rounded-2xl bg-white/50 border border-white/80 text-slate-500 text-center">Phiên hiện tại chưa bật ghi nhớ trên thiết bị này.</div>`;
      return;
    }

    box.innerHTML = saved.map((acc) => {
      const active = acc.id === state.currentUser.id;
      return `
        <div data-switch-id="${esc(acc.id)}" class="p-3 rounded-2xl border ${active ? 'border-blue-500 bg-blue-500/10' : 'border-white/80 bg-white/50 hover:bg-white/80'} flex items-center justify-between gap-2 cursor-pointer transition">
          <div class="flex items-center gap-3 min-w-0">
            <div style="background-color:${esc(acc.avatar_color)}; ${acc.avatar_data ? `background-image:url(${esc(acc.avatar_data)})` : ''}" class="w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center bg-cover bg-center shrink-0">
              ${acc.avatar_data ? '' : esc(initials(acc.full_name))}
            </div>
            <div class="min-w-0">
              <div class="font-bold text-slate-900 truncate">${esc(acc.full_name)}</div>
              <div class="text-[11px] text-slate-500 truncate">${esc(acc.email)}</div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="text-[11px] font-semibold ${active ? 'text-blue-600' : 'text-slate-500'}">${active ? 'Đang dùng' : 'Chuyển'}</span>
            ${!active ? `<button data-forget-id="${esc(acc.id)}" data-forget-tok="${esc(acc.token)}" class="px-1.5 py-0.5 rounded hover:bg-red-500/15 text-red-500 font-bold cursor-pointer" title="Gỡ tài khoản khỏi thiết bị">✕</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    box.onclick = async (e) => {
      const forgetBtn = e.target.closest('[data-forget-id]');
      if (forgetBtn) {
        e.stopPropagation();
        await apiService.logout(forgetBtn.dataset.forgetTok).catch(() => {});
        removeSavedAccount(forgetBtn.dataset.forgetId);
        this.loadAccountsList();
        toast('Đã gỡ tài khoản khỏi thiết bị');
        return;
      }
      const row = e.target.closest('[data-switch-id]');
      if (!row || row.dataset.switchId === state.currentUser.id) return;
      const target = saved.find((x) => x.id === row.dataset.switchId);
      if (!target) return;
      try {
        const res = await apiService.me(target.token);
        persistCurrentUser(res.user, target.token, true);
        this.syncHeader();
        this.closeModal();
        toast('Đã chuyển sang tài khoản ' + res.user.full_name);
      } catch {
        removeSavedAccount(target.id);
        this.loadAccountsList();
        toast('Phiên đăng nhập của tài khoản này đã hết hạn — vui lòng đăng nhập lại bằng mật khẩu.');
      }
    };
  },
};
