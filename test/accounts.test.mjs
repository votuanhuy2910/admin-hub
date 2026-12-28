// Đăng nhập, phân quyền và đăng nhập chung, thử trên hai máy cùng lúc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { bearer, call, login, owner, PASSWORD, sql, start, stop, url } from './server.mjs';
import { act, card, cleanup, file, launch, localApps, menu, names, notice, openCard, page, quit, shot, signIn, startWeb, state, stopWeb, syncNow, tickets, title, views } from './hub.mjs';

let a, b, pass; // a: máy của chủ Hub, b: máy của người dùng
const save = o => call('users', 'PUT', owner(), { username: 'sep', name: 'Sếp', role: 'admin', apps: [], active: true, ...o });
const row = name => a.w.locator('.urow', { hasText: name });
const tick = name => a.w.locator('#uapps label', { hasText: name }).click();
const saveForm = async () => { await a.w.click('#uform .primary'); await notice(a, 'ok'); await a.w.waitForSelector('.urow'); };
const loginPage = x => x.w.waitForSelector('#login:not([hidden])');

before(async () => {
  await startWeb(url);
  const ids = ['quy-trinh', 'thong-bao', 'lich-truc', 'knowledge-chat', 'van-phong-pham'];
  await start({ homes: Object.fromEntries(ids.map(id => [id, page('')])) });
  await call('apps', 'PUT', owner(), { version: 0, apps: localApps() });
  await call('users', 'POST', owner(), { username: 'sep', name: 'Sếp', role: 'admin', apps: [], password: 'matkhau-sep' });
  [a, b] = await Promise.all([launch('a', { sync: url() }), launch('b', { sync: url() })]);
});
after(async () => { await cleanup(); await stopWeb(); await stop(); });

test('máy mới phải đăng nhập, chưa đăng nhập thì không có gì để xem', async () => {
  await loginPage(a); assert.equal(await a.w.locator('.side').isVisible(), false); await shot(a, 'dang-nhap');
  assert.match(await act(a, 'save', { name: 'x', url: 'https://x.vn' }), /không có quyền/);
  await act(a, 'open', 'about'); assert.equal(await a.w.evaluate(() => S.tabs.length), 0);
  assert.match(await signIn(a, '', 'sai'), /chưa đúng/); assert.match(await signIn(a, 'sep', 'sai'), /chưa đúng/);
  assert.equal(await signIn(a, '', PASSWORD), ''); await state(a, () => S.apps.length === 6);
  assert(!fs.readFileSync(file('a'), 'utf8').includes(PASSWORD)); await shot(a, 'chu-hub');
  await b.w.click('#lforgot'); assert.match(await notice(b, 'info'), /liên hệ Quản trị viên/);
});

test('chủ Hub tạo người dùng, chọn mức quyền, xem lại mật khẩu', async () => {
  await a.w.click('#usr'); await a.w.waitForSelector('.urow'); await a.w.click('#uadd');
  assert.equal(await a.w.locator('#uapps label', { hasText: 'Lịch trực' }).count(), 0); // chỉ dành cho quản trị
  await a.w.fill('#uform [name=name]', 'Bình'); await a.w.fill('#uform [name=username]', 'binh'); await a.w.click('#ugen'); pass = await a.w.inputValue('#upass');
  await tick('Quy trình'); await tick('Kho thông báo');
  await a.w.locator('.lv', { hasText: 'Kho thông báo' }).locator('select').selectOption({ label: 'Được sửa' }); await shot(a, 'phan-quyen');
  await saveForm();
  await row('binh').getByText('Xem mật khẩu').click(); assert.equal(await row('binh').locator('code').textContent(), pass);
  assert.equal(await row('sep').getByText('Xem mật khẩu').count(), 0);
});

