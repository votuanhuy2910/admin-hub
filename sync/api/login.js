//   POST   { username, password }  đăng nhập -> { token, user }
//   PUT    { password, next }      quản trị tự đổi mật khẩu; các máy khác phải đăng nhập lại
//   DELETE                         đăng xuất
import { sql, api, whoami, publicUser, hashPassword, checkPassword, goodPassword, newSession, Fail } from '../lib/hub.js';

const DUMMY = '00'.repeat(16) + ':' + '00'.repeat(32);

// Sai 10 lần liên tiếp thì khóa thử trong 5 phút.
async function verify(username, password) {
  const [u] = await sql`SELECT username, name, role, pass, active, coalesce(locked_until > now(), false) AS locked FROM admin_hub_users WHERE username = ${username}`;
  if (u?.locked) throw new Fail(429, 'locked');
  if (!await checkPassword(password, u?.pass || DUMMY) || !u) { // tên không tồn tại vẫn tính toán như thật để không lộ tên nào có thật
    if (u) await sql`UPDATE admin_hub_users SET fails = fails + 1, locked_until = CASE WHEN fails + 1 >= 10 THEN now() + interval '5 minutes' END WHERE username = ${username}`;
    throw new Fail(401, 'login');
  }
  if (!u.active) throw new Fail(403, 'inactive');
  await sql`UPDATE admin_hub_users SET fails = 0, locked_until = NULL WHERE username = ${username}`;
  return u;
}

export default api({
  POST: async req => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > 200) throw new Fail(401, 'login');
    const u = await verify(username.trim().toLowerCase(), password);
    return { token: await newSession(u.username), user: publicUser(u) };
  },
  PUT: async req => {
    const me = await whoami(req), { password, next } = req.body || {};
    if (me.owner) throw new Fail(400, 'data'); // mật khẩu của chủ Hub đổi trên Vercel
    if (me.role !== 'admin') throw new Fail(403, 'forbidden'); // mật khẩu người dùng do quản trị cấp
    if (!goodPassword(next)) throw new Fail(400, 'weak');
    if (typeof password !== 'string') throw new Fail(401, 'login');
    await verify(me.username, password);
    await sql`UPDATE admin_hub_users SET pass = ${await hashPassword(next)} WHERE username = ${me.username}`;
    await sql`DELETE FROM admin_hub_sessions WHERE username = ${me.username} AND token <> ${me.token}`;
    return { ok: true };
  },
  DELETE: async req => {
    const me = await whoami(req);
    if (me.token) await sql`DELETE FROM admin_hub_sessions WHERE token = ${me.token}`;
    return { ok: true };
  },
});
