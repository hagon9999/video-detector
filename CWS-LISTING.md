# Bộ nội dung nộp Chrome Web Store — Video Detector (v2.14.6)

Tất cả nội dung bên dưới khớp với `cws-build/manifest.json` (v2.14.6) và file zip `video-detector-cws-v2.14.6.zip` để bạn copy-paste trực tiếp lên **Chrome Web Store Developer Dashboard**.

## 1. Thông tin cơ bản (Store Listing)
- **Tên tiện ích (Name):** `Video Detector`
- **Danh mục (Category):** `Productivity` (hoặc `Tools`)
- **Ngôn ngữ chính (Primary language):** `Vietnamese` (có thể thêm bản tiếng Anh nếu muốn)
- **Mô tả ngắn (Summary — tối đa 132 ký tự):**
  - **Tiếng Việt:** `Phát hiện video trên trang web và tải về nhanh chóng. Hỗ trợ MP4, HLS/DASH, Torrent/Magnet và Side Panel.`
  - **Tiếng Anh:** `Detect non-DRM videos and magnet/torrent links on web pages and download them directly or via an optional local helper.`

## 2. Mô tả chi tiết (Detailed Description)

### Tiếng Việt
```text
Video Detector giúp bạn phát hiện các luồng video không có DRM trên trang web và tải về chỉ với một cú bấm.

Tính năng nổi bật:
• Tự động nhận diện video trực tiếp (MP4, WebM, MKV...) và luồng phát trực tuyến (HLS .m3u8, DASH .mpd).
• Chế độ tải HLS ngay trong trình duyệt (ít RAM, ghi trực tiếp xuống ổ đĩa theo định dạng .ts) cho video dài không mã hóa.
• Hỗ trợ tải nâng cao qua trình hỗ trợ máy tính tuỳ chọn (Windows): ghép hình + tiếng HLS/DASH thành MP4, tăng tốc đa kết nối, gộp nhiều đoạn video và tải Torrent/Magnet (cô lập thư mục tải riêng + cảnh báo nếu có file thực thi/kịch bản).
• Giao diện gọn gàng hỗ trợ sáng/tối, bộ lọc theo loại (Tất cả / Video / HLS-DASH / Torrent), Side Panel (Alt+Shift+V) và trình quản lý toàn màn hình.
• Tôn trọng quyền riêng tư: không quảng cáo, không theo dõi, không gửi dữ liệu hay cookie tới máy chủ bên thứ ba. Quyền đọc cookie là tuỳ chọn (optional) và chỉ được xin khi bạn chủ động bật "Dùng đăng nhập trình duyệt".

Lưu ý quan trọng:
Phiên bản Chrome Web Store KHÔNG hỗ trợ tải video từ YouTube và KHÔNG hỗ trợ nội dung được bảo vệ bản quyền DRM (Netflix, Disney+, v.v.). Vui lòng chỉ tải các nội dung bạn sở hữu hoặc được phép lưu trữ.

Hỗ trợ tự nguyện:
Tiện ích hoàn toàn miễn phí và không khoá bất kỳ tính năng nào. Bạn có thể ủng hộ tác giả qua nút Buy Me a Coffee trong thanh tiêu đề nếu thấy công cụ hữu ích.
```

### English
```text
Video Detector detects non-DRM video streams on web pages and lets you download them with one click.

Key features:
• Automatically detects direct video files (MP4, WebM, MKV, etc.) and streaming playlists (HLS .m3u8, DASH .mpd).
• Built-in low-RAM browser HLS downloader (writes directly to disk as .ts) for long unencrypted streams.
• Optional local Windows companion host for advanced tasks: muxing HLS/DASH into MP4, multi-connection acceleration, merging video parts, and Torrent/Magnet downloads (isolated download folder + executable/script file warning).
• Clean light/dark interface with filters (All / Video / HLS-DASH / Torrent), Side Panel (Alt+Shift+V), and a full-page manager view.
• Privacy-first: no ads, no analytics, no tracking, and no third-party data collection. Cookie access is an optional permission requested only when you explicitly enable "Use browser login".

Important notice:
This Chrome Web Store edition does NOT support downloading videos from YouTube and does NOT support DRM-protected content (e.g., Netflix, Disney+). Please only download content you own or have permission to save.

Voluntary support:
The extension is completely free with no locked features. An optional Buy Me a Coffee button is available in the header.
```