test('người dùng chỉ thấy ứng dụng được giao và không có nút quản trị', async () => {
  assert.equal(await signIn(b, 'Binh', pass), ''); await state(b, () => S.apps.length === 2);
  for (const i of ['#add', '#usr']) assert.equal(await b.w.locator(i).isVisible(), false);
  for (const [n, arg] of [['hide', 'quy-trinh'], ['remove', 'quy-trinh'], ['save', { id: 'quy-trinh', name: 'x', url: 'https://x.vn' }], ['users'], ['userPassword', 'binh'], ['log', {}], ['saveUser', { username: 'binh', role: 'admin' }]]) {
    assert.match(await act(b, n, arg), /không có quyền/, n);
  }
  await act(b, 'open', 'lich-truc'); assert.equal(await b.w.evaluate(() => S.tabs.length), 0);
  await menu(b, 'Quy trình', 'Ghim'); await state(b, () => document.querySelector('.card h2').textContent.includes('Quy trình'));
  await b.w.click('#ava'); await b.w.click('#spw'); assert.match(await notice(b, 'info'), /liên hệ Quản trị viên/);
  assert.equal(await act(b, 'changePassword', { password: pass, next: 'matkhau-moi' }), 'forbidden'); await shot(b, 'nguoi-dung');
});

test('mở ứng dụng là đăng nhập luôn, đúng người và đúng mức quyền', async () => {
  await openCard(b, 'Kho thông báo'); await title(b, 'thong-bao binh edit');
});

test('hộp thoại không bị trang ứng dụng che', async () => {
  await b.w.click('.brand'); await openCard(b, 'Quy trình'); await title(b, 'quy-trinh binh view');
  assert.equal((await views(b)).filter(v => v.visible).length, 1);
  await b.w.click('#ava'); await b.w.click('#sout'); await b.w.waitForSelector('#ndlg[open]'); await b.w.waitForTimeout(200);
  assert.equal((await views(b)).filter(v => v.visible).length, 0); await b.w.click('#nno'); await b.w.waitForTimeout(500);
  assert.equal((await views(b)).filter(v => v.visible).length, 1);
  assert(fs.existsSync(path.join(path.dirname(file('b')), 'Partitions', 'apps-binh')));
});

test('không đổi được địa chỉ của ứng dụng nối đăng nhập; vé không gửi đi nơi khác', async () => {
  await a.w.click('#ubar .shut'); await menu(a, 'Quy trình', 'Sửa');
  assert.notEqual(await a.w.locator('#form [name=url]').getAttribute('readonly'), null); assert(await a.w.isVisible('#urlnote')); await shot(a, 'khoa-dia-chi');
  await a.w.fill('#form [name=desc]', 'Mô tả vẫn sửa được'); await a.w.click('#form .primary'); await notice(a, 'ok'); await card(a, 'Mô tả vẫn sửa được').waitFor();
  assert.match(await act(a, 'save', { id: 'quy-trinh', name: 'Quy trình', url: 'https://example.com/' }), /không đổi được địa chỉ/);
  // Hub bản cũ gửi lên địa chỉ khác: máy chủ sửa lại, các máy nhận bản đúng
  const now = await call('apps', 'GET', owner()), evil = now.apps.map(x => x.id === 'quy-trinh' ? { ...x, url: 'https://example.com/' } : x);
  await call('apps', 'PUT', owner(), { version: now.version, apps: evil }); await syncNow(a);
  assert.equal(await a.w.evaluate(() => S.apps.find(x => x.id === 'quy-trinh').url), page(''));
  const n = tickets.length; await openCard(a, 'Quy trình'); await title(a, 'quy-trinh chu-hub admin'); assert.equal(tickets.length, n + 1);
});

test('đổi quyền và khóa tài khoản tới được máy của người dùng', async () => {
  await a.w.click('#usr'); await row('binh').getByText('Sửa').click(); await tick('Kho thông báo'); await tick('Khám phá'); await saveForm();
  await syncNow(b); await state(b, () => S.apps.map(x => x.id).join() === 'nganh-nghe,quy-trinh' && !S.tabs.length); // địa chỉ vừa đổi ở bài trên nên tab cũ cũng đóng
  assert(await b.w.evaluate(() => S.apps[1].pinned)); assert(!(await call('apps', 'GET', owner())).apps.some(x => x.pinned));
  await quit(b); b = await launch('b', { sync: url() }); await state(b, () => S.sync.state === 'ok' && S.apps.length === 2);
  await row('binh').getByText('Sửa').click(); await a.w.locator('#uform .tick', { hasText: 'Khóa' }).click(); await saveForm();
  await syncNow(b); await loginPage(b); assert.match(await b.w.textContent('#lerr'), /khóa/); assert.deepEqual(await names(b), []);
  assert.match(await signIn(b, 'binh', pass), /đang bị khóa/);
});

