import { useState } from 'react';
import { X, Save, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import type { UserPublic } from '../types';

const AVATAR_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#e11d48', '#8b5cf6'];

interface ProfileModalProps {
  user: UserPublic;
  onClose: () => void;
  onUpdated: (user: UserPublic) => void;
}

export function ProfileModal({ user, onClose, onUpdated }: ProfileModalProps) {
  const [fullName, setFullName] = useState(user.full_name);
  const [studentCode, setStudentCode] = useState(user.student_code || '');
  const [avatarColor, setAvatarColor] = useState(user.avatar_color || '#4f46e5');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const updated = await api.updateProfile(user.id, {
        full_name: fullName,
        student_code: studentCode || undefined,
        avatar_color: avatarColor,
        current_password: currentPassword || undefined,
        new_password: newPassword || undefined,
      });
      onUpdated(updated);
      setCurrentPassword('');
      setNewPassword('');
      setMessage({ type: 'ok', text: 'Đã lưu thông tin tài khoản thành công!' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể cập nhật tài khoản',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="font-bold text-base">Quản lý thông tin tài khoản cá nhân</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4 text-xs sm:text-sm">
          <div className="flex items-center gap-4">
            <div
              style={{ backgroundColor: avatarColor }}
              className="w-16 h-16 rounded-full text-white flex items-center justify-center text-xl font-bold shrink-0"
            >
              {fullName.slice(0, 2).toUpperCase()}
            </div>
            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">Màu ảnh đại diện (hiển thị khi tắt Camera)</div>
              <div className="flex gap-2">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setAvatarColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-6 h-6 rounded-full cursor-pointer ${
                      avatarColor === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Họ và tên hiển thị</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Mã số sinh viên</label>
              <input
                type="text"
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value)}
                placeholder="VD: 24ITE027"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Email đăng nhập (cố định)</label>
            <input
              type="email"
              disabled
              value={user.email}
              className="w-full px-3 py-2 rounded-lg bg-slate-950/50 border border-slate-800 text-slate-500"
            />
          </div>

          <div className="pt-3 border-t border-slate-800 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <ShieldCheck className="w-4 h-4 text-indigo-400" />
              Đổi mật khẩu (để trống nếu không đổi)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Mật khẩu hiện tại"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 focus:outline-none focus:border-indigo-500"
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mật khẩu mới"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {message && (
            <div
              className={`p-2.5 rounded-lg text-xs border ${
                message.type === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {message.text}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
