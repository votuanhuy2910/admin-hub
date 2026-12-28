// Màn hình chào (giống tvts) và trang đăng nhập (giống ueh-knowledge-chat-vercel).
// welcome(state) được shell.js gọi mỗi khi có trạng thái mới; say() và contactAdmin() nằm ở shell.js.
{
  const $ = i => document.getElementById(i);
  const hour = new Date().getHours();
  $('hello').textContent = hour < 12 ? 'Chào buổi sáng!' : hour < 18 ? 'Chào buổi chiều!' : 'Chào buổi tối!';

  let shown = false, was; // was: lần trước đang ở trong Hub hay ở trang đăng nhập
  const reveal = () => {
    if (!shown || was === undefined) return;
    $('splash').classList.add('gone');
    if (!was) $('luser').focus();
  };
  window.addEventListener('load', () => setTimeout(() => { shown = true; reveal(); }, 2000));

  const showPw = on => {
    $('lpass').type = on ? 'text' : 'password';
    $('eye').classList.toggle('show', on);
    $('eye').setAttribute('aria-label', on ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  };
  const problem = (msg, mark = !!msg) => {
    $('lerr').textContent = msg;
    for (const i of ['luser', 'lpass']) { if (mark) $(i).setAttribute('aria-invalid', 'true'); else $(i).removeAttribute('aria-invalid'); }
  };
  const shake = () => { for (const i of ['luser', 'lpass']) { const c = $(i).classList; c.remove('shake'); void $(i).offsetWidth; c.add('shake'); } };
  $('eye').onclick = () => showPw($('lpass').type === 'password');
  $('lforgot').onclick = () => contactAdmin();
  $('lform').onsubmit = async e => {
    e.preventDefault();
    if ($('go').disabled) return;
    const username = $('luser').value.trim(), password = $('lpass').value;
    if (!password) { problem('Vui lòng nhập tên đăng nhập và mật khẩu.'); shake(); $(username ? 'lpass' : 'luser').focus(); return; } // chủ Hub để trống tên đăng nhập
    problem(''); $('go').disabled = true; $('go').textContent = 'Đang đăng nhập…'; $('go').classList.add('busy');
    let err;
    try { err = await hub.do('signIn', { username, password }); } catch { err = 'offline'; }
    $('go').disabled = false; $('go').textContent = 'Đăng nhập'; $('go').classList.remove('busy');
    if (err) { problem(say(err)); shake(); $('lpass').select(); } else { $('lform').reset(); showPw(false); }
  };

  window.welcome = s => {
    // Còn tab chưa đóng (có thay đổi chưa lưu) thì chưa che đi
    const inside = !s.gate || !!s.active;
    if (!inside && s.sync.state === 'session' && !$('lerr').textContent) problem('Phiên đăng nhập đã hết, hoặc tài khoản đã bị khóa. Hãy đăng nhập lại hoặc liên hệ quản trị viên.', false);
    if (inside === was) return;
    was = inside;
    $('login').hidden = inside;
    for (const n of document.querySelectorAll('.side,.top,main')) n.hidden = !inside;
    if (!inside) {
      for (const d of document.querySelectorAll('dialog[open]:not(#ndlg)')) d.close();
      $('q').value = ''; $('luser').focus();
    }
    reveal();
  };
}
