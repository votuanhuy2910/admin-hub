// Phần dùng chung của các API: kết nối Neon, tạo bảng, mật khẩu, nhận diện người gọi.
// Biến môi trường: DATABASE_URL (Vercel tự thêm khi nối Neon), APP_PASSWORD (bắt buộc, là chìa khóa của chủ Hub).
import { neon } from '@neondatabase/serverless';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const sql = url ? neon(url) : null;

let ready = null;
const init = () => ready ??= (async () => {
  await sql`CREATE TABLE IF NOT EXISTS admin_hub_apps (
    id int PRIMARY KEY, version int NOT NULL, data text NOT NULL, updated timestamptz NOT NULL DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS admin_hub_users (
    username text PRIMARY KEY, name text NOT NULL, role text NOT NULL, apps text NOT NULL DEFAULT '[]', pass text NOT NULL,
    active boolean NOT NULL DEFAULT true, fails int NOT NULL DEFAULT 0, locked_until timestamptz, created timestamptz NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE admin_hub_users ADD COLUMN IF NOT EXISTS sealed text`;
  await sql`CREATE TABLE IF NOT EXISTS admin_hub_sessions (
    token text PRIMARY KEY, username text NOT NULL REFERENCES admin_hub_users(username) ON DELETE CASCADE, expires timestamptz NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS admin_hub_tickets (
    token text PRIMARY KEY, kind text NOT NULL, username text NOT NULL, app text NOT NULL, expires timestamptz NOT NULL)`;
})().catch(e => { ready = null; throw e; });

