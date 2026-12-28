// Cửa sổ chính: phần khung (danh sách, tab) là shell.html; mỗi ứng dụng là một WebContentsView riêng.
const { app, BrowserWindow, WebContentsView, Menu, dialog, ipcMain, nativeTheme, net, safeStorage, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');
const { clean, merge, same, firstBase, goodUrl } = require('./merge.js');
const DEFAULT_APPS = clean(require('./apps.json'));
// Mục cố định ở cột trái: không nằm trong danh sách ứng dụng nên không có ô, không ẩn, không đồng bộ.
const ABOUT = { id: 'about', name: 'About', url: 'https://portfolio-vth.vercel.app/', repo: 'https://github.com/votuanhuy2910/portfolio' };

const TOP = 48, side = () => config.small ? 64 : 248; // bề rộng cột trái, khớp với shell.css
let win, config, active = null, quitting = false;
let update = '', installing = false; // update: phiên bản mới đã tải xong, chờ cài
let downloading = ''; // chữ hiện ở cột trái trong lúc tải bản mới
const views = new Map(); // id -> { view, state: 'loading' | 'ready' | 'error', error }
const status = {};       // id -> 'ok' | 'down' | 'checking'

/* ---------- cấu hình ---------- */
const file = () => path.join(app.getPath('userData'), 'hub.json');
function loadConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!Array.isArray(c.apps)) throw new Error('apps');
    return { bounds: c.bounds, maximized: !!c.maximized, tried: c.tried, gate: !!c.gate, small: !!c.small,
      sync: c.sync?.url && c.sync.secret ? { ...c.sync, user: c.sync.user || OWNER } : null, apps: clean(c.apps) };
  } catch (e) {
    if (e.code !== 'ENOENT') { try { fs.copyFileSync(file(), file() + '.loi-' + Date.now()); } catch { /* giữ mặc định */ } }
    return { sync: null, gate: true, apps: [] };
  }
}
function saveConfig() {
  const tmp = file() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
  fs.renameSync(tmp, file());
}
const find = id => id === ABOUT.id ? ABOUT : config.apps.find(a => a.id === id);

/* ---------- gửi trạng thái ra giao diện ---------- */
function push() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('state', {
    version: app.getVersion(), phase, apps: config.apps, active, status, update, downloading, small: !!config.small,
    sync: { on: !!config.sync, state: syncState, at: syncAt, user: config.sync?.user, links: config.sync?.links }, gate: gated(), admin: !gated() && !isUser(),
    tabs: [...views].map(([id, v]) => ({ id, name: (find(id) || v.app).name, state: v.state, error: v.error })),
  });
}
let modal = false; // đang mở hộp thoại: giấu trang ứng dụng, nếu không nó che mất hộp thoại
function layout() {
  if (!win || win.isDestroyed()) return;
  const { width, height } = win.getContentBounds(), x = side();
  for (const [id, v] of views) {
    v.view.setBounds({ x, y: TOP, width: Math.max(0, width - x), height: Math.max(0, height - TOP) });
    v.view.setVisible(id === active && v.state !== 'error' && !modal);
  }
}
function show(id) {
  active = id && views.has(id) ? id : null;
  layout();
  if (active) views.get(active).view.webContents.focus(); else win.webContents.focus();
  push();
}

/* ---------- tab ứng dụng ---------- */
const external = u => { if (/^(https?|mailto|tel):/i.test(u)) shell.openExternal(u); };
const sameOrigin = (a, b) => { try { return new URL(a).origin === new URL(b).origin; } catch { return false; } };
const webPreferences = () => ({ partition: partition(), sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true });

