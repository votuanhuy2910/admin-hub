// Phần dùng chung của các API: kết nối Neon, tạo bảng, mật khẩu, nhận diện người gọi.
// Biến môi trường: DATABASE_URL (Vercel tự thêm khi nối Neon), APP_PASSWORD (bắt buộc, là chìa khóa của chủ Hub),
// HUB_ADMIN_KEY (không bắt buộc, xem checkKey).
import { neon } from '@neondatabase/serverless';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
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
  // Hub 1.6 đến 1.7.0 tạo được nhiều tài khoản cấp cao; nay chỉ chủ Hub là cấp cao nên các tài khoản đó về Quản trị
  await sql`UPDATE admin_hub_users SET role = 'admin' WHERE role = 'super'`;
  await sql`CREATE TABLE IF NOT EXISTS admin_hub_sessions (
    token text PRIMARY KEY, username text NOT NULL REFERENCES admin_hub_users(username) ON DELETE CASCADE, expires timestamptz NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS admin_hub_tickets (
    token text PRIMARY KEY, kind text NOT NULL, username text NOT NULL, app text NOT NULL, expires timestamptz NOT NULL)`;
  await sql`ALTER TABLE admin_hub_tickets ADD COLUMN IF NOT EXISTS mark text`;
  await sql`CREATE TABLE IF NOT EXISTS admin_hub_tries (
    source text PRIMARY KEY, fails int NOT NULL, last text NOT NULL, until timestamptz NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS admin_hub_log (
    id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), username text NOT NULL, name text NOT NULL,
    action text NOT NULL, target text NOT NULL, detail text NOT NULL)`;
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
const keyed = async s => createHmac('sha256', await key()).update(s).digest('hex'); // dấu vết phụ thuộc APP_PASSWORD, đổi mật khẩu là khác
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

// Vai trò: 'user' < 'admin' (Quản trị) < 'super' (Quản trị cấp cao). 'super' chỉ có một: chủ Hub, đăng nhập bằng APP_PASSWORD,
// không nằm trong admin_hub_users và không cấp được cho tài khoản khác.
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
   homes: địa chỉ cố định của các ứng dụng nhận vé tại /api/hub-login. Vé đăng nhập chỉ được gửi tới đây nên địa chỉ này không sửa
   được trong Hub, muốn đổi thì sửa ở file này. sso: mã của các ứng dụng đó (Hub 1.5, 1.6.0 cần);
   levels: có hai mức chỉ xem / được sửa; adminOnly: không giao cho người dùng.
   Quyền sửa lưu trong danh sách ứng dụng được giao dưới dạng '<mã>:edit', bên cạnh '<mã>'. */
const HOMES = {
  'knowledge-chat': 'https://ai-tvts-ueh.vercel.app/', 'quy-trinh': 'https://workflow-ueh.vercel.app/', 'lich-truc': 'https://lichtruc-ctv.vercel.app/',
  'van-phong-pham': 'https://vpp-app.vercel.app/', 'thong-bao': 'https://note-ueh.vercel.app/',
};
export const LINKS = { homes: HOMES, sso: Object.keys(HOMES), levels: ['quy-trinh', 'van-phong-pham', 'thong-bao'], adminOnly: ['lich-truc'] };
// Trả ứng dụng đã nối về đúng địa chỉ. Sửa lặng lẽ chứ không báo lỗi, để Hub bản cũ còn giữ địa chỉ khác vẫn đồng bộ được.
const origin = u => { try { return new URL(u).origin; } catch { return ''; } };
export const atHome = apps => apps.map(a => Object.hasOwn(HOMES, a.id) && origin(a.url) !== origin(HOMES[a.id]) ? { ...a, url: HOMES[a.id] } : a);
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
// Vé và giấy phép của chủ Hub (username rỗng) mang dấu của APP_PASSWORD lúc cấp, nên đổi APP_PASSWORD là hết hiệu lực.
const ownerMark = () => keyed('owner-grant');
// kind: 'ticket' (60 giây, dùng một lần) hoặc 'grant' (7 ngày, ứng dụng giữ để hỏi lại quyền). Chỉ lưu bản băm.
export async function issue(kind, username, app) {
  const token = randomBytes(32).toString('base64url'), seconds = kind === 'ticket' ? 60 : 7 * 86400;
  await sql`DELETE FROM admin_hub_tickets WHERE expires < now()`;
  await sql`INSERT INTO admin_hub_tickets (token, kind, username, app, expires, mark)
    VALUES (${tokenHash(token)}, ${kind}, ${username}, ${app}, now() + make_interval(secs => ${seconds}), ${username ? null : await ownerMark()})`;
  return token;
}
export async function redeem(kind, token, app) {
  const h = tokenHash(token);
  const [r] = kind === 'ticket'
    ? await sql`DELETE FROM admin_hub_tickets WHERE token = ${h} AND kind = 'ticket' AND app = ${app} AND expires > now() RETURNING username, mark`
    : await sql`SELECT username, mark FROM admin_hub_tickets WHERE token = ${h} AND kind = 'grant' AND app = ${app} AND expires > now()`;
  return r && (r.username || r.mark === await ownerMark()) ? r.username : null;
}

