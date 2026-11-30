import { useEffect, useState } from 'react';
import {
  LogOut,
  Plus,
  Video,
  Clock,
  Users,
  UserCog,
  Download,
  Search,
  BarChart3,
  MessageSquare,
} from 'lucide-react';
import { api, extractRoomCode } from '../lib/api';
import { ProfileModal } from '../components/ProfileModal';
import type { HistorySummary, MeetingHistoryItem, UserPublic } from '../types';

interface DashboardPageProps {
  user: UserPublic;
  onUserUpdated: (user: UserPublic) => void;
  onEnterLobby: (roomCode: string) => void;
  onLogout: () => void;
}

export function DashboardPage({
  user,
  onUserUpdated,
  onEnterLobby,
  onLogout,
}: DashboardPageProps) {
  const [title, setTitle] = useState('');
  const [passcode, setPasscode] = useState('');
  const [requireApproval, setRequireApproval] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedHistory, setSelectedHistory] = useState<MeetingHistoryItem | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.getHistory().then(setSummary).catch(console.error);
  }, []);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const room = await api.createRoom({
        title: title || 'Cuộc họp trực tuyến mới',
        require_approval: requireApproval,
        passcode: passcode.trim() || undefined,
        host_id: user.id,
        host_name: user.full_name,
      });
      onEnterLobby(room.room_code);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Không thể tạo phòng');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    onEnterLobby(extractRoomCode(joinInput));
  };

  const items = summary?.items || [];
  const filteredItems = items.filter(
    (i) =>
      i.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      i.room_code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      i.host_name.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const maxMinutes = Math.max(1, ...items.map((i) => i.duration_minutes));

  const exportCsv = () => {
    const header = 'MaPhong,TenCuocHop,ChuTri,ThoiLuongPhut,SoThanhVien,SoTinNhan,TrangThai\n';
    const rows = items
      .map(
        (i) =>
          `"${i.room_code}","${i.title.replace(/"/g, '""')}","${i.host_name}",${i.duration_minutes},${i.max_participants},${i.message_count},"${i.status}"`,
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'thong-ke-lich-su-cuoc-hop.csv';
    a.click();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 px-4 sm:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center">
            <Video className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-sm sm:text-base">NovaMeet</div>
            <div className="text-[11px] text-slate-400">Họp trực tuyến thời gian thực</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          <button
            onClick={() => setShowProfile(true)}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center gap-2 cursor-pointer"
          >
            <span
              style={{ backgroundColor: user.avatar_color || '#4f46e5' }}
              className="w-5 h-5 rounded-full text-[10px] font-bold text-white flex items-center justify-center"
            >
              {user.full_name.slice(0, 2).toUpperCase()}
            </span>
            <span className="hidden sm:inline font-medium">{user.full_name}</span>
            <UserCog className="w-3.5 h-3.5 text-slate-400" />
          </button>

          <button
            onClick={onLogout}
            className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Đăng xuất</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-xs text-slate-400">Tổng số cuộc họp</div>
            <div className="text-2xl font-bold mt-1">{summary?.total_meetings ?? 0}</div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-xs text-slate-400">Tổng thời lượng</div>
            <div className="text-2xl font-bold mt-1 text-indigo-400">
              {summary?.total_minutes ?? 0} phút
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-xs text-slate-400">TB thành viên / phòng</div>
            <div className="text-2xl font-bold mt-1 text-emerald-400">
              {summary?.avg_participants ?? 0} người
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="text-xs text-slate-400">Phòng đang hoạt động</div>
            <div className="text-2xl font-bold mt-1 text-amber-400">
              {summary?.active_meetings ?? 1}
            </div>
          </div>
        </div>

        {/* Create & Join */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateRoom}
            className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-lg font-bold">Tạo phòng họp mới</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Tên cuộc họp</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Báo cáo ĐACS 4 — Nhóm 12"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Mật khẩu phòng (không bắt buộc)
                </label>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Để trống nếu mở tự do"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="accent-indigo-600"
              />
              Bật phòng chờ (chủ phòng phê duyệt trước khi thành viên vào phòng)
            </label>

            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {creating ? 'Đang khởi tạo...' : 'Tạo phòng & Vào ngay'}
            </button>
          </form>

          <form
            onSubmit={handleJoin}
            className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold">Tham gia bằng Mã hoặc Link mời</h2>
              <p className="text-xs text-slate-400">
                Nhập mã phòng (<span className="font-mono text-slate-200">meet-da4-2026</span>) hoặc dán toàn bộ đường dẫn liên kết mời.
              </p>
            </div>
            <div className="space-y-3">
              <input
                type="text"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value)}
                placeholder="Mã phòng hoặc https://.../?room=..."
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl border border-slate-700 hover:bg-slate-800 text-sm font-medium cursor-pointer"
              >
                Tiếp tục tới Phòng chờ
              </button>
            </div>
          </form>
        </div>

        {/* Visual Duration Chart */}
        {items.length > 0 && (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <BarChart3 className="w-4 h-4 text-indigo-400" />
              Biểu đồ thời lượng &amp; quy mô các cuộc họp gần đây
            </div>
            <div className="space-y-2.5 text-xs">
              {items.slice(0, 5).map((item) => (
                <div key={item.room_code} className="space-y-1">
                  <div className="flex justify-between text-slate-300">
                    <span className="truncate font-medium">{item.title}</span>
                    <span className="text-slate-400 shrink-0">
                      {item.duration_minutes} phút • {item.max_participants} thành viên
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
                    <div
                      style={{
                        width: `${Math.max(8, Math.round((item.duration_minutes / maxMinutes) * 100))}%`,
                      }}
                      className="h-full bg-indigo-500 rounded-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* History Table */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-sm">Thống kê chi tiết lịch sử các cuộc họp</h3>
              <p className="text-xs text-slate-400">
                Bấm vào từng dòng để xem danh sách thành viên tham dự
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm cuộc họp..."
                  className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <button
                onClick={exportCsv}
                className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất CSV
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-slate-800 text-slate-400 text-xs">
                <tr>
                  <th className="py-3 px-5">Tên cuộc họp</th>
                  <th className="py-3 px-4">Mã phòng</th>
                  <th className="py-3 px-4">Chủ trì</th>
                  <th className="py-3 px-4">Thời lượng</th>
                  <th className="py-3 px-4">Thành viên</th>
                  <th className="py-3 px-4">Tin nhắn</th>
                  <th className="py-3 px-5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredItems.map((item) => (
                  <tr
                    key={item.room_code}
                    onClick={() => setSelectedHistory(item)}
                    className="hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="py-3 px-5 font-medium">{item.title}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-400">{item.room_code}</td>
                    <td className="py-3 px-4 text-slate-300">{item.host_name}</td>
                    <td className="py-3 px-4 text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-500" />
                        {item.duration_minutes} phút
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-slate-500" />
                        {item.max_participants}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                        {item.message_count}
                      </span>
                    </td>
                    <td
                      className="py-3 px-5 text-right"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEnterLobby(item.room_code);
                      }}
                    >
                      <button className="text-xs px-2.5 py-1 rounded bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 cursor-pointer">
                        Vào phòng
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {showProfile && (
        <ProfileModal
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={onUserUpdated}
        />
      )}

      {selectedHistory && (
        <div
          onClick={() => setSelectedHistory(null)}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 text-xs"
          >
            <h4 className="font-bold text-base text-white">{selectedHistory.title}</h4>
            <div className="space-y-1 text-slate-300">
              <div>Mã phòng: <span className="font-mono">{selectedHistory.room_code}</span></div>
              <div>Chủ trì: {selectedHistory.host_name}</div>
              <div>Thời lượng: {selectedHistory.duration_minutes} phút</div>
              <div>Tổng tin nhắn trao đổi: {selectedHistory.message_count}</div>
            </div>
            <div>
              <div className="font-semibold text-slate-200 mb-2">
                Danh sách thành viên đã tham gia ({selectedHistory.participant_names.length}):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedHistory.participant_names.map((name) => (
                  <span
                    key={name}
                    className="px-2.5 py-1 rounded-full bg-slate-950 border border-slate-800 text-slate-200"
                  >
                    {name}
                  </span>
                ))}
              </div>
            </div>
            <div className="text-right pt-2">
              <button
                onClick={() => setSelectedHistory(null)}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
