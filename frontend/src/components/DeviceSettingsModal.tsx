import { useEffect, useState } from 'react';
import { X, Volume2, Mic, Video } from 'lucide-react';

interface DeviceSettingsModalProps {
  stream: MediaStream | null;
  selectedMic: string;
  selectedCam: string;
  selectedSpeaker: string;
  onChangeDevices: (next: { micId: string; camId: string; speakerId: string }) => void;
  onClose: () => void;
}

export function DeviceSettingsModal({
  stream,
  selectedMic,
  selectedCam,
  selectedSpeaker,
  onChangeDevices,
  onClose,
}: DeviceSettingsModalProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState(selectedMic);
  const [camId, setCamId] = useState(selectedCam);
  const [speakerId, setSpeakerId] = useState(selectedSpeaker);
  const [micLevel, setMicLevel] = useState(0);

  useEffect(() => {
    navigator.mediaDevices.enumerateDevices().then(setDevices).catch(console.error);
  }, []);

  useEffect(() => {
    if (!stream || stream.getAudioTracks().length === 0) return;
    let raf = 0;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
        raf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Ignore AudioContext errors
    }
    return () => {
      cancelAnimationFrame(raf);
      ctx?.close();
    };
  }, [stream]);

  const mics = devices.filter((d) => d.kind === 'audioinput');
  const speakers = devices.filter((d) => d.kind === 'audiooutput');
  const cams = devices.filter((d) => d.kind === 'videoinput');

  const handleApply = () => {
    onChangeDevices({ micId, camId, speakerId });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="font-bold text-sm">Cài đặt thiết bị Âm thanh &amp; Hình ảnh</h3>
          <button onClick={onClose} className="p-1.5 rounded hover:bg-slate-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="flex items-center gap-1.5 text-slate-300 font-medium mb-1.5">
              <Mic className="w-3.5 h-3.5 text-indigo-400" />
              Micro đầu vào
            </label>
            <select
              value={micId}
              onChange={(e) => setMicId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800"
            >
              <option value="">Thiết bị mặc định</option>
              {mics.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Micro ${i + 1}`}
                </option>
              ))}
            </select>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-slate-400">Âm lượng thu:</span>
              <div className="flex-1 h-2 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
                <div
                  style={{ width: `${micLevel}%` }}
                  className="h-full bg-emerald-500 transition-all duration-75"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-slate-300 font-medium mb-1.5">
              <Volume2 className="w-3.5 h-3.5 text-indigo-400" />
              Loa / Tai nghe đầu ra
            </label>
            <select
              value={speakerId}
              onChange={(e) => setSpeakerId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800"
            >
              <option value="">Loa mặc định của hệ thống</option>
              {speakers.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Loa ${i + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-slate-300 font-medium mb-1.5">
              <Video className="w-3.5 h-3.5 text-indigo-400" />
              Camera hình ảnh
            </label>
            <select
              value={camId}
              onChange={(e) => setCamId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800"
            >
              <option value="">Camera mặc định</option>
              {cams.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 cursor-pointer"
            >
              Hủy
            </button>
            <button
              onClick={handleApply}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium cursor-pointer"
            >
              Áp dụng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