// Trang web chỉ được chép vào bộ nhớ tạm và xem toàn màn hình; không camera, vị trí, thông báo.
const ALLOW = new Set(['clipboard-sanitized-write', 'fullscreen']);
function limit(s) {
  s.setPermissionRequestHandler((wc, p, cb) => cb(ALLOW.has(p)));
  s.setPermissionCheckHandler((wc, p) => ALLOW.has(p));
}
function guard(wc, home, prefs) {
  // Trang cùng ứng dụng hoặc file xem trước thì mở cửa sổ con để giữ đăng nhập; còn lại ra trình duyệt.
  wc.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank' || url.startsWith('blob:') || sameOrigin(url, home)) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'), webPreferences: prefs } };
    }
    external(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', w => guard(w.webContents, home, prefs));
  wc.on('will-navigate', e => {
    if (sameOrigin(e.url, home) || e.url.startsWith('blob:')) return;
    e.preventDefault(); external(e.url);
  });
}

function openApp(id) {
  const a = find(id);
  if (!a || gated()) return;
  if (views.has(id)) return show(id);
  const prefs = webPreferences();
  limit(session.fromPartition(prefs.partition));
  const view = new WebContentsView({ webPreferences: prefs });
  const wc = view.webContents, v = { view, app: a, state: 'loading', error: '' };
  views.set(id, v);
  view.setBackgroundColor('#ffffff');
  guard(wc, a.url, prefs);
  const set = (state, error = '') => { v.state = state; v.error = error; layout(); push(); };
  wc.on('did-start-loading', () => { if (v.state !== 'loading') set('loading'); });
  wc.on('did-stop-loading', () => { if (v.state === 'loading') set('ready'); });
  wc.on('did-fail-load', (e, code, desc, url, main) => { if (main && code !== -3) set('error', desc); });
  wc.on('render-process-gone', (e, d) => { if (d.reason !== 'clean-exit') set('error', d.reason); });
  wc.on('will-prevent-unload', e => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Ở lại', 'Vẫn rời đi'], defaultId: 0, cancelId: 0, noLink: true,
      title: a.name, message: a.name + ' còn thay đổi chưa lưu xong.', detail: 'Rời đi lúc này có thể mất thay đổi vừa rồi.',
    });
    if (r === 1) e.preventDefault(); else { quitting = installing = false; tabsDone?.(false); }
  });
  wc.on('destroyed', () => {
    views.delete(id);
    if (win.isDestroyed()) return;
    win.contentView.removeChildView(view);
    if (!views.size) tabsDone?.(true);
    if (quitting) { if (!views.size) finish(); return; }
    if (active === id) show([...views.keys()].pop() || null); else push();
  });
  win.contentView.addChildView(view);
  launch(a, v);
  show(id);
}
// Ứng dụng nối với Hub nhận một vé dùng một lần rồi tự tạo phiên; ứng dụng khác thì mở thẳng.
async function launch(a, v) {
  const s = config.sync, wc = v.view.webContents;
  let url = a.url, options;
  if (s?.links?.sso.includes(a.id)) {
    try {
      const { ticket } = await call(s.url, credentials(s), 'ticket', 'POST', { app: a.id });
      url = new URL('/api/hub-login', home(a.id) || a.url).href; // vé chỉ gửi tới địa chỉ do máy chủ của Hub quy định
      options = { postData: [{ type: 'rawData', bytes: Buffer.from('ticket=' + encodeURIComponent(ticket)) }], extraHeaders: 'Content-Type: application/x-www-form-urlencoded' };
    } catch (e) {
      if (views.get(a.id) !== v) return;
      v.state = 'error'; v.error = NO_TICKET[e.message] || 'Chưa lấy được quyền mở ứng dụng từ máy chủ của Hub.'; layout(); push();
      if (e.message !== 'offline') sync(); // hết phiên hoặc bị thu quyền: cập nhật lại ngay
      return;
    }
  }
  if (views.get(a.id) === v && !wc.isDestroyed()) wc.loadURL(url, options).catch(() => { /* đã xử lý ở did-fail-load */ });
}
const home = id => config.sync?.links?.homes?.[id]; // chỉ ứng dụng đã nối đăng nhập mới có
const NO_TICKET = { forbidden: 'Bạn chưa được giao ứng dụng này.', session: 'Phiên đăng nhập Hub đã hết.', password: 'Cần đăng nhập lại Hub.', offline: 'Không kết nối được máy chủ của Hub.' };
// Mọi tab đã đóng: cài bản mới rồi mở lại Hub, hoặc thoát hẳn.
// Vừa đổi danh sách rồi đóng ngay thì chờ gửi xong, tối đa 4 giây; chưa kịp thì lần mở sau gửi tiếp.
async function finish() {
  if (syncJob) { win.hide(); await Promise.race([syncJob, new Promise(r => setTimeout(r, 4000))]); }
  if (win.isDestroyed()) return;
  if (installing) autoUpdater.quitAndInstall(true, true); else win.destroy();
}
function closeAll() { quitting = true; for (const id of [...views.keys()]) closeApp(id); }
const closeApp = id => views.get(id)?.view.webContents.close({ waitForBeforeUnload: true });
function reload(id) {
  const v = views.get(id);
  if (!v) return;
  if (v.state === 'error') { v.state = 'loading'; layout(); push(); launch(find(id) || v.app, v); }
  else v.view.webContents.reloadIgnoringCache();
}

