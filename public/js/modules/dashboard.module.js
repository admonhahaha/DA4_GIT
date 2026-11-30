// =====================================================================
// MODULE: TỔNG QUAN, LỊCH HỌP SẮP TỚI, DỮ LIỆU MẪU & THỐNG KÊ SQLITE
// =====================================================================

import { $id, esc, state, toast } from '../state.js';
import { apiService } from '../services/api.service.js';

export const dashboardModule = {
  async refresh() {
    await Promise.all([this.loadHistory(), this.loadSchedules()]);
  },

  async resetDemo() {
    try {
      await apiService.resetDemo();
      await this.refresh();
      toast('Đã khôi phục bộ dữ liệu mẫu mặc định');
    } catch (err) {
      toast(err.message);
    }
  },

  async loadHistory() {
    try {
      state.historySummary = await apiService.getHistory();
    } catch {}
    this.renderHistory();
  },

  setFilter(filter) {
    state.historyFilter = filter;
    for (const f of ['all', 'active', 'ended']) {
      const btn = $id(`hf-${f}`);
      if (btn) {
        btn.className = f === filter
          ? 'px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer text-[11px]'
          : 'glass-pill px-2.5 py-1 rounded-lg text-slate-600 cursor-pointer text-[11px]';
      }
    }
    this.renderHistory();
  },

  renderHistory() {
    const { total_meetings, total_minutes, avg_participants, items = [] } = state.historySummary;
    const q = ($id('history-search')?.value || '').toLowerCase();
    const filtered = items.filter((h) => {
      const matchText = !q || h.title.toLowerCase().includes(q) || h.room_code.toLowerCase().includes(q);
      const matchStatus = state.historyFilter === 'all' || h.raw_status === state.historyFilter;
      return matchText && matchStatus;
    });

    $id('kpi-total').textContent = total_meetings;
    $id('kpi-mins').textContent = `${total_minutes} phút`;
    $id('kpi-avg').textContent = `${Math.round(avg_participants)} người`;

    const maxM = Math.max(1, ...items.map((h) => h.duration_minutes));
    $id('history-chart').innerHTML = items.slice(0, 4).map((h) => `
      <div class="space-y-1.5">
        <div class="flex justify-between text-slate-700 font-medium">
          <span class="truncate pr-2">${esc(h.title)}</span>
          <span class="text-slate-500 font-mono text-[11px]">${h.duration_minutes}p</span>
        </div>
        <div class="h-2 rounded-full bg-slate-200/70 overflow-hidden">
          <div style="width:${Math.max(8, Math.round((h.duration_minutes / maxM) * 100))}%" class="bar-fill h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full"></div>
        </div>
      </div>
    `).join('');

    const tbody = $id('history-tbody');
    tbody.innerHTML = filtered.map((h, i) => `
      <tr data-hist-idx="${i}" class="hover:bg-white/60 cursor-pointer transition-colors duration-150">
        <td class="py-3 px-4 font-semibold text-slate-800">
          <div>${esc(h.title)}</div>
          <div class="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-medium ${h.raw_status === 'active' ? 'text-emerald-600' : 'text-slate-400'}">
            <span class="w-1.5 h-1.5 rounded-full ${h.raw_status === 'active' ? 'bg-emerald-500 live-dot' : 'bg-slate-400'}"></span>
            ${esc(h.status)}
          </div>
        </td>
        <td class="px-3 font-mono text-[11px] text-slate-500">${esc(h.room_code)}</td>
        <td class="px-3 text-slate-600 tabular-nums">${h.duration_minutes} phút</td>
        <td class="px-3 text-slate-600 tabular-nums">${h.member_count} người</td>
        <td class="px-4 text-right">
          <div class="inline-flex items-center gap-1.5">
            ${h.raw_status === 'active'
              ? `<button data-rejoin="${esc(h.room_code)}" data-title="${esc(h.title)}" class="glass-pill px-2.5 py-1 rounded-lg text-blue-700 font-semibold cursor-pointer">Vào lại</button>`
              : `<button data-detail-idx="${i}" class="glass-pill px-2.5 py-1 rounded-lg text-slate-600 font-medium cursor-pointer">Chi tiết</button>`
            }
            <button data-del-room="${esc(h.room_code)}" class="px-2 py-1 rounded-lg hover:bg-red-500/15 text-red-600 font-semibold cursor-pointer transition" title="Xoá bản ghi">✕</button>
          </div>
        </td>
      </tr>
    `).join('');

    tbody.onclick = async (e) => {
      const rejoinBtn = e.target.closest('[data-rejoin]');
      if (rejoinBtn) {
        window.appGoRoomLobby(rejoinBtn.dataset.rejoin, rejoinBtn.dataset.title);
        return;
      }
      const detailBtn = e.target.closest('[data-detail-idx]');
      if (detailBtn) {
        this.showDetail(filtered[Number(detailBtn.dataset.detailIdx)]);
        return;
      }
      const delBtn = e.target.closest('[data-del-room]');
      if (delBtn) {
        await apiService.deleteRoom(delBtn.dataset.delRoom);
        await this.loadHistory();
        toast('Đã xoá bản ghi cuộc họp khỏi CSDL');
        return;
      }
      const row = e.target.closest('[data-hist-idx]');
      if (row) this.showDetail(filtered[Number(row.dataset.histIdx)]);
    };
  },

  showDetail(item) {
    if (!item) return;
    $id('mh-title').textContent = item.title;
    $id('mh-meta').innerHTML = `
      <div>Mã phòng: <strong class="font-mono">${esc(item.room_code)}</strong></div>
      <div>Chủ trì: ${esc(item.host_name)}</div>
      <div>Thời lượng: ${item.duration_minutes} phút • Tin nhắn: ${item.message_count} • ${esc(item.status)}</div>
      ${item.notes ? `<div class="mt-2 p-2.5 rounded-xl bg-white/60 border border-white/80 whitespace-pre-line text-slate-700"><strong>Biên bản ghi chú:</strong>\n${esc(item.notes)}</div>` : ''}
    `;
    $id('mh-members').innerHTML = (item.members || [])
      .map((m) => `<span class="px-2.5 py-1 rounded-lg bg-white/70 border border-white text-slate-700">${esc(m)}</span>`)
      .join('');
    $id('modal-hist').classList.remove('hidden');
  },

  exportCsv() {
    const items = state.historySummary.items || [];
    const header = '\uFEFFMaPhong,ChuDe,ChuTri,ThoiLuongPhut,SoThanhVien,SoTinNhan,TrangThai\n';
    const rows = items.map((h) => `"${h.room_code}","${String(h.title).replace(/"/g, '""')}","${String(h.host_name).replace(/"/g, '""')}",${h.duration_minutes},${h.member_count},${h.message_count},"${h.status}"`).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([header + rows], { type: 'text/csv;charset=utf-8;' }));
    a.download = 'bao-cao-lich-su-hop.csv';
    a.click();
    toast('Đã xuất báo cáo CSV từ SQLite');
  },

  async createRoom(e, onNavigateLobby) {
    e.preventDefault();
    try {
      const room = await apiService.createRoom({
        title: $id('new-room-title').value.trim(),
        passcode: $id('new-room-pass').value.trim(),
        require_approval: $id('new-room-approval').checked,
        host_id: state.currentUser.id,
        host_name: state.currentUser.full_name,
        avatar_color: state.currentUser.avatar_color,
        avatar_data: state.currentUser.avatar_data,
      });
      $id('new-room-title').value = '';
      $id('new-room-pass').value = '';
      toast(`Đã tạo phòng mới: ${room.room_code}`);
      onNavigateLobby(room.room_code, room.title);
    } catch (err) {
      toast(err.message);
    }
  },

  joinRoom(e, onNavigateLobby) {
    e.preventDefault();
    const inp = $id('join-input');
    const raw = inp.value.trim();
    const code = raw.includes('?room=') ? raw.split('?room=')[1].split('&')[0].trim() : raw;
    if (!code) {
      inp.focus();
      toast('Vui lòng nhập mã phòng hoặc dán liên kết mời');
      return;
    }
    inp.value = '';
    onNavigateLobby(code);
  },

  async loadSchedules() {
    try {
      state.schedules = await apiService.listSchedules();
    } catch {}
    $id('kpi-sched').textContent = state.schedules.length;
    const box = $id('schedule-list');
    if (!state.schedules.length) {
      box.innerHTML = `<div class="text-slate-400 py-4 text-center">Chưa có lịch họp sắp tới</div>`;
      return;
    }
    box.innerHTML = state.schedules.map((sc) => `
      <div class="p-2.5 rounded-2xl bg-white/60 border border-white/80 hover:border-blue-400/40 flex items-center justify-between gap-2 transition">
        <div class="min-w-0">
          <div class="font-semibold text-slate-800 truncate">${esc(sc.title)}</div>
          <div class="text-[11px] text-slate-500 mt-0.5">${esc(sc.meeting_date)} • ${esc(sc.meeting_time)} • <span class="font-mono">${esc(sc.room_code)}</span></div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button data-copy-code="${esc(sc.room_code)}" data-copy-title="${esc(sc.title)}" data-copy-dt="${esc(sc.meeting_date)} ${esc(sc.meeting_time)}" class="glass-pill px-2 py-1 rounded-lg text-[11px] text-slate-700 cursor-pointer">Copy</button>
          <button data-start-code="${esc(sc.room_code)}" data-start-title="${esc(sc.title)}" class="btn-primary px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">Bắt đầu</button>
          <button data-del-sc="${esc(sc.id)}" class="px-1.5 py-1 rounded-lg hover:bg-red-500/15 text-red-600 font-semibold text-[11px] cursor-pointer transition" title="Xoá lịch">✕</button>
        </div>
      </div>
    `).join('');

    box.onclick = async (e) => {
      const startBtn = e.target.closest('[data-start-code]');
      if (startBtn) {
        window.appGoRoomLobby(startBtn.dataset.startCode, startBtn.dataset.startTitle);
        return;
      }
      const copyBtn = e.target.closest('[data-copy-code]');
      if (copyBtn) {
        const text = `Lời mời họp: ${copyBtn.dataset.copyTitle}\nThời gian: ${copyBtn.dataset.copyDt}\nTham gia tại: ${location.origin}/?room=${copyBtn.dataset.copyCode}`;
        navigator.clipboard?.writeText(text);
        toast('Đã sao chép nội dung lời mời họp');
        return;
      }
      const delBtn = e.target.closest('[data-del-sc]');
      if (delBtn) {
        await apiService.deleteSchedule(delBtn.dataset.delSc);
        await this.loadSchedules();
        toast('Đã xoá lịch họp');
      }
    };
  },

  openScheduleModal() {
    $id('sc-date').value = new Date().toISOString().split('T')[0];
    $id('modal-schedule').classList.remove('hidden');
  },

  async saveSchedule(e) {
    e.preventDefault();
    try {
      await apiService.createSchedule({
        title: $id('sc-title').value.trim(),
        host_id: state.currentUser.id,
        meeting_date: $id('sc-date').value,
        meeting_time: $id('sc-time').value,
        guest_emails: $id('sc-guests').value.trim(),
      });
      $id('modal-schedule').classList.add('hidden');
      $id('sc-title').value = '';
      $id('sc-guests').value = '';
      await this.loadSchedules();
      toast('Đã lưu lịch họp vào CSDL SQLite');
    } catch (err) {
      toast(err.message);
    }
  },
};
