const $ = i => document.getElementById(i);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const act = (name, arg) => hub.do(name, arg);
const btn = (text, name, id, cls = '') => el('button', { textContent: text, className: cls, onclick: () => act(name, id) });
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const STATUS = { ok: 'Đang hoạt động', down: 'Không truy cập được', checking: 'Đang kiểm tra…' };
const SYNC = { busy: 'Đang đồng bộ…', offline: 'Chưa đồng bộ được, sẽ thử lại', password: 'Cần nhập lại mật khẩu', locked: 'Nhập sai nhiều lần, chờ 5 phút', setup: 'Máy chủ chưa cài xong', address: 'Sai địa chỉ máy chủ' };
const ERR = {
  url: 'Địa chỉ máy chủ phải bắt đầu bằng https://', password: 'Bạn chưa nhập tên đăng nhập, hoặc mật khẩu chưa đúng.',
  login: 'Tên đăng nhập hoặc mật khẩu chưa đúng.', locked: 'Nhập sai quá nhiều lần. Hãy thử lại sau 5 phút.', inactive: 'Tài khoản này đang bị khóa. Hãy liên hệ quản trị viên.',
  session: 'Phiên đăng nhập đã hết. Hãy đăng nhập lại.', forbidden: 'Tài khoản này không có quyền làm việc đó.',
  setup: 'Máy chủ chưa cài xong: cần nối Neon và đặt APP_PASSWORD trên Vercel, rồi Redeploy.',
  address: 'Địa chỉ này không phải máy chủ của Hub, hoặc máy chủ chưa lên bản mới.', offline: 'Không kết nối được. Kiểm tra mạng rồi thử lại.',
  store: 'Máy này không cất được mật khẩu an toàn nên chưa đăng nhập được.', tabs: 'Hãy lưu và đóng các ứng dụng đang mở rồi đăng nhập lại.',
  exists: 'Tên đăng nhập này đã có người dùng.', gone: 'Tài khoản này không còn nữa.', self: 'Bạn không thể tự khóa, xóa hoặc đổi vai trò của chính mình.', rank: 'Chỉ Quản trị cấp cao (Chủ Hub) mới quản lý được tài khoản quản trị.',
  username: 'Tên đăng nhập cần 2 đến 40 ký tự, chỉ gồm chữ thường không dấu, số, dấu chấm, gạch ngang.', weak: 'Mật khẩu cần ít nhất 8 ký tự.',
};
const say = code => code ? ERR[code] || ERR.offline : '';
/* thông báo giữa trang: type là 'ok' | 'bad' | 'info' | 'ask'. Trả về true khi bấm nút chính.
   auto: tự đóng sau từng ấy mili giây. no: chữ trên nút từ chối, có thì thành câu hỏi. */
