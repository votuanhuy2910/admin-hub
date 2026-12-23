const $ = i => document.getElementById(i);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const act = (name, arg) => hub.do(name, arg);
const btn = (text, name, id, cls = '') => el('button', { textContent: text, className: cls, onclick: () => act(name, id) });
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const STATUS = { ok: 'Đang hoạt động', down: 'Không truy cập được', checking: 'Đang kiểm tra…' };
let S = null, editing = null;

const matches = a => { const q = norm($('q').value.trim()); return !q || norm(a.name + ' ' + (a.desc || '')).includes(q); };
const sideItem = a => {
  const b = el('button', { onclick: () => act('open', a.id), className: S.active === a.id ? 'on' : '', title: a.desc || a.name },
    el('i', { className: 'dot ' + (S.status[a.id] || '') }), el('span', { textContent: a.name }));
  if (S.active === a.id) b.setAttribute('aria-current', 'page');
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
    ...(pinned.length ? [el('h3', { textContent: 'Đã ghim' }), ...pinned.map(sideItem), ...(rest.length ? [el('h3', { textContent: 'Khác' })] : [])] : []),
    ...rest.map(sideItem), ...(hit.length ? [] : [el('h3', { textContent: 'Không tìm thấy ứng dụng' })]));
  $('ver').textContent = 'Phiên bản ' + S.version;
  $('upd').hidden = !S.update; $('upd').textContent = `Cập nhật lên ${S.update}`; $('upd').title = 'Hub sẽ đóng, cài bản mới rồi tự mở lại';

  const name = id => S.apps.find(a => a.id === id)?.name || '';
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
