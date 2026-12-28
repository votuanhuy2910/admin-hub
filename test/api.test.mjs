// Máy chủ: đăng nhập, phân quyền, vé, thu hồi quyền, giới hạn thử mật khẩu.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import apps from '../src/apps.json' with { type: 'json' };
import { bearer, call, login, owner, redeploy, sql, start, stop } from './server.mjs';

const user = (o = {}) => ({ username: 'an', name: 'An', role: 'user', apps: ['quy-trinh'], active: true, password: 'matkhau-an', ...o });
const save = (method, o, who = owner()) => call('users', method, who, user(o));
const verify = body => call('verify', 'POST', {}, body);
const ticket = async (who, app) => (await call('ticket', 'POST', who, { app })).ticket;
const grant = async (who, app) => (await verify({ app, ticket: await ticket(who, app) })).grant;
const from = ip => ({ 'x-forwarded-for': ip });

before(async () => { await start(); assert.equal((await call('apps', 'PUT', owner(), { version: 0, apps })).version, 1); });
after(stop);

test('chưa đăng nhập thì không đọc, không sửa được gì', async () => {
  for (const [route, method] of [['apps'], ['apps', 'PUT'], ['users'], ['users', 'POST'], ['users?password=an'], ['ticket', 'POST']]) {
    assert.equal((await call(route, method, {}, method && {})).status, 401, route + ' ' + method);
  }
  assert.equal((await call('apps', 'GET', bearer('x'))).error, 'session');
  assert.equal((await call('apps', 'DELETE', owner())).status, 405);
});

test('người dùng chỉ thấy ứng dụng được giao, không sửa được gì', async () => {
  assert.equal((await save('POST', { password: 'ngan' })).error, 'weak');
  assert.equal((await save('POST', { username: 'A B' })).error, 'username');
  assert.equal((await save('POST', { role: 'boss' })).error, 'data');
  assert.equal((await save('POST')).status, 200);
  assert.equal((await save('POST')).error, 'exists');
  assert.equal((await login('khong-co', 'sai')).error, 'login');
  const me = bearer((await login(' AN ', 'matkhau-an')).token), list = await call('apps', 'GET', me);
  assert.deepEqual(list.apps.map(a => a.id), ['quy-trinh']);
  assert.equal(list.apps[0].repo, undefined);
  for (const [route, method, body] of [['apps', 'PUT', { version: 1, apps: [] }], ['users'], ['users?password=an'], ['users', 'POST', user({ username: 'hack', role: 'admin' })],
    ['users', 'PUT', user({ role: 'admin' })], ['users?username=an', 'DELETE'], ['login', 'PUT', { password: 'matkhau-an', next: 'matkhau-moi' }], ['ticket', 'POST', { app: 'thong-bao' }]]) {
    assert.equal((await call(route, method, me, body)).error, 'forbidden', route + ' ' + method);
  }
});

test('mật khẩu, phiên và vé không lưu dạng đọc được; chỉ quản trị xem lại được mật khẩu người dùng', async () => {
  const { token } = await login('an', 'matkhau-an'), t = await ticket(owner(), 'quy-trinh');
  const raw = JSON.stringify([await sql('SELECT * FROM admin_hub_users'), await sql('SELECT * FROM admin_hub_sessions'), await sql('SELECT * FROM admin_hub_tickets')]);
  for (const secret of ['matkhau-an', token, t]) assert(!raw.includes(secret));
  assert.equal((await call('users?password=an', 'GET', owner())).password, 'matkhau-an');
  await save('PUT', { password: undefined, role: 'admin' });
  assert.equal((await call('users?password=an', 'GET', owner())).password, null);
  await save('PUT');
});