/* ---------- kiểm tra truy cập ---------- */
async function check(id) {
  const a = find(id);
  if (!a) return;
  status[id] = 'checking'; push();
  try {
    const r = await net.fetch(a.url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15000) });
    status[id] = r.status < 400 || r.status === 401 || r.status === 403 ? 'ok' : 'down';
    r.body?.cancel().catch(() => {});
  } catch { status[id] = 'down'; }
  push();
}
const checkAll = () => Promise.all([...config.apps.filter(a => !a.hidden), ABOUT].map(a => check(a.id)));

/* ---------- đăng nhập và đồng bộ ----------
   config.sync = { url, secret, token, user, base, pins, links }
     secret: mật khẩu của chủ Hub, hoặc mã phiên (token = true) của tài khoản; đã mã hóa bằng tài khoản Windows
     user:   { username, name, role, owner }; role: 'user' | 'admin' | 'super'; 'user' chỉ xem được ứng dụng được giao, ghim lưu riêng ở pins
     base:   danh sách ở lần đồng bộ trước (chỉ admin)
     links:  ứng dụng nào nối đăng nhập với Hub, có mức quyền, chỉ dành cho quản trị (LINKS ở sync/lib/hub.js)
   config.gate = true: phải đăng nhập mới dùng được Hub. Máy đã dùng từ trước 1.3 mà chưa bật đồng bộ thì không bị chặn. */
const SYNC_URL = process.env.HUB_SYNC_URL || 'https://admin-hub-sync.vercel.app'; // biến môi trường chỉ để chạy thử
const OWNER = { username: '', name: 'Chủ Hub', role: 'super', owner: true };
let syncState = '', syncAt = 0, syncJob = null, syncAgain = false; // syncState: '' | busy | ok | mã lỗi
class SyncError extends Error {}
const CODES = new Set(['password', 'setup', 'login', 'locked', 'inactive', 'session', 'forbidden', 'exists', 'gone', 'self', 'username', 'weak', 'rank']);
const isUser = () => config.sync?.user.role === 'user';
const gated = () => !config.sync && !!config.gate;
// Mỗi tài khoản có kho đăng nhập web riêng, để người dùng chung máy không mở được phiên của nhau.
const partition = () => 'persist:apps' + (config.sync?.user.username ? '-' + config.sync.user.username : '');

