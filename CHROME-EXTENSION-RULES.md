# Quy chuẩn xây dựng & phát hành Chrome Extension (Manifest V3)

Tài liệu tham khảo nhanh để đảm bảo extension an toàn, dễ bảo trì và đáp ứng chính sách duyệt của **Chrome Web Store (CWS)**.

## 1. Cấu trúc & Manifest V3
- Bắt buộc dùng `"manifest_version": 3`.
- **Không tải mã chạy từ xa** (remote JS/CSS): mọi script phải đóng gói sẵn trong thư mục extension.
- **Không dùng mã thực thi động hoặc làm rối mã (obfuscation)**: tránh `eval()`, `new Function()`, minify/pack khó đọc hoặc lạm dụng `atob()`/`btoa()` cho URL thanh toán/điều hướng (dễ bị bộ quét tự động của CWS gắn cờ).
- Đủ bộ icon chuẩn: `16x16`, `32x32`, `48x48`, `128x128`.
- **Tách riêng 2 bản cấu hình**:
  - **Bản Dev / GitHub (cài tay)**: giữ trường `"key"` trong `manifest.json` để cố định Extension ID.
  - **Bản nộp CWS**: **xoá trường `"key"`** (Google tự gán khoá khi upload) và gỡ các tính năng/domain bị CWS cấm.

## 2. Nguyên tắc Quyền tối thiểu (Least Privilege)
- Chỉ xin đúng quyền thực sự cần cho **mục đích duy nhất (Single Purpose)** của extension.
- **Ưu tiên `optional_permissions`** cho các quyền nhạy cảm không bắt buộc với mọi người dùng:
  - Ví dụ: chuyển `"cookies"` sang `optional_permissions`, chỉ gọi `chrome.permissions.request({ permissions: ["cookies"] })` khi người dùng chủ động bật tuỳ chọn cần đăng nhập.
- **Tránh `<all_urls>`** nếu có thể thay bằng `activeTab` hoặc danh sách domain cụ thể.
- Nếu bắt buộc dùng `webRequest`, `nativeMessaging`, `cookies` hoặc `<all_urls>`, phải chuẩn bị sẵn **giải trình ngắn gọn từng quyền** để điền vào mục *Privacy practices* trên CWS Developer Dashboard.

## 3. Chính sách bản quyền & nội dung
- **Không hỗ trợ tải video từ YouTube** trên bản nộp CWS (vi phạm điều khoản dịch vụ YouTube — lý do bị từ chối/gỡ phổ biến nhất).
- **Không hỗ trợ vượt DRM** (Netflix, Disney+, Spotify...) hoặc **vượt cơ chế chống bot** (Cloudflare, CAPTCHA, giả mạo TLS fingerprint).
- Ghi rõ trong mô tả Store: *"Extension không hỗ trợ tải từ YouTube hoặc nội dung được bảo vệ DRM"*.

## 4. Bảo mật mã nguồn Extension & Native Host
### Phía Extension (JS/HTML)
- **Chống XSS**: ưu tiên `textContent` / tạo DOM an toàn; bắt buộc thoát HTML (`esc()`) khi buộc phải dùng `innerHTML` với dữ liệu động (tên file, phiên bản host, đường dẫn, ID).
- **Kiểm tra giao thức URL**: trước khi gọi `chrome.tabs.create({ url })`, chỉ cho phép `https://` (hoặc `http://` khi thật sự cần).
- **CSP mặc định của MV3**: không viết inline `<script>` hay inline `onclick="..."` trong HTML; tách toàn bộ JS ra file `.js`.

### Phía Native Messaging Host (nếu có)
- **Khóa nguồn gốc (`allowed_origins`)**: chỉ cho phép đúng Extension ID của bạn kết nối.
- **Xác thực & cô lập đầu vào**:
  - Chặn `argument injection` (đặt `--` trước URL khi gọi công cụ CLI như `aria2c`).
  - Lọc `\r`, `\n` khỏi HTTP headers (`User-Agent`, `Referer`, `Origin`, `Cookie`) để chống CRLF injection.
  - Kiểm tra `os.path.realpath()` trước khi mở file/thư mục (`open_path`), chỉ cho phép trong phạm vi an toàn (ví dụ `Downloads` hoặc thư mục log).
  - Che token/chữ ký nhạy cảm (`sign`, `sig`, `token`, `key`, `auth`, `cookie`, `password`) trước khi ghi log.
