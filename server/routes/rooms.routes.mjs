import { roomsRepo } from '../db/rooms.repo.mjs';
import { usersRepo } from '../db/users.repo.mjs';

const HOST_ONLY_ACTIONS = new Set(['mute', 'mute_all', 'promote_host', 'kick', 'approve', 'reject', 'approve_all']);

function getRequestAuth(req) {
  const auth = req.headers['authorization'] || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  return {
    user: bearer ? usersRepo.getUserByToken(bearer) : null,
    ticket: req.headers['x-room-ticket'] || '',
    ip: req.socket?.remoteAddress || 'local',
  };
}

export async function handleRoomRoutes(req, url, body, json, errJson) {
  const path = url.pathname;
  const { user, ticket, ip } = getRequestAuth(req);

  if (req.method === 'GET' && path === '/api/history') {
    return json(roomsRepo.getHistorySummary());
  }

  if (req.method === 'POST' && path === '/api/rooms') {
    if (!user) return errJson('Vui lòng đăng nhập để tạo phòng họp', 401);
    try {
      return json(roomsRepo.createRoom({
        ...body,
        host_id: user.id,
        host_name: user.full_name,
        avatar_color: user.avatar_color,
        avatar_data: user.avatar_data,
      }), 201);
    } catch (e) {
      return errJson(e.message, 400);
    }
  }

  const verifyMatch = path.match(/^\/api\/rooms\/([^/]+)\/verify-passcode$/);
  if (verifyMatch && req.method === 'POST') {
    const code = decodeURIComponent(verifyMatch[1]);
    try {
      return json(roomsRepo.verifyPasscode(code, body.passcode, user?.id || body.user_id || '', ip));
    } catch (e) {
      return errJson(e.message, 403);
    }
  }

  const roomMatch = path.match(/^\/api\/rooms\/([^/]+)$/);
  if (roomMatch && req.method === 'GET') {
    const code = decodeURIComponent(roomMatch[1]);
    return json(roomsRepo.ensureRoom(code, user?.id || 'u-doanh', user?.full_name || 'Chủ trì'));
  }
  if (roomMatch && req.method === 'DELETE') {
    const code = decodeURIComponent(roomMatch[1]);
    if (user && roomsRepo.getRoom(code) && !roomsRepo.isRoomHost(code, user.id)) {
      return errJson('Chỉ Chủ trì cuộc họp mới có quyền xoá bản ghi này', 403);
    }
    roomsRepo.deleteRoom(code);
    return json({ ok: true });
  }

  const settingsMatch = path.match(/^\/api\/rooms\/([^/]+)\/settings$/);
  if (settingsMatch && req.method === 'PUT') {
    const code = decodeURIComponent(settingsMatch[1]);
    const changingSecurity = body.title !== undefined || body.is_locked !== undefined || body.require_approval !== undefined;
    if (changingSecurity && (!user || !roomsRepo.isRoomHost(code, user.id))) {
      return errJson('Chỉ Chủ trì mới được thay đổi thiết lập bảo mật phòng', 403);
    }
    return json(roomsRepo.updateSettings(code, body));
  }

  const notesMatch = path.match(/^\/api\/rooms\/([^/]+)\/notes$/);
  if (notesMatch && req.method === 'PUT') {
    const code = decodeURIComponent(notesMatch[1]);
    try {
      roomsRepo.canAccessRoom(code, user?.id, ticket);
      return json(roomsRepo.saveNotes(code, body.notes));
    } catch (e) {
      return errJson(e.message, 403);
    }
  }

  const partMatch = path.match(/^\/api\/rooms\/([^/]+)\/participants$/);
  if (partMatch && req.method === 'POST') {
    const code = decodeURIComponent(partMatch[1]);
    try {
      const uid = user?.id || body.user_id;
      const isSimulatedGuest = String(body.participant_key || '').startsWith('guest-');
      if (isSimulatedGuest) {
        if (!user || !roomsRepo.isRoomHost(code, user.id)) {
          return errJson('Chỉ Chủ trì mới có thể thêm khách mô phỏng', 403);
        }
      } else {
        roomsRepo.canAccessRoom(code, uid, ticket);
      }
      roomsRepo.ensureRoom(code, uid, user?.full_name || body.user_name);
      return json(roomsRepo.upsertParticipant(code, isSimulatedGuest ? body : {
        ...body,
        participant_key: uid,
        user_id: uid,
        user_name: user?.full_name || body.user_name,
        is_host: roomsRepo.isRoomHost(code, uid),
      }));
    } catch (e) {
      return errJson(e.message, 403);
    }
  }

  if (partMatch && req.method === 'PUT') {
    const code = decodeURIComponent(partMatch[1]);
    if (HOST_ONLY_ACTIONS.has(body.action)) {
      if (!user || !roomsRepo.isRoomHost(code, user.id)) {
        return errJson('Thao tác quản trị này chỉ dành cho Chủ trì phòng họp', 403);
      }
    } else if (user && body.target_key && body.target_key !== user.id) {
      return errJson('Không thể thay đổi trạng thái thiết bị của người khác', 403);
    }
    return json(roomsRepo.updateParticipantAction(code, body));
  }

  const endMatch = path.match(/^\/api\/rooms\/([^/]+)\/end$/);
  if (endMatch && req.method === 'POST') {
    const code = decodeURIComponent(endMatch[1]);
    if (!user || !roomsRepo.isRoomHost(code, user.id)) {
      return errJson('Chỉ Chủ trì mới có quyền kết thúc toàn bộ phiên họp', 403);
    }
    return json(roomsRepo.finishRoom(code, Number(body.elapsed_seconds || 60)));
  }

  return false;
}
