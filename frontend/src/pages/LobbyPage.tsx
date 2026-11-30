import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Video, VideoOff, ArrowLeft, Lock } from 'lucide-react';
import { api } from '../lib/api';
import type { RoomInfo } from '../types';

interface LobbyPageProps {
  roomCode: string;
  userName: string;
  avatarColor: string;
  onJoin: (opts: {
    stream: MediaStream | null;
    micOn: boolean;
    camOn: boolean;
    passcode?: string;
    selectedMic: string;
    selectedCam: string;
    selectedSpeaker: string;
  }) => void;
  onBack: () => void;
}

export function LobbyPage({
  roomCode,
  userName,
  avatarColor,
  onJoin,
  onBack,
}: LobbyPageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [passcode, setPasscode] = useState('');
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState('');
  const [selectedCam, setSelectedCam] = useState('');
  const [selectedSpeaker, setSelectedSpeaker] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [mediaError, setMediaError] = useState('');

  useEffect(() => {
    api.getRoom(roomCode).then(setRoomInfo).catch(() => setRoomInfo(null));
  }, [roomCode]);

  useEffect(() => {
    let activeStream: MediaStream | null = null;
    async function initMedia() {
      try {
        activeStream = await navigator.mediaDevices.getUserMedia({
          video: selectedCam ? { deviceId: { exact: selectedCam } } : true,
          audio: selectedMic ? { deviceId: { exact: selectedMic } } : true,
        });
        setStream((prev) => {
          prev?.getTracks().forEach((t) => t.stop());
          return activeStream;
        });
        if (videoRef.current) {
          videoRef.current.srcObject = activeStream;
        }
        const list = await navigator.mediaDevices.enumerateDevices();
        setDevices(list);
        setMediaError('');
      } catch {
        setMediaError('Không truy cập được Camera/Mic (vẫn có thể vào phòng ở chế độ chỉ xem).');
      }
    }
    initMedia();
  }, [selectedCam, selectedMic]);

  useEffect(() => {
    if (!stream || !micOn || stream.getAudioTracks().length === 0) {
      setMicLevel(0);
      return;
    }
    let raf = 0;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        analyser.getByteFrequencyData(buf);
        const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
        setMicLevel(Math.min(100, Math.round((avg / 85) * 100)));
        raf = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      // Ignore
    }
    return () => {
      cancelAnimationFrame(raf);
      ctx?.close();
    };
  }, [stream, micOn]);

  const toggleMic = () => {
    const next = !micOn;
    stream?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
  };

  const toggleCam = () => {
    const next = !camOn;
    stream?.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamOn(next);
  };

  const audioInputs = devices.filter((d) => d.kind === 'audioinput');
  const audioOutputs = devices.filter((d) => d.kind === 'audiooutput');
  const videoInputs = devices.filter((d) => d.kind === 'videoinput');

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="aspect-video bg-slate-950 relative flex items-center justify-center">
            {stream && camOn ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover scale-x-[-1]"
              />
            ) : (
              <div className="flex flex-col items-center gap-2">
                <div
                  style={{ backgroundColor: avatarColor || '#4f46e5' }}
                  className="w-20 h-20 rounded-full text-white flex items-center justify-center text-2xl font-bold"
                >
                  {userName.slice(0, 2).toUpperCase()}
                </div>
                <span className="text-xs text-slate-400">
                  {mediaError || 'Camera đang tắt'}
                </span>
              </div>
            )}

            {/* Live Mic Level Indicator */}
            <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-slate-950/75 border border-slate-800 flex items-center gap-2 text-[11px]">
              <span>Mic</span>
              <div className="w-16 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  style={{ width: `${micLevel}%` }}
                  className="h-full bg-emerald-400 transition-all duration-75"
                />
              </div>
            </div>

            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-3">
              <button
                onClick={toggleMic}
                className={`p-3 rounded-full border cursor-pointer ${
                  micOn
                    ? 'bg-slate-800 border-slate-700 text-white'
                    : 'bg-rose-600 border-rose-500 text-white'
                }`}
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
              >
                {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="p-4 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Micro đầu vào</label>
              <select
                value={selectedMic}
                onChange={(e) => setSelectedMic(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800"
              >
                <option value="">Mặc định</option>
                {audioInputs.map((d, idx) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Micro ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Loa đầu ra</label>
              <select
                value={selectedSpeaker}
                onChange={(e) => setSelectedSpeaker(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800"
              >
                <option value="">Loa mặc định</option>
                {audioOutputs.map((d, idx) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Loa ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Camera</label>
              <select
                value={selectedCam}
                onChange={(e) => setSelectedCam(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800"
              >
                <option value="">Mặc định</option>
                {videoInputs.map((d, idx) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="space-y-1">
            <div className="text-xs text-slate-400">
              Mã phòng: <span className="font-mono text-slate-200">{roomCode}</span>
            </div>
            <h2 className="text-xl font-bold">
              {roomInfo ? roomInfo.title : 'Sẵn sàng tham gia?'}
            </h2>
            <p className="text-xs text-slate-400">
              Tham gia với tên <strong className="text-slate-200">{userName}</strong>
              {roomInfo ? ` • Hiện có ${roomInfo.participant_count} người trong phòng` : ''}.
            </p>
          </div>

          {roomInfo?.has_passcode && (
            <div className="space-y-1 text-xs">
              <label className="flex items-center gap-1.5 text-amber-300 font-medium">
                <Lock className="w-3.5 h-3.5" />
                Phòng yêu cầu mật khẩu
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Nhập mật khẩu phòng họp..."
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}

          {roomInfo?.require_approval && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
              Phòng này bật chế độ phê duyệt — chủ phòng sẽ duyệt yêu cầu của bạn.
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              onClick={() =>
                onJoin({
                  stream,
                  micOn,
                  camOn,
                  passcode: passcode || undefined,
                  selectedMic,
                  selectedCam,
                  selectedSpeaker,
                })
              }
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm cursor-pointer"
            >
              Tham gia phòng họp
            </button>
            <button
              onClick={() => {
                stream?.getTracks().forEach((t) => t.stop());
                onBack();
              }}
              className="w-full py-2 rounded-xl border border-slate-700 hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Quay lại Trang chủ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