const owner = password => ({ 'x-app-password': encodeURIComponent(password) });
function credentials(s) {
  try {
    const v = safeStorage.decryptString(Buffer.from(s.secret, 'base64'));
    return s.token ? { authorization: 'Bearer ' + v } : owner(v);
  } catch { throw new SyncError(s.token ? 'session' : 'password'); }
}
async function call(url, headers, path, method = 'GET', body) {
  let r, d;
  try {
    r = await net.fetch(url + '/api/' + path, {
      method, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { ...headers, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body),
    });
  } catch { throw new SyncError('offline'); }
  try { d = await r.json(); } catch { d = null; }
  if (d && (r.ok || d.error === 'conflict')) return d;
  throw new SyncError(CODES.has(d?.error) ? d.error : r.status >= 500 ? 'offline' : 'address');
}
async function callApps(s, headers, body) {
  const d = await call(s.url, headers, 'apps', body ? 'PUT' : 'GET', body);
  if (!Number.isInteger(d.version)) throw new SyncError('address');
  return d;
}
function applyApps(next) {
  const old = config.apps;
  config.apps = next;
  for (const o of old) { // ứng dụng bị bỏ hoặc đổi địa chỉ ở máy khác: đóng tab cũ (vẫn hỏi nếu còn thay đổi chưa lưu)
    const n = find(o.id);
    if (!n) delete status[o.id];
    if (!n || n.url !== o.url) closeApp(o.id);
  }
  for (const n of next) if (!n.hidden && old.find(o => o.id === n.id)?.url !== n.url) check(n.id);
}
async function syncOnce(s) {
  const headers = credentials(s);
  let got = await callApps(s, headers);
  for (let i = 0; i < 5; i++) {
    if (config.sync !== s) return; // vừa đăng xuất hoặc đổi tài khoản
    const remote = clean(got.apps), me = got.me || OWNER, was = s.user.role;
    s.user = me; s.links = got.links || s.links;
    if (me.role === 'user') { // chỉ nhận danh sách được giao, không gửi gì lên
      s.base = null; s.pins ||= [];
      const next = remote.map(a => ({ ...a, pinned: s.pins.includes(a.id) }));
      if (!same(next, config.apps)) applyApps(next);
      return saveConfig();
    }
    let next;
    if (was === 'user') next = structuredClone(remote); // vừa được nâng lên admin: bản đang có chỉ là một phần
    else {
      const local = clean(config.apps);
      // got.apps = null: chưa máy nào gửi danh sách, máy này gửi trước.
      next = got.apps ? merge(s.base || firstBase(local, remote, DEFAULT_APPS), local, remote) : local.length ? local : structuredClone(DEFAULT_APPS);
    }
    if (got.apps) s.base = remote;
    if (!same(next, config.apps)) applyApps(next);
    saveConfig();
    if (got.apps && same(next, remote)) return;
    const sent = structuredClone(next);
    got = await callApps(s, headers, { version: got.version, apps: sent });
    if (got.error !== 'conflict') { if (config.sync === s) { s.base = sent; saveConfig(); } return; }
  }
  throw new SyncError('offline');
}
function sync() {
  if (!config.sync) return Promise.resolve();
  if (syncJob) { syncAgain = true; return syncJob; }
  syncJob = (async () => {
    do {
      syncAgain = false;
      const s = config.sync;
      if (!s) break;
      syncState = 'busy'; push();
      try { await syncOnce(s); syncState = 'ok'; syncAt = Date.now(); }
      catch (e) {
        if (!(e instanceof SyncError)) console.error('sync', e);
        syncState = e instanceof SyncError ? e.message : 'offline';
        // Phiên hết hạn, tài khoản bị khóa hoặc xóa: về màn hình đăng nhập.
        if (syncState === 'session' && config.sync === s) { closeTabs(); signedOut(); syncState = 'session'; break; }
      }
    } while (syncAgain);
    syncJob = null;
    if (!config.sync && syncState !== 'session') syncState = '';
    push();
  })();
  return syncJob;
}
function signedOut() {
  config.sync = null; config.gate = true; config.apps = [];
  for (const k of Object.keys(status)) if (k !== ABOUT.id) delete status[k];
  syncState = ''; saveConfig(); push();
}
// Đóng hết tab; trả về false nếu người dùng chọn ở lại vì còn thay đổi chưa lưu.
let tabsDone = null;
function closeTabs() {
  if (!views.size) return Promise.resolve(true);
  return new Promise(done => { tabsDone = ok => { tabsDone = null; done(ok); }; for (const id of [...views.keys()]) closeApp(id); });
}
async function signIn(d) {
  const u = goodUrl(text(d?.url, 500) || config.sync?.url || SYNC_URL), x = u && new URL(u);
  const username = text(d?.username, 80).toLowerCase(), password = String(d?.password ?? '').slice(0, 200);
  if (!x || (x.protocol !== 'https:' && x.hostname !== '127.0.0.1')) return 'url';
  if (!password) return username ? 'login' : 'password';
  if (!safeStorage.isEncryptionAvailable()) return 'store';
  const url = x.origin;
  let secret = password, user = OWNER;
  try {
    if (username) ({ token: secret, user } = await call(url, {}, 'login', 'POST', { username, password }));
    else await callApps({ url }, owner(password));
  } catch (e) { return e.message; }
  const old = config.sync, again = old?.url === url && old.user.username === user.username;
  if (username && !again && !await closeTabs()) return 'tabs'; // đổi tài khoản thì đổi kho đăng nhập web
  config.sync = { url, secret: safeStorage.encryptString(secret).toString('base64'), token: !!username, user, base: again ? old.base : null, pins: again ? old.pins : [] };
  config.gate = true;
  saveConfig(); await sync();
  return syncState === 'ok' ? '' : syncState;
}
async function signOut() {
  const s = config.sync;
  if (!s) return;
  if (!await closeTabs() || config.sync !== s) return;
  if (s.token) try { call(s.url, credentials(s), 'login', 'DELETE').catch(() => {}); } catch { /* không giải mã được thì bỏ qua */ }
  signedOut();
}
// Gọi API quản lý người dùng; trả về { error } hoặc kết quả.
async function manage(path, method, body) {
  if (!config.sync || isUser()) return { error: 'forbidden' };
  try { return await call(config.sync.url, credentials(config.sync), path, method, body); } catch (e) { return { error: e.message }; }
}
// Mọi thay đổi danh sách ở máy này: lưu, vẽ lại, gửi đi.
function changed() { saveConfig(); push(); sync(); }

