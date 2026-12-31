# Lịch sử phiên bản

## 2.14.9
- Dịch nốt toàn bộ chuỗi trong `background.js` (menu chuột phải, thông báo hệ thống, trạng thái bắt đầu/cập nhật `yt-dlp`, lỗi ngắt tiến trình nền/mất kết nối) sang `chrome.i18n.getMessage()` với **154 khoá** đối chiếu 1-1 giữa `en` và `vi`.
- Tự động ẩn nút **MoMo** với người dùng ngôn ngữ không phải tiếng Việt (giữ nút **PayPal** căn giữa).
- Bổ sung hướng dẫn tự động theo hệ điều hành: hiện bộ cài Windows cho máy Windows, và hướng dẫn dùng chế độ tải HLS nhẹ trong trình duyệt / lệnh `yt-dlp` cho macOS & Linux.
- Chuẩn hoá `friendlyError()` bắt được cả thông báo lỗi tiếng Anh lẫn tiếng Việt; sửa `contextMenus` đọc cookie sang `saved.cookies === true`.

## 2.14.8
- Hoàn thiện đa ngôn ngữ **Full i18n (`en` / `vi`)** cho toàn bộ giao diện bên trong extension (`popup.html`, `popup.js`, `browser_dl.html`, `browser_dl.js`) bằng `chrome.i18n.getMessage()` với 138 khoá đối chiếu đầy đủ giữa `_locales/en/messages.json` và `_locales/vi/messages.json`.
- Không thay đổi logic bắt link/tải video chính và không cần build lại `VideoDetectorSetup.exe` (`HOST_MIN` giữ nguyên `2.8.0`).

## 2.14.7
- Hỗ trợ đa ngôn ngữ chuẩn Chrome MV3 (`_locales/en/messages.json` và `_locales/vi/messages.json`), đặt `default_locale: "en"` và dùng khoá `__MSG_*__` trong `manifest.json` để Chrome Web Store tự hiển thị tên/mô tả theo ngôn ngữ trình duyệt và cho phép tạo nhiều bản Store Listing (Anh / Việt).

## 2.14.6
- Chuyển quyền `"cookies"` từ `permissions` bắt buộc sang **`optional_permissions`** trong `manifest.json` để giảm quyền nhạy cảm khi cài mới và dễ qua vòng duyệt Chrome Web Store.
- Cập nhật `extension/popup.js` chỉ gọi `chrome.permissions.request({ permissions: ["cookies"] })` khi người dùng chủ động bật tuỳ chọn *Dùng đăng nhập trình duyệt*.

## 2.14.5
- Chuyển nút **PayPal** sang mở trực tiếp link `PayPal.Me`, bỏ `atob()` và gỡ email cá nhân khỏi `extension/popup.js` để sạch mã nguồn và tránh cảnh báo obfuscation khi duyệt Chrome Web Store.

## 2.14.4
- Siết chặt bộ lọc chung `SPLIT_EXT_RE` trong `background.js` (cả `classify()` lẫn `case "found"`) và `popup.js` (`allItems()`): chặn triệt để các file/track `.m4s`, `.m4a`, `.cmfv`, `.cmfa`, `.aac`, `.ts` tách rời (kể cả các mục cũ còn kẹt trong `chrome.storage.session`), giúp danh sách không bị lẫn track rời chỉ có hình hoặc chỉ có tiếng.

## 2.14.3
- Áp dụng bộ lọc chung trong `site_hooks.js` để bỏ qua các file/track adaptive tách rời (`.m4s`, `.ts`, `.cmfv`, `.cmfa`, `.aac`, `.m4a`, `.mp3`, `.vtt`, `.srt`, `.ass`) trên mọi nền tảng, chỉ giữ lại manifest hoàn chỉnh (`.m3u8`, `.mpd`) hoặc file progressive đầy đủ — tránh tải nhầm file chỉ có tiếng/hình và để extension tự ưu tiên thẻ `PAGE` (gửi URL trang cho `yt-dlp` ghép hình + tiếng).
- Bỏ việc phát ra `dash.video[].baseUrl` rời rạc trong `extractBilibili()`.

## 2.14.2
- Sửa lỗi mã QR MoMo bị cắt cạnh dưới trong popup: chuyển khung Donate vào luồng bố cục để cửa sổ popup tự giãn vừa đủ chiều cao, cân chỉnh kích thước QR và làm rõ nét icon MoMo.
- Sửa lỗi PayPal báo *“Donations aren't supported in this organization's country”* (PayPal không hỗ trợ đường dẫn `/donate/` cho tài khoản VN): chuyển sang copy thẳng email PayPal kèm hướng dẫn gửi, đồng thời hỗ trợ điền sẵn `DONATE_B64.paypal_me` nếu muốn mở thẳng link `PayPal.Me`.

## 2.14.1
- Hiển thị trực tiếp mã **QR MoMo (VietQR)** ngay trong popover Donate khi bấm nút MoMo (đọc ảnh cục bộ `extension/icons/momo-qr.jpg`).

