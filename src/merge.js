// Gộp danh sách ứng dụng giữa máy này và bản dùng chung.
const KEYS = ['name', 'url', 'repo', 'desc', 'pinned', 'hidden'];
const goodUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };
const str = (v, n) => String(v ?? '').trim().slice(0, n);

// Đưa về cùng một dạng để so sánh được, và bỏ mục không hợp lệ.
function clean(apps) {
  const seen = new Set(), out = [];
  for (const a of Array.isArray(apps) ? apps : []) {
    const url = goodUrl(a?.url), id = str(a?.id, 80), name = str(a?.name, 80);
    if (!url || !id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, url, repo: goodUrl(a.repo) ? str(a.repo, 2000) : '', desc: str(a.desc, 200), pinned: !!a.pinned, hidden: !!a.hidden });
  }
  return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// base: danh sách ở lần đồng bộ trước. Bên nào đổi so với base thì lấy bên đó; cả hai cùng đổi một mục thì lấy máy này.
function merge(base, local, remote) {
  const B = new Map(base.map(a => [a.id, a])), L = new Map(local.map(a => [a.id, a])), R = new Map(remote.map(a => [a.id, a]));
  const out = [];
  for (const id of new Set([...R.keys(), ...L.keys()])) {
    const b = B.get(id), l = L.get(id), r = R.get(id);
    if (l && r) out.push(Object.assign({ id }, ...KEYS.map(k => ({ [k]: b && l[k] === b[k] ? r[k] : l[k] }))));
    else if (!b || !same(l || r, b)) out.push({ ...(l || r) }); // chép ra, không dùng chung với base; mới thêm, hoặc một bên bỏ nhưng bên kia vừa sửa: giữ lại
  }
  return out;
}

// Lần nối đầu tiên chưa có base: ưu tiên bản dùng chung, chỉ góp thêm ứng dụng bạn tự thêm ở máy này.
function firstBase(local, remote, defaults) {
  const ids = new Set([...remote, ...defaults].map(a => a.id)), urls = new Set(remote.map(a => a.url));
  return local.filter(a => ids.has(a.id) || urls.has(a.url));
}
module.exports = { clean, merge, same, firstBase, goodUrl };
