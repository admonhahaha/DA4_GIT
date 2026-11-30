// =====================================================================
// MODULE: CHAT, BÌNH CHỌN, BẢNG TRẮNG GỘP NÉT 60FPS, CC & GHI HÌNH
// =====================================================================

import { $id, esc, state, toast } from '../state.js';
import { apiService } from '../services/api.service.js';
import { rtcService } from '../services/rtc.service.js';

let wbColor = '#2563eb';
let wbWidth = 3;
let wbDrawing = false;
let wbLast = null;
let strokeBuffer = [];
let strokeFlushTimer = 0;

let activeSideTab = 'chat';
let mediaRecorder = null;
let recordedChunks = [];
let speechRec = null;
let captionsOn = false;
let notesSaveTimer = 0;

function flushStrokeBuffer() {
  strokeFlushTimer = 0;
  if (!strokeBuffer.length) return;
  const batch = strokeBuffer;
  strokeBuffer = [];
  if (!rtcService.send({ type: 'whiteboard_draw', strokes: batch })) {
    for (const s of batch) {
      apiService.addWhiteboardStroke(state.activeRoom.code, s).catch(() => {});
    }
  }
}

export const collabModule = {
  async loadRoomData(roomCode) {
    state.unreadChats = 0;
    this.syncUnreadBadge();
    try {
      const [msgs, polls, strokes] = await Promise.all([
        apiService.listMessages(roomCode),
        apiService.listPolls(roomCode, state.currentUser.id),
        apiService.listWhiteboard(roomCode),
      ]);
      state.chats = msgs;
      state.polls = polls;
      this.clearCanvasLocal();
      const ctx = $id('wb-canvas').getContext('2d');
      for (const s of strokes) this.drawStroke(ctx, s);
    } catch {}
    this.renderChats();
    this.renderPolls();
  },

  switchTab(tab) {
    activeSideTab = tab;
    for (const k of ['chat', 'mem', 'poll']) {
      $id('p-' + k).classList.toggle('hidden', k !== tab);
      $id('s-' + k).className = k === tab
        ? 'py-3 border-b-2 border-blue-600 text-blue-600 cursor-pointer transition'
        : 'py-3 border-b-2 border-transparent text-slate-500 hover:text-slate-900 cursor-pointer transition';
    }
    if (tab === 'chat') {
      state.unreadChats = 0;
      this.syncUnreadBadge();
    } else if (tab === 'poll') {
      this.renderPolls();
    }
  },

  syncUnreadBadge() {
    const badge = $id('unread-badge');
    if (!badge) return;
    badge.textContent = state.unreadChats;
    badge.classList.toggle('hidden', state.unreadChats <= 0);
  },

  renderChats() {
    $id('chat-count').textContent = state.chats.length;
    const box = $id('chat-list');
    const myId = state.currentUser.id;
    box.innerHTML = state.chats.map((c) => {
      const isMine = c.sender_id && c.sender_id === myId;
      return `
        <div class="space-y-1 ${isMine ? 'pl-4' : 'pr-4'}">
          <div class="flex justify-between text-[11px] text-slate-500 px-1">
            <strong class="${isMine ? 'text-blue-600' : 'text-slate-800'}">${esc(c.sender_name)}${isMine ? ' (Bạn)' : ''}</strong>
            <span class="font-mono text-[10px]">${esc(c.sent_time)}</span>
          </div>
          <p class="p-2.5 rounded-2xl border break-words ${isMine ? 'bg-blue-600/10 border-blue-500/25 text-slate-900' : 'bg-white/65 border-white/85 text-slate-800'}">${esc(c.content)}</p>
        </div>
      `;
    }).join('');
    box.scrollTop = box.scrollHeight;
  },

  async sendChat(e) {
    e.preventDefault();
    const inp = $id('msg-in');
    const content = inp.value.trim();
    if (!content) return;
    inp.value = '';

    const saved = await apiService.sendMessage(state.activeRoom.code, {
      sender_id: state.currentUser.id,
      sender_name: state.currentUser.full_name,
      content,
    });
    state.chats.push(saved);
    this.renderChats();
    rtcService.send({ type: 'chat_broadcast', message: saved });
  },

  appendIncomingChat(msg) {
    if (!state.chats.some((c) => c.id && c.id === msg.id)) {
      state.chats.push(msg);
      this.renderChats();
      const sidebarHidden = $id('room-sidebar')?.classList.contains('hidden');
      if (sidebarHidden || activeSideTab !== 'chat') {
        state.unreadChats++;
        this.syncUnreadBadge();
      }
    }
  },

  downloadChatTxt() {
    const txt = state.chats.map((c) => `[${c.sent_time}] ${c.sender_name}: ${c.content}`).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
    a.download = `chat-${state.activeRoom.code}.txt`;
    a.click();
  },

  renderPolls() {
    const amHost = state.members.find((m) => m.id === 'me')?.isHost;
    const box = $id('polls-container');
    box.innerHTML = state.polls.map((p) => {
      const total = Math.max(1, p.options.reduce((s, o) => s + o.votes, 0));
      return `
        <div class="p-3 rounded-2xl bg-white/55 border border-white/80 space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div class="font-bold text-slate-900">${esc(p.question)}</div>
            ${amHost ? `<button data-del-poll="${esc(p.id)}" class="text-red-500 hover:text-red-700 font-bold px-1 cursor-pointer" title="Xoá bình chọn">✕</button>` : ''}
          </div>
          ${p.options.map((o) => {
            const pct = Math.round((o.votes / total) * 100);
            const picked = p.voted_option_id === o.id;
            return `
              <button data-pid="${esc(p.id)}" data-oid="${o.id}" class="w-full text-left p-2 rounded-xl border ${picked ? 'border-blue-500 bg-blue-500/10' : 'border-white/80 bg-white/60 hover:bg-white/90'} cursor-pointer transition">
                <div class="flex justify-between font-medium text-slate-800 mb-1">
                  <span>${esc(o.option_text)}</span><span>${pct}% (${o.votes})</span>
                </div>
                <div class="h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                  <div style="width:${pct}%" class="bar-fill h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full transition-all duration-300"></div>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      `;
    }).join('');

    box.onclick = async (e) => {
      const voteBtn = e.target.closest('[data-pid]');
      if (voteBtn) {
        await this.vote(voteBtn.dataset.pid, Number(voteBtn.dataset.oid));
        return;
      }
      const delBtn = e.target.closest('[data-del-poll]');
      if (delBtn) {
        state.polls = await apiService.deletePoll(state.activeRoom.code, delBtn.dataset.delPoll, state.currentUser.id);
        rtcService.send({ type: 'poll_updated' });
        this.renderPolls();
        toast('Đã xoá bình chọn');
      }
    };
  },

  async vote(pollId, optionId) {
    state.polls = await apiService.votePoll(state.activeRoom.code, {
      poll_id: pollId,
      option_id: optionId,
      user_id: state.currentUser.id,
    });
    rtcService.send({ type: 'poll_updated' });
    this.renderPolls();
    toast('Đã ghi nhận phiếu bầu');
  },

  async createPoll(e) {
    e.preventDefault();
    const o1 = $id('poll-o1').value.trim();
    const o2 = $id('poll-o2').value.trim();
    const o3 = $id('poll-o3')?.value.trim() || '';
    state.polls = await apiService.createPoll(state.activeRoom.code, {
      question: $id('poll-q').value.trim(),
      created_by: state.currentUser.full_name,
      user_id: state.currentUser.id,
      options: [o1, o2, o3].filter(Boolean),
    });
    e.target.reset();
    rtcService.send({ type: 'poll_updated' });
    this.renderPolls();
    toast('Đã tạo cuộc bình chọn mới');
  },

  async refreshPollsFromDb() {
    state.polls = await apiService.listPolls(state.activeRoom.code, state.currentUser.id);
    this.renderPolls();
  },

  showReaction(emoji, label, senderName) {
    const wrap = document.createElement('div');
    wrap.className = 'floating-reaction flex flex-col items-center';
    const shortName = (senderName || state.currentUser.full_name).split(' ').pop();
    wrap.innerHTML = `<span class="text-3xl drop-shadow">${esc(emoji)}</span><span class="glass-strong text-[11px] font-semibold text-slate-800 px-2.5 py-0.5 rounded-full mt-1">${esc(shortName)}: ${esc(label)}</span>`;
    $id('reactions').appendChild(wrap);
    setTimeout(() => wrap.remove(), 1800);
  },

  triggerReaction(emoji, label) {
    $id('reaction-picker').classList.add('hidden');
    this.showReaction(emoji, label, state.currentUser.full_name);
    rtcService.send({ type: 'reaction', emoji, label, sender_name: state.currentUser.full_name });
  },

  openNotes() {
    $id('meeting-notes-area').value = state.activeRoom.notes || '';
    $id('modal-notes').classList.remove('hidden');
  },

  saveNotesDebounced() {
    state.activeRoom.notes = $id('meeting-notes-area').value;
    clearTimeout(notesSaveTimer);
    notesSaveTimer = setTimeout(() => {
      apiService.saveNotes(state.activeRoom.code, state.activeRoom.notes).catch(() => {});
    }, 350);
  },

  exportMinutesMd() {
    const notes = state.activeRoom.notes || '(Chưa có ghi chú)';
    const pollTxt = state.polls.map((p) => `- ${p.question}: ` + p.options.map((o) => `${o.option_text} (${o.votes} phiếu)`).join(', ')).join('\n');
    const md = `# BIÊN BẢN CUỘC HỌP: ${state.activeRoom.title}\n- Mã phòng: ${state.activeRoom.code}\n- Chủ trì: ${state.currentUser.full_name}\n- Thời lượng: ${$id('room-clock').textContent}\n- Thành viên (${state.members.length}): ${state.members.map((m) => m.name).join(', ')}\n\n## Ghi chú cuộc họp\n${notes}\n\n## Kết quả bình chọn\n${pollTxt}\n`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    a.download = `bien-ban-${state.activeRoom.code}.md`;
    a.click();
    toast('Đã xuất Biên bản cuộc họp (.md)');
  },

  stopCaptionsIfActive() {
    if (!captionsOn) return;
    captionsOn = false;
    speechRec?.stop();
    $id('caption-bar')?.classList.add('hidden');
    const btn = $id('b-cc');
    if (btn) btn.className = 'glass-pill h-10 px-3 rounded-full text-slate-800 text-xs font-bold cursor-pointer';
  },

  toggleCaptions() {
    const bar = $id('caption-bar');
    const btn = $id('b-cc');
    if (captionsOn) {
      this.stopCaptionsIfActive();
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      captionsOn = true;
      bar.classList.remove('hidden');
      $id('caption-text').textContent = 'Mở trên Chrome/Edge để nhận diện giọng nói tiếng Việt trực tiếp.';
      btn.className = 'h-10 px-3 rounded-full bg-blue-600 text-white text-xs font-bold cursor-pointer';
      return;
    }
    speechRec = new SR();
    speechRec.lang = 'vi-VN';
    speechRec.continuous = true;
    speechRec.interimResults = true;
    speechRec.onresult = (e) => {
      const latest = e.results[e.results.length - 1][0].transcript;
      $id('caption-text').textContent = `${state.currentUser.full_name.split(' ').pop()}: ${latest}`;
    };
    speechRec.start();
    captionsOn = true;
    bar.classList.remove('hidden');
    btn.className = 'h-10 px-3 rounded-full bg-blue-600 text-white text-xs font-bold shadow-md cursor-pointer';
    toast('Đã bật Phụ đề tiếng Việt (CC)');
  },

  toggleRecording() {
    const badge = $id('rec-badge');
    const txt = $id('b-rec-txt');
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      badge.classList.add('hidden');
      txt.textContent = 'Ghi hình';
      return;
    }
    const tracks = [];
    if (state.screenStream) tracks.push(...state.screenStream.getTracks());
    else {
      if (state.videoTrack) tracks.push(state.videoTrack);
      if (state.audioTrack) tracks.push(state.audioTrack);
    }
    if (!tracks.length) {
      toast('Hãy bật Camera, Micro hoặc Trình chiếu trước khi ghi hình.');
      return;
    }
    recordedChunks = [];
    mediaRecorder = new MediaRecorder(new MediaStream(tracks));
    mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) recordedChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(recordedChunks, { type: 'video/webm' }));
      a.download = `novameet-${state.activeRoom.code}-${Date.now()}.webm`;
      a.click();
      toast('Đã lưu video ghi hình (.webm)');
    };
    mediaRecorder.start();
    badge.classList.remove('hidden');
    badge.classList.add('inline-flex');
    txt.textContent = 'Dừng ghi';
    toast('Đang ghi hình cuộc họp...');
  },

  stopRecordingIfActive() {
    if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
  },

  initWhiteboard() {
    const canvas = $id('wb-canvas');
    const ctx = canvas.getContext('2d');
    this.clearCanvasLocal();

    const getPos = (e) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: Math.round(((e.clientX - r.left) / r.width) * canvas.width * 10) / 10,
        y: Math.round(((e.clientY - r.top) / r.height) * canvas.height * 10) / 10,
      };
    };

    canvas.addEventListener('pointerdown', (e) => {
      wbDrawing = true;
      wbLast = getPos(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!wbDrawing || !wbLast) return;
      const next = getPos(e);
      if (Math.hypot(next.x - wbLast.x, next.y - wbLast.y) < 2) return;
      const stroke = { x0: wbLast.x, y0: wbLast.y, x1: next.x, y1: next.y, color: wbColor, width: wbWidth };
      wbLast = next;
      this.drawStroke(ctx, stroke);
      strokeBuffer.push(stroke);
      if (!strokeFlushTimer) strokeFlushTimer = setTimeout(flushStrokeBuffer, 40);
    });
    window.addEventListener('pointerup', () => {
      wbDrawing = false;
      wbLast = null;
      if (strokeBuffer.length) flushStrokeBuffer();
    });
  },

  drawStroke(ctx, s) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width || 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.x0, s.y0);
    ctx.lineTo(s.x1, s.y1);
    ctx.stroke();
  },

  setWbTool(color, width = 3) {
    wbColor = color;
    wbWidth = width;
  },

  setWbWidth(w) {
    wbWidth = Number(w) || 3;
  },

  clearCanvasLocal() {
    const canvas = $id('wb-canvas');
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  },

  async clearWhiteboardAll() {
    strokeBuffer = [];
    this.clearCanvasLocal();
    await apiService.clearWhiteboard(state.activeRoom.code).catch(() => {});
    rtcService.send({ type: 'whiteboard_clear' });
  },

  saveWhiteboardPng() {
    const a = document.createElement('a');
    a.href = $id('wb-canvas').toDataURL('image/png');
    a.download = 'bang-trang.png';
    a.click();
  },
};