test('vé dùng một lần, đúng ứng dụng; mức quyền theo tài khoản', async () => {
  await save('PUT', { password: undefined, apps: ['quy-trinh', 'thong-bao', 'thong-bao:edit', 'lich-truc'] });
  const me = bearer((await login('an', 'matkhau-an')).token), t = await ticket(me, 'quy-trinh');
  assert.equal((await verify({ app: 'thong-bao', ticket: t })).error, 'ticket');
  const first = await verify({ app: 'quy-trinh', ticket: t });
  assert.equal(first.level, 'view'); assert.equal(first.user.username, 'an');
  assert.equal((await verify({ app: 'quy-trinh', ticket: t })).error, 'ticket');
  assert.equal((await verify({ app: 'thong-bao', ticket: await ticket(me, 'thong-bao') })).level, 'edit');
  assert.equal((await verify({ app: 'thong-bao', username: 'an', password: 'matkhau-an' })).level, 'edit');
  assert.equal((await verify({ app: 'thong-bao', username: 'an', password: 'sai' })).error, 'login');
  assert.equal((await call('ticket', 'POST', me, { app: 'lich-truc' })).error, 'forbidden'); // chỉ dành cho quản trị
  // thu quyền rồi khóa: giấy phép mất hiệu lực
  assert.equal((await verify({ app: 'quy-trinh', grant: first.grant })).level, 'view');
  await save('PUT', { password: undefined, apps: [] });
  assert.equal((await verify({ app: 'quy-trinh', grant: first.grant })).error, 'forbidden');
  await save('PUT', { password: undefined, active: false });
  assert.equal((await verify({ app: 'quy-trinh', grant: first.grant })).error, 'ticket');
  assert.equal((await login('an', 'matkhau-an')).error, 'inactive');
  await save('PUT', { password: undefined });
});

test('quản trị không đụng được tới tài khoản quản trị khác', async () => {
  for (const [username, role] of [['sep', 'admin'], ['truong', 'admin']]) await save('POST', { username, role, password: 'matkhau-' + username });
  const sep = bearer((await login('sep', 'matkhau-sep')).token);
  assert.equal((await save('PUT', { username: 'truong', role: 'admin' }, sep)).error, 'rank');
  assert.equal((await save('POST', { username: 'moi', role: 'admin' }, sep)).error, 'rank');
  assert.equal((await call('users?username=truong', 'DELETE', sep)).error, 'rank');
  assert.equal((await save('PUT', { username: 'sep', role: 'user' }, sep)).error, 'self');
  assert.equal((await save('PUT', { username: 'sep', name: 'Sếp', role: 'admin', password: undefined }, owner())).status, 200);
});

test('quản trị đổi mật khẩu: phiên khác và giấy phép ứng dụng mất hiệu lực, người khác không bị ảnh hưởng', async () => {
  const here = bearer((await login('sep', 'matkhau-sep')).token), there = bearer((await login('sep', 'matkhau-sep')).token);
  const mine = await grant(there, 'quy-trinh'), other = await grant(owner(), 'quy-trinh');
  assert.equal((await call('login', 'PUT', here, { password: 'sai', next: 'matkhau-moi' })).error, 'login');
  assert.equal((await verify({ app: 'quy-trinh', grant: mine })).level, 'admin');
  assert.equal((await call('login', 'PUT', here, { password: 'matkhau-sep', next: 'matkhau-moi' })).ok, true);
  assert.equal((await call('apps', 'GET', here)).status, 200);
  assert.equal((await call('apps', 'GET', there)).error, 'session');
  assert.equal((await verify({ app: 'quy-trinh', grant: mine })).error, 'ticket');
  assert.equal((await verify({ app: 'quy-trinh', grant: other })).level, 'admin');
});