- **An toàn file tải về**: cách ly tải Torrent vào thư mục con riêng (ví dụ `Downloads\VideoDetector-Torrents\`), tắt ghi đè (`--allow-overwrite=false`), và cảnh báo người dùng nếu phát hiện file thực thi/kịch bản (`.exe`, `.msi`, `.bat`, `.ps1`, `.js`, `.lnk`...).
- **Quy tắc bắt buộc khi sửa `native-host`**: mỗi lần thay đổi mã nguồn bên trong `native-host/` (đặc biệt là `host.py`), **phải tăng `VERSION` trong `host.py`**, đồng bộ `HOST_MIN` trong `extension/popup.js` và `#define MyAppVersion` trong `installer/VideoDetector.iss`, sau đó **build lại bộ cài Windows (`VideoDetectorSetup.exe`)** bằng `installer\build_exe.bat` + Inno Setup và đính kèm bản mới lên GitHub Release. (Nếu chỉ sửa giao diện/JS phía `extension/` mà không chạm `native-host/` thì không cần build lại bộ cài.)

## 5. UX, Quyền riêng tư & Donate
- **Quyền riêng tư (Privacy Policy)**: bắt buộc có một trang công khai (ví dụ `PRIVACY.md` trên GitHub) nêu rõ:
  - Dữ liệu nào extension đọc (URL trang, metadata, cookie nếu người dùng bật).
  - Dữ liệu xử lý ở đâu (cục bộ trên máy người dùng, **không** gửi về server bên thứ ba hay bán dữ liệu).
- **Donate / Buy Me a Coffee**:
  - Luôn **tự nguyện**, không popup ép ủng hộ, không dùng làm paywall mở khóa tính năng.
  - Không nhúng thẳng số tài khoản/SĐT nhạy cảm dạng chữ thường trong repo công khai nếu muốn giữ riêng tư; ưu tiên link trung gian (ví dụ **`PayPal.Me`** — lưu ý tài khoản PayPal Việt Nam **không** hỗ trợ endpoint `/donate/`).
  - Thiết kế popover/nút donate theo luồng bố cục tự nhiên (tránh `position: fixed` quá cao gây cắt hình trong cửa sổ popup nhỏ).

## 6. Quy trình đóng gói & Checklist trước khi Release / nộp CWS
- [ ] Đã kiểm tra cú pháp toàn bộ file `.js` (`node --check`).
- [ ] Đã kiểm tra cú pháp `host.py` (nếu có sửa `native-host`).
- [ ] Đã đồng bộ `"version"` giữa `manifest.json`, `CHANGELOG.md`, `VideoDetector.iss` và `HOST_MIN` (nếu đổi `host.py`).
- [ ] Đã loại bỏ file rác khỏi bản đóng gói (`.venv/`, `__pycache__/`, `*.log`, `*.exe`, `*.zip`, `.git/`).
- [ ] Đã cập nhật `PRIVACY.md` công khai nếu thêm/bớt quyền trong `manifest.json`.
- [ ] *(Riêng bản nộp CWS)* Đã xoá `"key"` trong `manifest.json`, gỡ `*://*.youtube.com/*`, chuẩn bị ảnh `1280×800` và ghi chú hướng dẫn test cho reviewer (*Notes for reviewers*).
- [ ] *(Bắt buộc khi có thay đổi trong `native-host/`)* Đã tăng `VERSION` (`host.py`) + `HOST_MIN` (`popup.js`), chạy `installer\build_exe.bat`, compile `installer\VideoDetector.iss` bằng Inno Setup để build lại `VideoDetectorSetup.exe`, và upload lên GitHub Release.
