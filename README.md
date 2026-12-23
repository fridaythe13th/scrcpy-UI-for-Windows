# Android Mirror

Xem và điều khiển màn hình điện thoại Android trên Windows. Dùng `scrcpy-server` v5.2 chính chủ
(thư mục `vendor/`, giấy phép Apache 2.0) với giao diện riêng viết bằng Electron.

![Android Mirror đang hiện hai máy cạnh nhau ở chế độ Chia ô](docs/screenshot.png)

## Chạy

Cần Windows 64-bit và Node.js. App luôn dùng `adb` kèm theo trong `vendor/adb`
(lấy từ platform-tools của Google), không cần cài thêm. Trên điện thoại phải bật **Gỡ lỗi USB**.

```powershell
npm install
node node_modules/electron/install.js   # tải Electron, nếu npm chặn script cài đặt
npm start
```

`npm test` chạy test giao thức.

## Đóng gói để gửi cho người khác

`npm run dist` tạo thư mục `release/win-unpacked` (tắt app đang chạy từ đó trước).
Nén cả thư mục thành zip rồi gửi; người nhận giải nén và mở `Android Mirror.exe`.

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
