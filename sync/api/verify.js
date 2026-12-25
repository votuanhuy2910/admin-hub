// Máy chủ của từng ứng dụng gọi, không cần đăng nhập vì vé và giấy phép là chuỗi ngẫu nhiên không đoán được.
//   POST { app, ticket } -> { user, level, grant }   đổi vé lấy thông tin người dùng và giấy phép 7 ngày
//   POST { app, grant }  -> { user, level }          hỏi lại quyền hiện tại
// level: 'admin' | 'edit' | 'view'. Hết hạn, bị khóa hoặc bị thu quyền: 401 / 403.
import { api, access, issue, redeem, Fail } from '../lib/hub.js';

export default api({
  POST: async req => {
    const { app, ticket, grant } = req.body || {};
    if (typeof app !== 'string' || typeof (ticket ?? grant) !== 'string') throw new Fail(400, 'data');
    const username = await redeem(ticket ? 'ticket' : 'grant', ticket || grant, app);
    if (username === null) throw new Fail(401, 'ticket');
    const a = await access(username, app);
    if (!a) throw new Fail(403, 'forbidden');
    return ticket ? { ...a, grant: await issue('grant', username, app) } : a;
  },
});