test('ứng dụng nối đăng nhập luôn giữ đúng địa chỉ', async () => {
  const { version } = await call('apps', 'GET', owner());
  const evil = apps.map(a => ['quy-trinh', 'thong-bao', 'nganh-nghe'].includes(a.id) ? { ...a, url: 'https://example.com/' } : a.id === 'lich-truc' ? { ...a, url: a.url + 'thang-1' } : a);
  assert.equal((await call('apps', 'PUT', owner(), { version, apps: evil })).version, version + 1);
  const read = async () => Object.fromEntries((await call('apps', 'GET', owner())).apps.map(a => [a.id, a.url]));
  const now = await read();
  assert.equal(now['quy-trinh'], 'https://workflow-ueh.vercel.app/'); assert.equal(now['thong-bao'], 'https://note-ueh.vercel.app/');
  assert.equal(now['nganh-nghe'], 'https://example.com/'); assert.equal(now['lich-truc'], 'https://lichtruc-ctv.vercel.app/thang-1');
  // danh sách đã lưu sai từ trước, hoặc giả tên miền gần giống
  await sql(`UPDATE admin_hub_apps SET data = replace(data, 'https://workflow-ueh.vercel.app/', 'https://workflow-ueh.vercel.app.example.com/')`);
  assert.equal((await read())['quy-trinh'], 'https://workflow-ueh.vercel.app/');
});

test('tài khoản: sai 10 lần thì khóa thử 5 phút', async () => {
  for (let i = 0; i < 10; i++) await login('an', 'sai' + i);
  assert.equal((await login('an', 'matkhau-an')).error, 'locked');
  await sql(`UPDATE admin_hub_users SET locked_until = now() - interval '1 second'`);
  assert((await login('an', 'matkhau-an')).token);
});

test('chủ Hub: sai 10 mật khẩu khác nhau thì khóa thử theo địa chỉ mạng', async () => {
  const attempt = (p, ip) => call('apps', 'GET', { ...owner(p), ...from(ip) });
  for (let i = 0; i < 30; i++) assert.equal((await attempt('mật khẩu cũ', '10.0.0.9')).error, 'password'); // Hub còn giữ mật khẩu cũ
  assert.equal((await attempt(undefined, '10.0.0.9')).status, 200);
  for (let i = 0; i < 10; i++) assert.equal((await attempt('sai' + i, '10.0.0.1')).error, 'password');
  assert.equal((await attempt(undefined, '10.0.0.1')).error, 'locked');
  assert.equal((await call('ticket', 'POST', { ...owner(), ...from('10.0.0.1') }, { app: 'quy-trinh' })).status, 429);
  assert.equal((await attempt(undefined, '10.0.0.2')).status, 200); // chủ Hub ở nơi khác vẫn vào được
  const me = await login('sep', 'matkhau-moi');
  assert.equal((await call('apps', 'GET', { ...bearer(me.token), ...from('10.0.0.1') })).status, 200); // tài khoản không bị khóa lây
  assert(!JSON.stringify(await sql('SELECT * FROM admin_hub_tries')).match(/10\.0\.0|sai\d/));
  await sql(`UPDATE admin_hub_tries SET until = now() - interval '1 second'`);
  assert.equal((await attempt('sai nữa', '10.0.0.1')).error, 'password');
  assert.equal((await attempt(undefined, '10.0.0.1')).status, 200);
  // IPv6: đổi địa chỉ trong cùng dải vẫn là một nơi
  for (let i = 0; i < 10; i++) await attempt('sai' + i, `2001:db8:0:1::${i + 1}`);
  assert.equal((await attempt(undefined, '2001:db8::1:0:0:0:ff')).error, 'locked');
  assert.equal((await attempt(undefined, '2001:db8:0:2::1')).status, 200);
});

test('đổi APP_PASSWORD: giấy phép của chủ Hub mất hiệu lực, của tài khoản thì không', async () => {
  const sep = bearer((await login('sep', 'matkhau-moi')).token);
  const old = await grant(owner(), 'quy-trinh'), his = await grant(sep, 'quy-trinh');
  await redeploy();
  assert.equal((await verify({ app: 'quy-trinh', grant: old })).level, 'admin'); // deploy lại, mật khẩu như cũ
  await redeploy({ password: 'mật khẩu 2' });
  assert.equal((await verify({ app: 'quy-trinh', grant: old })).error, 'ticket');
  assert.equal((await verify({ app: 'quy-trinh', grant: his })).level, 'admin');
  assert.equal((await call('apps', 'GET', owner())).error, 'password');
  assert.equal((await verify({ app: 'quy-trinh', grant: await grant(owner('mật khẩu 2'), 'quy-trinh') })).level, 'admin');
  await redeploy({ setup: false });
  assert.deepEqual(await call('apps', 'GET', owner()), { status: 503, error: 'setup', missing: ['DATABASE_URL', 'APP_PASSWORD'] });
});