## 2.14.0
- Đưa nút **Buy Me a Coffee** dạng icon bắt mắt (không chữ, nền gradient cam-vàng) ra góc phải thanh tiêu đề (`popup.html`), mở popover chọn **PayPal** hoặc **MoMo** chỉ với 1 cú bấm.
- Gắn sẵn tài khoản **PayPal** (lưu dạng Base64 trong `popup.js` thay vì chữ thường trong HTML).

## 2.13.3
- Thêm nút **Tải trình hỗ trợ (Windows)** trong thẻ thông báo popup và mục **⚙ Cài đặt**, mở thẳng trang bản phát hành mới nhất (`releases/latest`) trên GitHub (không cần sửa link mỗi khi ra bản mới).

## 2.13.2
- Nâng cấp thông báo chưa cài trình hỗ trợ ngay trên giao diện popup và Cài đặt: hiển thị hướng dẫn 3 bước rõ ràng trỏ tới `native-host/cai-dat.bat`, kèm nút **Kiểm tra lại** và **Copy tên file cài**.

## 2.13.1
- Loại bỏ tuỳ chọn tải âm thanh **MP3** khỏi `popup.html`, `popup.js` và `host.py`.
- Bổ sung `native-host/cai-dat.bat` giúp người dùng phổ thông cài trình hỗ trợ chỉ với 1 cú bấm (tự kiểm tra/cài Python 3.12 qua `winget` nếu máy chưa có, rồi tự chạy `install.py`).

## 2.13.0
- Làm mới giao diện chuyên nghiệp hơn (`popup.html`, `browser_dl.html`): bảng màu hiện đại hỗ trợ sáng/tối, huy hiệu định dạng phân màu (`HLS`, `DASH`, `TORRENT`, `HTTP`, `PAGE`), thẻ video có độ nổi nhẹ và hiệu ứng hover mượt, logo ứng dụng sắc nét.
- Hiển thị **cảnh báo file thực thi/kịch bản nguy hiểm** trực tiếp ngay trên thẻ tải trong popup và lịch sử (`host.py` v2.8.0 + `background.js` + `popup.js`), thay vì chỉ ghi trong `host.log`.
- Bổ sung mục **Buy Me a Coffee (Ủng hộ tác giả)** gọn gàng trong **⚙ Cài đặt** với 2 lựa chọn **PayPal** và **MoMo**, tích hợp khung cấu hình Base64 + kiểm tra chỉ cho phép `https://` để dễ quản lý và hạn chế quét link tự động.
- Nâng `HOST_MIN` lên `2.8.0`.

## 2.12.0
- Cải thiện bảo mật toàn diện (`host.py` v2.7.0 + `extension` v2.12.0):
  - **Cách ly tải Torrent**: Lưu torrent vào thư mục riêng `Downloads\VideoDetector-Torrents\` thay vì lẫn trực tiếp trong `Downloads`, bật `--no-conf=true`, `--allow-overwrite=false`, `--auto-file-renaming=true`, `--bt-stop-timeout=300`, và thêm `--` trước URL để chống chèn tham số dòng lệnh (`argument injection`).
  - **Chống mở đường dẫn tuỳ ý (`open_path`)**: Chỉ cho phép mở/hiển thị file nằm trong `Downloads` hoặc thư mục chứa `host.log` (kiểm tra bằng `os.path.realpath`).
  - **Che token nhạy cảm trong log**: Thêm `_redact_url()` ẩn giá trị `sign`/`sig`/`token`/`key`/`auth`/`cookie`/`password` khi ghi URL vào log torrent.
  - **Chống XSS trong giao diện popup (`popup.js`)**: Thêm hàm `esc()` thoát HTML trước khi hiển thị `h.version`, `h.path` và extension ID trong `renderNotice()`.
  - Nâng `HOST_MIN` lên `2.7.0`.

## 2.11.0
- Gộp hỗ trợ **Torrent / Magnet** vào Video Detector (all-in-one):
  - Tự phát hiện link `magnet:?xt=...` và file `.torrent` trên trang web (`content.js` + `background.js`), cũng như dán trực tiếp vào ô thêm link ở trình quản lý toàn màn hình.
  - Thêm bộ lọc **Torrent** trong popup/Side Panel, nhãn `MAGNET` / `TORRENT`, hiển thị trạng thái `aria2c` trong **⚙ Cài đặt**.
  - `host.py` v2.6.0 tự gọi `aria2c` (trong `PATH` hoặc đặt cạnh `host.py`) để tải torrent trực tiếp xuống `Downloads`, báo tiến trình và hỗ trợ huỷ sạch sẽ.

## 2.10.0
- Bổ sung chế độ **Tải trong trình duyệt (ít RAM, .ts)** ngay trong menu `⌄` của các thẻ HLS (`browser_dl.html` / `browser_dl.js`): ghi trực tiếp từng mảnh video xuống ổ đĩa qua File System Access API (`showSaveFilePicker`) theo cửa sổ trượt (tối đa 6 mảnh trong RAM), không cần cài Python và không tràn RAM với video dài 2–3 giờ.

## 2.9.1
- Sửa lỗi không phát hiện được playlist HLS dài hơn 2 tiếng: bỏ giới hạn đọc 512 KB trong `inject.js` (chuyển sang đọc riêng chunk đầu qua `getReader()` cho `fetch` và nâng giới hạn `XHR` lên 10 MB).
- Đưa bước kiểm tra `.m3u8`/`.mpd`/`mpegurl`/`dash+xml` lên **trước** bộ lọc tên `segment`/`chunk`/`frag` trong cả `inject.js` và `background.js`.
- Nâng giới hạn đọc playlist lên 10 MB và thời gian chờ `fetchViaFrame` lên 20 giây để giữ đủ thẻ `#EXT-X-ENDLIST` của video dài.

