// Đồng bộ danh sách giữa hai máy đã dùng Hub từ trước khi có đăng nhập.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, owner, PASSWORD, slowPut, start, stop, url } from './server.mjs';
import { act, add, cleanup, launch, localApps, menu, names, openCard, page, quit, shot, startWeb, state, stopWeb, syncNow } from './hub.mjs';

let a, b;
const has = (x, name, yes = true) => state(x, ([n, y]) => S.apps.some(p => p.name === n) === y, [name, yes]);
const connect = (x, password = PASSWORD, to = url()) => x.w.evaluate(([url, password]) => hub.do('signIn', { url, password }).then(say), [to, password]);
const synced = x => state(x, () => S.sync.state === 'ok');
const shared = async () => (await call('apps', 'GET', owner())).apps;

before(async () => {
  await startWeb();
  await start({ homes: Object.fromEntries(['quy-trinh', 'thong-bao', 'lich-truc', 'knowledge-chat', 'van-phong-pham'].map(id => [id, page('')])) });
  [a, b] = await Promise.all(['a', 'b'].map(n => launch(n, { seed: localApps(), sync: url() })));
});
after(async () => { await cleanup(); await stopWeb(); await stop(); });

test('đăng nhập hỏng thì báo rõ và không lưu gì', async () => {
  assert.equal(await a.w.textContent('#syn'), 'Đăng nhập');
  assert.match(await connect(a, 'sai'), /chưa đúng/); assert.match(await connect(a, PASSWORD, page('').slice(0, -1)), /không phải máy chủ/);
  assert.match(await connect(a, PASSWORD, 'http://example.com'), /https/); assert.match(await connect(a, PASSWORD, 'http://127.0.0.1:1'), /Không kết nối/);
  assert.equal(await a.w.evaluate(() => S.sync.on), false);
});

test('lần nối đầu gộp danh sách của cả hai máy', async () => {
  await add(a, 'Trước', page('truoc')); await add(b, 'Của nhà', page('nha')); await add(b, 'Trùng link', page('truoc'));
  await menu(a, 'Quy trình', 'Bỏ khỏi'); await a.w.click('#nok'); await has(a, 'Quy trình làm việc', false);
  assert.equal(await connect(a), ''); assert.equal(await connect(b), ''); await syncNow(a); await has(a, 'Của nhà');
  const n = await names(b);
  assert.deepEqual(await names(a), n); assert.equal(n.length, 7); assert(n.includes('Trước') && !n.includes('Trùng link') && !n.includes('Quy trình làm việc'));
});

test('thêm, ghim, ẩn, bỏ đều sang máy kia', async () => {
  await add(a, 'Mới', page('moi')); await synced(a); await syncNow(b); await has(b, 'Mới');
  await menu(b, 'Mới', 'Ghim'); await syncNow(b); await syncNow(a); await state(a, () => S.apps.find(p => p.name === 'Mới').pinned);
  await menu(a, 'Văn phòng phẩm', 'Ẩn'); await syncNow(a); await syncNow(b); await state(b, () => S.apps.find(p => p.name === 'Văn phòng phẩm').hidden);
  await openCard(b, 'Mới'); await b.w.waitForSelector('.tab');
  await menu(a, 'Mới', 'Bỏ khỏi'); await a.w.click('#nok'); await syncNow(a); await syncNow(b); await has(b, 'Mới', false); await state(b, () => !S.tabs.length);
});

test('mất mạng: sửa ở cả hai máy, có mạng lại thì gộp đủ', async () => {
  await stop(); await add(a, 'Ngoại tuyến A', page('na')); await add(b, 'Ngoại tuyến B', page('nb'));
  await state(a, () => S.sync.state === 'offline'); await shot(a, 'mat-mang'); await quit(a); a = await launch('a', { sync: url() }); await has(a, 'Ngoại tuyến A');
  await start(); await Promise.all([syncNow(a), syncNow(b)]); await syncNow(a); await syncNow(b); await has(a, 'Ngoại tuyến B'); await has(b, 'Ngoại tuyến A');
});

test('đóng Hub ngay sau khi thêm vẫn gửi kịp; mở lại không cần mật khẩu', async () => {
  slowPut(1500); await add(a, 'Đóng ngay', page('dong')); await quit(a); assert((await shared()).some(p => p.name === 'Đóng ngay'));
  a = await launch('a', { sync: url() }); await synced(a); await syncNow(b); await has(b, 'Đóng ngay');
  assert.deepEqual((await names(a)).sort(), (await names(b)).sort());
});

test('đăng xuất rồi vào lại thì danh sách trở về đủ', async () => {
  const n = (await names(b)).sort();
  await act(a, 'signOut'); await a.w.waitForSelector('#login:not([hidden])'); assert.deepEqual(await names(a), []);
  assert.equal(await connect(a), ''); assert.deepEqual((await names(a)).sort(), n); assert.deepEqual([...a.errors, ...b.errors], []);
});