let noticeDone = null;
function notice(type, title, text = '', { ok = 'Đã hiểu', no = '', auto = 0 } = {}) {
  noticeDone?.(false);
  const d = $('ndlg');
  d.dataset.type = type; d.dataset.auto = auto || ''; $('nh').textContent = title; $('nt').textContent = text; $('nt').hidden = !text;
  $('nok').textContent = ok; $('nno').textContent = no; $('nno').hidden = !no;
  d.showModal(); (no ? $('nno') : $('nok')).focus();
  return new Promise(done => {
    const timer = auto && setTimeout(() => noticeDone?.(true), auto);
    noticeDone = v => { noticeDone = null; clearTimeout(timer); d.close(); done(v); };
  });
}
$('nok').onclick = () => noticeDone?.(true);
$('nno').onclick = () => noticeDone?.(false);
$('ndlg').onclick = () => { if ($('ndlg').dataset.auto) noticeDone?.(true); }; // thông báo tự đóng: bấm đâu cũng tắt
$('ndlg').oncancel = e => { e.preventDefault(); noticeDone?.(false); };
const good = (title, text) => notice('ok', title, text, { auto: 2500 });
const fail = (title, code) => notice('bad', title, say(code));
const contactAdmin = () => notice('info', 'Cấp lại mật khẩu', 'Hãy liên hệ Quản trị viên để được cấp lại mật khẩu, rồi đăng nhập bằng tên đăng nhập cũ và mật khẩu mới.');
// Hộp thoại mở thì báo để giấu trang ứng dụng đang che phần giữa cửa sổ; đóng thì chờ mờ hết (--close ở motion.css) rồi mới hiện lại.
const CLOSE = 150, still = matchMedia('(prefers-reduced-motion: reduce)');
let modalTimer = 0;
const tellModal = () => act('modal', !!document.querySelector('dialog[open]'));
new MutationObserver(() => { clearTimeout(modalTimer); if (document.querySelector('dialog[open]') || still.matches) tellModal(); else modalTimer = setTimeout(tellModal, CLOSE); }).observe(document.body, { subtree: true, attributeFilter: ['open'] });
let S = null, editing = null;
// Vẽ lại mà giữ nguyên những phần không đổi, để chuyển động và ô đang chọn không bị ngắt giữa chừng.
const kept = new Map();
const keep = (box, key, make) => { const m = kept.get(box) || kept.set(box, new Map()).get(box), k = JSON.stringify(key); if (!m.has(k)) m.set(k, make()); return m.get(k); };
function put(box, nodes) {
  const want = new Set(nodes), m = kept.get(box);
  for (const c of [...box.childNodes]) if (!want.has(c)) c.remove();
  nodes.forEach((n, i) => { if (box.childNodes[i] !== n) box.insertBefore(n, box.childNodes[i] || null); });
  if (m) for (const [k, n] of m) if (!want.has(n)) m.delete(k);
}

