// Cửa sổ chính: phần khung (danh sách, tab) là shell.html; mỗi ứng dụng là một WebContentsView riêng.
const { app, BrowserWindow, WebContentsView, Menu, dialog, ipcMain, net, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');
const DEFAULT_APPS = require('./apps.json');

const SIDE = 248, TOP = 48;
let win, config, active = null, quitting = false;
let update = '', installing = false; // update: phiên bản mới đã tải xong, chờ cài
const views = new Map(); // id -> { view, state: 'loading' | 'ready' | 'error', error }
const status = {};       // id -> 'ok' | 'down' | 'checking'

/* ---------- cấu hình ---------- */
const file = () => path.join(app.getPath('userData'), 'hub.json');
const goodUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };
function loadConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!Array.isArray(c.apps)) throw new Error('apps');
    return { bounds: c.bounds, maximized: !!c.maximized, apps: c.apps.filter(a => a && a.id && a.name && goodUrl(a.url)) };
  } catch (e) {
    if (e.code !== 'ENOENT') { try { fs.copyFileSync(file(), file() + '.loi-' + Date.now()); } catch { /* giữ mặc định */ } }
    return { apps: structuredClone(DEFAULT_APPS) };
  }
}
function saveConfig() {
  const tmp = file() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
  fs.renameSync(tmp, file());
}
const find = id => config.apps.find(a => a.id === id);

/* ---------- gửi trạng thái ra giao diện ---------- */
function push() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('state', {
    version: app.getVersion(), apps: config.apps, active, status, update,
    tabs: [...views].map(([id, v]) => ({ id, state: v.state, error: v.error })),
  });
}
function layout() {
  if (!win || win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  for (const [id, v] of views) {
    v.view.setBounds({ x: SIDE, y: TOP, width: Math.max(0, width - SIDE), height: Math.max(0, height - TOP) });
    v.view.setVisible(id === active && v.state !== 'error');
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
const webPreferences = { partition: 'persist:apps', sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true };

function guard(wc, home) {
  // Trang cùng ứng dụng hoặc file xem trước thì mở cửa sổ con để giữ đăng nhập; còn lại ra trình duyệt.
  wc.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank' || url.startsWith('blob:') || sameOrigin(url, home)) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'), webPreferences } };
    }
    external(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', w => guard(w.webContents, home));
  wc.on('will-navigate', e => {
    if (sameOrigin(e.url, home) || e.url.startsWith('blob:')) return;
    e.preventDefault(); external(e.url);
  });
}

function openApp(id) {
  const a = find(id);
  if (!a) return;
  if (views.has(id)) return show(id);
  const view = new WebContentsView({ webPreferences });
  const wc = view.webContents, v = { view, state: 'loading', error: '' };
  views.set(id, v);
  view.setBackgroundColor('#ffffff');
  guard(wc, a.url);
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
    if (r === 1) e.preventDefault(); else quitting = installing = false;
  });
  wc.on('destroyed', () => {
    views.delete(id);
    if (win.isDestroyed()) return;
    win.contentView.removeChildView(view);
    if (quitting) { if (!views.size) finish(); return; }
    if (active === id) show([...views.keys()].pop() || null); else push();
  });
  win.contentView.addChildView(view);
  wc.loadURL(a.url).catch(() => { /* đã xử lý ở did-fail-load */ });
  show(id);
}
// Mọi tab đã đóng: cài bản mới rồi mở lại Hub, hoặc thoát hẳn.
function finish() { if (installing) autoUpdater.quitAndInstall(true, true); else win.destroy(); }
function closeAll() { quitting = true; for (const id of [...views.keys()]) closeApp(id); }
const closeApp = id => views.get(id)?.view.webContents.close({ waitForBeforeUnload: true });
function reload(id) {
  const v = views.get(id);
  if (!v) return;
  if (v.state === 'error') { v.state = 'loading'; v.view.webContents.loadURL(find(id).url).catch(() => {}); layout(); push(); }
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
const checkAll = () => Promise.all(config.apps.filter(a => !a.hidden).map(a => check(a.id)));

/* ---------- tự cập nhật từ GitHub Releases ----------
   Chỉ kiểm tra lúc mở Hub. Tải ngầm; cài khi bấm nút cập nhật, hoặc tự cài khi đóng Hub. */
function watchUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.on('update-downloaded', i => { update = i.version; push(); });
  autoUpdater.on('error', e => console.error('update', e.message));
  autoUpdater.checkForUpdates().catch(() => { /* mất mạng: lần mở sau thử lại */ });
}

