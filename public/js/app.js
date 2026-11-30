// =====================================================================
// APPLICATION ORCHESTRATOR — NOVAMEET (LEAN, FAST & SQLITE-PERSISTED)
// =====================================================================

import { $id, clearAuthSession, persistCurrentUser, state, toast } from './state.js';
import { apiService, getStoredToken } from './services/api.service.js';
import { rtcService } from './services/rtc.service.js';
import { themeModule } from './modules/theme.module.js';
import { authModule } from './modules/auth.module.js';
import { accountModule } from './modules/account.module.js';
import { dashboardModule } from './modules/dashboard.module.js';
import { mediaModule } from './modules/media.module.js';
import { roomModule } from './modules/room.module.js';
import { collabModule } from './modules/collab.module.js';

export function goView(view) {
  const target = !state.isAuthenticated ? 'auth' : view;
  state.currentView = target;

  $id('app-header')?.classList.toggle('hidden', target === 'auth');
  $id('v-auth').classList.toggle('hidden', target !== 'auth');

  for (const k of ['dash', 'lobby', 'room']) {
    $id('v-' + k).classList.toggle('hidden', k !== target);
    const navBtn = $id('n-' + k);
    if (navBtn) {
      navBtn.className = `glass-nav-btn${k === target ? ' active' : ''} px-3.5 py-1.5 rounded-full inline-flex items-center gap-1.5 cursor-pointer`;
    }
  }

  if (target === 'dash') {
    dashboardModule.refresh();
  } else if (target === 'lobby') {
    roomModule.prepareLobby(state.activeRoom.code);
    mediaModule.refreshDevices();
    mediaModule.syncUI(() => roomModule.renderMemberSidebar());
  } else if (target === 'room') {
    roomModule.syncStageVisibility();
    if (state.joinedRoomCode) {
      mediaModule.syncUI(() => roomModule.renderMemberSidebar());
    }
  }
}

async function connectAndOpenRoom(roomCode) {
  state.activeRoom.code = roomCode;
  await roomModule.enterRoom(roomCode, () => {
    roomModule.cleanupRoomSession();
    goView('dash');
  });
  if (state.joinedRoomCode) {
    if (!state.isWaitingInRoom) {
      collabModule.loadRoomData(roomCode);
    }
    goView('room');
  }
}

window.appGoRoomLobby = (code, title) => {
  // If switching to a different room while already in one, leave the current room cleanly first
  if (state.joinedRoomCode && state.joinedRoomCode !== code) {
    roomModule.cleanupRoomSession();
  }
  state.activeRoom.code = code || '';
  state.activeRoom.title = title || (code ? `Phòng họp ${code}` : '');
  goView('lobby');
};

function onAuthenticated() {
  accountModule.syncHeader(() => roomModule.renderGrid());
  const urlRoom = new URLSearchParams(location.search).get('room');
  if (urlRoom) window.appGoRoomLobby(urlRoom);
  else goView('dash');
}

async function exitToAuthScreen({ revokeCurrent = true, openRegister = false } = {}) {
  $id('account-menu')?.classList.add('hidden');
  accountModule.closeModal();
  collabModule.stopRecordingIfActive();
  collabModule.stopCaptionsIfActive();
  rtcService.disconnect();
  mediaModule.stopAllTracks();
  if (revokeCurrent) {
    await apiService.logout().catch(() => {});
  }
  clearAuthSession(revokeCurrent);
  authModule.openLogin();
  goView('auth');
  if (openRegister) authModule.openRegister();
}

