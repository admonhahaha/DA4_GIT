// =====================================================================
// MODULE: PHÒNG HỌP CHÍNH, CHỐNG GIẬT DOM VIDEO & QUYỀN CHỦ TRÌ
// =====================================================================

import { $id, applyAvatarToEl, esc, resetRoomRuntimeState, state, toast } from '../state.js';
import { apiService } from '../services/api.service.js';
import { rtcService } from '../services/rtc.service.js';
import { collabModule } from './collab.module.js';
import { mediaModule } from './media.module.js';

const DEMO_GUESTS = ['Lê Minh Tuấn (24ITB092)', 'Trần Thảo Vy (24ITE045)', 'Phạm Quốc Bảo (24GIT1)'];
let guestIdx = 0;

function createMemberTile(tileId, isMe) {
  const el = document.createElement('div');
  el.id = `tile-${tileId}`;
  el.dataset.tileKey = tileId;
  el.innerHTML = `
    <video data-role="video" autoplay ${isMe ? 'muted id="room-me-video"' : ''} playsinline class="hidden absolute inset-0 w-full h-full object-cover"></video>
    <div class="relative z-10 flex items-center justify-between text-[11px]">
      <button data-pin="${esc(tileId)}" class="glass-pill px-2.5 py-0.5 rounded-full text-slate-700 font-semibold cursor-pointer">Ghim</button>
      <div class="flex items-center gap-1.5">
        <span data-role="hand" class="hidden px-2 py-0.5 rounded-full bg-amber-400/90 text-slate-900 font-bold">Giơ tay</span>
        <span data-role="role-badge" class="px-2.5 py-0.5 rounded-full bg-white/75 backdrop-blur text-slate-600 font-medium"></span>
      </div>
    </div>
    <div ${isMe ? 'id="room-me-avatar"' : ''} data-role="avatar" class="relative z-10 my-auto mx-auto w-16 h-16 rounded-full text-white flex items-center justify-center text-lg font-bold shadow-lg bg-cover bg-center"></div>
    <div class="relative z-10 flex items-center justify-between gap-2 text-xs bg-white/80 backdrop-blur-md px-3 py-1.5 rounded-2xl border border-white/90 shadow-xs">
      <span data-role="name" class="font-semibold text-slate-800 truncate"></span>
      <span ${isMe ? 'id="room-me-mic-badge"' : ''} data-role="mic" class="shrink-0 flex items-center"></span>
    </div>
  `;
  return el;
}

function extractCode(raw = '') {
  const s = raw.trim();
  return s.includes('?room=') ? s.split('?room=')[1].split('&')[0].trim() : s;
}