/* ---------- tự cập nhật từ GitHub Releases ----------
   Chỉ kiểm tra lúc mở Hub. Tải ngầm; nếu bạn chưa mở ứng dụng nào thì tự cài rồi mở lại Hub.
   Đang dùng dở thì hiện nút cập nhật, và tự cài khi đóng Hub. */
function watchUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.on('update-available', i => { downloading = `Đang tải bản ${i.version}…`; push(); });
  autoUpdater.on('update-downloaded', async i => {
    update = i.version; downloading = ''; push();
    // Mỗi phiên bản chỉ tự cài một lần: nếu cài hỏng thì còn nút bấm, không lặp mở/đóng mãi.
    if (config.tried === update) return;
    const typing = await win.webContents.executeJavaScript("!!document.querySelector('dialog[open]') || [...document.querySelectorAll('#q,#lform input')].some(i => i.value)").catch(() => true);
    if (typing || views.size || installing || quitting || win.isDestroyed()) return;
    config.tried = update; saveConfig();
    installing = true; finish();
  });
  autoUpdater.on('error', e => {
    console.error('update', e.message);
    downloading = '';
    if (installing && !win.isDestroyed()) { installing = quitting = false; win.show(); }
    push();
  });
  autoUpdater.checkForUpdates().catch(() => { /* mất mạng: lần mở sau thử lại */ });
}

