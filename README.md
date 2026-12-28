# UEH Admin Hub

Phần mềm Windows mở và quản lý các ứng dụng nhỏ trong một cửa sổ. Mỗi ứng dụng là một trang web đã deploy, mở thành một tab.

## Cài đặt
Tải `UEH-Admin-Hub-Setup-<phiên bản>.exe` ở mục **Releases** rồi chạy. Nếu Windows hiện cảnh báo "Unknown publisher", chọn **More info → Run anyway** (file chưa có chữ ký số).

## Nền sáng, chiều, tối
Hub dùng nền trắng từ 6:00, nền kem ấm từ 12:00 và nền tối từ 18:00, theo giờ của máy (`DAY` trong `src/main.js`). Nền kem chỉ có ở Hub; ứng dụng mở trong Hub chỉ nhận sáng hoặc tối.

## Cập nhật
Mỗi lần mở, Hub kiểm tra mục Releases, tự tải bản mới, rồi tự cài và mở lại nếu bạn chưa mở ứng dụng nào. Đang dùng dở thì Hub hiện nút **Cập nhật**, và tự cài khi bạn đóng Hub. Repo phải để công khai.

## Đồng bộ danh sách giữa các máy
Danh sách ứng dụng, ghim và ẩn được lưu trên Neon qua `sync/api/apps.js`. Cài một lần trên Vercel:
1. **Add New → Project**, chọn repo `admin-hub`. Ở **Root Directory** chọn thư mục `sync`, rồi **Deploy**.
2. **Storage**: nối cơ sở dữ liệu Neon (dùng chung với Lịch trực được, vì mỗi bên có bảng riêng). Vercel tự thêm `DATABASE_URL`.
3. **Settings → Environment Variables**: thêm `APP_PASSWORD`, nên dài và khó đoán.
4. **Deployments → Redeploy**.

Ở mỗi máy, đăng nhập ở màn hình đầu. Chủ Hub để trống tên đăng nhập và nhập `APP_PASSWORD`. Mật khẩu được mã hóa bằng tài khoản Windows của máy đó.

Hub đồng bộ khi mở, khi quay lại cửa sổ, khi bạn đổi danh sách và mỗi 10 phút. Mất mạng thì dùng danh sách lần trước và gửi thay đổi sau. Đăng nhập trong từng ứng dụng không được đồng bộ.

## Phân quyền
- **Quản trị cấp cao**: chỉ có một, là **Chủ Hub** (đăng nhập bằng `APP_PASSWORD`), không hiện trong danh sách người dùng. Thấy tất cả, sửa danh sách, quản lý mọi tài khoản ở nút **Người dùng**, kể cả tài khoản quản trị.
- **Quản trị**: như trên, nhưng chỉ quản lý được tài khoản **Người dùng** và mật khẩu của chính mình. Thấy các Quản trị khác nhưng không sửa được. Trong các ứng dụng, hai mức quản trị có quyền như nhau, trừ Knowledge Chat: ở đó chỉ Chủ Hub quản lý được tài khoản quản trị.
- **Người dùng**: chỉ thấy ứng dụng được giao, ghim cho riêng mình, không sửa được danh sách.

Với ứng dụng chưa nối đăng nhập, quyền ở đây chỉ quyết định ứng dụng nào hiện trong Hub: ai biết link vẫn mở được bằng trình duyệt, nên ứng dụng đó phải tự có đăng nhập.

## Nhật ký hoạt động
Nút **Nhật ký** ở cột trái chỉ hiện với Chủ Hub. Nhật ký ghi ai đã tạo, sửa, khóa, xóa tài khoản, đổi hoặc xem mật khẩu, và thêm, sửa, ẩn, bỏ ứng dụng, kể cả thay đổi từ Knowledge Chat. Không ghi mật khẩu, không ghi việc đăng nhập hay ghim. Không sửa hay xóa được trong Hub; dòng cũ hơn 1 năm tự bị xóa. Sửa danh sách lúc mất mạng thì giờ ghi là lúc máy đó gửi được lên.

## Đăng nhập chung
Knowledge Chat, Quy trình làm việc, Văn phòng phẩm, Kho thông báo và Lịch trực mở từ Hub là vào luôn. Lịch trực chỉ dành cho quản trị. Quy trình, Văn phòng phẩm và Kho thông báo có hai mức: **Chỉ xem** và **Được sửa**, chọn trong **Người dùng → Sửa**. Khóa tài khoản hoặc thu quyền có hiệu lực trong ứng dụng sau khoảng 2 phút.

