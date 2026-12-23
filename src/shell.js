const $ = i => document.getElementById(i);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const act = (name, arg) => hub.do(name, arg);
const btn = (text, name, id, cls = '') => el('button', { textContent: text, className: cls, onclick: () => act(name, id) });
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const STATUS = { ok: 'Đang hoạt động', down: 'Không truy cập được', checking: 'Đang kiểm tra…' };
const SYNC = { busy: 'Đang đồng bộ…', offline: 'Chưa đồng bộ được, sẽ thử lại', password: 'Đồng bộ: sai mật khẩu', setup: 'Máy chủ đồng bộ chưa cài xong', address: 'Đồng bộ: sai địa chỉ' };
const SYNC_ERR = {
  url: 'Địa chỉ phải bắt đầu bằng https://', password: 'Mật khẩu chưa đúng. Đây là APP_PASSWORD bạn đặt trên Vercel.',
  setup: 'Máy chủ chưa cài xong: cần nối Neon và đặt APP_PASSWORD trên Vercel, rồi Redeploy.',
  address: 'Địa chỉ này không phải máy chủ đồng bộ của Hub.', offline: 'Không kết nối được. Kiểm tra mạng và địa chỉ rồi thử lại.',
  store: 'Máy này không cất được mật khẩu an toàn nên chưa bật được đồng bộ.',
};
let S = null, editing = null;