const matches = a => { const q = norm($('q').value.trim()); return !q || norm(a.name + ' ' + (a.desc || '')).includes(q); };
// Cột trái thu gọn: hai chữ đầu của tên thay cho cả tên
const short = name => { const w = name.trim().split(/\s+/); return (w[1] ? w[0][0] + w[1][0] : name.slice(0, 2)).toUpperCase(); };
const initials = name => { const w = name.trim().split(/\s+/); return (w[0][0] + (w.length > 1 ? w.at(-1)[0] : '')).toUpperCase(); };
const sideItem = (a, b = el('button')) => {
  Object.assign(b, { onclick: () => act('open', a.id), className: S.active === a.id ? 'on' : '', title: S.small ? a.name + (S.status[a.id] === 'down' ? ' · ' + STATUS.down : '') : a.desc || a.name });
  b.setAttribute('aria-label', a.name);
  b.replaceChildren(el('i', { className: 'dot ' + (S.status[a.id] || '') }), el('b', { textContent: short(a.name) }), el('span', { textContent: a.name }));
  if (S.active === a.id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  return b;
};
function card(a) {
  const st = S.status[a.id] || 'checking';
  const menu = el('details', {}, el('summary', { textContent: 'Tùy chọn' }), el('div', { className: 'menu' },
    btn(a.pinned ? 'Bỏ ghim' : 'Ghim lên đầu', 'pin', a.id),
    btn('Mở bằng trình duyệt', 'browser', a.id),
    ...(S.admin && a.repo ? [btn('Xem mã nguồn', 'code', a.id)] : []),
    ...(S.admin ? [el('button', { textContent: 'Sửa thông tin', onclick: () => edit(a) }), btn('Ẩn', 'hide', a.id), el('button', { textContent: 'Bỏ khỏi Hub', onclick: () => removeApp(a) })] : [])));
  return el('article', { className: 'card' },
    el('div', { className: 'ct' }, el('i', { className: 'tile', ariaHidden: 'true', textContent: short(a.name) }), el('div', { className: 'st ' + st }, el('i', { className: 'dot ' + st }), STATUS[st])),
    el('div', {}, el('h2', { textContent: a.name }), el('p', { textContent: a.desc || a.url })),
    el('div', { className: 'row' }, btn('Mở', 'open', a.id, 'primary'), menu));
}
function syncText() {
  if (!S.sync.on) return 'Đăng nhập';
  return SYNC[S.sync.state] || 'Đã đồng bộ ' + new Date(S.sync.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}
function render() {
  document.documentElement.dataset.phase = S.phase;
  document.body.classList.toggle('small', S.small);
  if (S.small) $('q').value = ''; // ô tìm bị giấu thì không được lọc ngầm
  $('fold').title = (S.small ? 'Mở rộng' : 'Thu gọn') + ' cột trái (Ctrl+B)'; $('fold').setAttribute('aria-label', $('fold').title); $('fold').setAttribute('aria-expanded', !S.small);
  const shown = S.apps.filter(a => !a.hidden), hit = shown.filter(matches);
  const pinned = hit.filter(a => a.pinned), rest = hit.filter(a => !a.pinned);
  const list = $('list'), head = t => keep(list, ['h3', t], () => el('h3', { textContent: t })), item = a => sideItem(a, keep(list, a.id, () => el('button')));
  put(list, [...(pinned.length ? [head('Đã ghim'), ...pinned.map(item), ...(rest.length ? [head('Khác')] : [])] : []),
    ...rest.map(item), ...(hit.length ? [] : [head(S.gate || !shown.length ? '' : 'Không tìm thấy ứng dụng')])]);
  sideItem({ id: 'about', name: 'About' }, $('about'));
  $('ver').textContent = (S.small ? '' : 'Phiên bản ') + S.version;
  $('upd').hidden = !S.update && !S.downloading; $('upd').disabled = !S.update;
  const news = S.update ? `Cập nhật lên ${S.update}` : S.downloading;
  $('upd').textContent = !S.small ? news : S.update ? '↑' : '↓'; $('upd').setAttribute('aria-label', news);
  $('upd').title = (S.small ? news + '. ' : '') + 'Hub sẽ đóng, cài bản mới rồi tự mở lại';

  $('syn').replaceChildren(el('i', { className: 'dot ' + (!S.sync.on || S.sync.state === 'busy' ? '' : S.sync.state === 'ok' ? 'ok' : 'down') }), el('span', { textContent: syncText() }));
  $('syn').setAttribute('aria-label', syncText());
  $('syn').title = (S.small ? syncText() + ' · ' : '') + (!needLogin() ? 'Bấm để đồng bộ ngay' : 'Đăng nhập để dùng chung danh sách giữa các máy');
  $('syn').hidden = $('about').hidden = $('q').hidden = S.gate;
  $('usr').hidden = !S.sync.on || !S.admin; $('add').hidden = !S.admin; $('log').hidden = !S.admin || !isTop(); $('find').hidden = S.gate;
  const u = S.sync.user;
  $('me').hidden = !S.sync.on || !u || S.gate; if ($('me').hidden) meMenu(false);
  if (u) {
    const role = ROLE[u.role];
    $('ava').querySelector('i').textContent = initials(u.name);
    $('ava').querySelector('strong').textContent = u.name; $('ava').querySelector('small').textContent = role;
    $('ava').title = u.name + ' · ' + role; $('ava').setAttribute('aria-label', 'Tài khoản: ' + $('ava').title);
    $('spw').hidden = u.owner; // mật khẩu của chủ Hub đổi trên Vercel
  }
  if ($('udlg').open && !S.admin) $('udlg').close();
  if ($('gdlg').open && $('log').hidden) $('gdlg').close();

  const name = id => S.tabs.find(t => t.id === id)?.name || '';
  put($('tabs'), S.tabs.map(t => {
    const tab = keep($('tabs'), [t.id, t.name], () => {
      const b = el('button', { onclick: () => act('open', t.id), title: t.name }, el('span', { textContent: t.name }));
      b.setAttribute('role', 'tab');
      const x = btn('×', 'close', t.id, 'x'); x.setAttribute('aria-label', 'Đóng ' + t.name);
      return el('div', { onauxclick: e => e.button === 1 && act('close', t.id) }, b, x);
    });
    tab.className = 'tab' + (t.id === S.active ? ' on' : ''); tab.firstChild.setAttribute('aria-selected', t.id === S.active);
    return tab;
  }));
  put($('tools'), S.active ? [['Tải lại', 'reload'], ['Mở bằng trình duyệt', 'browser']].map(([text, name]) => keep($('tools'), [name, S.active], () => btn(text, name, S.active))) : []);

  const tab = S.tabs.find(t => t.id === S.active);
  $('home').hidden = S.gate || !!tab; $('fail').hidden = tab?.state !== 'error'; $('load').hidden = !tab || tab.state === 'error';
  if (tab?.state === 'error') { $('fail').querySelector('h1').textContent = 'Không mở được ' + name(tab.id); $('why').textContent = 'Mã lỗi: ' + tab.error; }

  const down = shown.filter(a => S.status[a.id] === 'down').length, busy = shown.some(a => (S.status[a.id] || 'checking') === 'checking');
  $('sum').textContent = !shown.length ? (S.admin ? 'Chưa có ứng dụng nào' : 'Bạn chưa được giao ứng dụng nào. Hãy liên hệ quản trị viên.') : busy ? 'Đang kiểm tra…' : down ? `${down}/${shown.length} ứng dụng không truy cập được` : `Cả ${shown.length} ứng dụng đang hoạt động`;
  $('sum').className = !busy && down ? 'bad' : '';
  if (!$('cards').querySelector('details[open]')) put($('cards'), [...pinned, ...rest].map(a => keep($('cards'), [a, S.status[a.id], S.admin], () => card(a))));
  const hid = S.apps.filter(a => a.hidden);
  $('hid').hidden = !hid.length; $('hid').querySelector('summary').textContent = `Đang ẩn (${hid.length})`;
  $('hid').querySelector('div').replaceChildren(...hid.map(a => btn('Hiện lại ' + a.name, 'hide', a.id)));
}
async function removeApp(a) {
  const yes = await notice('ask', `Bỏ “${a.name}” khỏi Hub?`, (S.sync.on ? 'Các máy khác đang đồng bộ cũng sẽ bỏ ứng dụng này. ' : '') + 'Trang web và dữ liệu của ứng dụng vẫn còn nguyên. Bạn có thể thêm lại bằng link.', { ok: 'Bỏ khỏi Hub', no: 'Hủy' });
  if (yes) act('remove', a.id);
}
function edit(a) {
  editing = a?.id || null;
  $('dh').textContent = a ? 'Sửa thông tin' : 'Thêm ứng dụng';
  for (const k of ['name', 'url', 'desc', 'repo']) $('form').elements[k].value = a?.[k] || '';
  const fixed = !!S.sync.links?.homes?.[editing]; // ứng dụng nối đăng nhập: máy chủ của Hub giữ địa chỉ
  $('form').elements.url.readOnly = fixed; $('urlnote').hidden = !fixed;
  $('dlg').showModal();
}
$('add').onclick = () => edit(null);
$('cancel').onclick = () => $('dlg').close();
$('form').onsubmit = async e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target)); d.id = editing;
  if (!/^[a-z]+:\/\//i.test(d.url.trim())) d.url = 'https://' + d.url.trim();
  const err = await act('save', d);
  if (err) return notice('bad', 'Chưa lưu được', err);
  $('dlg').close(); good(editing ? 'Đã lưu' : 'Đã thêm ứng dụng', d.name.trim());
};
/* đăng nhập, tài khoản của tôi */
const needLogin = () => !S.sync.on || S.sync.state === 'password';
function account(view) { // view: 'login' | 'pass'
  $('sform').hidden = view !== 'login'; $('pform').hidden = view !== 'pass';
  $('sform').reset(); $('pform').reset();
  $('sh').textContent = view === 'login' ? 'Đăng nhập' : 'Đổi mật khẩu';
  $('sinfo').textContent = view === 'login' ? 'Dùng tài khoản do Quản trị viên cấp.' : 'Các máy khác và các ứng dụng đang mở bằng tài khoản này sẽ phải đăng nhập lại.';
  if (!$('sdlg').open) $('sdlg').showModal();
}
// Menu của nút avatar, nằm gọn trong cột trái vì trang ứng dụng luôn đè lên phần giữa cửa sổ
function meMenu(open) { $('memenu').hidden = !open; $('ava').setAttribute('aria-expanded', open); }
$('ava').onclick = () => { meMenu($('memenu').hidden); $('memenu').querySelector('button:not([hidden])')?.focus(); };
document.addEventListener('click', e => { if (!e.target.closest('#ava')) meMenu(false); });
$('me').onkeydown = e => { if (e.key === 'Escape' && !$('memenu').hidden) { meMenu(false); $('ava').focus(); } };
window.addEventListener('blur', () => meMenu(false)); // bấm sang trang ứng dụng
$('syn').onclick = () => needLogin() ? account('login') : act('syncNow');
for (const b of document.querySelectorAll('.shut')) b.onclick = () => b.closest('dialog').close();
$('sout').onclick = async () => {
  const lost = await act('signOutCheck');
  if (await notice('ask', 'Đăng xuất khỏi Hub?', (lost ? 'Danh sách chưa gửi được lên máy chủ. Thay đổi gần đây ở máy này sẽ mất. ' : '') + 'Lần sau bạn cần đăng nhập lại để dùng Hub trên máy này.', { ok: 'Đăng xuất', no: 'Hủy' })) act('signOut');
};
$('spw').onclick = () => S.admin ? account('pass') : contactAdmin(); // người dùng không tự đổi, quản trị cấp lại
$('forgot').onclick = contactAdmin;
$('pback').onclick = () => $('sdlg').close();
$('sform').onsubmit = async e => {
  e.preventDefault();
  $('sgo').disabled = true; $('sgo').textContent = 'Đang đăng nhập…';
  const err = await act('signIn', Object.fromEntries(new FormData(e.target)));
  $('sgo').disabled = false; $('sgo').textContent = 'Đăng nhập';
  if (err) { await fail('Chưa đăng nhập được', err); $('sform').elements.password.select(); return; }
  e.target.reset(); $('sdlg').close(); good('Đăng nhập thành công', `Xin chào, ${S.sync.user?.name || ''}.`);
};
$('pform').onsubmit = async e => {
  e.preventDefault();
  const err = await act('changePassword', Object.fromEntries(new FormData(e.target)));
  if (err) return fail('Chưa đổi được mật khẩu', err);
  $('sdlg').close(); good('Đã đổi mật khẩu');
};

