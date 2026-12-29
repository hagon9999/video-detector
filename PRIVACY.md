# Chính sách quyền riêng tư — Video Detector

*Cập nhật lần cuối: 29/12/2026*

**Video Detector** tôn trọng quyền riêng tư của người dùng. Tiện ích này được thiết kế để hoạt động hoàn toàn cục bộ trên trình duyệt và máy tính của bạn.

## 1. Dữ liệu chúng tôi KHÔNG thu thập
- Không thu thập dữ liệu cá nhân, lịch sử duyệt web, hay danh sách video bạn đã xem/tải.
- Không có máy chủ phân tích (analytics), không quảng cáo, không theo dõi (tracking), không bán hoặc chia sẻ dữ liệu với bất kỳ bên thứ ba nào.

## 2. Dữ liệu được xử lý cục bộ và mục đích sử dụng
Để thực hiện đúng chức năng duy nhất là **phát hiện và tải xuống các luồng video không có DRM trên trang web**, tiện ích xử lý tạm thời các thông tin sau **ngay trên thiết bị của bạn**:
- **URL và tiêu đề HTTP (`Referer`, `Origin`, `Content-Type`, `Content-Length`)**: dùng để nhận diện luồng video (MP4, HLS `.m3u8`, DASH `.mpd`) trên tab đang mở. Dữ liệu chỉ lưu trong bộ nhớ phiên (`chrome.storage.session`) và tự xoá khi bạn tải lại/đóng tab.
- **Cookie của trang web**: chỉ được đọc **khi bạn chủ động bật tuỳ chọn "Dùng đăng nhập trình duyệt"** trong phần Cài đặt, và chỉ được truyền **cục bộ qua giao thức Chrome Native Messaging (`stdio`)** tới ứng dụng hỗ trợ `com.videodetector.host` trên chính máy tính của bạn để tải video yêu cầu đăng nhập. Tiện ích không bao giờ gửi cookie tới máy chủ bên ngoài.
- **Cài đặt người dùng (`chrome.storage`)**: lưu cục bộ số kết nối tải và trạng thái tuỳ chọn đăng nhập.

## 3. Trình hỗ trợ máy tính (Native Messaging Host)
Một số tính năng nâng cao (tải HLS/DASH ghép hình + tiếng, tăng tốc đa kết nối, Torrent/Magnet) sử dụng ứng dụng hỗ trợ cài đặt tuỳ chọn trên máy tính (`com.videodetector.host`). Mọi trao đổi diễn ra cục bộ qua `stdio` giữa Chrome và tiến trình trên máy bạn; nhật ký lỗi (`host.log`) được lưu cục bộ tại máy bạn và tự ẩn các tham số chữ ký/token nhạy cảm.

## 4. Liên kết bên ngoài & ủng hộ tự nguyện
Tiện ích có nút **Buy Me a Coffee** hoàn toàn tự nguyện (mở liên kết PayPal.Me hoặc hiển thị mã QR MoMo cục bộ). Tiện ích không xử lý hay lưu trữ bất kỳ thông tin thanh toán nào.

## 5. Giới hạn nội dung
Phiên bản trên Chrome Web Store **không hỗ trợ tải video từ YouTube** và **không hỗ trợ nội dung được bảo vệ bản quyền DRM**.

## 6. Liên hệ
Nếu có câu hỏi về chính sách quyền riêng tư, vui lòng mở Issue tại kho mã nguồn GitHub chính thức của dự án (`hagon9999/video-detector`).

---

# Privacy Policy — Video Detector

*Last updated: December 29, 2026*

**Video Detector** respects your privacy. The extension is designed to operate locally inside your browser and on your own computer.

## 1. Data We Do NOT Collect
- We do not collect personal information, browsing history, or lists of videos you view or download.
- No analytics, no ads, no third-party tracking, and no selling or sharing of user data.

## 2. Locally Processed Data & Purpose
To fulfill its single purpose of **detecting and downloading non-DRM video streams from web pages**, the extension temporarily processes the following data **strictly on your device**:
- **URLs and HTTP headers (`Referer`, `Origin`, `Content-Type`, `Content-Length`)**: used solely to identify video streams (MP4, HLS `.m3u8`, DASH `.mpd`) on the active tab. Stored only in ephemeral session storage (`chrome.storage.session`) and cleared when the tab navigates or closes.
- **Site cookies**: read **only when you explicitly enable "Use browser login"** in Settings, and passed **locally over Chrome Native Messaging (`stdio`)** to the optional local companion host (`com.videodetector.host`) running on your own computer to download authenticated streams. Cookies are never sent to any external server.
- **User preferences (`chrome.storage`)**: stores your local download concurrency setting and login-cookie toggle.

## 3. Optional Local Companion Host
Advanced features (HLS/DASH muxing, multi-connection acceleration, and Torrent/Magnet downloads) rely on an optional locally installed companion host (`com.videodetector.host`). Communication occurs strictly locally via `stdio` between Chrome and your local process. Error logs (`host.log`) remain on your device with sensitive URL query parameters redacted.

## 4. External Links & Voluntary Support
The extension includes an optional **Buy Me a Coffee** button (linking to PayPal.Me or displaying a bundled local MoMo QR image). The extension does not process or store any payment details.

## 5. Content Limitations
The Chrome Web Store edition **does not support downloading videos from YouTube** and **does not support DRM-protected content**.

## 6. Contact
If you have questions about this Privacy Policy, please open an issue on the official GitHub repository (`hagon9999/video-detector`).