Nối thêm một ứng dụng:
1. Máy chủ của ứng dụng nhận `POST /api/hub-login` (trường `ticket`), gọi `POST https://admin-hub-sync.vercel.app/api/verify` với `{ app, ticket }` để lấy `{ user, level, grant }`, rồi tạo phiên. Hỏi lại quyền bằng `{ app, grant }`. Muốn có form đăng nhập ngay trên website thì gửi `{ app, username, password }`, kết quả giống như đổi vé (xem `api/auth.js` của workflow). Mẫu: `api/hub-login.js` của dự án workflow.
2. Thêm mã và địa chỉ ứng dụng vào `HOMES` trong `sync/lib/hub.js`; có hai mức quyền thì thêm vào `levels`.

Vé đăng nhập chỉ được gửi tới địa chỉ trong `HOMES`, nên không sửa được địa chỉ của các ứng dụng này trong Hub. Đổi tên miền thì sửa ở `HOMES`.

Quản trị viên của Knowledge Chat sửa được họ tên, mật khẩu của **Người dùng** Hub (Chủ Hub thì cả **Quản trị**) ngay trong Chat (`sync/api/app-users.js`); thay đổi lưu về Hub nên áp dụng cho mọi ứng dụng. Vai trò và quyền vẫn sửa ở Hub. Người mở Chat từ Hub thì xét quyền theo tài khoản Hub. Quản trị viên dùng tài khoản riêng của website Chat thì cần khóa chung: đặt biến `HUB_ADMIN_KEY` **giống nhau** ở hai dự án Vercel (máy chủ Hub và Knowledge Chat), từ 32 ký tự, rồi Redeploy cả hai. Xóa biến này là tắt.

Quản trị đổi mật khẩu của mình, hoặc đổi `APP_PASSWORD`, thì các ứng dụng đang mở bằng tài khoản đó phải mở lại từ Hub. Từ một mạng, thử sai `APP_PASSWORD` 10 lần thì bị khóa thử 5 phút.

Mỗi tài khoản có kho đăng nhập web riêng trên máy. Khóa, xóa tài khoản hoặc đổi quyền có hiệu lực ở lần đồng bộ kế tiếp, tối đa 10 phút. Không đưa `APP_PASSWORD` cho người dùng.

Mật khẩu của **Người dùng** do quản trị cấp: người dùng không tự đổi được, quản trị xem lại ở nút **Xem mật khẩu**. Mật khẩu này được lưu mã hóa bằng khóa lấy từ `APP_PASSWORD`; đổi `APP_PASSWORD` thì phải đặt lại mới xem được, còn đăng nhập vẫn bình thường. Mật khẩu của **Quản trị** không xem lại được, quản trị tự đổi.

## Phím tắt
Ctrl+K tìm nhanh, mở ứng dụng từ bất cứ đâu · F5 tải lại · Ctrl+W đóng tab · Ctrl+Tab chuyển tab · Ctrl+H trang chính · Ctrl+B thu gọn cột trái · Ctrl + / Ctrl - / Ctrl 0 cỡ chữ

## Sửa và đóng gói
```
npm install
npm start          # chạy thử
npm run build      # tạo file cài trong dist/
```

## Kiểm tra trước khi phát hành
```
npm --prefix sync install
npm test           # chạy máy chủ thật trên cơ sở dữ liệu tạm và mở Hub thật, không đụng dữ liệu đang dùng
npm test -- "dist/win-unpacked/UEH Admin Hub.exe"   # thử bản đã đóng gói
```
## Phát hành bản mới
```
npm version patch  # tăng phiên bản, tạo commit và tag
git push --follow-tags
```
GitHub Actions tự đóng gói và đăng lên Releases. Nếu đăng bằng tay, phải tải lên đủ 3 file trong `dist/`: file `.exe`, file `.exe.blockmap` và `latest.yml`.

Mục **About** ở cột trái là cố định, địa chỉ nằm ở `ABOUT` trong `src/main.js`.

Danh sách ban đầu nằm ở `src/apps.json`; danh sách bạn đã chỉnh nằm ở `%APPDATA%\UEH Admin Hub\hub.json`.
