//   POST   { username, password }  đăng nhập -> { token, user }
//   PUT    { password, next }      quản trị tự đổi mật khẩu; các máy khác và các ứng dụng nối với Hub phải đăng nhập lại
//   DELETE                         đăng xuất
import { sql, api, whoami, publicUser, hashPassword, verifyLogin, goodPassword, newSession, isAdmin, record, label, Fail } from '../lib/hub.js';

export default api({
  POST: async req => {
    const { username, password } = req.body || {};
    const u = await verifyLogin(username, password);
    return { token: await newSession(u.username), user: publicUser(u) };
  },
  PUT: async req => {
    const me = await whoami(req), { password, next } = req.body || {};
    if (me.owner) throw new Fail(400, 'data'); // mật khẩu của chủ Hub đổi trên Vercel
    if (!isAdmin(me.role)) throw new Fail(403, 'forbidden'); // mật khẩu người dùng do quản trị cấp
    if (!goodPassword(next)) throw new Fail(400, 'weak');
    if (typeof password !== 'string') throw new Fail(401, 'login');
    await verifyLogin(me.username, password);
    await sql`UPDATE admin_hub_users SET pass = ${await hashPassword(next)} WHERE username = ${me.username}`;
    await sql`DELETE FROM admin_hub_sessions WHERE username = ${me.username} AND token <> ${me.token}`;
    await sql`DELETE FROM admin_hub_tickets WHERE username = ${me.username}`;
    await record(me, [['user.password', label(me), 'Tự đổi mật khẩu của mình']]);
    return { ok: true };
  },
  DELETE: async req => {
    const me = await whoami(req);
    if (me.token) await sql`DELETE FROM admin_hub_sessions WHERE token = ${me.token}`;
    return { ok: true };
  },
});