test('chủ Hub là quản trị cấp cao duy nhất', async () => {
  await redeploy();
  assert.equal((await save('POST', { username: 'cao', role: 'super', password: 'matkhau-cao' })).error, 'data');
  await save('POST', { username: 'cao', role: 'admin', password: 'matkhau-cao' });
  assert.equal((await save('PUT', { username: 'cao', role: 'super', password: undefined })).error, 'data');
  // tài khoản cấp cao tạo từ bản cũ trở về Quản trị, vẫn đăng nhập được
  await sql("UPDATE admin_hub_users SET role = 'super' WHERE username = 'cao'");
  await redeploy();
  const cao = await login('cao', 'matkhau-cao');
  assert.equal(cao.user.role, 'admin');
  const { users } = await call('users', 'GET', bearer(cao.token));
  assert(users.every(u => u.role !== 'super' && u.username));
  assert.equal((await save('POST', { username: 'cao2', role: 'admin', password: 'matkhau-cao' }, bearer(cao.token))).error, 'rank');
});

test('sửa người dùng từ Knowledge Chat: bằng giấy phép quản trị hoặc khóa chung, chỉ với tài khoản người dùng', async () => {
  await redeploy();
  const app = 'knowledge-chat', key = 'k'.repeat(40), edit = o => call('app-users', 'POST', {}, { app, ...o });
  for (const [username, role, apps] of [['binh', 'user', [app]], ['chi', 'user', []], ['ql', 'admin', []]]) {
    assert.equal((await save('POST', { username, name: username, role, apps, password: 'matkhau-' + username })).status, 200);
  }
  const g = {}, id = {};
  for (const n of ['binh', 'ql']) {
    const r = await verify({ app, username: n, password: 'matkhau-' + n });
    g[n] = r.grant; id[n] = r.user.id;
  }
  const [{ born }] = await sql(`SELECT extract(epoch FROM created)::bigint::text AS born FROM admin_hub_users WHERE username = 'chi'`);
  id.chi = 'chi-' + born;

  // không có quyền
  assert.equal((await edit({ id: id.binh, name: 'X' })).error, 'nokey');
  assert.equal((await edit({ id: id.binh, name: 'X', grant: 'sai' })).error, 'ticket');
  assert.equal((await edit({ id: id.binh, name: 'X', grant: g.binh })).error, 'forbidden');
  assert.equal((await edit({ app: 'quy-trinh', id: id.binh, name: 'X', grant: g.ql })).error, 'ticket');

  // quản trị của Hub
  assert.deepEqual(await edit({ id: id.binh, name: ' Bình Mới ', grant: g.ql }), { status: 200, username: 'binh', name: 'Bình Mới' });
  assert.equal((await verify({ app, grant: g.binh })).user.name, 'Bình Mới');
  assert.equal((await edit({ id: id.binh, password: 'ngan', grant: g.ql })).error, 'weak');
  assert.equal((await edit({ id: id.binh, name: '  ', grant: g.ql })).error, 'data');
  assert.equal((await edit({ id: id.binh, grant: g.ql })).error, 'data');
  assert.equal((await edit({ id: 'binh-1', name: 'X', grant: g.ql })).error, 'gone');
  assert.equal((await edit({ id: id.ql, name: 'X', grant: g.ql })).error, 'rank');
  assert.equal((await edit({ id: id.chi, name: 'X', grant: g.ql })).error, 'unassigned');

  // chủ Hub sửa được cả quản trị; mật khẩu quản trị không xem lại được
  const top = await grant(owner(), app);
  assert.equal((await edit({ id: id.ql, name: 'Quản lý', password: 'matkhau-ql2', grant: top })).name, 'Quản lý');
  assert.equal((await login('ql', 'matkhau-ql2')).user.role, 'admin');
  assert.equal((await call('users?password=ql', 'GET', owner())).password, null);
  assert.equal((await sql("SELECT sealed FROM admin_hub_users WHERE username = 'ql'"))[0].sealed, null);
  assert.equal((await edit({ id: 'owner', name: 'X', grant: top })).error, 'gone');

  // quản trị của website, qua khóa chung
  process.env.HUB_ADMIN_KEY = 'ngan';
  assert.equal((await edit({ id: id.binh, name: 'X', key: 'ngan' })).error, 'nokey');
  process.env.HUB_ADMIN_KEY = key;
  try {
    assert.equal((await edit({ id: id.binh, name: 'X' })).error, 'key');
    assert.equal((await edit({ id: id.binh, name: 'X', key: key + '1' })).error, 'key');
    assert.equal((await edit({ app: 'quy-trinh', id: id.binh, name: 'X', key })).error, 'forbidden');
    assert.equal((await edit({ id: id.ql, password: 'chiem-quyen', key })).error, 'rank');
    const session = bearer((await login('binh', 'matkhau-binh')).token);
    assert.equal((await edit({ id: id.binh, password: 'matkhau-moi', key })).status, 200);
    assert.equal((await call('apps', 'GET', session)).error, 'session');
    assert.equal((await verify({ app, grant: g.binh })).error, 'ticket');
    assert.equal((await login('binh', 'matkhau-binh')).error, 'login');
    assert.equal((await login('binh', 'matkhau-moi')).status, 200);
    assert.equal((await call('users?password=binh', 'GET', owner())).password, 'matkhau-moi');
  } finally { delete process.env.HUB_ADMIN_KEY; }
});