Object.assign(window, {
  go: goView,
  enterRoomFromLobby: () => roomModule.confirmJoinFromLobby((code) => connectAndOpenRoom(code)),
  onLobbyTargetCodeInput: (val) => roomModule.onLobbyCodeTyped(val),
  joinFromEmptyRoom: (e) => {
    e.preventDefault();
    const inp = $id('empty-room-input');
    const raw = inp.value.trim();
    const code = raw.includes('?room=') ? raw.split('?room=')[1].split('&')[0].trim() : raw;
    if (!code) return;
    inp.value = '';
    window.appGoRoomLobby(code);
  },
  quickCreateFromEmptyRoom: async () => {
    try {
      const room = await apiService.createRoom({
        title: 'Cuộc họp trực tuyến mới',
        require_approval: true,
        host_id: state.currentUser.id,
        host_name: state.currentUser.full_name,
        avatar_color: state.currentUser.avatar_color,
        avatar_data: state.currentUser.avatar_data,
      });
      toast(`Đã khởi tạo phòng mới: ${room.room_code}`);
      window.appGoRoomLobby(room.room_code, room.title);
    } catch (err) {
      toast(err.message);
    }
  },
  cycleTheme: () => themeModule.cycle(),
  setTheme: (m) => themeModule.setMode(m),

  toggleAuthMode: () => authModule.toggleMode(),
  submitAuth: (e) => authModule.submit(e, onAuthenticated),
  resetDemoDataset: () => dashboardModule.resetDemo(),

  toggleAccountMenu: (e) => { e.stopPropagation(); $id('account-menu').classList.toggle('hidden'); },
  setPresence: (s) => accountModule.setPresence(s, () => roomModule.renderGrid()),
  openAccountModal: (t) => accountModule.openModal(t),
  closeAccountModal: () => accountModule.closeModal(),
  switchAccountTab: (t) => accountModule.switchTab(t),
  handleAvatarUpload: (e) => accountModule.handleAvatarUpload(e, () => roomModule.renderGrid()),
  removeAvatarImage: () => accountModule.removeAvatarImage(() => roomModule.renderGrid()),
  pickColor: (c) => accountModule.pickColor(c),
  saveProfile: () => accountModule.saveProfile(() => roomModule.renderGrid()),
  checkPwStrength: (v) => accountModule.checkPwStrength(v),
  savePassword: () => accountModule.savePassword(),
  toggle2FA: (on) => accountModule.toggle2FA(on),
  revokeOtherSessions: () => accountModule.revokeOtherSessions(),
  switchToAnotherLogin: () => exitToAuthScreen({ revokeCurrent: false, openRegister: false }),
  logoutAccount: async () => { await exitToAuthScreen({ revokeCurrent: true }); toast('Đã đăng xuất khỏi hệ thống'); },

  createRoomFromDash: (e) => dashboardModule.createRoom(e, window.appGoRoomLobby),
  joinRoomFromDash: (e) => dashboardModule.joinRoom(e, window.appGoRoomLobby),
  setHistoryFilter: (f) => dashboardModule.setFilter(f),
  renderHistory: () => dashboardModule.renderHistory(),
  exportHistoryCsv: () => dashboardModule.exportCsv(),
  openScheduleModal: () => dashboardModule.openScheduleModal(),
  saveSchedule: (e) => dashboardModule.saveSchedule(e),

  toggleMic: () => mediaModule.toggleMic(() => roomModule.renderMemberSidebar()),
  toggleCam: () => mediaModule.toggleCam(() => roomModule.renderMemberSidebar()),
  onDeviceSelectChange: async (k) => {
    mediaModule.persistMediaPrefs();
    if (k === 'audio' && state.audioTrack) await mediaModule.acquireAudio($id('sel-mic').value);
    if (k === 'video' && state.camEnabled) { await mediaModule.acquireVideo($id('sel-cam').value); mediaModule.syncUI(); }
  },
  syncModalDevice: async (k) => {
    if (k === 'audio') { $id('sel-mic').value = $id('m-sel-mic').value; await mediaModule.acquireAudio($id('m-sel-mic').value); }
    else { $id('sel-cam').value = $id('m-sel-cam').value; await mediaModule.acquireVideo($id('m-sel-cam').value); mediaModule.syncUI(); }
  },
  onAudioProcessingChange: () => { mediaModule.persistMediaPrefs(); if (state.audioTrack) mediaModule.acquireAudio($id('sel-mic').value); },
  applyVideoTransforms: () => { mediaModule.applyTransforms(); mediaModule.persistMediaPrefs(); },
  setCameraEffect: (fx) => mediaModule.setEffect(fx),
  testSpeakerTone: () => mediaModule.testSpeaker(),
  openDeviceModal: () => { mediaModule.refreshDevices(); $id('modal-dev').classList.remove('hidden'); },

  editRoomTitle: () => roomModule.editRoomTitle(),
  startScreenShare: () => roomModule.startScreenShare(),
  clearSpotlight: () => roomModule.clearSpotlight(),
  copyInviteLink: () => { navigator.clipboard?.writeText(`${location.origin}/?room=${state.activeRoom.code}`); toast('Đã sao chép liên kết mời'); },
  toggleLock: () => roomModule.toggleLock(),
  toggleApprovalSetting: () => roomModule.toggleApproval(),
  simulateGuestJoin: () => roomModule.simulateGuestJoin(),
  renderMemberSidebar: () => roomModule.renderMemberSidebar(),
  muteAllMembers: () => roomModule.muteAll(),
  toggleMyHand: () => roomModule.toggleHand(),
  toggleSidebar: () => {
    const sb = $id('room-sidebar');
    sb.classList.toggle('hidden');
    if (!sb.classList.contains('hidden')) {
      state.unreadChats = 0;
      collabModule.syncUnreadBadge();
    }
  },
  toggleFullscreen: () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.().catch(() => {}); },
  leaveRoom: (endAll) => {
    collabModule.stopRecordingIfActive();
    collabModule.stopCaptionsIfActive();
    roomModule.leave(endAll, () => goView('dash'));
  },

  switchSideTab: (t) => collabModule.switchTab(t),
  sendMsg: (e) => collabModule.sendChat(e),
  downloadChatTxt: () => collabModule.downloadChatTxt(),
  createPoll: (e) => collabModule.createPoll(e),
  toggleReactionPicker: (e) => { e.stopPropagation(); $id('reaction-picker').classList.toggle('hidden'); },
  sendReaction: (em, lb) => collabModule.triggerReaction(em, lb),
  openNotesModal: () => collabModule.openNotes(),
  saveMeetingNotes: () => collabModule.saveNotesDebounced(),
  exportFullMinutes: () => collabModule.exportMinutesMd(),
  toggleCaptions: () => collabModule.toggleCaptions(),
  toggleRecording: () => collabModule.toggleRecording(),
  openWhiteboard: () => $id('modal-wb').classList.remove('hidden'),
  setWbTool: (c, w) => collabModule.setWbTool(c, w),
  setWbWidth: (w) => collabModule.setWbWidth(w),
  clearWhiteboard: () => collabModule.clearWhiteboardAll(),
  saveWhiteboardPng: () => collabModule.saveWhiteboardPng(),
});

