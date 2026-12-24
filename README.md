# UEH Admin Hub

Phần mềm Windows mở và quản lý các ứng dụng nhỏ trong một cửa sổ. Mỗi ứng dụng là một trang web đã deploy, mở thành một tab.

## Cài đặt
Tải `UEH-Admin-Hub-Setup-<phiên bản>.exe` ở mục **Releases** rồi chạy. Nếu Windows hiện cảnh báo "Unknown publisher", chọn **More info → Run anyway** (file chưa có chữ ký số).

## Cập nhật
Mỗi lần mở, Hub kiểm tra mục Releases, tự tải bản mới, rồi tự cài và mở lại nếu bạn chưa mở ứng dụng nào. Đang dùng dở thì Hub hiện nút **Cập nhật**, và tự cài khi bạn đóng Hub. Repo phải để công khai.

## Đồng bộ danh sách giữa các máy
Danh sách ứng dụng, ghim và ẩn được lưu trên Neon qua `sync/api/apps.js`. Cài một lần trên Vercel:
1. **Add New → Project**, chọn repo `admin-hub`. Ở **Root Directory** chọn thư mục `sync`, rồi **Deploy**.
2. **Storage**: nối cơ sở dữ liệu Neon (dùng chung với Lịch trực được, vì mỗi bên có bảng riêng). Vercel tự thêm `DATABASE_URL`.
3. **Settings → Environment Variables**: thêm `APP_PASSWORD`, nên dài và khó đoán.
4. **Deployments → Redeploy**.

Ở mỗi máy, bấm **Đăng nhập**. Chủ Hub để trống tên đăng nhập và nhập `APP_PASSWORD`. Mật khẩu được mã hóa bằng tài khoản Windows của máy đó.

Hub đồng bộ khi mở, khi quay lại cửa sổ, khi bạn đổi danh sách và mỗi 10 phút. Mất mạng thì dùng danh sách lần trước và gửi thay đổi sau. Đăng nhập trong từng ứng dụng không được đồng bộ.

## Phân quyền
- **Chủ Hub** (`APP_PASSWORD`) và **Quản trị**: thấy tất cả, sửa danh sách, quản lý tài khoản ở nút **Người dùng**.
- **Người dùng**: chỉ thấy ứng dụng được giao, ghim cho riêng mình, không sửa được danh sách.

Quyền ở đây chỉ quyết định ứng dụng nào hiện trong Hub. Ai biết link vẫn mở được bằng trình duyệt, nên mỗi ứng dụng phải tự có đăng nhập.

Mỗi tài khoản có kho đăng nhập web riêng trên máy. Khóa, xóa tài khoản hoặc đổi quyền có hiệu lực ở lần đồng bộ kế tiếp, tối đa 10 phút. Không đưa `APP_PASSWORD` cho người dùng.

Mật khẩu của **Người dùng** do quản trị cấp: người dùng không tự đổi được, quản trị xem lại ở nút **Xem mật khẩu**. Mật khẩu này được lưu mã hóa bằng khóa lấy từ `APP_PASSWORD`; đổi `APP_PASSWORD` thì phải đặt lại mới xem được, còn đăng nhập vẫn bình thường. Mật khẩu của **Quản trị** không xem lại được, quản trị tự đổi.

## Phím tắt
F5 tải lại · Ctrl+W đóng tab · Ctrl+Tab chuyển tab · Ctrl+H trang chính · Ctrl + / Ctrl - / Ctrl 0 cỡ chữ

## Sửa và đóng gói
```
npm install
npm start          # chạy thử
npm run build      # tạo file cài trong dist/
```
## Phát hành bản mới
```
npm version patch  # tăng phiên bản, tạo commit và tag
git push --follow-tags
```
GitHub Actions tự đóng gói và đăng lên Releases. Nếu đăng bằng tay, phải tải lên đủ 3 file trong `dist/`: file `.exe`, file `.exe.blockmap` và `latest.yml`.

Mục **About** ở cột trái là cố định, địa chỉ nằm ở `ABOUT` trong `src/main.js`.

Danh sách ban đầu nằm ở `src/apps.json`; danh sách bạn đã chỉnh nằm ở `%APPDATA%\UEH Admin Hub\hub.json`.