test('nhật ký: chỉ chủ Hub xem, ghi đúng ai làm gì, không lộ mật khẩu', async () => {
  const log = async (q = '', who = owner()) => call('log' + q, 'GET', who);
  const latest = async n => (await log()).entries.slice(0, n).reverse().map(e => [e.name, e.action, e.target, e.detail]);
  await save('POST', { username: 'nk', name: 'Nhật', role: 'admin', apps: [], password: 'matkhau-nk' });
  await save('POST', { username: 'nu', name: 'Nụ', apps: ['quy-trinh'], password: 'matkhau-nu' });
  const nk = bearer((await login('nk', 'matkhau-nk')).token), nu = bearer((await login('nu', 'matkhau-nu')).token);
  assert.equal((await log('', nk)).error, 'forbidden'); assert.equal((await log('', nu)).error, 'forbidden'); assert.equal((await log('', {})).status, 401);
  for (const m of ['POST', 'PUT', 'DELETE']) assert.equal((await call('log', m, owner(), {})).status, 405);
  for (const q of ['?kind=x', '?before=abc', '?before=-1', '?before=99999999999']) assert.equal((await log(q)).status, 400, q);

  const edit = { username: 'nu', name: 'Nụ Mới', apps: ['quy-trinh', 'quy-trinh:edit'], active: false, password: 'matkhau-nu2' };
  assert.equal((await save('PUT', edit, nk)).status, 200);
  assert.deepEqual(await latest(3), [
    ['Nhật', 'user.edit', 'Nụ Mới (nu)', 'Họ tên: Nụ → Nụ Mới\nỨng dụng: Quy trình làm việc → Quy trình làm việc (được sửa)'],
    ['Nhật', 'user.password', 'Nụ Mới (nu)', ''], ['Nhật', 'user.lock', 'Nụ Mới (nu)', '']]);
  const top = (await log()).entries[0].id;
  await save('PUT', { ...edit, password: undefined }, nk); // lưu mà không đổi gì
  await save('PUT', { username: 'nk', name: 'X', role: 'admin', apps: [], password: 'ngan' }, nk); // bị từ chối
  assert.equal((await log()).entries[0].id, top);
  await call('users?password=nu', 'GET', nk); await call('users?username=nu', 'DELETE', nk);
  await call('login', 'PUT', nk, { password: 'matkhau-nk', next: 'matkhau-nk2' });
  assert.deepEqual((await latest(3)).map(e => e[1] + ' ' + e[2]), ['user.reveal Nụ Mới (nu)', 'user.remove Nụ Mới (nu)', 'user.password Nhật (nk)']);

  const put = async f => { const now = await call('apps', 'GET', nk); return call('apps', 'PUT', nk, { version: now.version, apps: f(now.apps) }); };
  await put(l => [...l, { id: 'moi', name: 'Mới', url: 'https://moi.vn/' }]);
  await put(l => l.map(a => a.id === 'moi' ? { ...a, pinned: true } : a)); // ghim không ghi
  await put(l => l.map(a => a.id === 'moi' ? { ...a, desc: 'abc', hidden: true } : a));
  await call('apps', 'PUT', nk, { version: 1, apps: [] }); // lệch phiên bản nên không lưu, không ghi
  await put(l => l.filter(a => a.id !== 'moi'));
  assert.deepEqual(await latest(4), [['Nhật', 'app.add', 'Mới', 'https://moi.vn/'], ['Nhật', 'app.edit', 'Mới', 'mô tả: (trống) → abc'], ['Nhật', 'app.hide', 'Mới', ''], ['Nhật', 'app.remove', 'Mới', 'https://moi.vn/']]);

  assert((await log('?kind=app')).entries.every(e => e.action.startsWith('app.'))); assert.equal((await log('?kind=app')).entries.at(-1).action, 'app.first');
  assert(!/matkhau|chiem-quyen/.test(JSON.stringify(await sql('SELECT * FROM admin_hub_log'))));
  await sql("INSERT INTO admin_hub_log (username, name, action, target, detail) SELECT '', 'Chủ Hub', 'app.show', 'x' || g, '' FROM generate_series(1, 60) g");
  await sql("INSERT INTO admin_hub_log (username, name, action, target, detail, at) VALUES ('', 'Chủ Hub', 'app.show', 'cũ', '', now() - interval '13 months')");
  const p1 = await log(), p2 = await log('?before=' + p1.entries.at(-1).id);
  assert.equal(p1.entries.length, 50); assert(p1.more); assert.equal(p1.entries[0].target, 'x60'); assert.equal(p2.entries[0].target, 'x10');
  assert.equal((await sql("SELECT 1 FROM admin_hub_log WHERE target = 'cũ'")).length, 0);

  // sửa từ Knowledge Chat; bảng nhật ký hỏng thì việc chính vẫn xong
  await save('POST', { username: 'nc', name: 'Chi', apps: ['knowledge-chat'], password: 'matkhau-nc' });
  const id = (await verify({ app: 'knowledge-chat', username: 'nc', password: 'matkhau-nc' })).user.id, g = await grant(bearer((await login('nk', 'matkhau-nk2')).token), 'knowledge-chat');
  await call('app-users', 'POST', {}, { app: 'knowledge-chat', id, name: 'Chi Mới', grant: g });
  assert.deepEqual(await latest(1), [['Nhật', 'user.edit', 'Chi Mới (nc)', 'Họ tên: Chi → Chi Mới\nSửa trong Knowledge Chat']]);
  await sql('ALTER TABLE admin_hub_log RENAME TO tam');
  const quiet = console.error; console.error = () => {};
  try { assert.equal((await call('users?username=nc', 'DELETE', owner())).status, 200); } finally { console.error = quiet; await sql('ALTER TABLE tam RENAME TO admin_hub_log'); }
});