rtcService.setHandlers({
  onRoomUpdated: () => roomModule.renderGrid(),
  onDbRoomSync: (dbRoom) => roomModule.applyDbRoom(dbRoom, () => {
    roomModule.cleanupRoomSession();
    goView('dash');
  }),
  onNewChat: (msg) => collabModule.appendIncomingChat(msg),
  onReaction: (em, lb, sender) => collabModule.showReaction(em, lb, sender),
  onWhiteboardStroke: (s) => collabModule.drawStroke($id('wb-canvas').getContext('2d'), s),
  onWhiteboardBatch: (strokes) => {
    const ctx = $id('wb-canvas').getContext('2d');
    for (const s of strokes) collabModule.drawStroke(ctx, s);
  },
  onWhiteboardSync: (strokes) => {
    collabModule.clearCanvasLocal();
    const ctx = $id('wb-canvas').getContext('2d');
    for (const s of strokes) collabModule.drawStroke(ctx, s);
  },
  onWhiteboardClear: () => collabModule.clearCanvasLocal(),
  onPollsUpdated: () => collabModule.refreshPollsFromDb(),
  onForceMuted: () => mediaModule.forceMute(() => roomModule.renderMemberSidebar()),
  onForceLeave: () => {
    collabModule.stopRecordingIfActive();
    collabModule.stopCaptionsIfActive();
    roomModule.cleanupRoomSession();
    mediaModule.syncUI();
    goView('dash');
  },
});

window.addEventListener('click', () => {
  $id('account-menu')?.classList.add('hidden');
  $id('reaction-picker')?.classList.add('hidden');
});

window.addEventListener('pagehide', () => {
  if (state.joinedRoomCode) {
    rtcService.disconnect();
    mediaModule.stopAllTracks();
  }
});

window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (state.currentView !== 'room' && state.currentView !== 'lobby') return;
  if (e.key === 'm' || e.key === 'M') window.toggleMic();
  else if (e.key === 'v' || e.key === 'V') window.toggleCam();
});

setInterval(() => {
  if (state.currentView === 'room' && state.joinedRoomCode && !state.isWaitingInRoom) {
    state.roomSeconds++;
    const clk = $id('room-clock');
    if (clk) {
      clk.textContent = `${String(Math.floor(state.roomSeconds / 60)).padStart(2, '0')}:${String(state.roomSeconds % 60).padStart(2, '0')}`;
    }
    if (state.roomSeconds % 20 === 0) {
      apiService.updateRoomSettings(state.joinedRoomCode, { elapsed_seconds: state.roomSeconds }).catch(() => {});
    }
  }
}, 1000);

async function bootstrap() {
  themeModule.init();
  collabModule.initWhiteboard();

  const savedToken = getStoredToken();
  if (savedToken) {
    try {
      const { user, token } = await apiService.me(savedToken);
      persistCurrentUser(user, token);
      onAuthenticated();
      return;
    } catch {
      clearAuthSession(true);
    }
  }
  authModule.openLogin();
  goView('auth');
}

bootstrap();
