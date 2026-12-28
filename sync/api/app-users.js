// Máy chủ của ứng dụng gọi khi quản trị viên sửa một người dùng của Hub ngay trong ứng dụng.
//   POST { app, id, name?, password?, grant }  người sửa mở ứng dụng từ Hub: quyền xét theo giấy phép của họ
//   POST { app, id, name?, password?, key }    người sửa dùng tài khoản riêng của website: xét theo khóa chung HUB_ADMIN_KEY
//   -> { username, name }
// id là mã người dùng mà /api/verify đã trả cho ứng dụng. Chỉ sửa được họ tên, mật khẩu của tài khoản đang dùng được ứng dụng đó;
// tài khoản quản trị thì chỉ chủ Hub sửa được. Vai trò và quyền luôn sửa ở Hub. Lộ khóa cũng không đụng được tới quản trị.
import { sql, api, access, checkKey, goodPassword, hashPassword, redeem, seal, tokenHash, record, label, Fail } from '../lib/hub.js';

export default api({
  POST: async req => {
    const { app, id, name, password, grant, key } = req.body || {};
    if (typeof app !== 'string' || typeof id !== 'string') throw new Fail(400, 'data');
    let top = false, me = { username: 'knowledge-chat', name: 'Quản trị viên website Knowledge Chat' }; // khóa chung không cho biết là ai
    if (typeof grant === 'string') {
      const by = await redeem('grant', grant, app);
      if (by === null) throw new Fail(401, 'ticket');
      const a = await access(by, app);
      if (a?.level !== 'admin') throw new Fail(403, 'forbidden');
      me = { username: by, name: a.user.name };
      top = by === ''; // chủ Hub
    } else checkKey(app, key);

    const rename = name !== undefined, clean = String(name ?? '').trim().slice(0, 80);
    if (rename && (typeof name !== 'string' || !clean) || !rename && password === undefined) throw new Fail(400, 'data');
    if (password !== undefined && !goodPassword(password)) throw new Fail(400, 'weak');

    const [u] = await sql`SELECT username, name, role FROM admin_hub_users WHERE username || '-' || extract(epoch FROM created)::bigint::text = ${id}`;
    if (!u) throw new Fail(404, 'gone');
    if (u.role !== 'user' && !top) throw new Fail(403, 'rank');
    if (!await access(u.username, app)) throw new Fail(403, 'unassigned');

    const pass = password === undefined ? null : await hashPassword(password), sealed = pass && u.role === 'user' ? await seal(u.username, password) : null;
    const [saved] = await sql`UPDATE admin_hub_users SET name = CASE WHEN ${rename} THEN ${clean} ELSE name END,
        pass = coalesce(${pass}, pass), sealed = coalesce(${sealed}, sealed),
        fails = CASE WHEN ${!!pass} THEN 0 ELSE fails END, locked_until = CASE WHEN ${!!pass} THEN NULL ELSE locked_until END
      WHERE username = ${u.username} AND role = ${u.role} RETURNING username, name`;
    if (!saved) throw new Fail(404, 'gone');
    if (pass) { // như khi đặt lại mật khẩu ở Hub: mọi nơi đang mở phải đăng nhập lại
      await sql`DELETE FROM admin_hub_tickets WHERE username = ${u.username}`;
      await sql`DELETE FROM admin_hub_sessions WHERE username = ${u.username}`;
    }
    await record(me, [...(saved.name !== u.name ? [['user.edit', label(saved), `Họ tên: ${u.name} → ${saved.name}\nSửa trong Knowledge Chat`]] : []),
      ...(pass ? [['user.password', label(saved), 'Sửa trong Knowledge Chat']] : [])]);
    console.log('app-users', app, grant ? 'grant' : 'key', tokenHash(id).slice(0, 8), rename ? 'name' : '', pass ? 'password' : '');
    return saved;
  },
});
