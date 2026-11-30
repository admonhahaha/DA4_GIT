import { useEffect, useRef, useState } from 'react';
import { Trash2, Download, X } from 'lucide-react';
import type { DrawStroke } from '../types';

const COLORS = ['#f8fafc', '#38bdf8', '#4ade80', '#facc15', '#fb7185', '#a78bfa'];

interface WhiteboardModalProps {
  strokes: DrawStroke[];
  onDraw: (stroke: DrawStroke) => void;
  onClear: () => void;
  onClose: () => void;
}

export function WhiteboardModal({ strokes, onDraw, onClear, onClose }: WhiteboardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [color, setColor] = useState('#38bdf8');
  const [width, setWidth] = useState(3);
  const drawingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const s of strokes) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s.x0 * canvas.width, s.y0 * canvas.height);
      ctx.lineTo(s.x1 * canvas.width, s.y1 * canvas.height);
      ctx.stroke();
    }
  }, [strokes]);

  const getNormPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = true;
    lastPosRef.current = getNormPos(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPosRef.current) return;
    const next = getNormPos(e);
    const stroke: DrawStroke = {
      x0: lastPosRef.current.x,
      y0: lastPosRef.current.y,
      x1: next.x,
      y1: next.y,
      color,
      width,
    };
    lastPosRef.current = next;
    onDraw(stroke);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPosRef.current = null;
  };

  const handleExport = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `bang-trang-${Date.now()}.png`;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="font-semibold text-sm">Bảng trắng cộng tác thời gian thực (WebSocket Sync)</div>
          <div className="flex items-center gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                style={{ backgroundColor: c }}
                className={`w-5 h-5 rounded-full cursor-pointer ${
                  color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''
                }`}
              />
            ))}
            <select
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
              className="px-2 py-1 rounded bg-slate-950 border border-slate-700"
            >
              <option value={2}>Nét mảnh</option>
              <option value={4}>Nét vừa</option>
              <option value={8}>Nét đậm</option>
            </select>
            <button
              onClick={onClear}
              className="px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xóa bảng
            </button>
            <button
              onClick={handleExport}
              className="px-2.5 py-1 rounded bg-indigo-600 text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Lưu PNG
            </button>
            <button onClick={onClose} className="p-1.5 rounded hover:bg-slate-800 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-3 bg-slate-950">
          <canvas
            ref={canvasRef}
            width={960}
            height={500}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="w-full aspect-[16/9] rounded-xl border border-slate-800 touch-none cursor-crosshair"
          />
        </div>
      </div>
    </div>
  );
}
