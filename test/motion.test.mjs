// Chuyển động: hộp thoại, menu, thông báo, nút bấm; và tắt hết khi Windows tắt hiệu ứng động.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, card, cleanup, launch, localApps, notice, openCard, shot, startWeb, state, stopWeb, title, views } from './hub.mjs';

let x;
before(async () => { await startWeb(); x = await launch('may', { seed: localApps() }); await x.w.emulateMedia({ reducedMotion: 'no-preference' }); });
after(async () => { await cleanup(); await stopWeb(); });

// Chạy một việc trong trang, dừng chuyển động ở giữa rồi cho chạy hết: [độ mờ ở giữa, độ mờ lúc xong]. Không phụ thuộc máy nhanh hay chậm.
const watch = (code, selector) => x.w.evaluate(([code, selector]) => {
  const e = document.querySelector(selector), now = () => getComputedStyle(e).display === 'none' ? 0 : +getComputedStyle(e).opacity;
  now(); new Function(code)(); now();
  const list = document.getAnimations().filter(a => e.contains(a.effect.target));
  for (const a of list) { a.pause(); a.currentTime = 40; }
  const middle = now();
  for (const a of list) a.finish();
  return [middle, now()];
}, [code, selector]);
const smooth = ([middle, end], from, to) => { assert(middle > 0.05 && middle < 0.95, `không chuyển dần từ ${from} sang ${to}: ${middle}`); assert.equal(end, to); };

test('hộp thoại, thông báo và menu mở, đóng êm', async () => {
  smooth(await watch('edit(null)', '#dlg'), 0, 1); smooth(await watch(`document.querySelector('#dlg').close()`, '#dlg'), 1, 0);
  for (const type of ['ok', 'bad', 'info', 'ask']) {
    smooth(await watch(`notice('${type}', 'Tiêu đề', 'Nội dung')`, '#ndlg'), 0, 1); await shot(x, 'tb-' + type);
    smooth(await watch('noticeDone(true)', '#ndlg'), 1, 0);
  }
  smooth(await watch('meMenu(true); document.querySelector("#me").hidden = false', '#memenu'), 0, 1); smooth(await watch('meMenu(false)', '#memenu'), 1, 0);
  await x.w.evaluate(() => { document.querySelector('#me').hidden = true; });
  await card(x, 'Quy trình').locator('summary').click(); await shot(x, 'menu'); await x.w.mouse.click(700, 5);
  await card(x, 'Quy trình').locator('.menu').waitFor({ state: 'hidden' });
});

test('đang đóng hộp thoại vẫn bấm được ngay nút phía sau', async () => {
  await x.w.click('#add'); await x.w.waitForTimeout(300);
  const box = await x.w.locator('#add').boundingBox();
  await x.w.evaluate(() => document.querySelector('#dlg').close());
  await x.w.mouse.click(box.x + 5, box.y + 5); await x.w.waitForSelector('#dlg[open]'); await x.w.click('#cancel');
});

test('nút lún xuống khi bấm; vẽ lại danh sách không thay nút đang bấm', async () => {
  const b = await x.w.locator('#list button').first().elementHandle(), box = await b.boundingBox();
  await x.w.mouse.move(box.x + 20, box.y + 10); await x.w.mouse.down(); await x.w.waitForTimeout(150);
  assert.equal(await b.evaluate(e => getComputedStyle(e).scale), '0.97');
  await act(x, 'check'); await x.w.waitForTimeout(100); assert(await b.evaluate(e => e.isConnected));
  await x.w.mouse.up(); await title(x, 'trang thong-bao'); assert(await b.evaluate(e => e.isConnected && e.classList.contains('on')));
  await x.w.click('.brand'); const tab = await x.w.locator('.tab').first().elementHandle();
  await openCard(x, 'Lịch trực'); await title(x, 'trang lich-truc'); assert(await tab.evaluate(e => e.isConnected && !e.classList.contains('on')));
  assert.deepEqual(await x.w.locator('.tab span').allTextContents(), ['Kho thông báo', 'Lịch trực fanpage']);
});

test('trang ứng dụng chỉ hiện lại sau khi hộp thoại mờ hết', async () => {
  const shown = async () => (await views(x)).filter(v => v.visible).length;
  await x.w.evaluate(() => { notice('info', 'Thử'); }); await x.w.waitForTimeout(300); assert.equal(await shown(), 0);
  await x.w.evaluate(() => noticeDone(true)); assert.equal(await x.w.evaluate(() => getComputedStyle(document.querySelector('#ndlg')).display), 'grid');
  await x.w.waitForTimeout(400); assert.equal(await shown(), 1);
  // hai thông báo liền nhau: trang ứng dụng không chớp lên ở giữa
  await x.w.evaluate(() => { notice('info', 'Một'); }); await x.w.waitForTimeout(300);
  await x.w.evaluate(() => { noticeDone(true); setTimeout(() => notice('info', 'Hai'), 80); }); await x.w.waitForTimeout(400); assert.equal(await shown(), 0);
  await notice(x, 'info'); await x.w.waitForTimeout(400); assert.equal(await shown(), 1);
});

test('Windows tắt hiệu ứng động thì mọi thứ hiện ngay', async () => {
  await x.w.emulateMedia({ reducedMotion: 'reduce' });
  assert.deepEqual(await watch('edit(null)', '#dlg'), [1, 1]); assert.deepEqual(await watch(`document.querySelector('#dlg').close()`, '#dlg'), [0, 0]);
  await state(x, () => !document.getAnimations().length); assert.deepEqual(x.errors, []);
});