/* quản lý người dùng */
const ROLE = { super: 'Quản trị cấp cao', admin: 'Quản trị', user: 'Người dùng' };
// Quản trị chỉ sửa được người dùng và chính mình; máy chủ cũng kiểm tra như vậy (sync/api/users.js)
const isTop = () => !!S.sync.user?.owner; // Quản trị cấp cao chỉ có một: chủ Hub
const isMe = u => !!u && !S.sync.user?.owner && u.username === S.sync.user?.username;
const canEdit = u => isTop() || u.role === 'user' || isMe(u);
const links = (kind, id) => !!S.sync.links?.[kind].includes(id);
let users = [], who = null; // who: tài khoản đang sửa, null khi thêm mới
function usersView(form) {
  $('uform').hidden = !form; $('ulist').hidden = $('ubar').hidden = form;
  $('uh').textContent = !form ? 'Người dùng' : who ? 'Sửa tài khoản' : 'Thêm người dùng';
}
// Chỉ hỏi máy chủ khi bấm; bấm lần nữa để giấu đi.
function showPassword(u) {
  const b = el('button', { textContent: 'Xem mật khẩu' });
  b.onclick = async () => {
    const line = b.closest('.urow').querySelector('code');
    if (line) { line.remove(); b.textContent = 'Xem mật khẩu'; return; }
    b.disabled = true;
    const r = await act('userPassword', u.username);
    b.disabled = false;
    if (!r || r.error) return fail('Chưa xem được mật khẩu', r?.error || 'offline');
    b.closest('.urow').querySelector('.who').append(el('code', { textContent: r.password || 'Chưa xem được. Bấm Sửa để đặt lại mật khẩu.' }));
    b.textContent = 'Giấu mật khẩu';
  };
  return b;
}
async function openUsers() {
  usersView(false); $('ulist').textContent = 'Đang tải…';
  if (!$('udlg').open) $('udlg').showModal();
  const r = await act('users');
  if (!r?.users) { $('ulist').textContent = 'Chưa tải được danh sách.'; return fail('Chưa tải được danh sách', r?.error || 'offline'); }
  users = r.users;
  $('ulist').replaceChildren(...users.map(u => {
    const n = u.apps.filter(id => S.apps.some(a => a.id === id)).length;
    return el('div', { className: 'urow' }, el('i', { ariaHidden: 'true', textContent: initials(u.name) }),
      el('div', { className: 'who' }, el('b', { textContent: u.name }), el('span', { textContent: u.username + (u.role === 'user' ? ` · ${n} ứng dụng` : '') })),
      el('div', { className: 'row' }, ...(u.active ? [] : [el('span', { className: 'badge off', textContent: 'Đang khóa' })]), ...(u.role === 'user' ? [] : [el('span', { className: 'badge top', textContent: ROLE[u.role] })]),
        ...(u.role === 'user' ? [showPassword(u)] : []), ...(canEdit(u) ? [el('button', { textContent: 'Sửa', onclick: () => editUser(u) })] : [])));
  }), ...(users.length ? [] : [el('p', { className: 'muted', textContent: 'Chưa có tài khoản nào. Thêm người dùng rồi gửi họ tên đăng nhập và mật khẩu.' })]));
}
function editUser(u) {
  who = u; usersView(true);
  const f = $('uform').elements; $('uform').reset();
  f.name.value = u?.name || ''; f.username.value = u?.username || ''; f.username.readOnly = !!u; f.role.value = u?.role || 'user'; f.off.checked = !!u && !u.active;
  f.role.disabled = !isTop() || isMe(u); // không ai tự đổi vai trò của mình
  f.password.required = !u; $('upl').textContent = u ? 'Đặt lại mật khẩu (để trống nếu giữ nguyên)' : 'Mật khẩu ban đầu (ít nhất 8 ký tự)';
  $('uapps').querySelector('div').replaceChildren(...S.apps.filter(a => !links('adminOnly', a.id)).map(a => {
    const box = el('label', { className: 'tick' }, el('input', { type: 'checkbox', name: 'app', value: a.id, checked: !!u?.apps.includes(a.id) }), a.name);
    if (!links('levels', a.id)) return box;
    const level = el('select', { name: 'level' }, el('option', { value: '', textContent: 'Chỉ xem' }), el('option', { value: a.id + ':edit', textContent: 'Được sửa' }));
    level.setAttribute('aria-label', 'Mức quyền với ' + a.name);
    if (u?.apps.includes(a.id + ':edit')) level.value = a.id + ':edit';
    const input = box.firstChild; level.hidden = !input.checked; input.onchange = () => { level.hidden = !input.checked; };
    return el('div', { className: 'lv' }, box, level);
  }));
  $('uapps').hidden = f.role.value !== 'user'; $('udel').hidden = !u || isMe(u);
}
$('usr').onclick = openUsers;
$('uadd').onclick = () => editUser(null);
$('uback').onclick = openUsers;
$('uform').elements.role.onchange = e => { $('uapps').hidden = e.target.value !== 'user'; };
$('ugen').onclick = () => { // bỏ các ký tự dễ nhìn nhầm
  const c = 'abcdefghjkmnpqrstuvwxyz23456789'; $('upass').value = [...crypto.getRandomValues(new Uint32Array(12))].map(n => c[n % c.length]).join('');
};
$('uform').onsubmit = async e => {
  e.preventDefault();
  const f = e.target.elements;
  const err = await act('saveUser', { create: !who, name: f.name.value, username: f.username.value, password: f.password.value, role: f.role.value, active: !f.off.checked,
    apps: [...e.target.querySelectorAll('[name=app]:checked')].flatMap(x => [x.value, x.closest('.lv')?.querySelector('select').value || []].flat()) });
  if (err) return fail('Chưa lưu được', err);
  good(who ? 'Đã lưu tài khoản' : 'Đã tạo tài khoản', `${f.name.value.trim()} · ${f.username.value.trim().toLowerCase()}`); openUsers();
};
$('udel').onclick = async () => {
  if (!await notice('ask', `Xóa tài khoản “${who.username}”?`, 'Người này sẽ bị đăng xuất khỏi Hub ở mọi máy trong tối đa 10 phút.', { ok: 'Xóa tài khoản', no: 'Hủy' })) return;
  const err = await act('removeUser', { username: who.username });
  if (err) return fail('Chưa xóa được', err);
  good('Đã xóa tài khoản', who.username); openUsers();
};
/* nhật ký hoạt động, chỉ Chủ Hub. Mã hoạt động do máy chủ ghi, xem record() ở sync/lib/hub.js */
const LOG = {
  'user.add': 'đã tạo tài khoản', 'user.edit': 'đã sửa tài khoản', 'user.password': 'đã đổi mật khẩu của', 'user.reveal': 'đã xem mật khẩu của',
  'user.lock': 'đã khóa tài khoản', 'user.unlock': 'đã mở khóa tài khoản', 'user.remove': 'đã xóa tài khoản',
  'app.first': 'đã đưa lên danh sách đầu tiên:', 'app.add': 'đã thêm ứng dụng', 'app.edit': 'đã sửa ứng dụng', 'app.hide': 'đã ẩn ứng dụng', 'app.show': 'đã hiện lại ứng dụng', 'app.remove': 'đã bỏ khỏi Hub ứng dụng',
};
const RISKY = new Set(['user.lock', 'user.remove', 'app.remove']);
const dayName = d => {
  const back = n => { const x = new Date(); x.setDate(x.getDate() - n); return x.toDateString(); }, s = d.toDateString();
  return s === back(0) ? 'Hôm nay' : s === back(1) ? 'Hôm qua' : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
let logTurn = 0; // đổi bộ lọc khi đang tải thì bỏ kết quả cũ
async function loadLog(before) {
  const turn = ++logTurn, box = $('glist');
  if (!before) box.replaceChildren(el('p', { className: 'muted', textContent: 'Đang tải…' }));
  const r = await act('log', { kind: $('gkind').value, before });
  if (turn !== logTurn || !$('gdlg').open) return;
  const more = box.querySelector('.more');
  if (!r?.entries) {
    if (more) more.disabled = false; else box.replaceChildren(el('p', { className: 'muted', textContent: 'Chưa tải được nhật ký.' }));
    return fail('Chưa tải được nhật ký', r?.error || 'offline');
  }
  if (before) more?.remove(); else { box.replaceChildren(); box.scrollTop = 0; }
  for (const e of r.entries) {
    const at = new Date(e.at), day = dayName(at);
    if ([...box.querySelectorAll('h3')].at(-1)?.textContent !== day) box.append(el('h3', { textContent: day }));
    box.append(el('div', { className: 'grow' + (RISKY.has(e.action) ? ' risky' : '') },
      el('time', { textContent: at.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }), dateTime: e.at }),
      el('div', {}, el('p', {}, el('b', { textContent: e.name, title: e.username }), ' ' + (LOG[e.action] || e.action) + ' ', el('b', { textContent: e.target })), ...(e.detail ? [el('small', { textContent: e.detail })] : []))));
  }
  if (r.more) box.append(el('button', { className: 'more', textContent: 'Xem cũ hơn', onclick: ev => { ev.target.disabled = true; loadLog(r.entries.at(-1).id); } }));
  if (!box.childNodes.length) box.append(el('p', { className: 'muted', textContent: 'Chưa có hoạt động nào được ghi.' }));
}
function openLog() { $('gkind').value = ''; $('gdlg').showModal(); loadLog(); }
$('log').onclick = openLog;
$('gkind').onchange = () => loadLog();

