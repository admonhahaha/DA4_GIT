// =====================================================================
// MODULE: INDEPENDENT MICRO & CAMERA MEDIA ENGINE (LOW-CPU METER)
// =====================================================================

import { $id, ICONS, esc, state, toast } from '../state.js';
import { apiService } from '../services/api.service.js';
import { rtcService } from '../services/rtc.service.js';

let audioMeterCtx = null;
let audioMeterTimer = 0;
let isSpeakingNow = false;

export const mediaModule = {
  checkApi() {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Cần truy cập qua localhost hoặc HTTPS để trình duyệt cấp quyền Camera/Micro.');
      return false;
    }
    return true;
  },

  explainError(err, label) {
    const n = err?.name || '';
    if (n === 'NotAllowedError') toast(`Chưa cấp quyền ${label} trên trình duyệt.`);
    else if (n === 'NotReadableError') toast(`${label} đang được ứng dụng khác sử dụng.`);
    else if (n === 'NotFoundError') toast(`Không tìm thấy thiết bị ${label} trên máy tính.`);
    else toast(`Không thể mở ${label}.`);
  },

  async refreshDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const fill = (id, items, fb) => {
        const el = $id(id);
        if (!el || !items.length) return;
        const prev = el.value;
        el.innerHTML = items.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || `${fb} ${i + 1}`)}</option>`).join('');
        if (prev && items.some((x) => x.deviceId === prev)) el.value = prev;
      };
      const mics = list.filter((d) => d.kind === 'audioinput');
      const cams = list.filter((d) => d.kind === 'videoinput');
      fill('sel-mic', mics, 'Micro');
      fill('m-sel-mic', mics, 'Micro');
      fill('sel-spk', list.filter((d) => d.kind === 'audiooutput'), 'Loa');
      fill('sel-cam', cams, 'Camera');
      fill('m-sel-cam', cams, 'Camera');
    } catch {}
  },

  async acquireAudio(deviceId = '') {
    if (!this.checkApi()) return false;
    const noise = $id('opt-noise')?.checked ?? true;
    try {
      if (state.audioTrack) {
        state.audioTrack.stop();
        state.audioTrack = null;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: noise,
          noiseSuppression: noise,
          autoGainControl: noise,
        },
        video: false,
      });
      state.audioTrack = stream.getAudioTracks()[0];
      state.micEnabled = true;
      state.audioTrack.enabled = true;
      this.startMeter(stream);
      rtcService.syncLocalTracks();
      await this.refreshDevices();
      return true;
    } catch (err) {
      this.explainError(err, 'Micro');
      return false;
    }
  },

  async acquireVideo(deviceId = '') {
    if (!this.checkApi()) return false;
    const q = Number($id('opt-quality')?.value || 720);
    try {
      if (state.videoTrack) {
        state.videoTrack.stop();
        state.videoTrack = null;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          width: { ideal: q === 720 ? 1280 : 640 },
          height: { ideal: q },
        },
        audio: false,
      });
      state.videoTrack = stream.getVideoTracks()[0];
      state.camEnabled = true;
      state.videoTrack.onended = () => {
        state.camEnabled = false;
        state.videoTrack = null;
        this.syncUI();
      };
      rtcService.syncLocalTracks();
      await this.refreshDevices();
      return true;
    } catch (err) {
      this.explainError(err, 'Camera');
      return false;
    }
  },

  stopMeter() {
    clearInterval(audioMeterTimer);
    audioMeterTimer = 0;
    if (audioMeterCtx) {
      audioMeterCtx.close().catch(() => {});
      audioMeterCtx = null;
    }
    isSpeakingNow = false;
  },

  stopAllTracks() {
    this.stopMeter();
    if (state.audioTrack) { state.audioTrack.stop(); state.audioTrack = null; state.micEnabled = false; }
    if (state.videoTrack) { state.videoTrack.stop(); state.videoTrack = null; state.camEnabled = false; }
    if (state.screenStream) { state.screenStream.getTracks().forEach((t) => t.stop()); state.screenStream = null; state.spotlightTarget = null; }
  },

  async toggleMic(onSidebarRefresh) {
    if (!state.audioTrack || state.audioTrack.readyState === 'ended') {
      if (await this.acquireAudio($id('sel-mic')?.value || '')) toast('Đã bật Micro');
    } else {
      state.micEnabled = !state.micEnabled;
      state.audioTrack.enabled = state.micEnabled;
    }
    const me = state.members.find((m) => m.id === 'me');
    if (me) me.mic = state.micEnabled;
    rtcService.send({ type: 'media_state', mic: state.micEnabled, cam: state.camEnabled, hand: me?.hand || false });
    this.syncUI(onSidebarRefresh);
  },

  async toggleCam(onSidebarRefresh) {
    if (!state.camEnabled || !state.videoTrack || state.videoTrack.readyState === 'ended') {
      if (await this.acquireVideo($id('sel-cam')?.value || '')) toast('Đã bật Camera');
    } else {
      state.camEnabled = false;
      state.videoTrack.stop();
      state.videoTrack = null;
      rtcService.syncLocalTracks();
    }
    const me = state.members.find((m) => m.id === 'me');
    if (me) me.cam = state.camEnabled;
    rtcService.send({ type: 'media_state', mic: state.micEnabled, cam: state.camEnabled, hand: me?.hand || false });
    this.syncUI(onSidebarRefresh);
  },

  forceMute(onSidebarRefresh) {
    state.micEnabled = false;
    if (state.audioTrack) state.audioTrack.enabled = false;
    const me = state.members.find((m) => m.id === 'me');
    if (me) me.mic = false;
    this.syncUI(onSidebarRefresh);
    toast('Chủ trì đã tắt Micro của bạn');
  },

  setEffect(fx) {
    state.currentCamFx = fx;
    $id('opt-fx').value = fx;
    $id('m-opt-fx').value = fx;
    this.applyTransforms();
    this.persistMediaPrefs();
    toast('Đã lưu hiệu ứng Camera vào CSDL');
  },

  persistMediaPrefs() {
    if (!state.isAuthenticated || !state.currentUser?.id) return;
    apiService.updateProfile(state.currentUser.id, {
      full_name: state.currentUser.full_name,
      noise_suppression: $id('opt-noise')?.checked ?? true,
      mirror_cam: $id('opt-mirror')?.checked ?? true,
      camera_effect: state.currentCamFx,
      video_quality: Number($id('opt-quality')?.value || 720),
    }).catch(() => {});
  },

  applyTransforms() {
    const mirror = $id('opt-mirror')?.checked ?? true;
    for (const id of ['lobby-video', 'room-me-video']) {
      const el = $id(id);
      if (!el) continue;
      el.style.transform = mirror ? 'scaleX(-1)' : 'none';
      el.classList.remove('fx-none', 'fx-blur', 'fx-studio', 'fx-warm', 'fx-mono');
      el.classList.add(state.currentCamFx);
    }
  },

  testSpeaker() {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.14);
      g.gain.setValueAtTime(0.08, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
      osc.onended = () => ctx.close().catch(() => {});
      toast('Đang phát âm kiểm tra loa');
    } catch {}
  },

  startMeter(stream) {
    this.stopMeter();
    try {
      audioMeterCtx = new AudioContext();
      if (audioMeterCtx.state === 'suspended') audioMeterCtx.resume();
      const an = audioMeterCtx.createAnalyser();
      an.fftSize = 128;
      audioMeterCtx.createMediaStreamSource(stream).connect(an);
      const data = new Uint8Array(an.frequencyBinCount);

      audioMeterTimer = setInterval(() => {
        if (!state.micEnabled) {
          if (isSpeakingNow) {
            isSpeakingNow = false;
            $id('tile-me')?.classList.remove('ring-2', 'ring-blue-500');
            $id('room-me-avatar')?.classList.remove('speaking-pulse');
          }
          const lb = $id('lobby-mic-bar');
          if (lb) lb.style.width = '0%';
          return;
        }
        an.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const pct = Math.min(100, Math.round((sum / data.length / 65) * 100));

        const lb = $id('lobby-mic-bar');
        const mb = $id('m-mic-bar');
        const mp = $id('m-mic-pct');
        if (lb) lb.style.width = `${pct}%`;
        if (mb) mb.style.width = `${pct}%`;
        if (mp) mp.textContent = `${pct}%`;

        const sp = pct > 12;
        if (sp !== isSpeakingNow) {
          isSpeakingNow = sp;
          const tile = $id('tile-me');
          if (tile) { tile.classList.toggle('ring-2', sp); tile.classList.toggle('ring-blue-500', sp); }
          $id('room-me-avatar')?.classList.toggle('speaking-pulse', sp);
        }
        const b1 = $id('eq-1');
        const b2 = $id('eq-2');
        const b3 = $id('eq-3');
        if (b1 && b2 && b3) {
          b1.style.height = `${Math.max(3, Math.round(pct * 0.14))}px`;
          b2.style.height = `${Math.max(3, Math.round(pct * 0.18))}px`;
          b3.style.height = `${Math.max(3, Math.round(pct * 0.12))}px`;
        }
      }, 65);
    } catch {}
  },

  syncUI(onSidebarRefresh) {
    $id('lobby-mic-icon').innerHTML = state.micEnabled ? ICONS.micOn : ICONS.micOff;
    $id('lobby-mic-txt').textContent = state.micEnabled ? 'Tắt Micro' : 'Bật Micro';
    $id('lobby-mic-dot').className = state.micEnabled ? 'w-2 h-2 rounded-full bg-emerald-500' : 'w-2 h-2 rounded-full bg-slate-400';
    $id('lobby-cam-icon').innerHTML = state.camEnabled ? ICONS.camOn : ICONS.camOff;
    $id('lobby-cam-txt').textContent = state.camEnabled ? 'Tắt Camera' : 'Bật Camera';
    $id('lobby-cam-status').textContent = state.camEnabled ? 'Camera đang hoạt động' : 'Camera đang tắt';

    const bMic = $id('b-mic');
    $id('b-mic-icon').innerHTML = state.micEnabled ? ICONS.micOn : ICONS.micOff;
    $id('b-mic-txt').textContent = state.micEnabled ? 'Micro' : 'Đang tắt';
    bMic.className = state.micEnabled
      ? 'glass-pill h-10 px-3.5 rounded-full text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer'
      : 'h-10 px-3.5 rounded-full bg-red-600 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-red-600/25 cursor-pointer transition';

    const bCam = $id('b-cam');
    $id('b-cam-icon').innerHTML = state.camEnabled ? ICONS.camOn : ICONS.camOff;
    $id('b-cam-txt').textContent = state.camEnabled ? 'Camera' : 'Đã tắt';
    bCam.className = state.camEnabled
      ? 'glass-pill h-10 px-3.5 rounded-full text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer'
      : 'h-10 px-3.5 rounded-full bg-red-600 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-red-600/25 cursor-pointer transition';

    const lv = $id('lobby-video');
    const lph = $id('lobby-placeholder');
    if (state.camEnabled && state.videoTrack) {
      if (lv.srcObject?.getVideoTracks?.()[0]?.id !== state.videoTrack.id) {
        lv.srcObject = new MediaStream([state.videoTrack]);
        lv.play().catch(() => {});
      }
      lv.classList.remove('hidden');
      lph.classList.add('hidden');
    } else {
      if (lv.srcObject) lv.srcObject = null;
      lv.classList.add('hidden');
      lph.classList.remove('hidden');
    }

    this.updateRoomLocalVideo();
    this.applyTransforms();
    onSidebarRefresh?.();
  },

  updateRoomLocalVideo() {
    const rv = $id('room-me-video');
    const rAv = $id('room-me-avatar');
    const rMic = $id('room-me-mic-badge');
    if (rv && rAv) {
      if (state.camEnabled && state.videoTrack) {
        if (rv.srcObject?.getVideoTracks?.()[0]?.id !== state.videoTrack.id) {
          rv.srcObject = new MediaStream([state.videoTrack]);
          rv.play().catch(() => {});
        }
        rv.classList.remove('hidden');
        rAv.classList.add('hidden');
      } else {
        if (rv.srcObject) rv.srcObject = null;
        rv.classList.add('hidden');
        rAv.classList.remove('hidden');
      }
    }
    if (rMic) {
      rMic.innerHTML = state.micEnabled
        ? `<span class="inline-flex items-end gap-0.5 h-3.5"><span id="eq-1" class="voice-bar w-0.5 h-1 bg-emerald-500 rounded-full"></span><span id="eq-2" class="voice-bar w-0.5 h-2 bg-emerald-500 rounded-full"></span><span id="eq-3" class="voice-bar w-0.5 h-1 bg-emerald-500 rounded-full"></span></span>`
        : `<span class="text-red-500 text-[11px] font-medium">Mic tắt</span>`;
    }
  },
};
