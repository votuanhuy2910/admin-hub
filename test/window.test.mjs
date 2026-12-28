// Cửa sổ Hub: tab, tìm kiếm, thêm/sửa/ẩn/ghim, thay đổi chưa lưu, trang lỗi, thu gọn cột trái. Không cần đăng nhập.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, add, card, cleanup, inPage, launch, localApps, menu, notice, openCard, page, quit, shot, startWeb, state, stopWeb, title, views } from './hub.mjs';

let x;
before(async () => { await startWeb(); x = await launch('may', { seed: localApps() }); });
after(async () => { await cleanup(); await stopWeb(); });

test('mỗi ứng dụng mở thành một tab, chỉ hiện một trang', async () => {
  await state(x, () => /Cả 6 ứng dụng đang hoạt động/.test(document.querySelector('#sum').textContent));
  assert.equal(await card(x, 'About').count(), 0); assert(await x.w.locator('#about').isVisible());
  for (const b of await x.w.locator('#list button').all()) await b.click();
  await title(x, 'trang van-phong-pham');
  const v = await views(x);
  assert.equal(v.length, 6); assert.equal(v.filter(p => p.visible).length, 1);
  assert.equal(await x.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript('typeof hub + typeof require')), 'undefinedundefined');
  for (let n = 5; n >= 0; n--) { await x.w.locator('.tab .x').first().click(); await state(x, n => S.tabs.length === n, n); }
  assert.equal((await views(x)).length, 0);
});

test('tìm không cần dấu; thu gọn cột trái được nhớ', async () => {
  await x.w.fill('#q', 'lich truc'); assert.equal(await x.w.locator('#list button').count(), 1); await x.w.fill('#q', '');
  await x.w.click('#fold'); await state(x, () => S.small && document.body.classList.contains('small'));
  await quit(x); x = await launch('may');
  assert(await x.w.evaluate(() => S.small)); await x.w.click('#fold'); await state(x, () => !S.small);
});

test('thêm, sửa, ghim, ẩn, bỏ', async () => {
  await x.w.click('#add'); await x.w.fill('#form [name=name]', 'Thử'); await x.w.fill('#form [name=url]', 'javascript://x'); await x.w.click('#form .primary');
  assert.match(await notice(x, 'bad'), /https/); await x.w.click('#cancel');
  await add(x, 'Thử', page('thu'));
  await menu(x, 'Thử', 'Ghim'); await state(x, () => document.querySelector('.card h2').textContent === 'Thử');
  await menu(x, 'Quy trình', 'Ẩn'); await state(x, () => document.querySelectorAll('.card').length === 6);
  await menu(x, 'Thử', 'Bỏ khỏi'); await x.w.click('#nno'); assert.equal(await card(x, 'Thử').count(), 1);
  await menu(x, 'Thử', 'Sửa'); assert.equal(await x.w.locator('#form [name=url]').getAttribute('readonly'), null); assert(!await x.w.isVisible('#urlnote'));
  await x.w.fill('#form [name=desc]', 'mô tả mới'); await x.w.click('#form .primary'); await notice(x, 'ok'); await card(x, 'mô tả mới').waitFor();
});

test('hỏi trước khi mất thay đổi chưa lưu; link ngoài ra trình duyệt', async () => {
  await openCard(x, 'Thử'); await title(x, 'trang thu');
  await inPage(x, 'document.querySelector("a").click()'); await x.w.waitForTimeout(400);
  assert.deepEqual(await x.app.evaluate(() => outside), ['https://example.com/']); assert.equal((await views(x))[0].url, page('thu'));
  await inPage(x, 'document.querySelector("button").click(); onbeforeunload = e => e.preventDefault()');
  await x.app.evaluate(() => { answer = 0; });
  await x.w.locator('.tab .x').click(); await x.w.waitForTimeout(400); assert.equal((await views(x)).length, 1);
  await x.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await x.w.waitForTimeout(400);
  assert.equal((await views(x)).length, 1); assert.equal(await x.app.evaluate(() => asked), 2);
  await x.app.evaluate(() => { answer = 1; });
  await x.w.locator('.tab .x').click(); await state(x, () => !S.tabs.length);
});

test('trang không mở được thì báo và thử lại được; mở lại Hub vẫn còn danh sách', async () => {
  await stopWeb(); await openCard(x, 'Thử'); await x.w.waitForSelector('#fail:not([hidden])'); assert.equal((await views(x))[0].visible, false);
  await shot(x, 'loi');
  await startWeb(); await x.w.click('#retry'); await title(x, 'trang thu'); assert(await x.w.locator('#fail').isHidden());
  assert.deepEqual(x.errors, []);
  await quit(x); x = await launch('may');
  assert.equal(await x.w.locator('.card h2').first().textContent(), 'Thử'); assert.equal(await x.w.locator('.card').count(), 6);
  await act(x, 'hide', 'quy-trinh'); await state(x, () => document.querySelectorAll('.card').length === 7);
});