/* ---------- lệnh từ giao diện ---------- */
const text = (v, n) => String(v ?? '').trim().slice(0, n);
const ADMIN_ONLY = new Set(['hide', 'save', 'remove', 'code', 'users', 'log', 'userPassword', 'saveUser', 'removeUser']);
const actions = {
  ready: () => push(),
  side: () => { config.small = !config.small; saveConfig(); layout(); push(); }, // thu gọn hoặc mở rộng cột trái, nhớ riêng ở máy này
  open: id => openApp(id),
  home: () => show(null),
  close: id => closeApp(id),
  reload: id => reload(id),
  browser: id => { const a = find(id); if (a) external(a.url); },
  code: id => { const a = find(id); if (a?.repo) external(a.repo); },
  check: () => { checkAll(); },
  update: () => { if (!update) return; installing = true; if (views.size) closeAll(); else finish(); },
  pin: id => {
    const a = find(id), s = config.sync;
    if (a && isUser()) { a.pinned = !a.pinned; s.pins = config.apps.filter(x => x.pinned).map(x => x.id); saveConfig(); push(); return; }
    if (a) { a.pinned = !a.pinned; changed(); }
  },
  hide: id => { const a = find(id); if (a) { a.hidden = !a.hidden; if (a.hidden) closeApp(id); changed(); } },
  save: d => {
    const url = goodUrl(text(d?.url, 2000)), name = text(d?.name, 80);
    const repo = text(d?.repo, 2000);
    if (!name) return 'Hãy nhập tên ứng dụng.';
    if (!url) return 'Địa chỉ web phải bắt đầu bằng https://';
    if (repo && !goodUrl(repo)) return 'Link mã nguồn không đúng.';
    let a = d.id && find(d.id);
    if (d.id && !a) return 'Ứng dụng này không còn trong danh sách.';
    if (a && home(a.id) && a.url !== url && !sameOrigin(url, home(a.id))) return 'Ứng dụng này dùng đăng nhập chung nên không đổi được địa chỉ web.';
    if (!a) { a = { id: 'app-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), pinned: false, hidden: false }; config.apps.push(a); }
    const moved = a.url && a.url !== url;
    Object.assign(a, { name, url, repo, desc: text(d.desc, 200) });
    changed(); check(a.id);
    if (moved) closeApp(a.id);
    return '';
  },
  remove: id => {
    if (id === ABOUT.id || !find(id)) return;
    closeApp(id); config.apps = config.apps.filter(x => x.id !== id); delete status[id]; changed();
  },
  syncNow: () => { sync(); },
  modal: on => {
    const was = modal; modal = !!on; layout();
    if (was && !modal && active) views.get(active).view.webContents.focus(); // gõ tiếp được ngay trong ứng dụng
  },
  signOutCheck: async () => { if (isUser()) return false; await sync(); return syncState !== 'ok'; }, // true: còn thay đổi chưa gửi
  signOut: () => signOut(),
  // Trả về '' khi được, hoặc mã lỗi để giao diện giải thích.
  signIn: d => signIn(d),
  changePassword: async d => {
    const s = config.sync;
    if (!s?.token) return 'login';
    if (isUser()) return 'forbidden';
    try { await call(s.url, credentials(s), 'login', 'PUT', { password: String(d?.password ?? ''), next: String(d?.next ?? '') }); return ''; } catch (e) { return e.message; }
  },
  users: () => manage('users'),
  log: d => {
    if (!config.sync?.user.owner) return { error: 'forbidden' };
    return manage('log?' + new URLSearchParams({ kind: text(d?.kind, 10), ...(d?.before && { before: text(d.before, 12) }) }));
  },
  userPassword: name => manage('users?password=' + encodeURIComponent(text(name, 80))),
  saveUser: async d => {
    const r = await manage('users', d.create ? 'POST' : 'PUT', { username: text(d.username, 80), name: text(d.name, 80), role: d.role, apps: d.apps, active: d.active, password: d.password || undefined });
    return r.error || '';
  },
  removeUser: async d => (await manage('users?username=' + encodeURIComponent(text(d?.username, 80)), 'DELETE')).error || '',
};
ipcMain.handle('do', (e, name, arg) => {
  if (e.sender !== win?.webContents || !Object.hasOwn(actions, name)) return;
  if (ADMIN_ONLY.has(name) && (gated() || isUser())) return 'Tài khoản này không có quyền làm việc đó.';
  return actions[name](arg);
});

/* ---------- phím tắt ---------- */
function buildMenu() {
  const wc = () => (active ? views.get(active)?.view.webContents : win.webContents);
  const zoom = d => () => { const w = wc(); if (w) w.setZoomLevel(d === 0 ? 0 : Math.max(-3, Math.min(4, w.getZoomLevel() + d))); };
  const step = d => () => { const k = [null, ...views.keys()]; show(k[(k.indexOf(active) + d + k.length) % k.length]); };
  const item = (label, accelerator, click) => ({ label, accelerator, click });
  Menu.setApplicationMenu(Menu.buildFromTemplate([{
    label: 'Hub', submenu: [
      item('Trang chính', 'CmdOrCtrl+H', () => show(null)),
      item('Tìm nhanh', 'CmdOrCtrl+K', () => { if (!gated()) { win.webContents.focus(); win.webContents.send('find'); } }),
      item('Thu gọn cột trái', 'CmdOrCtrl+B', () => { if (!gated()) actions.side(); }),
      item('Tải lại', 'F5', () => active && reload(active)),
      item('Tải lại', 'CmdOrCtrl+R', () => active && reload(active)),
      item('Đóng tab', 'CmdOrCtrl+W', () => active && closeApp(active)),
      item('Tab sau', 'Ctrl+Tab', step(1)), item('Tab trước', 'Ctrl+Shift+Tab', step(-1)),
      item('Phóng to', 'CmdOrCtrl+=', zoom(0.5)), item('Phóng to', 'CmdOrCtrl+Plus', zoom(0.5)),
      item('Thu nhỏ', 'CmdOrCtrl+-', zoom(-0.5)), item('Cỡ gốc', 'CmdOrCtrl+0', zoom(0)),
    ],
  }, { label: 'Sửa', role: 'editMenu' }]));
}

/* ---------- khởi động ---------- */
// Nền sáng buổi sáng, nền kem ấm buổi chiều, nền tối ban đêm theo giờ của máy, không theo cài đặt của Windows.
// Các ứng dụng mở trong Hub chỉ biết sáng hoặc tối (prefers-color-scheme): buổi chiều vẫn là sáng.
const DAY = [6, 12, 18]; // sáng từ 6:00, chiều từ 12:00 (khớp lời chào ở welcome.js), tối từ 18:00
const BACK = { sang: '#fafbfb', chieu: '#fbf4e8', toi: '#0f1516' }; // khớp với --bg ở shell.css
let phase = '';
function daylight() {
  const h = new Date().getHours(), now = h < DAY[0] || h >= DAY[2] ? 'toi' : h < DAY[1] ? 'sang' : 'chieu';
  if (phase === now) return;
  phase = now;
  nativeTheme.themeSource = now === 'toi' ? 'dark' : 'light';
  if (win) { win.setBackgroundColor(BACK[now]); push(); }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    app.setAppUserModelId('vn.edu.ueh.adminhub');
    config = loadConfig();
    limit(session.defaultSession);
    daylight();
    const b = config.bounds || {};
    win = new BrowserWindow({
      width: b.width || 1360, height: b.height || 860, minWidth: 900, minHeight: 560,
      title: 'UEH Admin Hub', icon: path.join(__dirname, 'icon.png'), backgroundColor: BACK[phase], show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
    });
    buildMenu();
    win.setMenuBarVisibility(false);
    if (config.maximized) win.maximize();
    win.once('ready-to-show', () => win.show());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.on('resize', layout);
    win.on('focus', () => { daylight(); if (Date.now() - syncAt > 60000) sync(); });
    win.on('close', e => {
      config.bounds = win.getNormalBounds(); config.maximized = win.isMaximized(); saveConfig();
      if (installing || (!views.size && !syncJob)) return;
      // Đóng từng tab trước để ứng dụng kịp báo nếu còn thay đổi chưa lưu.
      e.preventDefault(); if (views.size) closeAll(); else finish();
    });
    win.loadFile(path.join(__dirname, 'shell.html'));
    watchUpdates();
    checkAll(); sync();
    setInterval(daylight, 30 * 1000); // hỏi giờ đều đặn thay vì hẹn giờ, để máy ngủ dậy hoặc chỉnh giờ vẫn đúng
    setInterval(() => { checkAll(); sync(); }, 10 * 60 * 1000);
  });
  app.on('window-all-closed', () => app.quit());
}
