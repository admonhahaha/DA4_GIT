import { usersRepo } from '../db/users.repo.mjs';

export async function handleAuthRoutes(req, url, body, json, errJson) {
  const path = url.pathname;
  const ua = req.headers['user-agent']?.slice(0, 60) || 'Trình duyệt Web';
  const authHeader = req.headers['authorization'] || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (req.method === 'GET' && path === '/api/auth/me') {
    const user = usersRepo.getUserByToken(bearer);
    return user ? json({ user, token: bearer }) : errJson('Phiên đăng nhập hết hạn hoặc chưa đăng nhập', 401);
  }

  if (req.method === 'POST' && path === '/api/auth/logout') {
    usersRepo.logoutByToken(bearer || body.token);
    return json({ ok: true });
  }

  if (req.method === 'POST' && path === '/api/auth/register') {
    try {
      return json(usersRepo.register(body, ua), 201);
    } catch (e) {
      return errJson(e.message, 400);
    }
  }

  if (req.method === 'POST' && path === '/api/auth/login') {
    try {
      return json(usersRepo.login(body, ua));
    } catch (e) {
      return errJson(e.message, 401);
    }
  }

  // Protected /api/users/:id* routes — require valid Bearer session owning the account
  if (path.startsWith('/api/users/')) {
    const authedUser = usersRepo.getUserByToken(bearer);
    if (!authedUser) return errJson('Vui lòng đăng nhập để thực hiện thao tác này', 401);

    const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
    if (userMatch) {
      if (userMatch[1] !== authedUser.id) return errJson('Không có quyền truy cập tài khoản khác', 403);
      if (req.method === 'GET') return json(authedUser);
      if (req.method === 'PUT') {
        try {
          return json(usersRepo.updateProfile(authedUser.id, body));
        } catch (e) {
          return errJson(e.message, 400);
        }
      }
    }

    const pwMatch = path.match(/^\/api\/users\/([^/]+)\/password$/);
    if (pwMatch && req.method === 'PUT') {
      if (pwMatch[1] !== authedUser.id) return errJson('Không có quyền đổi mật khẩu tài khoản khác', 403);
      try {
        usersRepo.changePassword(authedUser.id, body);
        return json({ ok: true });
      } catch (e) {
        return errJson(e.message, 400);
      }
    }

    const twoFaMatch = path.match(/^\/api\/users\/([^/]+)\/2fa$/);
    if (twoFaMatch && req.method === 'PUT') {
      if (twoFaMatch[1] !== authedUser.id) return errJson('Không có quyền thao tác tài khoản khác', 403);
      return json(usersRepo.setTwoFA(authedUser.id, Boolean(body.enabled)));
    }

    const sesMatch = path.match(/^\/api\/users\/([^/]+)\/sessions$/);
    if (sesMatch) {
      if (sesMatch[1] !== authedUser.id) return errJson('Không có quyền xem phiên của tài khoản khác', 403);
      if (req.method === 'GET') return json(usersRepo.listSessions(authedUser.id));
      if (req.method === 'DELETE') return json(usersRepo.revokeOtherSessions(authedUser.id, body.keep_token || bearer));
    }
  }

  return false;
}