// Khóa chung để máy chủ Knowledge Chat sửa người dùng thay cho quản trị viên không có tài khoản Hub (xem api/app-users.js).
// Chưa đặt hoặc ngắn dưới 32 ký tự thì coi như tắt.
export function checkKey(app, given) {
  const want = (process.env.HUB_ADMIN_KEY || '').trim();
  if (app !== 'knowledge-chat') throw new Fail(403, 'forbidden');
  if (want.length < 32) throw new Fail(403, 'nokey');
  if (typeof given !== 'string' || !timingSafeEqual(sha(given).digest(), sha(want).digest())) throw new Fail(403, 'key');
}

// Lỗi trả về cho Hub: { error: code }.
export class Fail extends Error { constructor(status, code) { super(code); this.status = status; } }

/* ---------- giới hạn thử mật khẩu của chủ Hub ----------
   Đếm theo địa chỉ mạng, để người lạ thử sai không khóa được chủ Hub ở nơi khác. Trong 5 phút sai 10 mật khẩu khác nhau thì
   khóa thử 5 phút. Một mật khẩu sai gửi lặp lại chỉ tính một lần: Hub còn giữ mật khẩu cũ tự đồng bộ thì không bị khóa. */
const TRIES = 10;
// Vercel tự ghi x-forwarded-for, người gọi không giả được. IPv6: một nhà mạng cấp cả dải /64 cho một máy nên tính theo dải.
export function network(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim().toLowerCase();
  if (!ip.includes(':') || ip.includes('.')) return ip.replace(/^.*:/, '');
  const [head, tail] = ip.split('::').map(p => p ? p.split(':') : []);
  const full = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return full.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':');
}
async function checkOwner(req, given) {
  const source = await keyed('source:' + network(req)); // không lưu địa chỉ mạng thật
  const [t] = await sql`SELECT 1 AS locked FROM admin_hub_tries WHERE source = ${source} AND fails >= ${TRIES} AND until > now()`;
  if (t) throw new Fail(429, 'locked');
  let p = '';
  try { p = decodeURIComponent(String(given)); } catch { /* sai định dạng = sai mật khẩu */ }
  if (timingSafeEqual(sha(p).digest(), sha(process.env.APP_PASSWORD).digest())) return;
  const last = await keyed('try:' + p);
  await sql`DELETE FROM admin_hub_tries WHERE until < now()`;
  await sql`INSERT INTO admin_hub_tries AS t (source, fails, last, until) VALUES (${source}, 1, ${last}, now() + interval '5 minutes')
    ON CONFLICT (source) DO UPDATE SET fails = t.fails + 1, last = excluded.last,
      until = CASE WHEN t.fails + 1 >= ${TRIES} THEN excluded.until ELSE t.until END WHERE t.last <> excluded.last`;
  throw new Fail(401, 'password');
}

// Người gọi: chủ Hub (header x-app-password) hoặc tài khoản đã đăng nhập (Authorization: Bearer).
export async function whoami(req) {
  const given = req.headers['x-app-password'];
  if (given) {
    await checkOwner(req, given);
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

/* ---------- nhật ký hoạt động ----------
   Ai đã đổi gì ở tài khoản và danh sách ứng dụng; chỉ chủ Hub xem được (api/log.js). Không bao giờ ghi mật khẩu.
   events = [[action, target, detail]]; action là 'user.…' hoặc 'app.…', chữ hiện ra nằm ở LOG trong src/shell.js.
   Gọi sau khi thay đổi đã lưu xong, nên ghi hỏng thì chỉ báo ở log của Vercel chứ không báo lỗi cho người đang thao tác. */
export async function record(me, events) {
  if (!events.length) return;
  const rows = JSON.stringify(events.map(([action, target, detail = '']) => ({ action, target: target.slice(0, 200), detail: detail.slice(0, 1000) })));
  try {
    await sql`INSERT INTO admin_hub_log (username, name, action, target, detail)
      SELECT ${me.username}::text, ${me.name}::text, action, target, detail FROM jsonb_to_recordset(${rows}::text::jsonb) AS e(action text, target text, detail text)`;
  } catch (e) { console.error('log', e); }
}
export const label = u => `${u.name} (${u.username})`;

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