/* ---------- lệnh từ giao diện ---------- */
const text = (v, n) => String(v ?? '').trim().slice(0, n);
const actions = {
  ready: () => push(),
  open: id => openApp(id),
  home: () => show(null),
  close: id => closeApp(id),
  reload: id => reload(id),
  browser: id => { const a = find(id); if (a) external(a.url); },
  code: id => { const a = find(id); if (a?.repo) external(a.repo); },
  check: () => { checkAll(); },
  update: () => { if (!update) return; installing = true; if (views.size) closeAll(); else finish(); },
  pin: id => { const a = find(id); if (a) { a.pinned = !a.pinned; saveConfig(); push(); } },
  hide: id => { const a = find(id); if (a) { a.hidden = !a.hidden; if (a.hidden) closeApp(id); saveConfig(); push(); } },
  save: d => {
    const url = goodUrl(text(d?.url, 2000)), name = text(d?.name, 80);
    const repo = text(d?.repo, 2000);
    if (!name) return 'Hãy nhập tên ứng dụng.';
    if (!url) return 'Địa chỉ web phải bắt đầu bằng https://';
    if (repo && !goodUrl(repo)) return 'Link mã nguồn không đúng.';
    let a = d.id && find(d.id);
    if (d.id && !a) return 'Ứng dụng này không còn trong danh sách.';
    if (!a) { a = { id: 'app-' + Date.now().toString(36) }; config.apps.push(a); }
    const moved = a.url && a.url !== url;
    Object.assign(a, { name, url, repo, desc: text(d.desc, 200) });
    saveConfig(); push(); check(a.id);
    if (moved) closeApp(a.id);
    return '';
  },
  remove: id => {
    const a = find(id);
    if (!a) return;
    const r = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['Hủy', 'Bỏ khỏi Hub'], defaultId: 0, cancelId: 0, noLink: true, title: 'Bỏ ứng dụng',
      message: `Bỏ “${a.name}” khỏi Hub?`, detail: 'Trang web và dữ liệu của ứng dụng vẫn còn nguyên. Bạn có thể thêm lại bằng link.',
    });
    if (r !== 1) return;
    closeApp(id); config.apps = config.apps.filter(x => x.id !== id); delete status[id]; saveConfig(); push();
  },
};
ipcMain.handle('do', (e, name, arg) => {
  if (e.sender !== win?.webContents || !Object.hasOwn(actions, name)) return;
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
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    app.setAppUserModelId('vn.edu.ueh.adminhub');
    config = loadConfig();
    // Trang web chỉ được chép vào bộ nhớ tạm và xem toàn màn hình; không camera, vị trí, thông báo.
    const allow = new Set(['clipboard-sanitized-write', 'fullscreen']);
    for (const s of [session.defaultSession, session.fromPartition('persist:apps')]) {
      s.setPermissionRequestHandler((wc, p, cb) => cb(allow.has(p)));
      s.setPermissionCheckHandler((wc, p) => allow.has(p));
    }
    const b = config.bounds || {};
    win = new BrowserWindow({
      width: b.width || 1360, height: b.height || 860, minWidth: 900, minHeight: 560,
      title: 'UEH Admin Hub', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#f4f6f7', show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
    });
    buildMenu();
    win.setMenuBarVisibility(false);
    if (config.maximized) win.maximize();
    win.once('ready-to-show', () => win.show());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.on('resize', layout);
    win.on('close', e => {
      config.bounds = win.getNormalBounds(); config.maximized = win.isMaximized(); saveConfig();
      if (!views.size || installing) return;
      // Đóng từng tab trước để ứng dụng kịp báo nếu còn thay đổi chưa lưu.
      e.preventDefault(); closeAll();
    });
    win.loadFile(path.join(__dirname, 'shell.html'));
    watchUpdates();
    checkAll();
    setInterval(checkAll, 10 * 60 * 1000);
  });
  app.on('window-all-closed', () => app.quit());
}