/* tìm nhanh, Ctrl+K từ bất cứ đâu */
let found = [], pick = 0;
// Điểm càng nhỏ càng khớp: đầu tên, đầu một từ, chữ cái đầu (vpp = Văn phòng phẩm), giữa tên, mô tả. -1: không khớp.
function score(name, desc, q) {
  const n = norm(name);
  if (n.startsWith(q)) return 0;
  if (n.includes(' ' + q)) return 1;
  if (n.split(/\s+/).map(w => w[0]).join('').startsWith(q)) return 2;
  return n.includes(q) ? 3 : norm(desc).includes(q) ? 4 : -1;
}
function places() {
  const apps = S.apps.filter(a => !a.hidden), app = a => ({ name: a.name, desc: a.desc || '', note: S.tabs.some(t => t.id === a.id) ? 'Đang mở' : '', go: () => act('open', a.id) });
  return [...apps.filter(a => a.pinned), ...apps.filter(a => !a.pinned)].map(app).concat(app({ id: 'about', name: 'About' }),
    { name: 'Trang chính', desc: '', note: 'Hub', go: () => act('home') },
    ...($('usr').hidden ? [] : [{ name: 'Người dùng', desc: 'tài khoản, mật khẩu', note: 'Hub', go: openUsers }]),
    ...($('log').hidden ? [] : [{ name: 'Nhật ký hoạt động', desc: '', note: 'Hub', go: openLog }]));
}
function drawFound() {
  const q = norm($('kq').value.trim());
  found = places().map(p => ({ ...p, s: q ? score(p.name, p.desc, q) : 0 })).filter(p => p.s >= 0).sort((x, y) => x.s - y.s);
  pick = 0;
  $('klist').replaceChildren(...found.map((p, i) => {
    const o = el('div', { id: 'k' + i, onclick: () => goFound(i), onmousemove: () => { if (pick !== i) { pick = i; markFound(); } } },
      el('i', { ariaHidden: 'true', textContent: short(p.name) }), el('span', { textContent: p.name }), el('small', { textContent: p.note }));
    o.setAttribute('role', 'option'); return o;
  }), ...(found.length ? [] : [el('p', { className: 'muted', textContent: 'Không tìm thấy ứng dụng nào.' })]));
  markFound();
}
function markFound() {
  [...$('klist').children].forEach((o, i) => { if (found.length) o.setAttribute('aria-selected', i === pick); });
  if (found.length) { $('kq').setAttribute('aria-activedescendant', 'k' + pick); $('k' + pick).scrollIntoView({ block: 'nearest' }); } else $('kq').removeAttribute('aria-activedescendant');
}
function goFound(i) { const p = found[i]; if (p) { $('kdlg').close(); p.go(); } }
function quickFind() {
  if ($('kdlg').open) return $('kdlg').close();
  if (!S || S.gate || document.querySelector('dialog[open]')) return; // đang làm dở trong hộp thoại khác thì không chen vào
  $('kq').value = ''; $('kdlg').showModal(); $('kq').focus(); drawFound();
}
$('find').onclick = quickFind;
hub.onFind(quickFind);
$('kq').oninput = drawFound;
$('kq').onkeydown = e => {
  if (e.isComposing) return; // đang gõ dấu tiếng Việt
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step && found.length) { e.preventDefault(); pick = (pick + step + found.length) % found.length; markFound(); }
  if (e.key === 'Enter') { e.preventDefault(); goFound(pick); }
};
$('kdlg').onclick = e => { if (e.target === $('kdlg')) $('kdlg').close(); }; // bấm ra ngoài
$('retry').onclick = () => act('reload', S.active);
$('failweb').onclick = () => act('browser', S.active);
$('q').oninput = render;
$('q').onkeydown = e => { if (e.key === 'Enter') { const a = S.apps.filter(x => !x.hidden).filter(matches)[0]; if (a) act('open', a.id); } if (e.key === 'Escape') { $('q').value = ''; render(); } };
for (const b of document.querySelectorAll('[data-do]')) b.onclick = () => act(b.dataset.do);
// đóng menu "Tùy chọn" khi bấm ra ngoài hoặc sau khi chọn; vẽ lại vì lúc menu mở thì thẻ được giữ yên
document.addEventListener('click', e => {
  let closed = false;
  for (const d of document.querySelectorAll('.card details[open]')) if (!d.contains(e.target) || e.target.closest('.menu')) { d.open = false; closed = true; }
  if (closed) render();
});
hub.onState(s => { S = s; render(); welcome(s); });
act('ready');
