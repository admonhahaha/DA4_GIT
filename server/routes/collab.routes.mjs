import { collabRepo } from '../db/collab.repo.mjs';
import { roomsRepo } from '../db/rooms.repo.mjs';
import { usersRepo } from '../db/users.repo.mjs';

function getRequestAuth(req) {
  const auth = req.headers['authorization'] || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  return {
    user: bearer ? usersRepo.getUserByToken(bearer) : null,
    ticket: req.headers['x-room-ticket'] || '',
  };
}

export async function handleCollabRoutes(req, url, body, json, errJson) {
  const path = url.pathname;
  const { user, ticket } = getRequestAuth(req);

  // Schedules
  if (req.method === 'GET' && path === '/api/schedules') {
    return json(collabRepo.listSchedules());
  }
  if (req.method === 'POST' && path === '/api/schedules') {
    try {
      return json(collabRepo.createSchedule({ ...body, host_id: user?.id || body.host_id }), 201);
    } catch (e) {
      return errJson(e.message, 400);
    }
  }
  const delSched = path.match(/^\/api\/schedules\/([^/]+)$/);
  if (delSched && req.method === 'DELETE') {
    collabRepo.deleteSchedule(delSched[1]);
    return json({ ok: true });
  }

  // Room-scoped Collaboration Endpoints (Guarded by Room Ticket / Membership)
  const msgMatch = path.match(/^\/api\/rooms\/([^/]+)\/messages$/);
  if (msgMatch) {
    const code = decodeURIComponent(msgMatch[1]);
    try { roomsRepo.canAccessRoom(code, user?.id, ticket); } catch (e) { return errJson(e.message, 403); }

    if (req.method === 'GET') {
      return json(collabRepo.listMessages(code));
    }
    if (req.method === 'POST') {
      const content = String(body.content || '').trim().slice(0, 2000);
      if (!content) return errJson('Nội dung tin nhắn trống', 400);
      roomsRepo.ensureRoom(code, user?.id || body.sender_id, user?.full_name || body.sender_name);
      const saved = collabRepo.addMessage({
        room_code: code,
        sender_id: user?.id || body.sender_id || 'guest',
        sender_name: user?.full_name || body.sender_name || 'Thành viên',
        content,
      });
      return json(saved, 201);
    }
  }

  const pollMatch = path.match(/^\/api\/rooms\/([^/]+)\/polls$/);
  if (pollMatch) {
    const code = decodeURIComponent(pollMatch[1]);
    try { roomsRepo.canAccessRoom(code, user?.id, ticket); } catch (e) { return errJson(e.message, 403); }

    if (req.method === 'GET') {
      const userId = user?.id || url.searchParams.get('user_id') || '';
      return json(collabRepo.listPolls(code, userId));
    }
    if (req.method === 'POST') {
      roomsRepo.ensureRoom(code);
      return json(collabRepo.createPoll({
        room_code: code,
        ...body,
        user_id: user?.id || body.user_id,
        created_by: user?.full_name || body.created_by,
      }), 201);
    }
  }

  const voteMatch = path.match(/^\/api\/rooms\/([^/]+)\/polls\/vote$/);
  if (voteMatch && req.method === 'POST') {
    const code = decodeURIComponent(voteMatch[1]);
    try { roomsRepo.canAccessRoom(code, user?.id, ticket); } catch (e) { return errJson(e.message, 403); }
    return json(collabRepo.votePoll({
      room_code: code,
      ...body,
      user_id: user?.id || body.user_id,
    }));
  }

  const delPollMatch = path.match(/^\/api\/rooms\/([^/]+)\/polls\/([^/]+)$/);
  if (delPollMatch && req.method === 'DELETE') {
    const code = decodeURIComponent(delPollMatch[1]);
    if (user && !roomsRepo.isRoomHost(code, user.id)) {
      return errJson('Chỉ Chủ trì mới có quyền xoá bình chọn', 403);
    }
    return json(collabRepo.deletePoll(decodeURIComponent(delPollMatch[2]), code, user?.id || ''));
  }

  const wbMatch = path.match(/^\/api\/rooms\/([^/]+)\/whiteboard$/);
  if (wbMatch) {
    const code = decodeURIComponent(wbMatch[1]);
    try { roomsRepo.canAccessRoom(code, user?.id, ticket); } catch (e) { return errJson(e.message, 403); }

    if (req.method === 'GET') {
      return json(collabRepo.listWhiteboardStrokes(code));
    }
    if (req.method === 'POST') {
      roomsRepo.ensureRoom(code);
      if (Array.isArray(body.strokes)) collabRepo.addWhiteboardStrokes(code, body.strokes.slice(0, 250));
      else if (body.stroke) collabRepo.addWhiteboardStroke(code, body.stroke);
      return json({ ok: true }, 201);
    }
    if (req.method === 'DELETE') {
      collabRepo.clearWhiteboard(code);
      return json({ ok: true });
    }
  }

  return false;
}