## 2.9.0
- Nâng cấp ghi nhật ký (`host.py` v2.5.0): tự xoay vòng 2 MB, thread-safe flush, tự chọn đường dẫn dự phòng nếu không tạo được `~/.video-detector/host.log`.
- Thay `_Quiet` bằng `_Logger`: ghi chi tiết mọi cảnh báo, lỗi, `Retrying`, `HTTP Error`, `[hlsnative]`, `[Merger]`, `[Fixup]` của `yt-dlp` và thông số yêu cầu (không ghi giá trị cookie để bảo mật) vào `host.log`.
- Thêm nút **Mở file nhật ký** ngay trong **⚙ Cài đặt** của extension và nâng `HOST_MIN` lên `2.5.0`.
- Sửa lỗi mất tiến độ khi thử lại ở 98%: giữ nguyên `tmpdir` cũ và bật `continuedl: True` để `yt-dlp` **tải tiếp phần còn thiếu** thay vì xoá/tạo thư mục mới tải lại từ 0%.

## 2.8.2
- Hiển thị phiên bản extension (`v2.8.2`) trực tiếp trên thanh tiêu đề của popup, Side Panel và trình quản lý toàn màn hình.
- Nâng `HOST_MIN` lên `2.4.1` để cảnh báo rõ ngay đầu giao diện nếu trình tải (`host.py`) trên máy vẫn đang chạy bản cũ chưa được chép đè.

## 2.8.1
- Sửa lỗi tải HLS bị treo ở ~98–99% trong `native-host/host.py` (v2.4.1): giảm `fragment_retries` (25 → 6), `socket_timeout` (30 → 15s), `STALL_TIMEOUT` (90 → 45s), bật `skip_unavailable_fragments`, gửi kèm header `Origin` trong `yt-dlp`, và thêm `postprocessor_hooks` để không báo nhầm "treo" khi ffmpeg đang ghép file.

## 2.8.0
- Bổ sung `site_hooks.js` (chạy trong `MAIN` world theo từng nền tảng: YouTube, Vimeo, Bilibili, Facebook, Instagram, Threads, VK, OK, Kick, Twitcasting) để lấy thẳng URL video/manifest từ cấu hình player (`ytInitialPlayerResponse`, `playerConfig`, `__playinfo__`), `og:video`, `ld+json` và hỗ trợ chuyển video trên SPA.
- Đóng gói hoàn chỉnh thành `video-detector-v2.8.0.zip`.

## 2.7.0
- Nâng cấp bộ phát hiện theo kiến trúc của File Download Helper: bổ sung `inject.js` chạy trong `MAIN` world ở `document_start` để bắt sớm các request `fetch`/`XMLHttpRequest` chứa `.m3u8`/`.mpd`/video (kể cả playlist ẩn dưới đuôi lạ thông qua đọc nội dung `#EXTM3U` / `<MPD`).
- Bổ sung bắt header `Referer` và `Origin` thật qua `webRequest.onBeforeSendHeaders` và nhận diện file qua `Content-Disposition` (giảm lỗi 403 trên CDN chặt).
- Hỗ trợ **Side Panel** (ghim bảng cạnh trang web, tự cập nhật khi chuyển tab), nút mở Side Panel ở thanh công cụ, menu chuột phải (`contextMenus`) và phím tắt `Alt+Shift+V`.
- `host.py` v2.4.0 gửi thêm header `Origin` khi tải (tương thích ngược hoàn toàn với `host.py` v2.3.1).

## 2.6.1
- Tiện ích tự phát hiện trình tải (host.py) chạy bản cũ và báo rõ thư mục cần chép đè; cài đặt hiện phiên bản và đường dẫn trình tải.

## 2.6.0
- Sửa: bấm Huỷ đóng thẻ ngay trên danh sách, không chờ trình tải phản hồi.
- Mới: nút ✕ trên thẻ đang tải để xoá thẻ bất cứ lúc nào, kể cả khi bị kẹt.
- Trình tải tự bỏ tác vụ bị treo sau 8 giây kể từ lúc huỷ và thoát hẳn (không còn tiến trình chạy ngầm).

## 2.5.0
- Gộp nhiều phần thành một file; dự đoán dung lượng HLS; cảnh báo/ tự thử lại khi tải đứng (98%); nhật ký lỗi; mặc định 4 kết nối.
