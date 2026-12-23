# Android Mirror

Xem và điều khiển màn hình điện thoại Android trên Windows. Dùng `scrcpy-server` v5.2 chính chủ
(thư mục `vendor/`, giấy phép Apache 2.0) với giao diện riêng viết bằng Electron.

![Android Mirror đang hiện hai máy cạnh nhau ở chế độ Chia ô](docs/screenshot.png)

## Tải về và dùng

**[Tải Android Mirror cho Windows 64-bit](https://github.com/fridaythe13th/scrcpy-UI-for-Windows/releases/latest/download/AndroidMirror-windows-x64.zip)**

1. Giải nén hết file zip ra một thư mục.
2. Mở `Android Mirror.exe`. Nếu Windows cảnh báo SmartScreen (app chưa có chữ ký số): **More info → Run anyway**.
3. Trên điện thoại, bật **Gỡ lỗi USB** trong Tùy chọn nhà phát triển rồi cắm cáp.

Không cần cài thêm gì khác: `adb` và `scrcpy-server` đã có sẵn trong file zip.
Riêng một số hãng điện thoại cần driver USB của hãng thì Windows mới nhận máy.

## Hướng dẫn sử dụng

Trong ảnh ở đầu trang, hai máy đang mở cạnh nhau ở chế độ **Chia ô**.

1. Cắm điện thoại, bấm **Cho phép** khi máy hỏi về gỡ lỗi USB. Máy hiện ở cột **Thiết bị** bên trái,
   kèm hãng, bản Android, kiểu kết nối và pin. Chấm xanh là đang mirror.
2. Chọn kiểu mở ở thanh trên: **Tab**, **Chia ô** hoặc **Cửa sổ**, rồi bấm vào tên máy.
3. Điều khiển thẳng trên hình, hoặc dùng cột nút bên phải mỗi màn hình. Từ trên xuống: tách cửa sổ,
   quay lại, màn hình chính, ứng dụng gần đây, tăng và giảm âm lượng, nguồn, xoay, bảng thông báo,
   tắt màn hình máy, chụp màn hình.
4. Hình giật hoặc mờ thì mở **Chất lượng hình** ở góc dưới bên trái, chỉnh kích thước, bitrate, FPS
   rồi bấm **Áp dụng cho màn hình đang mở**.

### Cách mở màn hình

- **Tab / Chia ô / Cửa sổ** trên thanh công cụ: chọn kiểu mở khi bấm vào thiết bị.
  Rê chuột lên thiết bị sẽ hiện ba nút để chọn kiểu khác cho riêng lần đó.
- Kéo tab sang cạnh một ô để chia đôi, kéo vào giữa để gộp, như VS Code.
- Kéo tab ra ngoài app thì thành cửa sổ mới. Kéo tab từ cửa sổ rời vào thanh tab của
  cửa sổ chính (hoặc cửa sổ rời khác) thì nhập vào đó.
- **Xếp lưới**: hiện tất cả cùng lúc. **Gộp tab**: gom hết về một nhóm, kể cả cửa sổ rời.
- Đóng cửa sổ rời là ngừng mirror. Muốn giữ thì bấm nút “Đưa về cửa sổ chính”.
- Đóng cửa sổ chính sẽ đóng cả các cửa sổ rời.

### Điều khiển

| Thao tác | Kết quả |
| --- | --- |
| Chuột trái, lăn chuột | Chạm, vuốt, cuộn |
| Ctrl + kéo chuột trái | Chụm hai ngón để phóng to, thu nhỏ |
| Chuột phải / chuột giữa | Quay lại / Màn hình chính |
| Gõ phím | Gõ vào máy. Chữ có dấu được gửi bằng cách dán, nên sẽ thay clipboard của máy |
| Ctrl+C, Ctrl+V | Chép qua lại giữa PC và máy. Mọi thứ copy trên máy đều sang clipboard PC |
| Thả file vào màn hình | `.apk` thì cài, file khác thì chép vào `Download` |
| Nút máy ảnh | Lưu ảnh vào `Downloads\Android Mirror` |

## Chưa có

Âm thanh, quay video, và ghép cặp Wi-Fi bằng mã. Với Wi-Fi, chạy `adb pair` hoặc `adb tcpip 5555` trước.

## Dành cho người sửa mã nguồn

Cần Node.js. `adb` nằm trong `vendor/adb`, lấy từ platform-tools của Google.

```powershell
npm install
node node_modules/electron/install.js   # tải Electron, nếu npm chặn script cài đặt
npm start
```

`npm test` chạy test giao thức, `npm run dist` đóng gói vào `release/win-unpacked`.
Viết ghi chú vào `release-notes/v1.0.1.md`, rồi đẩy tag `v1.0.1` lên GitHub thì bản zip được tự đóng gói và đăng ở mục Releases.