const matches = a => { const q = norm($('q').value.trim()); return !q || norm(a.name + ' ' + (a.desc || '')).includes(q); };
const sideItem = (a, b = el('button')) => {
  Object.assign(b, { onclick: () => act('open', a.id), className: S.active === a.id ? 'on' : '', title: a.desc || a.name });
  b.replaceChildren(el('i', { className: 'dot ' + (S.status[a.id] || '') }), el('span', { textContent: a.name }));
  if (S.active === a.id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  return b;
};
function card(a) {
  const st = S.status[a.id] || 'checking';
  const menu = el('details', {}, el('summary', { textContent: 'Tùy chọn' }), el('div', { className: 'menu' },
    btn(a.pinned ? 'Bỏ ghim' : 'Ghim lên đầu', 'pin', a.id),
    btn('Mở bằng trình duyệt', 'browser', a.id),
    ...(a.repo ? [btn('Xem mã nguồn', 'code', a.id)] : []),
    el('button', { textContent: 'Sửa thông tin', onclick: () => edit(a) }),
    btn('Ẩn', 'hide', a.id), btn('Bỏ khỏi Hub', 'remove', a.id)));
  return el('article', { className: 'card' },
    el('div', {}, el('h2', { textContent: a.name }), el('p', { textContent: a.desc || a.url })),
    el('div', { className: 'st ' + st }, el('i', { className: 'dot ' + st }), STATUS[st]),
    el('div', { className: 'row' }, btn('Mở', 'open', a.id, 'primary'), menu));
}
function render() {
  const shown = S.apps.filter(a => !a.hidden), hit = shown.filter(matches);
  const pinned = hit.filter(a => a.pinned), rest = hit.filter(a => !a.pinned);
  $('list').replaceChildren(
    ...(pinned.length ? [el('h3', { textContent: 'Đã ghim' }), ...pinned.map(a => sideItem(a)), ...(rest.length ? [el('h3', { textContent: 'Khác' })] : [])] : []),
    ...rest.map(a => sideItem(a)), ...(hit.length ? [] : [el('h3', { textContent: 'Không tìm thấy ứng dụng' })]));
  sideItem({ id: 'about', name: 'About' }, $('about'));
  $('ver').textContent = 'Phiên bản ' + S.version;
  $('upd').hidden = !S.update && !S.downloading; $('upd').disabled = !S.update;
  $('upd').textContent = S.update ? `Cập nhật lên ${S.update}` : S.downloading;
  $('upd').title = 'Hub sẽ đóng, cài bản mới rồi tự mở lại';

  const time = S.sync.at ? new Date(S.sync.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '';
  const syncText = !S.sync.on ? 'Bật đồng bộ' : SYNC[S.sync.state] || 'Đã đồng bộ ' + time;
  $('syn').replaceChildren(el('i', { className: 'dot ' + (!S.sync.on || S.sync.state === 'busy' ? '' : S.sync.state === 'ok' ? 'ok' : 'down') }), el('span', { textContent: syncText }));
  $('syn').title = syncText;
  $('sinfo').textContent = S.sync.on ? syncText + '. Danh sách ứng dụng, ghim và ẩn giống nhau ở mọi máy đã kết nối.' : 'Danh sách ứng dụng, ghim và ẩn sẽ giống nhau ở mọi máy. Mỗi máy nhập một lần.';
  $('soff').hidden = $('snow').hidden = !S.sync.on;

  const name = id => S.tabs.find(t => t.id === id)?.name || '';
  $('tabs').replaceChildren(...S.tabs.map(t => {
    const b = el('button', { onclick: () => act('open', t.id), title: name(t.id) }, el('span', { textContent: name(t.id) }));
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', t.id === S.active);
    const x = btn('×', 'close', t.id, 'x'); x.setAttribute('aria-label', 'Đóng ' + name(t.id));
    return el('div', { className: 'tab' + (t.id === S.active ? ' on' : ''), onauxclick: e => e.button === 1 && act('close', t.id) }, b, x);
  }));
  $('tools').replaceChildren(...(S.active ? [btn('Tải lại', 'reload', S.active), btn('Mở bằng trình duyệt', 'browser', S.active)] : []));

  const tab = S.tabs.find(t => t.id === S.active);
  $('home').hidden = !!tab; $('fail').hidden = tab?.state !== 'error'; $('load').hidden = !tab || tab.state === 'error';
  if (tab?.state === 'error') { $('fail').querySelector('h1').textContent = 'Không mở được ' + name(tab.id); $('why').textContent = 'Mã lỗi: ' + tab.error; }

  const down = shown.filter(a => S.status[a.id] === 'down').length, busy = shown.some(a => (S.status[a.id] || 'checking') === 'checking');
  $('sum').textContent = busy ? 'Đang kiểm tra…' : down ? `${down}/${shown.length} ứng dụng không truy cập được` : `Cả ${shown.length} ứng dụng đang hoạt động`;
  $('sum').className = !busy && down ? 'bad' : '';
  if (!$('cards').querySelector('details[open]')) $('cards').replaceChildren(...[...pinned, ...rest].map(card));
  const hid = S.apps.filter(a => a.hidden);
  $('hid').hidden = !hid.length; $('hid').querySelector('summary').textContent = `Đang ẩn (${hid.length})`;
  $('hid').querySelector('div').replaceChildren(...hid.map(a => btn('Hiện lại ' + a.name, 'hide', a.id)));
}
function edit(a) {
  editing = a?.id || null;
  $('dh').textContent = a ? 'Sửa thông tin' : 'Thêm ứng dụng'; $('err').textContent = '';
  for (const k of ['name', 'url', 'desc', 'repo']) $('form').elements[k].value = a?.[k] || '';
  $('dlg').showModal();
}
$('add').onclick = () => edit(null);
$('cancel').onclick = () => $('dlg').close();
$('form').onsubmit = async e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target)); d.id = editing;
  if (!/^[a-z]+:\/\//i.test(d.url.trim())) d.url = 'https://' + d.url.trim();
  const err = await act('save', d);
  $('err').textContent = err || ''; if (!err) $('dlg').close();
};
$('syn').onclick = () => {
  $('serr').textContent = ''; $('sform').elements.url.value = S.sync.url; $('sform').elements.password.value = '';
  $('sgo').textContent = S.sync.on ? 'Kết nối lại' : 'Kết nối'; $('sdlg').showModal();
};
$('scancel').onclick = () => $('sdlg').close();
$('snow').onclick = () => act('syncNow');
$('soff').onclick = () => { act('syncOff'); $('sdlg').close(); };
$('sform').onsubmit = async e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  if (!/^[a-z]+:\/\//i.test(d.url.trim())) d.url = 'https://' + d.url.trim();
  $('sgo').disabled = true; $('serr').textContent = '';
  const err = await act('syncOn', d);
  $('sgo').disabled = false;
  $('serr').textContent = err ? SYNC_ERR[err] || SYNC_ERR.offline : '';
  if (!err) { e.target.elements.password.value = ''; $('sdlg').close(); }
};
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
hub.onState(s => { S = s; render(); });
act('ready');
