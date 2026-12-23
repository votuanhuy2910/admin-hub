// Danh sách ứng dụng dùng chung của Admin Hub, lưu thành một bản ghi trên Neon.
//   GET  -> { version, apps }        apps = null khi chưa có danh sách nào
//   PUT  { version, apps }           chỉ ghi khi version còn khớp, lệch thì trả 409 kèm bản hiện tại
// Biến môi trường: DATABASE_URL (Vercel tự thêm khi nối Neon), APP_PASSWORD (bắt buộc).
import { neon } from '@neondatabase/serverless';
import { createHash, timingSafeEqual } from 'node:crypto';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const sql = url ? neon(url) : null;
const MAX = 500_000;

let ready = null;
function init() {
  ready ??= sql`CREATE TABLE IF NOT EXISTS admin_hub_apps (
      id int PRIMARY KEY,
      version int NOT NULL,
      data text NOT NULL,
      updated timestamptz NOT NULL DEFAULT now()
    )`.catch(e => { ready = null; throw e; });
  return ready;
}

const hash = s => createHash('sha256').update(s).digest();
function authed(req) {
  let given = '';
  try { given = decodeURIComponent(String(req.headers['x-app-password'] || '')); } catch { /* sai định dạng = sai mật khẩu */ }
  return timingSafeEqual(hash(given), hash(process.env.APP_PASSWORD));
}
const valid = apps => Array.isArray(apps) && apps.every(a => a && typeof a.id === 'string' && a.id
  && typeof a.name === 'string' && a.name && typeof a.url === 'string' && /^https?:\/\//i.test(a.url));

async function current() {
  const [r] = await sql`SELECT version, data FROM admin_hub_apps WHERE id = 1`;
  return r ? { version: r.version, apps: JSON.parse(r.data) } : { version: 0, apps: null };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const missing = [!sql && 'DATABASE_URL', !process.env.APP_PASSWORD && 'APP_PASSWORD'].filter(Boolean);
  if (missing.length) return res.status(503).json({ error: 'setup', missing });
  if (!authed(req)) return res.status(401).json({ error: 'password' });
  try {
    await init();
    if (req.method === 'GET') return res.status(200).json(await current());
    if (req.method === 'PUT') {
      const { version, apps } = req.body || {};
      if (!Number.isInteger(version) || version < 0 || !valid(apps)) return res.status(400).json({ error: 'data' });
      const text = JSON.stringify(apps);
      if (text.length > MAX) return res.status(413).json({ error: 'size' });
      const rows = version === 0
        ? await sql`INSERT INTO admin_hub_apps (id, version, data) VALUES (1, 1, ${text}) ON CONFLICT (id) DO NOTHING RETURNING version`
        : await sql`UPDATE admin_hub_apps SET data = ${text}, version = version + 1, updated = now() WHERE id = 1 AND version = ${version} RETURNING version`;
      if (!rows.length) return res.status(409).json({ error: 'conflict', ...(await current()) });
      return res.status(200).json({ version: rows[0].version });
    }
    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).json({ error: 'method' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'server' });
  }
}
