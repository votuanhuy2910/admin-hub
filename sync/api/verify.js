// Máy chủ của từng ứng dụng gọi, không cần đăng nhập vì vé và giấy phép là chuỗi ngẫu nhiên không đoán được;
// mật khẩu thì sai 10 lần liên tiếp sẽ bị khóa thử 5 phút như ở trang đăng nhập Hub.
//   POST { app, ticket } -> { user, level, grant }   đổi vé lấy thông tin người dùng và giấy phép 7 ngày
//   POST { app, username, password } -> như đổi vé   người dùng nhập tài khoản Hub ngay trên website của ứng dụng
//   POST { app, grant }  -> { user, level }          hỏi lại quyền hiện tại
// level: 'admin' | 'edit' | 'view'. Hết hạn, bị khóa hoặc bị thu quyền: 401 / 403.
import { api, access, issue, redeem, verifyLogin, Fail } from '../lib/hub.js';

export default api({
  POST: async req => {
    const { app, ticket, grant, username: name, password } = req.body || {};
    if (typeof app !== 'string') throw new Fail(400, 'data');
    if (password !== undefined) {
      const { username } = await verifyLogin(name, password), a = await access(username, app);
      if (!a) throw new Fail(403, 'forbidden');
      return { ...a, grant: await issue('grant', username, app) };
    }
    if (typeof (ticket ?? grant) !== 'string') throw new Fail(400, 'data');
    const username = await redeem(ticket ? 'ticket' : 'grant', ticket || grant, app);
    if (username === null) throw new Fail(401, 'ticket');
    const a = await access(username, app);
    if (!a) throw new Fail(403, 'forbidden');
    return ticket ? { ...a, grant: await issue('grant', username, app) } : a;
  },
});
