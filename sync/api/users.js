// Quản lý người dùng, chỉ quản trị. Quản trị (admin) chỉ quản lý được tài khoản 'user' và tên, mật khẩu của chính mình;
// chỉ quản trị cấp cao (super) và chủ Hub mới tạo, sửa, khóa, xóa được tài khoản quản trị hoặc đổi vai trò.
//   GET -> { users }   GET ?password=<tên đăng nhập> -> { password } (null nếu chưa lưu; chỉ với vai trò user)   POST tạo mới   PUT sửa (bỏ trống password = giữ nguyên)   DELETE ?username=
import { sql, api, admin, allowed, hashPassword, goodPassword, seal, unseal, Fail } from '../lib/hub.js';

function read(body) {
  const b = body || {}, username = String(b.username ?? '').trim().toLowerCase(), name = String(b.name ?? '').trim().slice(0, 80);
  if (!/^[a-z0-9][a-z0-9._-]{1,39}$/.test(username)) throw new Fail(400, 'username');
  if (!name || !['super', 'admin', 'user'].includes(b.role) || !Array.isArray(b.apps) || b.apps.length > 500 || b.apps.some(x => typeof x !== 'string' || x.length > 80)) throw new Fail(400, 'data');
  return { username, name, role: b.role, apps: JSON.stringify(allowed(b.apps)), active: b.active !== false };
}

// Tài khoản sẽ bị sửa hoặc xóa, sau khi kiểm tra người gọi có quyền với nó
async function target(me, username) {
  const [t] = await sql`SELECT role FROM admin_hub_users WHERE username = ${username}`;
  if (!t) throw new Fail(404, 'gone');
  if (me.role !== 'super' && t.role !== 'user' && username !== me.username) throw new Fail(403, 'rank');
  return t;
}

const param = (req, k) => new URL(req.url, 'http://hub').searchParams.get(k) || '';

export default api({
  GET: async req => {
    await admin(req);
    const one = param(req, 'password');
    if (one) {
      const [u] = await sql`SELECT role, sealed FROM admin_hub_users WHERE username = ${one}`;
      if (!u) throw new Fail(404, 'gone');
      return { password: u.role === 'user' && u.sealed ? await unseal(one, u.sealed) : null };
    }
    const rows = await sql`SELECT username, name, role, apps, active FROM admin_hub_users
      ORDER BY CASE role WHEN 'super' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, name`;
    return { users: rows.map(u => ({ ...u, apps: JSON.parse(u.apps) })) };
  },
  POST: async req => {
    const me = await admin(req), u = read(req.body);
    if (me.role !== 'super' && u.role !== 'user') throw new Fail(403, 'rank');
    if (!goodPassword(req.body.password)) throw new Fail(400, 'weak');
    const rows = await sql`INSERT INTO admin_hub_users (username, name, role, apps, active, pass, sealed)
      VALUES (${u.username}, ${u.name}, ${u.role}, ${u.apps}, ${u.active}, ${await hashPassword(req.body.password)},
        ${u.role === 'user' ? await seal(u.username, req.body.password) : null})
      ON CONFLICT (username) DO NOTHING RETURNING username`;
    if (!rows.length) throw new Fail(409, 'exists');
    return { ok: true };
  },
  PUT: async req => {
    const me = await admin(req), u = read(req.body), p = req.body.password;
    if (p && !goodPassword(p)) throw new Fail(400, 'weak');
    if (u.username === me.username && (u.role !== me.role || !u.active)) throw new Fail(400, 'self');
    const t = await target(me, u.username);
    if (me.role !== 'super' && u.role !== t.role) throw new Fail(403, 'rank');
    const rows = await sql`UPDATE admin_hub_users SET name = ${u.name}, role = ${u.role}, apps = ${u.apps}, active = ${u.active},
      sealed = CASE WHEN ${u.role} = 'user' THEN sealed END WHERE username = ${u.username} AND role = ${t.role} RETURNING username`;
    if (!rows.length) throw new Fail(404, 'gone');
    if (p) await sql`UPDATE admin_hub_users SET pass = ${await hashPassword(p)}, sealed = ${u.role === 'user' ? await seal(u.username, p) : null}, fails = 0, locked_until = NULL WHERE username = ${u.username}`;
    if (p || !u.active) await sql`DELETE FROM admin_hub_tickets WHERE username = ${u.username}`;
    if (p || !u.active) await sql`DELETE FROM admin_hub_sessions WHERE username = ${u.username} AND token <> ${me.token || ''}`;
    return { ok: true };
  },
  DELETE: async req => {
    const me = await admin(req), username = param(req, 'username');
    if (username === me.username) throw new Fail(400, 'self');
    const t = await target(me, username);
    const rows = await sql`DELETE FROM admin_hub_users WHERE username = ${username} AND role = ${t.role} RETURNING username`;
    if (!rows.length) throw new Fail(404, 'gone');
    await sql`DELETE FROM admin_hub_tickets WHERE username = ${username}`;
    return { ok: true };
  },
});
