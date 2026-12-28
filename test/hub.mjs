// Mở Hub thật để kiểm tra: mỗi "máy" là một thư mục dữ liệu riêng, các ứng dụng là trang giả trên máy này.
import { _electron } from 'playwright-core';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

const root = path.join(import.meta.dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-hub-test-'));
const exe = process.env.HUB_EXE;
export const file = name => path.join(tmp, name, 'hub.json');
const shots = process.env.HUB_SHOTS; // thư mục lưu ảnh chụp, để trống thì không chụp
export const shot = async (x, name) => { if (shots) { await x.w.waitForTimeout(400); await x.w.screenshot({ path: path.join(shots, name + '.png') }); } };

// Trang giả: /<mã ứng dụng>. Trang nhận vé ở /api/hub-login, đổi lấy quyền rồi hiện mức quyền ở tiêu đề.
let web = null, webPort = 0;
export const page = id => `http://127.0.0.1:${webPort}/${id}`;
export const tickets = [];
export async function startWeb(syncUrl = () => '') {
  web = http.createServer(async (q, r) => {
    let body = '';
    for await (const c of q) body += c;
    r.setHeader('content-type', 'text/html; charset=utf-8');
    if (q.url !== '/api/hub-login') return r.end(`<title>trang ${q.url.slice(1)}</title><button>x</button><a href="https://example.com/">ra ngoài</a>`);
    const ticket = new URLSearchParams(body).get('ticket');
    let d;
    for (const app of ['quy-trinh', 'thong-bao', 'lich-truc', 'knowledge-chat', 'van-phong-pham']) {
      const a = await fetch(syncUrl() + '/api/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app, ticket }) });
      if (a.ok) { d = await a.json(); d.app = app; break; }
    }
    tickets.push(d);
    r.end(`<title>${d ? `${d.app} ${d.user.username} ${d.level}` : 'vé hỏng'}</title>`);
  });
  await new Promise(done => web.listen(webPort, '127.0.0.1', done));
  webPort = web.address().port;
}
export const stopWeb = () => new Promise(done => { web.close(done); web.closeAllConnections(); });
// Danh sách mặc định của Hub, nhưng trỏ tới trang giả
export const localApps = () => JSON.parse(fs.readFileSync(path.join(root, 'src/apps.json'), 'utf8')).map(a => ({ ...a, url: page(a.id) }));

const open = new Set();
// seed: danh sách có sẵn trên máy đã dùng Hub từ trước khi có đăng nhập
export async function launch(name, { seed, sync = 'http://127.0.0.1:1' } = {}) {
  if (seed && !fs.existsSync(file(name))) { fs.mkdirSync(path.dirname(file(name)), { recursive: true }); fs.writeFileSync(file(name), JSON.stringify({ apps: seed })); }
  const app = await _electron.launch({ executablePath: exe || electron, args: [...(exe ? [] : [root]), '--user-data-dir=' + path.dirname(file(name))], colorScheme: null, env: { ...process.env, HUB_SYNC_URL: sync } });
  const w = await app.firstWindow(), x = { app, w, errors: [] };
  open.add(x); app.on('close', () => open.delete(x));
  w.setDefaultTimeout(15000); w.on('pageerror', e => x.errors.push(e.message));
  await w.waitForFunction(() => typeof S !== 'undefined' && S && document.querySelector('#splash').classList.contains('gone'));
  await app.evaluate(({ dialog, shell }) => {
    globalThis.asked = 0; globalThis.answer = 1; globalThis.outside = [];
    dialog.showMessageBoxSync = () => (asked++, answer); // 0: Ở lại, 1: Vẫn rời đi
    shell.openExternal = async u => { outside.push(u); };
  });
  return x;
}
export async function cleanup() {
  await Promise.all([...open].map(x => x.app.close().catch(() => {})));
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Windows còn giữ file: thư mục tạm, để hệ thống dọn */ }
}
export async function quit(x) {
  const closed = x.app.waitForEvent('close');
  await x.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {});
  await closed;
}

/* thao tác thường dùng */
export const state = (x, fn, arg) => x.w.waitForFunction(fn, arg);
export const names = x => x.w.evaluate(() => S.apps.map(a => a.name));
export const act = (x, name, arg) => x.w.evaluate(([n, a]) => window.act ? window.act(n, a) : hub.do(n, a), [name, arg]);
export const card = (x, name) => x.w.locator('.card', { hasText: name });
export const openCard = (x, name) => card(x, name).getByText('Mở', { exact: true }).click();
export const menu = async (x, name, item) => { await card(x, name).locator('summary').click(); await card(x, name).locator('.menu button', { hasText: item }).click(); };
// Đợi thông báo giữa trang, đóng nó lại, trả về nội dung
export async function notice(x, type) {
  await x.w.waitForSelector(`#ndlg[data-type=${type}][open]`);
  return x.w.evaluate(() => { const t = document.querySelector('#nh').textContent + ' ' + document.querySelector('#nt').textContent; noticeDone?.(true); return t; });
}
export const add = async (x, name, url) => { await x.w.click('#add'); await x.w.fill('#form [name=name]', name); await x.w.fill('#form [name=url]', url); await x.w.click('#form .primary'); await notice(x, 'ok'); };
// Đăng nhập ở trang đăng nhập; trả về câu báo lỗi, '' khi vào được
export async function signIn(x, username, password) {
  await x.w.fill('#luser', username); await x.w.fill('#lpass', password); await x.w.click('#go');
  await state(x, () => !document.querySelector('#go').disabled);
  return x.w.textContent('#lerr');
}
export const syncNow = async x => { await act(x, 'syncNow'); await x.w.waitForTimeout(300); await state(x, () => S.sync.state !== 'busy'); };
// Các trang ứng dụng đang mở trong cửa sổ
export const views = x => x.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.map(v => ({ url: v.webContents.getURL(), title: v.webContents.getTitle(), visible: v.getVisible() })));
export const inPage = (x, code) => x.app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(code + ';0', true), code);
export async function title(x, want) {
  for (let i = 0; i < 60; i++) { const v = await views(x); if (v.some(p => p.title === want)) return; await x.w.waitForTimeout(150); }
  throw new Error(`Không thấy trang "${want}": ` + JSON.stringify(await views(x)));
}