const sha = s => createHash('sha256').update(s);
export const tokenHash = t => sha(t).digest('hex');
export async function hashPassword(p) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + (await scrypt(p, salt, 32)).toString('hex');
}
export async function checkPassword(p, stored) {
  const [salt, key] = stored.split(':');
  return timingSafeEqual(await scrypt(p, Buffer.from(salt, 'hex'), 32), Buffer.from(key, 'hex'));
}
// Mật khẩu của người dùng do quản trị cấp nên quản trị xem lại được: ngoài bản băm để đăng nhập, lưu thêm bản mã hóa
// AES-256-GCM. Khóa lấy từ APP_PASSWORD, không nằm trong cơ sở dữ liệu. Đổi APP_PASSWORD thì không xem lại được bản cũ,
// nhưng người dùng vẫn đăng nhập bình thường.
let sealKey = null;
const key = () => sealKey ??= scrypt(process.env.APP_PASSWORD, 'admin-hub/sealed-password', 32);
export async function seal(username, password) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', await key(), iv).setAAD(Buffer.from(username));
  return Buffer.concat([iv, c.update(password, 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
export async function unseal(username, sealed) {
  try {
    const b = Buffer.from(sealed, 'base64');
    const d = createDecipheriv('aes-256-gcm', await key(), b.subarray(0, 12)).setAAD(Buffer.from(username)).setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8');
  } catch { return null; }
}
export const goodPassword = p => typeof p === 'string' && p.length >= 8 && p.length <= 200;
export async function newSession(username) {
  const token = randomBytes(32).toString('base64url');
  await sql`DELETE FROM admin_hub_sessions WHERE expires < now()`;
  await sql`INSERT INTO admin_hub_sessions (token, username, expires) VALUES (${tokenHash(token)}, ${username}, now() + interval '90 days')`;
  return token;
}

// Vai trò: 'user' < 'admin' (Quản trị) < 'super' (Quản trị cấp cao). Chủ Hub luôn là 'super'.
export const isAdmin = role => role === 'admin' || role === 'super';

const DUMMY = '00'.repeat(16) + ':' + '00'.repeat(32);

// Sai 10 lần liên tiếp thì khóa thử trong 5 phút.
export async function verifyLogin(name, password) {
  if (typeof name !== 'string' || typeof password !== 'string' || password.length > 200) throw new Fail(401, 'login');
  const username = name.trim().toLowerCase();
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

/* ---------- đăng nhập chung cho các ứng dụng ----------
   sso: ứng dụng nhận vé tại /api/hub-login; levels: có hai mức chỉ xem / được sửa; adminOnly: không giao cho người dùng.
   Quyền sửa lưu trong danh sách ứng dụng được giao dưới dạng '<mã>:edit', bên cạnh '<mã>'. */
export const LINKS = { sso: ['knowledge-chat', 'quy-trinh', 'lich-truc', 'van-phong-pham'], levels: ['quy-trinh', 'van-phong-pham'], adminOnly: ['lich-truc'] };
export const allowed = apps => apps.filter(id => !LINKS.adminOnly.includes(id.split(':')[0]));

// Quyền hiện tại của một tài khoản với một ứng dụng, null nếu không có. username rỗng là chủ Hub.
export async function access(username, app) {
  const [r] = await sql`SELECT data FROM admin_hub_apps WHERE id = 1`;
  if (!r || !JSON.parse(r.data).some(a => a.id === app)) return null;
  if (!username) return { user: { id: 'owner', username: 'chu-hub', name: 'Chủ Hub' }, level: 'admin' };
  // id kèm lúc tạo: xóa rồi tạo lại cùng tên đăng nhập thì là người khác
  const [u] = await sql`SELECT username, name, role, apps, extract(epoch FROM created)::bigint::text AS born
    FROM admin_hub_users WHERE username = ${username} AND active`;
  if (!u) return null;
  const apps = allowed(JSON.parse(u.apps));
  const level = isAdmin(u.role) ? 'admin' : !apps.includes(app) ? null : apps.includes(app + ':edit') ? 'edit' : 'view';
  return level && { user: { id: u.username + '-' + u.born, username: u.username, name: u.name }, level };
}
// kind: 'ticket' (60 giây, dùng một lần) hoặc 'grant' (7 ngày, ứng dụng giữ để hỏi lại quyền). Chỉ lưu bản băm.
export async function issue(kind, username, app) {
  const token = randomBytes(32).toString('base64url'), seconds = kind === 'ticket' ? 60 : 7 * 86400;
  await sql`DELETE FROM admin_hub_tickets WHERE expires < now()`;
  await sql`INSERT INTO admin_hub_tickets (token, kind, username, app, expires)
    VALUES (${tokenHash(token)}, ${kind}, ${username}, ${app}, now() + make_interval(secs => ${seconds}))`;
  return token;
}
export async function redeem(kind, token, app) {
  const h = tokenHash(token);
  const [r] = kind === 'ticket'
    ? await sql`DELETE FROM admin_hub_tickets WHERE token = ${h} AND kind = 'ticket' AND app = ${app} AND expires > now() RETURNING username`
    : await sql`SELECT username FROM admin_hub_tickets WHERE token = ${h} AND kind = 'grant' AND app = ${app} AND expires > now()`;
  return r ? r.username : null;
}

// Lỗi trả về cho Hub: { error: code }.
export class Fail extends Error { constructor(status, code) { super(code); this.status = status; } }

// Người gọi: chủ Hub (header x-app-password) hoặc tài khoản đã đăng nhập (Authorization: Bearer).
export async function whoami(req) {
  const given = req.headers['x-app-password'];
  if (given) {
    let p = '';
    try { p = decodeURIComponent(String(given)); } catch { /* sai định dạng = sai mật khẩu */ }
    if (!timingSafeEqual(sha(p).digest(), sha(process.env.APP_PASSWORD).digest())) throw new Fail(401, 'password');
    return { username: '', name: 'Chủ Hub', role: 'super', owner: true };
  }
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!token) throw new Fail(401, 'password');
  const h = tokenHash(token);
  const [u] = await sql`SELECT u.username, u.name, u.role, u.apps, s.expires < now() + interval '60 days' AS renew
    FROM admin_hub_sessions s JOIN admin_hub_users u ON u.username = s.username
    WHERE s.token = ${h} AND s.expires > now() AND u.active`;
  if (!u) throw new Fail(401, 'session');
  if (u.renew) await sql`UPDATE admin_hub_sessions SET expires = now() + interval '90 days' WHERE token = ${h}`;
  return { username: u.username, name: u.name, role: u.role, apps: JSON.parse(u.apps), token: h };
}
export async function admin(req) {
  const me = await whoami(req);
  if (!isAdmin(me.role)) throw new Fail(403, 'forbidden');
  return me;
}
export const publicUser = u => ({ username: u.username, name: u.name, role: u.role, owner: !!u.owner });

// methods = { GET: async req => kết quả JSON, ... }. Trả về [status, json] khi cần mã khác 200.
export const api = methods => async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const missing = [!sql && 'DATABASE_URL', !process.env.APP_PASSWORD && 'APP_PASSWORD'].filter(Boolean);
  if (missing.length) return res.status(503).json({ error: 'setup', missing });
  try {
    await init();
    const run = Object.hasOwn(methods, req.method) && methods[req.method];
    if (!run) { res.setHeader('Allow', Object.keys(methods).join(', ')); throw new Fail(405, 'method'); }
    const out = await run(req);
    return Array.isArray(out) ? res.status(out[0]).json(out[1]) : res.status(200).json(out);
  } catch (e) {
    if (e instanceof Fail) return res.status(e.status).json({ error: e.message });
    console.error(e);
    return res.status(500).json({ error: 'server' });
  }
};
