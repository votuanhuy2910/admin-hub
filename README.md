# UEH Admin Hub

Phần mềm Windows mở và quản lý các ứng dụng nhỏ trong một cửa sổ. Mỗi ứng dụng là một trang web đã deploy, mở thành một tab.

## Cài đặt
Tải `UEH-Admin-Hub-Setup-<phiên bản>.exe` ở mục **Releases** rồi chạy. Nếu Windows hiện cảnh báo "Unknown publisher", chọn **More info → Run anyway** (file chưa có chữ ký số).

## Cập nhật
Mỗi lần mở, Hub kiểm tra mục Releases, tự tải bản mới và cài khi bạn đóng Hub, hoặc ngay khi bấm nút **Cập nhật**. Repo phải để công khai.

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

Danh sách ban đầu nằm ở `src/apps.json`; danh sách bạn đã chỉnh nằm ở `%APPDATA%\UEH Admin Hub\hub.json`.
