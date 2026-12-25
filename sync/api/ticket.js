//   POST { app } -> { ticket }   Hub xin vé mở một ứng dụng cho người đang đăng nhập. Vé dùng một lần, trong 60 giây.
import { api, whoami, access, issue, Fail } from '../lib/hub.js';

export default api({
  POST: async req => {
    const me = await whoami(req), app = String(req.body?.app ?? '').slice(0, 80);
    if (!await access(me.username, app)) throw new Fail(403, 'forbidden');
    return { ticket: await issue('ticket', me.username, app) };
  },
});
