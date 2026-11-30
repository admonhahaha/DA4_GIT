import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  Hand,
  MessageSquare,
  Users,
  PhoneOff,
  Lock,
  Unlock,
  Copy,
  Send,
  UserX,
  Pin,
  PenTool,
  Settings,
  CircleDot,
  Download,
  ShieldAlert,
  Crown,
  CheckCheck,
} from 'lucide-react';
import { useWebRTC } from '../hooks/useWebRTC';
import { WhiteboardModal } from '../components/WhiteboardModal';
import { DeviceSettingsModal } from '../components/DeviceSettingsModal';

interface RoomPageProps {
  roomCode: string;
  userId: string;
  userName: string;
  avatarColor: string;
  passcode?: string;
  localStream: MediaStream | null;
  initialMicOn: boolean;
  initialCamOn: boolean;
  initialMicId: string;
  initialCamId: string;
  initialSpeakerId: string;
  onStreamReplaced: (s: MediaStream) => void;
  onLeave: (notice?: string) => void;
}

function StreamVideo({
  stream,
  muted = false,
  mirrored = false,
  speakerId = '',
}: {
  stream?: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  speakerId?: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (ref.current && stream) {
      ref.current.srcObject = stream;
    }
  }, [stream]);

  useEffect(() => {
    const el = ref.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el && speakerId && typeof el.setSinkId === 'function') {
      el.setSinkId(speakerId).catch(() => {});
    }
  }, [speakerId]);

  if (!stream) return null;
  return (
    <video
      ref={ref}
      autoPlay
      muted={muted}
      playsInline
      className={`w-full h-full object-cover ${mirrored ? 'scale-x-[-1]' : ''}`}
    />
  );
}

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function RoomPage({
  roomCode,
  userId,
  userName,
  avatarColor,
  passcode,
  localStream,
  initialMicOn,
  initialCamOn,
  initialMicId,
  initialCamId,
  initialSpeakerId,
  onStreamReplaced,
  onLeave,
}: RoomPageProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<'chat' | 'members'>('chat');
  const [chatInput, setChatInput] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [copied, setCopied] = useState(false);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [showWhiteboard, setShowWhiteboard] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [selectedMic, setSelectedMic] = useState(initialMicId);
  const [selectedCam, setSelectedCam] = useState(initialCamId);
  const [selectedSpeaker, setSelectedSpeaker] = useState(initialSpeakerId);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const lastSeenMsgCount = useRef(0);

  // Local Recording state
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const {
    roomTitle,
    startedAtTs,
    isHost,
    isLocked,
    requireApproval,
    waitingApproval,
    peers,
    remoteStreams,
    messages,
    pendingRequests,
    reactions,
    whiteboardStrokes,
    micOn,
    camOn,
    handRaised,
    screenSharing,
    screenPreviewStream,
    toggleMic,
    toggleCam,
    toggleHand,
    toggleScreenShare,
    replaceLocalStreamTracks,
    sendChat,
    sendReaction,
    drawWhiteboard,
    clearWhiteboard,
    approvePeer,
    approveAllPeers,
    hostAction,
  } = useWebRTC({
    roomCode,
    userId,
    userName,
    passcode,
    initialMicOn,
    initialCamOn,
    localStream,
    onExit: (reason) => {
      localStream?.getTracks().forEach((t) => t.stop());
      onLeave(reason);
    },
  });

  // Room timer
  useEffect(() => {
    const update = () => {
      const now = Math.floor(Date.now() / 1000);
      setElapsedSec(Math.max(0, now - startedAtTs));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [startedAtTs]);

  // Unread chat counter
  useEffect(() => {
    const chatVisible = sidebarOpen && sidebarTab === 'chat';
    if (chatVisible) {
      setUnreadCount(0);
      lastSeenMsgCount.current = messages.length;
    } else if (messages.length > lastSeenMsgCount.current) {
      setUnreadCount(messages.length - lastSeenMsgCount.current);
    }
  }, [messages.length, sidebarOpen, sidebarTab]);

  // Auto-pin screen sharer
  const activeScreenPeer = peers.find((p) => p.screen_sharing);
  const effectiveSpotlightId =
    pinnedId || (screenSharing ? 'local' : activeScreenPeer?.peer_id || null);

  const handleCopy = () => {
    navigator.clipboard.writeText(`${window.location.origin}/?room=${roomCode}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    sendChat(text);
    setChatInput('');
  };

  const exportChatTxt = () => {
    const lines = messages.map((m) => `[${m.timestamp}] ${m.sender_name}: ${m.content}`).join('\n');
    const blob = new Blob([lines || 'Không có tin nhắn.'], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chat-${roomCode}.txt`;
    a.click();
  };

  const toggleRecording = () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    const targetStream = screenPreviewStream || localStream;
    if (!targetStream) {
      alert('Cần bật Camera/Micro hoặc Chia sẻ màn hình để ghi hình cuộc họp.');
      return;
    }
    try {
      chunksRef.current = [];
      const rec = new MediaRecorder(targetStream);
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'video/webm' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `novameet-${roomCode}-${Date.now()}.webm`;
        a.click();
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch {
      alert('Trình duyệt không hỗ trợ ghi hình định dạng WebM.');
    }
  };

  const handleDeviceChange = async ({
    micId,
    camId,
    speakerId,
  }: {
    micId: string;
    camId: string;
    speakerId: string;
  }) => {
    setSelectedSpeaker(speakerId);
    if (micId !== selectedMic || camId !== selectedCam) {
      setSelectedMic(micId);
      setSelectedCam(camId);
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          audio: micId ? { deviceId: { exact: micId } } : true,
          video: camId ? { deviceId: { exact: camId } } : true,
        });
        nextStream.getAudioTracks().forEach((t) => (t.enabled = micOn));
        nextStream.getVideoTracks().forEach((t) => (t.enabled = camOn));
        localStream?.getTracks().forEach((t) => t.stop());
        replaceLocalStreamTracks(nextStream);
        onStreamReplaced(nextStream);
      } catch (err) {
        console.error('Switch device failed:', err);
      }
    }
  };

  const handleLeave = () => {
    if (recording) recorderRef.current?.stop();
    localStream?.getTracks().forEach((t) => t.stop());
    onLeave();
  };

  if (waitingApproval) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 space-y-4">
        <div className="w-12 h-12 rounded-full border-4 border-indigo-500 border-t-transparent animate-spin" />
        <h2 className="text-lg font-semibold">Đang chờ chủ phòng phê duyệt...</h2>
        <p className="text-xs text-slate-400">
          {roomTitle} ({roomCode})
        </p>
        <button
          onClick={handleLeave}
          className="px-4 py-2 rounded-lg border border-slate-700 text-xs hover:bg-slate-800 cursor-pointer"
        >
          Hủy &amp; Quay lại
        </button>
      </div>
    );
  }

  const filteredPeers = peers.filter((p) =>
    p.name.toLowerCase().includes(memberFilter.toLowerCase()),
  );

  const activeLocalVideoStream = screenSharing ? screenPreviewStream : localStream;

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* Header */}
      <header className="px-4 py-2.5 border-b border-slate-800 bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="font-bold text-sm">{roomTitle}</span>
          <button
            onClick={handleCopy}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            {copied ? 'Đã sao chép Link!' : roomCode}
          </button>
          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 tabular-nums">
            {formatDuration(elapsedSec)}
          </span>
          {recording && (
            <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-400 font-semibold inline-flex items-center gap-1 animate-pulse">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              REC
            </span>
          )}
        </div>

        {isHost && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => hostAction('toggle_approval')}
              className={`px-2.5 py-1 rounded border inline-flex items-center gap-1 cursor-pointer ${
                requireApproval
                  ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {requireApproval ? 'Phòng chờ: Bật' : 'Phòng chờ: Tắt'}
            </button>
            <button
              onClick={() => hostAction(isLocked ? 'unlock' : 'lock')}
              className={`px-2.5 py-1 rounded border inline-flex items-center gap-1 cursor-pointer ${
                isLocked
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-800 text-slate-200'
              }`}
            >
              {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              {isLocked ? 'Đã khóa phòng' : 'Phòng đang mở'}
            </button>
          </div>
        )}
      </header>

      {/* Host Approval Queue */}
      {isHost && pendingRequests.length > 0 && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-slate-900 border border-amber-500/50 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-amber-300">
              Danh sách chờ phê duyệt ({pendingRequests.length})
            </span>
            {pendingRequests.length > 1 && (
              <button
                onClick={approveAllPeers}
                className="px-2.5 py-1 rounded bg-indigo-600 text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Duyệt tất cả
              </button>
            )}
          </div>
          {pendingRequests.map((req) => (
            <div key={req.peer_id} className="flex items-center justify-between pt-1">
              <span>
                <strong>{req.name}</strong> muốn tham gia cuộc họp.
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => approvePeer(req.peer_id, false)}
                  className="px-3 py-1 rounded border border-slate-700 hover:bg-slate-800 cursor-pointer"
                >
                  Từ chối
                </button>
                <button
                  onClick={() => approvePeer(req.peer_id, true)}
                  className="px-3 py-1 rounded bg-indigo-600 text-white font-medium cursor-pointer"
                >
                  Phê duyệt
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex min-h-0 p-3 sm:p-4 gap-3 relative">
        {/* Floating Reactions */}
        <div className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-40 flex gap-3">
          {reactions.map((r) => (
            <div key={r.id} className="floating-reaction flex flex-col items-center">
              <span className="text-3xl">{r.emoji}</span>
              <span className="text-[11px] bg-slate-900/80 px-1.5 rounded text-slate-200">
                {r.senderName}
              </span>
            </div>
          ))}
        </div>

        {/* Video Area (Spotlight or Grid) */}
        <div className="flex-1 flex flex-col gap-3 min-w-0">
          {effectiveSpotlightId && (
            <div className="flex-[3] min-h-0 relative bg-slate-900 border-2 border-indigo-500 rounded-2xl overflow-hidden flex items-center justify-center">
              {effectiveSpotlightId === 'local' ? (
                activeLocalVideoStream && (camOn || screenSharing) ? (
                  <StreamVideo
                    stream={activeLocalVideoStream}
                    muted
                    mirrored={!screenSharing}
                  />
                ) : (
                  <div
                    style={{ backgroundColor: avatarColor || '#4f46e5' }}
                    className="w-20 h-20 rounded-full text-white flex items-center justify-center text-2xl font-bold"
                  >
                    {userName.slice(0, 2).toUpperCase()}
                  </div>
                )
              ) : (
                (() => {
                  const sp = peers.find((p) => p.peer_id === effectiveSpotlightId);
                  const st = sp ? remoteStreams[sp.peer_id] : undefined;
                  return st && sp && (sp.cam_on || sp.screen_sharing) ? (
                    <StreamVideo stream={st} speakerId={selectedSpeaker} />
                  ) : (
                    <div className="w-20 h-20 rounded-full bg-slate-800 text-white flex items-center justify-center text-2xl font-bold">
                      {(sp?.name || 'TV').slice(0, 2).toUpperCase()}
                    </div>
                  );
                })()
              )}

              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-950/80 text-xs font-medium text-indigo-300">
                {effectiveSpotlightId === 'local'
                  ? screenSharing
                    ? 'Bạn đang chia sẻ màn hình'
                    : `${userName} (Đã ghim)`
                  : `${peers.find((p) => p.peer_id === effectiveSpotlightId)?.name || ''} (Tiêu điểm)`}
              </div>

              {pinnedId && (
                <button
                  onClick={() => setPinnedId(null)}
                  className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-slate-950/80 hover:bg-slate-800 text-xs cursor-pointer"
                >
                  Bỏ ghim
                </button>
              )}
            </div>
          )}

          {/* Grid / Filmstrip */}
          <div
            className={
              effectiveSpotlightId
                ? 'h-36 flex gap-3 overflow-x-auto shrink-0'
                : 'flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 auto-rows-fr min-h-0'
            }
          >
            {/* Local Tile */}
            <div
              className={`relative bg-slate-900 border border-indigo-500/50 rounded-xl overflow-hidden flex items-center justify-center ${
                effectiveSpotlightId ? 'w-56 shrink-0' : ''
              }`}
            >
              {activeLocalVideoStream && (camOn || screenSharing) ? (
                <StreamVideo
                  stream={activeLocalVideoStream}
                  muted
                  mirrored={!screenSharing}
                />
              ) : (
                <div
                  style={{ backgroundColor: avatarColor || '#4f46e5' }}
                  className="w-14 h-14 rounded-full text-white flex items-center justify-center text-lg font-bold"
                >
                  {userName.slice(0, 2).toUpperCase()}
                </div>
              )}

              <button
                onClick={() => setPinnedId(pinnedId === 'local' ? null : 'local')}
                title="Ghim màn hình này"
                className="absolute top-2 left-2 p-1.5 rounded-lg bg-slate-950/70 hover:bg-slate-800 cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5" />
              </button>

              {handRaised && (
                <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[11px]">
                  Giơ tay
                </span>
              )}

              <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] bg-slate-950/75 px-2 py-1 rounded-lg">
                <span className="truncate font-medium">
                  {userName} (Bạn{isHost ? ' • Host' : ''})
                </span>
                <span className={micOn ? 'text-emerald-400' : 'text-rose-400'}>
                  {micOn ? 'Mic Bật' : 'Mic Tắt'}
                </span>
              </div>
            </div>

            {/* Remote Peers */}
            {peers.map((peer) => {
              const stream = remoteStreams[peer.peer_id];
              return (
                <div
                  key={peer.peer_id}
                  className={`relative bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex items-center justify-center ${
                    effectiveSpotlightId ? 'w-56 shrink-0' : ''
                  }`}
                >
                  {stream && (peer.cam_on || peer.screen_sharing) ? (
                    <StreamVideo stream={stream} speakerId={selectedSpeaker} />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-slate-800 text-slate-200 flex items-center justify-center text-lg font-bold">
                      {peer.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <button
                    onClick={() =>
                      setPinnedId(pinnedId === peer.peer_id ? null : peer.peer_id)
                    }
                    title="Ghim thành viên này"
                    className="absolute top-2 left-2 p-1.5 rounded-lg bg-slate-950/70 hover:bg-slate-800 cursor-pointer"
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>

                  {peer.hand_raised && (
                    <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[11px]">
                      Giơ tay
                    </span>
                  )}

                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] bg-slate-950/75 px-2 py-1 rounded-lg">
                    <span className="truncate font-medium">
                      {peer.name}
                      {peer.is_host ? ' • Host' : ''}
                    </span>
                    <span className={peer.mic_on ? 'text-emerald-400' : 'text-rose-400'}>
                      {peer.mic_on ? 'Mic Bật' : 'Mic Tắt'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Sidebar */}
        {sidebarOpen && (
          <aside className="w-full sm:w-80 bg-slate-900 border border-slate-800 rounded-xl flex flex-col overflow-hidden shrink-0">
            <div className="grid grid-cols-2 border-b border-slate-800 text-xs font-medium">
              <button
                onClick={() => setSidebarTab('chat')}
                className={`py-2.5 cursor-pointer ${
                  sidebarTab === 'chat'
                    ? 'border-b-2 border-indigo-500 text-indigo-400'
                    : 'text-slate-400'
                }`}
              >
                Trò chuyện ({messages.length})
              </button>
              <button
                onClick={() => setSidebarTab('members')}
                className={`py-2.5 cursor-pointer ${
                  sidebarTab === 'members'
                    ? 'border-b-2 border-indigo-500 text-indigo-400'
                    : 'text-slate-400'
                }`}
              >
                Thành viên ({peers.length + 1})
              </button>
            </div>

            {sidebarTab === 'chat' ? (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="px-3 py-1.5 border-b border-slate-800/70 flex justify-end">
                  <button
                    onClick={exportChatTxt}
                    className="text-[11px] text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    Tải biên bản chat
                  </button>
                </div>
                <div className="flex-1 p-3 space-y-2.5 overflow-y-auto text-xs">
                  {messages.length === 0 && (
                    <p className="text-center text-slate-500 mt-6">
                      Chưa có tin nhắn nào trong phòng.
                    </p>
                  )}
                  {messages.map((m) => (
                    <div key={m.id} className="space-y-1">
                      <div className="flex justify-between text-slate-400">
                        <strong className="text-slate-200">{m.sender_name}</strong>
                        <span>{m.timestamp}</span>
                      </div>
                      <p className="p-2 rounded-lg bg-slate-950 border border-slate-800 break-words">
                        {m.content}
                      </p>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleSendChat} className="p-2.5 border-t border-slate-800 flex gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Nhập tin nhắn..."
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="p-2 rounded-lg bg-indigo-600 text-white cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            ) : (
              <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2.5 text-xs">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={memberFilter}
                    onChange={(e) => setMemberFilter(e.target.value)}
                    placeholder="Tìm thành viên..."
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  {isHost && peers.length > 0 && (
                    <button
                      onClick={() => hostAction('mute_all')}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 shrink-0 cursor-pointer"
                    >
                      Tắt mic tất cả
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-2 overflow-y-auto">
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="font-medium">{userName} (Bạn)</div>
                      <div className="text-indigo-400">
                        {isHost ? 'Chủ phòng (Host)' : 'Thành viên'}
                      </div>
                    </div>
                    <span className={micOn ? 'text-emerald-400' : 'text-rose-400'}>
                      {micOn ? 'Mic Bật' : 'Mic Tắt'}
                    </span>
                  </div>

                  {filteredPeers.map((p) => (
                    <div
                      key={p.peer_id}
                      className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{p.name}</div>
                        <div className="text-slate-400">
                          {p.is_host ? 'Host' : 'Thành viên'}
                          {p.hand_raised ? ' • Đang giơ tay' : ''}
                        </div>
                      </div>
                      {isHost && (
                        <div className="flex items-center gap-1 shrink-0">
                          {p.hand_raised && (
                            <button
                              onClick={() => hostAction('lower_hand', p.peer_id)}
                              title="Hạ tay"
                              className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 cursor-pointer"
                            >
                              <Hand className="w-3.5 h-3.5 text-amber-300" />
                            </button>
                          )}
                          <button
                            onClick={() => hostAction('mute', p.peer_id)}
                            title="Tắt mic thành viên"
                            className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 cursor-pointer"
                          >
                            <MicOff className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => hostAction('promote_host', p.peer_id)}
                            title="Chuyển quyền Chủ phòng"
                            className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 cursor-pointer"
                          >
                            <Crown className="w-3.5 h-3.5 text-amber-400" />
                          </button>
                          <button
                            onClick={() => hostAction('kick', p.peer_id)}
                            title="Mời ra khỏi phòng"
                            className="p-1.5 rounded bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 cursor-pointer"
                          >
                            <UserX className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Control Bar */}
      <footer className="border-t border-slate-800 bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-center gap-2">
        <button
          onClick={toggleMic}
          className={`p-3 rounded-full border cursor-pointer ${
            micOn
              ? 'bg-slate-800 border-slate-700 text-white'
              : 'bg-rose-600 border-rose-500 text-white'
          }`}
          title="Bật/Tắt Micro"
        >
          {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
        </button>

        <button
          onClick={toggleCam}
          className={`p-3 rounded-full border cursor-pointer ${
            camOn
              ? 'bg-slate-800 border-slate-700 text-white'
              : 'bg-rose-600 border-rose-500 text-white'
          }`}
          title="Bật/Tắt Camera"
        >
          {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
        </button>

        <button
          onClick={toggleScreenShare}
          className={`p-3 rounded-full border cursor-pointer ${
            screenSharing
              ? 'bg-indigo-600 border-indigo-500 text-white'
              : 'bg-slate-800 border-slate-700 text-white'
          }`}
          title="Chia sẻ màn hình"
        >
          <MonitorUp className="w-4 h-4" />
        </button>

        <button
          onClick={() => setShowWhiteboard(true)}
          className="p-3 rounded-full bg-slate-800 border border-slate-700 text-white hover:bg-slate-700 cursor-pointer"
          title="Bảng trắng cộng tác"
        >
          <PenTool className="w-4 h-4" />
        </button>

        <button
          onClick={toggleRecording}
          className={`p-3 rounded-full border cursor-pointer ${
            recording
              ? 'bg-rose-600 border-rose-500 text-white'
              : 'bg-slate-800 border-slate-700 text-white'
          }`}
          title={recording ? 'Dừng ghi hình & Lưu file' : 'Ghi hình cuộc họp (.webm)'}
        >
          <CircleDot className="w-4 h-4" />
        </button>

        <button
          onClick={toggleHand}
          className={`p-3 rounded-full border cursor-pointer ${
            handRaised
              ? 'bg-amber-500 border-amber-400 text-slate-950'
              : 'bg-slate-800 border-slate-700 text-white'
          }`}
          title="Giơ tay phát biểu"
        >
          <Hand className="w-4 h-4" />
        </button>

        {['👏', '👍', '❤️', '🎉'].map((em) => (
          <button
            key={em}
            onClick={() => sendReaction(em)}
            className="px-2.5 py-2 rounded-full bg-slate-800 border border-slate-700 text-sm cursor-pointer hover:bg-slate-700"
          >
            {em}
          </button>
        ))}

        <button
          onClick={() => setShowSettings(true)}
          className="p-3 rounded-full bg-slate-800 border border-slate-700 text-white hover:bg-slate-700 cursor-pointer"
          title="Cài đặt thiết bị Âm thanh / Hình ảnh"
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          onClick={() => {
            setSidebarTab('chat');
            setSidebarOpen((v) => (sidebarTab === 'chat' ? !v : true));
          }}
          className="relative p-3 rounded-full bg-slate-800 border border-slate-700 text-white cursor-pointer"
          title="Trò chuyện"
        >
          <MessageSquare className="w-4 h-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-indigo-600 text-[10px] font-bold flex items-center justify-center">
              {unreadCount}
            </span>
          )}
        </button>

        <button
          onClick={() => {
            setSidebarTab('members');
            setSidebarOpen((v) => (sidebarTab === 'members' ? !v : true));
          }}
          className="p-3 rounded-full bg-slate-800 border border-slate-700 text-white cursor-pointer"
          title="Thành viên"
        >
          <Users className="w-4 h-4" />
        </button>

        <button
          onClick={handleLeave}
          className="px-4 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <PhoneOff className="w-4 h-4" />
          Rời phòng
        </button>

        {isHost && (
          <button
            onClick={() => {
              if (confirm('Kết thúc cuộc họp này cho tất cả thành viên?')) {
                hostAction('end_meeting');
                handleLeave();
              }
            }}
            className="px-3.5 py-2.5 rounded-full border border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold cursor-pointer"
          >
            Kết thúc tất cả
          </button>
        )}
      </footer>

      {showWhiteboard && (
        <WhiteboardModal
          strokes={whiteboardStrokes}
          onDraw={drawWhiteboard}
          onClear={clearWhiteboard}
          onClose={() => setShowWhiteboard(false)}
        />
      )}

      {showSettings && (
        <DeviceSettingsModal
          stream={localStream}
          selectedMic={selectedMic}
          selectedCam={selectedCam}
          selectedSpeaker={selectedSpeaker}
          onChangeDevices={handleDeviceChange}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
