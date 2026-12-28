// Danh sách ứng dụng dùng chung của Admin Hub, lưu thành một bản ghi trên Neon.
//   GET  -> { version, apps, me, links }    links: xem LINKS ở lib/hub.js; apps = null khi chưa có danh sách nào; user chỉ nhận ứng dụng được giao
//   PUT  { version, apps }           chỉ admin; chỉ ghi khi version còn khớp, lệch thì trả 409 kèm bản hiện tại;
//                                    địa chỉ của ứng dụng đã nối đăng nhập luôn được trả về đúng chỗ (atHome)
import { sql, api, admin, whoami, publicUser, allowed, isAdmin, atHome, record, LINKS, Fail } from '../lib/hub.js';

const MAX = 500_000;
const valid = apps => Array.isArray(apps) && apps.every(a => a && typeof a.id === 'string' && a.id
  && typeof a.name === 'string' && a.name && typeof a.url === 'string' && /^https?:\/\//i.test(a.url));

async function current() {
  const [r] = await sql`SELECT version, data FROM admin_hub_apps WHERE id = 1`;
  return r ? { version: r.version, apps: atHome(JSON.parse(r.data)) } : { version: 0, apps: null };
}

// So danh sách cũ và mới để ghi nhật ký. Ghim chỉ là cách sắp xếp nên không ghi.
const FIELDS = { name: 'tên', url: 'địa chỉ web', desc: 'mô tả', repo: 'link GitHub' };
function changes(old, next) {
  const was = new Map(old.map(a => [a.id, a])), now = new Set(next.map(a => a.id)), out = [];
  for (const a of next) {
    const o = was.get(a.id);
    if (!o) { out.push(['app.add', a.name, a.url]); continue; }
    const diff = Object.keys(FIELDS).filter(k => String(o[k] || '') !== String(a[k] || ''));
    if (diff.length) out.push(['app.edit', a.name, diff.map(k => `${FIELDS[k]}: ${o[k] || '(trống)'} → ${a[k] || '(trống)'}`).join('\n')]);
    if (!!o.hidden !== !!a.hidden) out.push([a.hidden ? 'app.hide' : 'app.show', a.name]);
  }
  for (const o of old) if (!now.has(o.id)) out.push(['app.remove', o.name, o.url]);
  return out;
}

export default api({
  GET: async req => {
    const me = await whoami(req), now = await current();
    if (!isAdmin(me.role)) { // ghim và ẩn là của admin; link mã nguồn không cần cho user
      const mine = allowed(me.apps);
      now.apps = (now.apps || []).filter(a => mine.includes(a.id)).map(({ id, name, url, desc }) => ({ id, name, url, desc }));
    }
    return { ...now, me: publicUser(me), links: LINKS };
  },
  PUT: async req => {
    const me = await admin(req);
    const { version, apps } = req.body || {};
    if (!Number.isInteger(version) || version < 0 || !valid(apps)) throw new Fail(400, 'data');
    const next = atHome(apps), text = JSON.stringify(next), old = await current();
    if (text.length > MAX) throw new Fail(413, 'size');
    const rows = version === 0
      ? await sql`INSERT INTO admin_hub_apps (id, version, data) VALUES (1, 1, ${text}) ON CONFLICT (id) DO NOTHING RETURNING version`
      : await sql`UPDATE admin_hub_apps SET data = ${text}, version = version + 1, updated = now() WHERE id = 1 AND version = ${version} RETURNING version`;
    if (!rows.length) return [409, { error: 'conflict', ...(await current()), me: publicUser(me) }];
    // Ghi được nghĩa là version vẫn là version vừa đọc, nên old đúng là bản ngay trước đó.
    await record(me, old.apps ? changes(old.apps, next) : [['app.first', `${next.length} ứng dụng`]]);
    return { version: rows[0].version };
  },
});