test('Ctrl+K tìm nhanh, kể cả khi đang ở trong một ứng dụng', async () => {
  const visible = async () => (await views(x)).filter(v => v.visible).map(v => v.title).join();
  const press = () => x.app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.find(i => i.accelerator === 'CmdOrCtrl+K').click());
  const picked = () => x.w.locator('#klist [aria-selected=true] span').textContent();
  await openCard(x, 'Thử'); await title(x, 'trang thu');
  await press(); await x.w.waitForSelector('#kdlg[open]'); await x.w.waitForTimeout(200); assert.equal(await visible(), '');
  assert.equal(await x.w.evaluate(() => document.activeElement.id), 'kq'); assert.equal(await picked(), 'Thử'); await shot(x, 'tim-nhanh');
  assert.equal(await x.w.locator('#klist small', { hasText: 'Đang mở' }).count(), 1);
  assert.equal(await x.w.locator('#klist', { hasText: 'Nhật ký' }).count(), 0); // chưa đăng nhập nên không có mục quản trị
  for (const [q, name] of [['vpp', 'Văn phòng phẩm'], ['lich truc', 'Lịch trực'], ['ngành', 'Khám phá'], ['abo', 'About'], ['trang ch', 'Trang chính']]) { await x.w.fill('#kq', q); assert.match(await picked(), new RegExp(name), q); }
  await x.w.fill('#kq', 'zzz'); assert.match(await x.w.textContent('#klist'), /Không tìm thấy/); await x.w.press('#kq', 'Enter'); assert(await x.w.isVisible('#kdlg'));
  await x.w.fill('#kq', ''); const n = await x.w.locator('#klist [role=option]').count();
  await x.w.press('#kq', 'ArrowUp'); assert.equal(await x.w.locator('#k' + (n - 1)).getAttribute('aria-selected'), 'true'); await x.w.press('#kq', 'ArrowDown'); assert.equal(await picked(), 'Thử');
  await x.w.press('#kq', 'Escape'); await x.w.waitForTimeout(400); assert.equal(await visible(), 'trang thu');
  await press(); await x.w.fill('#kq', 'van phong'); await x.w.press('#kq', 'Enter'); await title(x, 'trang van-phong-pham'); await x.w.waitForTimeout(400); assert.equal(await visible(), 'trang van-phong-pham');
  await press(); await press(); await x.w.waitForTimeout(300); assert(!await x.w.isVisible('#kdlg'));
  await x.w.click('.brand'); await x.w.click('#add'); await press(); await x.w.waitForTimeout(200); assert(!await x.w.isVisible('#kdlg')); await x.w.click('#cancel');
  await x.w.click('#fold'); await x.w.click('#find'); await x.w.waitForSelector('#kdlg[open]'); await shot(x, 'tim-nhanh-gon'); await x.w.press('#kq', 'Escape'); await x.w.click('#fold');
  await act(x, 'close', 'van-phong-pham'); await x.w.locator('.tab .x').first().click(); await state(x, () => !S.tabs.length); assert.deepEqual(x.errors, []);
});

test('nền trắng buổi sáng, nền kem buổi chiều, nền tối ban đêm; ứng dụng đang mở đổi theo mà không tải lại', async () => {
  await openCard(x, 'Thử'); await title(x, 'trang thu'); await inPage(x, 'window.giu = 1');
  const ask = code => x.app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(code), code);
  const at = async (h, m = 0) => {
    await x.app.evaluate(({ BrowserWindow }, [h, m]) => {
      globalThis.gio ??= Date.prototype.getHours; Date.prototype.getHours = () => h; Date.prototype.getMinutes = () => m;
      BrowserWindow.getAllWindows()[0].emit('focus');
    }, [h, m]);
    await x.w.waitForTimeout(300);
    const hub = await x.w.evaluate(() => ({ 'rgb(15, 21, 22)': 'tối', 'rgb(250, 251, 251)': 'sáng', 'rgb(251, 244, 232)': 'chiều' })[getComputedStyle(document.body).backgroundColor]);
    return [hub, await ask('matchMedia("(prefers-color-scheme: dark)").matches ? "tối" : "sáng"')];
  };
  for (const [h, m, want] of [[5, 59, 'tối'], [6, 0, 'sáng'], [11, 59, 'sáng'], [12, 0, 'chiều'], [17, 59, 'chiều'], [18, 0, 'tối'], [0, 0, 'tối']]) {
    assert.deepEqual(await at(h, m), [want, want === 'tối' ? 'tối' : 'sáng'], h + ':' + m);
    if (h === 17) await shot(x, 'chieu');
  }
  await shot(x, 'dem');
  assert.equal(await ask('window.giu'), 1);
  await x.app.evaluate(() => { Date.prototype.getHours = globalThis.gio; });
});