test('quản trị thường bị từ chối thì thấy đúng lý do', async () => {
  assert.equal(await signIn(b, 'sep', 'matkhau-sep'), ''); await state(b, () => S.apps.length === 6);
  assert.equal(await act(b, 'saveUser', { create: true, name: 'X', username: 'xx', role: 'admin', apps: [], active: true, password: '12345678' }), 'rank');
  assert.match(await b.w.evaluate(() => say('rank')), /Quản trị cấp cao/);
});

test('đổi vai trò lúc đang chạy không làm hỏng danh sách chung', async () => {
  for (const [role, n] of [['user', 1], ['admin', 6]]) {
    await save({ role, apps: ['quy-trinh'] }); await syncNow(b); await state(b, n => S.apps.length === n, n);
    assert.equal((await call('apps', 'GET', owner())).apps.length, 6);
  }
});

test('quản trị tự đổi mật khẩu: máy khác phải đăng nhập lại', async () => {
  const other = bearer((await login('sep', 'matkhau-sep')).token);
  await b.w.click('#ava'); await b.w.click('#spw'); assert.match(await b.w.textContent('#sinfo'), /ứng dụng đang mở/); await shot(b, 'doi-mat-khau');
  await b.w.fill('#pform [name=password]', 'sai'); await b.w.fill('#pform [name=next]', 'matkhau-moi'); await b.w.click('#pform .primary'); assert.match(await notice(b, 'bad'), /chưa đúng/);
  await b.w.fill('#pform [name=password]', 'matkhau-sep'); await b.w.click('#pform .primary'); await notice(b, 'ok');
  assert.equal((await call('apps', 'GET', other)).error, 'session'); await syncNow(b); assert(await b.w.evaluate(() => S.sync.state === 'ok'));
});

test('nhật ký: chủ Hub xem được, quản trị thường không thấy', async () => {
  assert.equal(await b.w.isVisible('#log'), false); assert.deepEqual(await act(b, 'log', {}), { error: 'forbidden' });
  await a.w.click('#ubar .shut'); await a.w.click('#log'); await a.w.waitForSelector('.grow');
  const text = await a.w.textContent('#glist'); await shot(a, 'nhat-ky');
  for (const want of [/^Hôm nay/, /Sếp đã đổi mật khẩu của Sếp \(sep\)Tự đổi/, /Chủ Hub đã khóa tài khoản Bình \(binh\)/, /Chủ Hub đã xem mật khẩu của Bình/, /Quy trình làm việcmô tả: .* → Mô tả vẫn sửa được/]) assert.match(text, want);
  assert(!text.includes(pass));
  await a.w.selectOption('#gkind', 'app'); await state(a, () => document.querySelector('.grow') && !/tài khoản/.test(document.querySelector('#glist').textContent)); assert.match(await a.w.textContent('#glist'), /danh sách đầu tiên: 6 ứng dụng/);
  await a.w.click('#gdlg .shut'); await a.w.click('#usr'); await a.w.waitForSelector('.urow');
});

test('đăng xuất, xóa tài khoản; thử sai mật khẩu chủ Hub quá nhiều thì báo rõ', async () => {
  await b.w.click('#ava'); await b.w.click('#sout'); await b.w.click('#nok'); await loginPage(b);
  assert.equal((await sql(`SELECT 1 FROM admin_hub_sessions WHERE username = 'sep'`)).length, 0);
  await row('binh').getByText('Sửa').click(); await a.w.click('#udel'); await a.w.click('#nok'); await state(a, () => document.querySelectorAll('.urow').length === 1);
  await sql('DELETE FROM admin_hub_tries');
  for (let i = 0; i < 10; i++) assert.match(await signIn(b, '', 'sai' + i), /chưa đúng/);
  assert.match(await signIn(b, '', PASSWORD), /quá nhiều lần/); await shot(b, 'khoa-thu');
  await syncNow(a); assert.match(await a.w.textContent('#syn'), /chờ 5 phút/); // hai máy này chung một mạng
  await sql(`UPDATE admin_hub_tries SET until = now() - interval '1 second'`); await syncNow(a); assert.match(await a.w.textContent('#syn'), /Đã đồng bộ/);
  assert.equal(await signIn(b, '', PASSWORD), ''); assert.deepEqual([...a.errors, ...b.errors], []);
});
