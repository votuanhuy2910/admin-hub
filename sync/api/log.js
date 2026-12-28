// Nhật ký hoạt động, chỉ chủ Hub (quản trị cấp cao) xem được. Không có cách sửa hay xóa qua API; dòng cũ hơn 1 năm tự bị xóa.
//   GET ?kind=user|app&before=<id> -> { entries: [{ id, at, username, name, action, target, detail }], more }   mới nhất trước, mỗi lần 50 dòng
import { sql, api, whoami, Fail } from '../lib/hub.js';

const PAGE = 50;
export default api({
  GET: async req => {
    if ((await whoami(req)).role !== 'super') throw new Fail(403, 'forbidden');
    const q = new URL(req.url, 'http://hub').searchParams, before = Number(q.get('before') || 2147483647), kind = q.get('kind') || '';
    if (!Number.isInteger(before) || before < 0 || before > 2147483647 || !['', 'user', 'app'].includes(kind)) throw new Fail(400, 'data');
    await sql`DELETE FROM admin_hub_log WHERE at < now() - interval '1 year'`;
    const rows = await sql`SELECT id, at, username, name, action, target, detail FROM admin_hub_log
      WHERE id < ${before} AND action LIKE ${kind + '%'} ORDER BY id DESC LIMIT ${PAGE + 1}`;
    return { entries: rows.slice(0, PAGE), more: rows.length > PAGE };
  },
});