export const roomModule = {
  syncStageVisibility() {
    const hasJoined = Boolean(state.joinedRoomCode);
    $id('nav-room-dot')?.classList.toggle('hidden', !hasJoined);
    $id('room-empty-state')?.classList.toggle('hidden', hasJoined);
    $id('member-waiting-screen')?.classList.toggle('hidden', !hasJoined || !state.isWaitingInRoom);
    $id('room-active-stage')?.classList.toggle('hidden', !hasJoined || state.isWaitingInRoom);
  },

  cleanupRoomSession() {
    if (state.screenStream) {
      state.screenStream.getTracks().forEach((t) => t.stop());
      state.screenStream = null;
    }
    mediaModule.stopAllTracks();
    rtcService.disconnect();
    resetRoomRuntimeState();
    const grid = $id('video-grid');
    if (grid) grid.innerHTML = '';
    if (location.search.includes('room=')) {
      history.replaceState({}, '', location.pathname);
    }
    this.syncStageVisibility();
  },

  onLobbyCodeTyped(val) {
    const code = extractCode(val);
    const enterBtn = $id('lobby-enter-btn');
    if (enterBtn) {
      enterBtn.textContent = code ? `Tham gia phòng ${code}` : 'Tạo phòng mới & Vào họp';
    }
  },

  async prepareLobby(roomCode) {
    const picker = $id('lobby-code-picker');
    const targetInp = $id('lobby-target-code');
    const passBox = $id('lobby-pass-box');
    const passInput = $id('lobby-pass-input');
    const enterBtn = $id('lobby-enter-btn');

    if (!roomCode) {
      $id('lobby-code').textContent = 'Kiểm tra thiết bị';
      $id('lobby-title').textContent = 'Thiết lập Âm thanh & Hình ảnh';
      $id('lobby-room-notice').textContent = 'Thử Camera/Micro tại đây, nhập mã phòng có sẵn hoặc tạo phòng mới.';
      $id('lobby-room-notice').className = 'text-xs text-slate-500 mt-1';
      if (picker && targetInp) {
        targetInp.value = '';
        picker.classList.remove('hidden');
      }
      passBox?.classList.add('hidden');
      if (enterBtn) enterBtn.textContent = 'Tạo phòng mới & Vào họp';
      return;
    }

    picker?.classList.add('hidden');
    try {
      const dbRoom = await apiService.getRoom(roomCode);
      state.activeRoom = {
        code: dbRoom.room_code,
        title: dbRoom.title,
        hostId: dbRoom.host_id,
        hasPasscode: dbRoom.has_passcode,
        locked: dbRoom.is_locked,
        requireApproval: dbRoom.require_approval,
        notes: dbRoom.notes || '',
        status: dbRoom.status,
      };
    } catch {}

    $id('lobby-code').textContent = state.activeRoom.code;
    $id('lobby-title').textContent = state.activeRoom.title;
    if (enterBtn) enterBtn.textContent = 'Tham gia phòng họp';

    const isHost = state.activeRoom.hostId === state.currentUser.id;
    if (passBox && passInput) {
      passInput.value = '';
      passBox.classList.toggle('hidden', !state.activeRoom.hasPasscode || isHost);
    }

    const notice = $id('lobby-room-notice');
    if (notice) {
      if (state.activeRoom.status === 'ended') {
        notice.textContent = 'Phiên họp này đã kết thúc — vui lòng tạo phòng mới hoặc nhập mã khác.';
        notice.className = 'text-xs font-medium text-red-600 mt-1';
      } else if (state.activeRoom.locked && !isHost) {
        notice.textContent = 'Phòng họp hiện đang khóa bởi Chủ trì.';
        notice.className = 'text-xs font-medium text-red-600 mt-1';
      } else if (state.activeRoom.requireApproval && !isHost) {
        notice.textContent = 'Phòng bật chế độ phê duyệt — Chủ trì sẽ duyệt yêu cầu của bạn.';
        notice.className = 'text-xs font-medium text-amber-700 mt-1';
      } else {
        notice.textContent = 'Thiết lập âm thanh, hình ảnh và hiệu ứng trước khi tham gia.';
        notice.className = 'text-xs text-slate-500 mt-1';
      }
    }
  },

  async confirmJoinFromLobby(onSuccess) {
    let targetCode = state.activeRoom.code;
    if (!targetCode) {
      const typed = extractCode($id('lobby-target-code')?.value || '');
      if (typed) {
        targetCode = typed;
        state.activeRoom.code = typed;
      } else {
        try {
          const created = await apiService.createRoom({
            title: 'Cuộc họp trực tuyến mới',
            require_approval: true,
            host_id: state.currentUser.id,
            host_name: state.currentUser.full_name,
            avatar_color: state.currentUser.avatar_color,
            avatar_data: state.currentUser.avatar_data,
          });
          state.activeRoom.code = created.room_code;
          state.activeRoom.title = created.title;
          onSuccess(created.room_code);
          return;
        } catch (err) {
          toast(err.message);
          return;
        }
      }
    }

    const passcode = $id('lobby-pass-input')?.value || '';
    try {
      await apiService.verifyRoomPasscode(targetCode, passcode, state.currentUser.id);
      onSuccess(targetCode);
    } catch (err) {
      // If typed from standalone lobby and room requires passcode, load room into lobby to show passcode box
      await this.prepareLobby(targetCode);
      toast(err.message);
    }
  },

  applyDbRoom(dbRoom, onRejectedOrKicked) {
    if (!dbRoom) return;
    const myId = state.currentUser.id;
    const wasWaiting = state.isWaitingInRoom;
    const wasMember = state.members.some((m) => m.id === 'me');

    const amWaiting = (dbRoom.waiting_list || []).some((w) => w.key === myId || w.user_id === myId);
    const amJoined = (dbRoom.participants || []).some((p) => p.key === myId || p.user_id === myId);

    if ((wasWaiting && !amWaiting && !amJoined) || (wasMember && !amJoined && !amWaiting && state.currentView === 'room')) {
      state.isWaitingInRoom = false;
      toast(wasWaiting ? 'Yêu cầu tham gia chưa được phê duyệt.' : 'Bạn đã rời khỏi danh sách phòng họp.');
      onRejectedOrKicked?.();
      return;
    }

    // Just approved by Host -> start P2P handshake & load room data immediately!
    if (wasWaiting && !amWaiting && amJoined) {
      toast('Chủ trì đã phê duyệt — Đang vào phòng họp!');
      rtcService.send({ type: 'rejoin_after_approval' });
      collabModule.loadRoomData(dbRoom.room_code);
    }

    state.isWaitingInRoom = amWaiting;
    this.syncStageVisibility();

    state.activeRoom = {
      code: dbRoom.room_code,
      title: dbRoom.title,
      hostId: dbRoom.host_id,
      hasPasscode: dbRoom.has_passcode,
      locked: dbRoom.is_locked,
      requireApproval: dbRoom.require_approval,
      notes: dbRoom.notes || '',
    };
    state.roomSeconds = Math.max(state.roomSeconds, dbRoom.elapsed_seconds || 0);

    state.members = (dbRoom.participants || []).map((p) => {
      const isMe = p.key === myId || p.user_id === myId;
      return {
        id: isMe ? 'me' : p.key,
        dbKey: p.key,
        name: p.name,
        role: p.role,
        isHost: p.isHost,
        mic: isMe ? state.micEnabled : p.mic,
        cam: isMe ? state.camEnabled : p.cam,
        hand: p.hand,
        color: p.color,
        avatarData: p.avatarData,
      };
    });

    state.waitingList = (dbRoom.waiting_list || []).map((w) => ({
      dbKey: w.key,
      name: w.name,
    }));

    const amHost = state.members.find((m) => m.id === 'me')?.isHost ?? (dbRoom.host_id === myId);
    $id('host-controls-bar')?.classList.toggle('hidden', !amHost);
    $id('end-all-btn')?.classList.toggle('hidden', !amHost);

    $id('room-header-code').textContent = state.activeRoom.code;
    $id('room-header-title').textContent = state.activeRoom.title;
    $id('lock-btn').textContent = state.activeRoom.locked ? 'Đã khóa phòng' : 'Phòng mở';
    $id('approval-btn').textContent = state.activeRoom.requireApproval ? 'Phòng chờ: Bật' : 'Phòng chờ: Tắt';

    const clk = $id('room-clock');
    if (clk) {
      clk.textContent = `${String(Math.floor(state.roomSeconds / 60)).padStart(2, '0')}:${String(state.roomSeconds % 60).padStart(2, '0')}`;
    }

    if (!amWaiting) this.renderGrid();
  },

  async enterRoom(roomCode, onForceBack) {
    state.roomSeconds = 0;
    state.joinedRoomCode = roomCode;
    $id('video-grid').innerHTML = '';
    const u = state.currentUser;
    const initial = await apiService.getRoom(roomCode);
    if (initial.status === 'ended') {
      this.cleanupRoomSession();
      toast('Phiên họp này đã kết thúc.');
      onForceBack?.();
      return;
    }
    const isHost = initial.host_id === u.id;
    const desiredStatus = (!isHost && initial.require_approval) ? 'waiting' : 'joined';

    const updated = await apiService.upsertParticipant(roomCode, {
      participant_key: u.id,
      user_id: u.id,
      user_name: u.full_name,
      role_label: isHost ? 'Chủ trì (Host)' : (u.mssv || u.job_title || 'Thành viên'),
      is_host: isHost,
      status: desiredStatus,
      mic_on: state.micEnabled,
      cam_on: state.camEnabled,
      avatar_color: u.avatar_color,
      avatar_data: u.avatar_data,
    });
    this.applyDbRoom(updated, onForceBack);
    rtcService.connectRoom(updated.room_code);
  },

  async editRoomTitle() {
    const me = state.members.find((m) => m.id === 'me');
    if (!me?.isHost) return;
    const next = prompt('Nhập tiêu đề mới cho cuộc họp:', state.activeRoom.title);
    if (!next || !next.trim()) return;
    const updated = await apiService.updateRoomSettings(state.activeRoom.code, {
      title: next.trim(),
      elapsed_seconds: state.roomSeconds,
    });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'room_sync' });
    toast('Đã đổi tên phòng họp');
  },

  renderGrid() {
    const amHost = state.members.find((m) => m.id === 'me')?.isHost;
    const wq = $id('wait-queue');
    if (!amHost || !state.waitingList.length) {
      wq.classList.add('hidden');
    } else {
      wq.classList.remove('hidden');
      wq.innerHTML = `
        <div class="flex justify-between items-center">
          <span class="font-bold text-amber-800">Phòng chờ phê duyệt (${state.waitingList.length})</span>
          ${state.waitingList.length > 1 ? `<button data-approve-all="1" class="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer">Duyệt tất cả</button>` : ''}
        </div>
        ${state.waitingList.map((item) => `
          <div class="flex justify-between items-center pt-1">
            <span><strong>${esc(item.name)}</strong> xin tham gia.</span>
            <div class="flex gap-2">
              <button data-wkey="${esc(item.dbKey)}" data-ok="0" class="glass-pill px-2.5 py-1 rounded-lg cursor-pointer">Từ chối</button>
              <button data-wkey="${esc(item.dbKey)}" data-ok="1" class="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer">Phê duyệt</button>
            </div>
          </div>
        `).join('')}
      `;
      wq.onclick = (e) => {
        if (e.target.closest('[data-approve-all]')) {
          this.approveAll();
          return;
        }
        const act = e.target.closest('[data-wkey]');
        if (act) this.resolveWaiting(act.dataset.wkey, act.dataset.ok === '1');
      };
    }

    const spBox = $id('spotlight-box');
    const spVid = $id('spotlight-video');
    const spMock = $id('spotlight-mock');
    const grid = $id('video-grid');

    if (state.spotlightTarget) {
      spBox.classList.remove('hidden');
      grid.className = 'grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0';

      let spStream = null;
      if (state.spotlightTarget === 'screen') {
        spStream = state.screenStream;
      } else if (state.spotlightTarget === 'me' && state.camEnabled && state.videoTrack) {
        spStream = new MediaStream([state.videoTrack]);
      } else {
        spStream = state.remoteStreams[state.spotlightTarget] || null;
      }

      if (spStream) {
        if (spVid.srcObject !== spStream) {
          spVid.srcObject = spStream;
          spVid.play().catch(() => {});
        }
        spVid.classList.remove('hidden');
        spMock.classList.add('hidden');
      } else {
        spVid.srcObject = null;
        spVid.classList.add('hidden');
        spMock.classList.remove('hidden');
        const m = state.members.find((x) => x.id === state.spotlightTarget);
        $id('spotlight-badge').textContent = m ? 'Đang ghim thành viên' : 'Đang trình chiếu màn hình';
        $id('spotlight-heading').textContent = m ? m.name : 'Trình chiếu trực tuyến NovaMeet';
      }
    } else {
      spBox.classList.add('hidden');
      if (spVid.srcObject) spVid.srcObject = null;
      grid.className = 'flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 min-h-0';
    }

    // Zero-flicker DOM reconciliation on #video-grid
    const minH = state.spotlightTarget ? 'min-h-[115px]' : 'min-h-[200px]';
    const activeKeys = new Set(state.members.map((m) => m.id));

    for (const child of Array.from(grid.children)) {
      if (!activeKeys.has(child.dataset.tileKey)) child.remove();
    }

    state.members.forEach((m) => {
      const isMe = m.id === 'me';
      let tile = $id(`tile-${m.id}`);
      if (!tile) {
        tile = createMemberTile(m.id, isMe);
        grid.appendChild(tile);
      }

      const ringCls = tile.classList.contains('ring-2') ? ' ring-2 ring-blue-500' : '';
      tile.className = `glass video-tile rounded-3xl p-3.5 flex flex-col justify-between ${minH} relative overflow-hidden${ringCls}`;

      tile.querySelector('[data-role="hand"]').classList.toggle('hidden', !m.hand);
      tile.querySelector('[data-role="role-badge"]').textContent = m.role;
      tile.querySelector('[data-role="name"]').textContent = `${m.name}${isMe ? ' (Bạn)' : ''}`;

      const avEl = tile.querySelector('[data-role="avatar"]');
      applyAvatarToEl(avEl, m);

      if (!isMe) {
        const vidEl = tile.querySelector('[data-role="video"]');
        const rStream = state.remoteStreams[m.dbKey] || state.remoteStreams[m.id] || null;
        const showVid = Boolean(rStream && rStream.getVideoTracks().length > 0);
        if (showVid) {
          if (vidEl.srcObject !== rStream) {
            vidEl.srcObject = rStream;
            vidEl.play().catch(() => {});
          }
          vidEl.classList.remove('hidden');
          avEl.classList.add('hidden');
        } else {
          if (vidEl.srcObject) vidEl.srcObject = null;
          vidEl.classList.add('hidden');
          avEl.classList.remove('hidden');
        }
        tile.querySelector('[data-role="mic"]').innerHTML = m.mic
          ? '<span class="text-emerald-600 text-[11px] font-semibold">Mic bật</span>'
          : '<span class="text-slate-400 text-[11px]">Mic tắt</span>';
      }
    });

    grid.onclick = (e) => {
      const pinBtn = e.target.closest('[data-pin]');
      if (pinBtn) {
        state.spotlightTarget = state.spotlightTarget === pinBtn.dataset.pin ? null : pinBtn.dataset.pin;
        this.renderGrid();
      }
    };

    mediaModule.updateRoomLocalVideo();
    mediaModule.applyTransforms();
    this.renderMemberSidebar();
  },

  renderMemberSidebar() {
    const amHost = state.members.find((m) => m.id === 'me')?.isHost;
    $id('mem-count').textContent = state.members.length;
    $id('mute-all-btn')?.classList.toggle('hidden', !amHost);

    const q = ($id('mem-search')?.value || '').toLowerCase();
    const box = $id('mem-list');
    box.innerHTML = state.members
      .filter((m) => !q || m.name.toLowerCase().includes(q))
      .map((m) => `
        <div class="p-2.5 rounded-2xl bg-white/55 border border-white/80 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="font-semibold text-slate-800 truncate">${esc(m.name)}${m.id === 'me' ? ' (Bạn)' : ''}</div>
            <div class="text-[11px] ${m.isHost ? 'text-blue-600 font-semibold' : 'text-slate-500'}">${esc(m.isHost ? 'Chủ trì (Host)' : m.role)}</div>
          </div>
          ${m.id === 'me' || !amHost ? `
            <span class="text-[11px] font-semibold ${(m.id === 'me' ? state.micEnabled : m.mic) ? 'text-emerald-600' : 'text-slate-400'}">${(m.id === 'me' ? state.micEnabled : m.mic) ? 'Mic bật' : 'Mic tắt'}</span>
          ` : `
            <div class="flex items-center gap-1 shrink-0">
              <button data-mute="${esc(m.dbKey)}" class="glass-pill px-2 py-1 rounded-lg text-[11px] cursor-pointer">${m.mic ? 'Tắt mic' : 'Đã tắt'}</button>
              <button data-host="${esc(m.dbKey)}" class="glass-pill px-2 py-1 rounded-lg text-[11px] cursor-pointer">Host</button>
              <button data-kick="${esc(m.dbKey)}" class="px-2 py-1 rounded-lg bg-red-500/15 text-red-600 font-semibold text-[11px] cursor-pointer">Mời ra</button>
            </div>
          `}
        </div>
      `).join('');

    box.onclick = (e) => {
      const mBtn = e.target.closest('[data-mute]');
      if (mBtn) return this.muteMember(mBtn.dataset.mute);
      const hBtn = e.target.closest('[data-host]');
      if (hBtn) return this.promoteHost(hBtn.dataset.host);
      const kBtn = e.target.closest('[data-kick]');
      if (kBtn) return this.kickMember(kBtn.dataset.kick);
    };
  },

  async startScreenShare() {
    if (state.spotlightTarget === 'screen') {
      this.clearSpotlight();
      return;
    }
    try {
      if (navigator.mediaDevices?.getDisplayMedia) {
        state.screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        state.screenStream.getVideoTracks()[0].onended = () => this.clearSpotlight();
        rtcService.syncLocalTracks();
      }
    } catch {
      state.screenStream = null;
      toast('Đang bật chế độ trình chiếu mô phỏng');
    }
    state.spotlightTarget = 'screen';
    $id('b-share').className = 'h-10 px-3.5 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-blue-600/25 cursor-pointer';
    this.renderGrid();
  },

  clearSpotlight() {
    if (state.screenStream) {
      state.screenStream.getTracks().forEach((t) => t.stop());
      state.screenStream = null;
      rtcService.syncLocalTracks();
    }
    state.spotlightTarget = null;
    $id('b-share').className = 'glass-pill h-10 px-3.5 rounded-full text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer';
    this.renderGrid();
  },

  async toggleLock() {
    const updated = await apiService.updateRoomSettings(state.activeRoom.code, {
      is_locked: !state.activeRoom.locked,
      elapsed_seconds: state.roomSeconds,
    });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'room_sync' });
    toast(updated.is_locked ? 'Đã khóa phòng họp' : 'Đã mở khóa phòng họp');
  },

  async toggleApproval() {
    const updated = await apiService.updateRoomSettings(state.activeRoom.code, {
      require_approval: !state.activeRoom.requireApproval,
      elapsed_seconds: state.roomSeconds,
    });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'room_sync' });
  },

  async simulateGuestJoin() {
    if (state.activeRoom.locked) {
      toast('Phòng đang khóa — không nhận thêm thành viên');
      return;
    }
    const name = DEMO_GUESTS[guestIdx++ % DEMO_GUESTS.length];
    const key = 'guest-' + Date.now();
    const updated = await apiService.upsertParticipant(state.activeRoom.code, {
      participant_key: key,
      user_id: key,
      user_name: name,
      role_label: 'Khách mời',
      status: state.activeRoom.requireApproval ? 'waiting' : 'joined',
      avatar_color: '#64748b',
    });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'room_sync' });
    if (!state.activeRoom.requireApproval) toast(`${name} đã tham gia`);
  },

  async resolveWaiting(targetKey, approved) {
    const updated = await apiService.participantAction(state.activeRoom.code, {
      action: approved ? 'approve' : 'reject',
      target_key: targetKey,
    });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'room_sync' });
    toast(approved ? 'Đã phê duyệt thành viên vào phòng' : 'Đã từ chối yêu cầu');
  },

  async approveAll() {
    const updated = await apiService.participantAction(state.activeRoom.code, { action: 'approve_all' });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'room_sync' });
    toast('Đã duyệt tất cả khách chờ');
  },

  async muteMember(targetKey) {
    const updated = await apiService.participantAction(state.activeRoom.code, { action: 'mute', target_key: targetKey });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'host_action', action: 'mute', target_key: targetKey });
    toast('Đã tắt Micro thành viên');
  },

  async muteAll() {
    const updated = await apiService.participantAction(state.activeRoom.code, { action: 'mute_all', target_key: state.currentUser.id });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'host_action', action: 'mute_all' });
    toast('Đã tắt Micro tất cả thành viên');
  },

  async promoteHost(targetKey) {
    const updated = await apiService.participantAction(state.activeRoom.code, { action: 'promote_host', target_key: targetKey });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'room_sync' });
    toast('Đã chuyển quyền Chủ trì');
  },

  async kickMember(targetKey) {
    const updated = await apiService.participantAction(state.activeRoom.code, { action: 'kick', target_key: targetKey });
    this.applyDbRoom(updated);
    rtcService.send({ type: 'host_action', action: 'kick', target_key: targetKey });
    toast('Đã mời thành viên rời phòng');
  },

  async toggleHand() {
    const me = state.members.find((m) => m.id === 'me');
    const nextHand = !me?.hand;
    const updated = await apiService.participantAction(state.activeRoom.code, {
      action: 'media',
      target_key: state.currentUser.id,
      mic_on: state.micEnabled,
      cam_on: state.camEnabled,
      hand_raised: nextHand,
    });
    $id('b-hand').className = nextHand
      ? 'h-10 px-3 rounded-full bg-amber-400 text-slate-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer'
      : 'glass-pill h-10 px-3 rounded-full text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer';
    this.applyDbRoom(updated);
    rtcService.send({ type: 'room_sync' });
  },

  async leave(endAll, onDone) {
    const code = state.joinedRoomCode || state.activeRoom.code;
    const elapsed = state.roomSeconds;
    if (code) {
      if (endAll) {
        await apiService.endRoom(code, elapsed).catch(() => {});
        rtcService.send({ type: 'host_action', action: 'end_meeting' });
        toast('Đã kết thúc phiên họp và đóng phòng');
      } else {
        await Promise.all([
          apiService.participantAction(code, { action: 'leave', target_key: state.currentUser.id }),
          apiService.updateRoomSettings(code, { elapsed_seconds: elapsed }),
        ]).catch(() => {});
        rtcService.send({ type: 'room_sync' });
        toast('Bạn đã rời khỏi phòng họp');
      }
    }
    this.cleanupRoomSession();
    mediaModule.syncUI();
    onDone?.();
  },
};