## 3. Privacy Practices — Single Purpose
```text
Detects non-DRM video streams (MP4, HLS, DASH) and magnet/torrent links on web pages and lets users download them directly through the browser or an optional local companion downloader.
```

## 4. Giải trình từng quyền (Permission Justifications)
- **`webRequest`**
  ```text
  Reads HTTP response headers (Content-Type, Content-Length, Content-Range, Content-Disposition) and request Referer/Origin headers on active tabs solely to detect downloadable media streams and pass required request context to the user's download. No data leaves the device.
  ```
- **`downloads`**
  ```text
  Downloads direct video files (e.g. MP4, WebM) through Chrome's built-in download manager when the user clicks Download.
  ```
- **`storage`**
  ```text
  Stores user preferences (download concurrency, cookie option) locally and keeps detected media metadata in temporary chrome.storage.session, which is cleared when tabs navigate or close.
  ```
- **`tabs`**
  ```text
  Reads the active tab's URL and title to label detected videos, open the optional browser-based HLS downloader or full manager view, and handle user-initiated external links (help/releases/support).
  ```
- **`clipboardWrite`**
  ```text
  Copies a stream URL, helper command, or installer filename to the clipboard only when the user clicks a Copy button.
  ```
- **`nativeMessaging`**
  ```text
  Communicates locally via stdio with an optional user-installed companion host (com.videodetector.host) for HLS/DASH muxing, multi-connection downloads, merging clips, and opening the user's Downloads folder.
  ```
- **`notifications`**
  ```text
  Shows desktop notifications when a download completes or encounters an error.
  ```
- **`cookies` (trong `optional_permissions`)**
  ```text
  Optional permission requested only when the user explicitly enables "Use browser login" in Settings. Reads cookies for the media/page URL and passes them strictly over local stdio to com.videodetector.host so authenticated streams can be downloaded. Never sent to any external server.
  ```
- **`sidePanel`**
  ```text
  Allows users to open the Video Detector interface in Chrome's Side Panel alongside the active web page (also bound to Alt+Shift+V).
  ```
- **`contextMenus`**
  ```text
  Adds right-click menu entries to open Video Detector or send a selected video/link directly to the extension.
  ```
- **`host_permissions` (`<all_urls>`)**
  ```text
  Required because users can browse and detect non-DRM HTML5/HLS/DASH video streams on any website. YouTube domains are excluded and blocked in this Chrome Web Store build.
  ```

## 5. Khai báo thu thập dữ liệu (Privacy Practices Checkboxes)
- **Are you using remote code?** → `No, I am not using remote code`
- **Data usage**: Không thu thập/bán/chuyển dữ liệu cho bên thứ ba (đánh dấu cam kết 3 ô chứng nhận bên dưới bảng dữ liệu).
- **Privacy policy URL**: dán đường dẫn công khai của file `PRIVACY.md` trên repo GitHub `hagon9999/video-detector` (sau khi đã push lên nhánh `main`).

## 6. Ghi chú cho người duyệt (Notes for Reviewers)
```text
This Chrome Web Store build excludes and blocks all YouTube domains (*://*.youtube.com/*, youtu.be, youtube-nocookie.com, googlevideo.com) and does not support DRM-protected content.

Direct video files (MP4/WebM) and unencrypted HLS streams can be downloaded directly inside the browser without installing any external software. Advanced features (HLS/DASH muxing via yt-dlp/ffmpeg, multi-connection downloads, torrent/magnet via aria2c) use an optional local companion host (com.videodetector.host) linked from the popup to the project's GitHub Releases page.

The "cookies" permission is declared as an optional_permission and is only requested when the user explicitly toggles "Use browser login" in Settings.

The extension includes a voluntary Buy Me a Coffee button (PayPal.Me link and bundled local QR image) that does not lock any functionality or process payment data.
```

## 7. Tài sản cần tải lên Dashboard
- **File gói extension:** `C:\Users\ADMIN\Desktop\File Detect Ext\video-detector-cws-v2.14.6.zip`
- **Icon Store:** `extension/icons/128.png` (`128×128`)
- **Ảnh chụp màn hình (Screenshots):** 1–2 ảnh `1280×800` (hoặc `640×400`) chụp popup/Side Panel đang phát hiện video mẫu không phải YouTube.
- *(Tuỳ chọn)* Ảnh promo nhỏ `440×280`.
