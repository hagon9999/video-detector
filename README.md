# Video Detector

Extension Chrome/Edge/Brave phát hiện video trên trang web và **tải về chỉ với một cú bấm**.

```
video-detector/
├── extension/    # extension (Load unpacked)
└── native-host/  # trình hỗ trợ chạy yt-dlp trên máy bạn
```

## Cài đặt (làm một lần)

**Bước 1 - Cài extension**
1. Mở `chrome://extensions`, bật **Developer mode**.
2. Bấm **Load unpacked**, chọn thư mục `extension`.

**Bước 2 - Cài trình hỗ trợ** (cần Python 3.9+ và Internet)
```
cd native-host
python install.py
```
Script tự tạo môi trường riêng, cài yt-dlp + ffmpeg, rồi đăng ký với trình duyệt
(Chrome, Edge, Brave, Chromium). Sau đó bấm nút tải lại (↻) của extension ở `chrome://extensions`.

> Không được di chuyển thư mục `native-host` sau khi cài. Nếu lỡ di chuyển, chạy lại `python install.py`.

## Sử dụng
1. Mở trang có video và bấm phát.
2. Bấm biểu tượng extension (số đỏ = số video phát hiện).
3. Bấm **Tải xuống**. Mục **Đang tải / đã tải** ở đầu popup hiện thanh tiến trình.
4. Khi xong, Windows hiện **thông báo** (bấm vào để mở thư mục). File lưu vào thư mục **Downloads**.

- **Tải video của trang này**: nhờ yt-dlp tự tìm video (YouTube, Facebook, TikTok...). Dùng khi danh sách trống hoặc video dạng blob.
- **Chất lượng**: tốt nhất / 1080p / 720p / 480p / chỉ âm thanh MP3.
- **Dùng đăng nhập trình duyệt** (thử nghiệm): cho video yêu cầu đăng nhập.
- Khi một trang tải lỗi: bấm **Cập nhật yt-dlp** trong popup.

Chưa cài trình hỗ trợ thì extension vẫn tải được file trực tiếp (mp4, webm...), còn HLS/DASH sẽ hiện nút sao chép lệnh yt-dlp.



## Giao diện kiểu Video DownloadHelper
- Mỗi video là một **thẻ**: ảnh xem trước, **thời lượng** (kể cả phim 2 tiếng, ví dụ `02:00:00`), nhãn `HLS/HTTP`, nút ✎ đổi tên file, ô chọn **chất lượng** (720p, 480p... kèm dung lượng ước tính, hoặc chỉ MP3) và nút **Tải xuống** (mũi tên ⌄ để sao chép link/lệnh).
- **Gom luồng HLS thành một video**: các playlist cùng thời lượng của một video được gom vào một thẻ (chọn 720p/480p... ở ô chất lượng). Các mảnh nhỏ (segment `.ts/.m4s`) và luồng dưới 10 giây (quảng cáo) bị bỏ qua. Khi tải, các mảnh luôn được ghép lại thành **một file mp4**.
- Luồng đang phát trực tiếp hiện nhãn `live`. Các playlist con trùng lặp được tự ẩn.
- Thanh dưới cùng: ⚙ cài đặt, **Không thấy video?**, 🕘 lịch sử tải, 📁 mở thư mục tải về, 🗑 xoá danh sách, ◧ mở trình quản lý toàn màn hình.

## Tính năng giống IDM
- **Trình quản lý toàn màn hình**: bấm **Mở trình quản lý ↗** trong popup. Hiện video từ mọi tab, có ô **tìm kiếm**, bộ lọc *Video / HLS-DASH*, ô **dán link** để tải trực tiếp.
- **Tăng tốc nhiều kết nối**: file trực tiếp (mp4, mkv...) được chia nhiều phần và tải song song (mặc định 8 kết nối, chọn được 4/8/16). Phù hợp file lớn cỡ 1 GB. Luồng HLS/DASH cũng tải song song các mảnh.
- **Hiện dung lượng, tốc độ, thời gian còn lại** khi đang tải, ví dụ `412 MB / 1.1 GB · 8.2 MB/s · còn 1p 20s`.
- **Dùng đăng nhập trình duyệt** (cookie, bật sẵn): cho video/phim cần đăng nhập. Cookie chỉ gửi cho trình tải trên máy bạn.
- Cần chỗ trống ổ đĩa ≈ dung lượng phim. Luồng HLS cần thêm chỗ ở thư mục tạm trong lúc ghép.

> Sau khi cập nhật bản mới: ghi đè thư mục, bấm ↻ trên extension ở `chrome://extensions`. Không cần chạy lại `install.py`.

## Gộp nhiều phần thành một file (mới)
Trên ảnh xem trước của mỗi video có một vòng tròn nhỏ. Bấm vào các video muốn gộp (số 1, 2, 3… là thứ tự nối), đặt tên rồi bấm **Gộp N phần thành 1 file** ở thanh phía dưới. Các phần được tải lần lượt rồi nối bằng ffmpeg.

## Dung lượng dự đoán cho HLS (mới)
Video HLS không có sẵn dung lượng, nên tiện ích lấy mẫu vài đoạn nhỏ để ước tính (hiện dạng `~2.1GB`). Đây chỉ là số gần đúng.

## Nếu tải bị đứng (ví dụ ở 98%)
- Sau khoảng 90 giây không có dữ liệu mới, trình tải tự báo lỗi và tự thử lại một lần với 1 kết nối (chậm nhưng ổn định).
- Nếu thẻ báo "⚠ không có tiến triển", bấm Huỷ rồi tải lại; vẫn lỗi thì giảm "Tăng tốc" trong ⚙ xuống 1–4 kết nối.
- File vẫn được lưu kể cả khi đóng cửa sổ Chrome giữa chừng.
- Nhật ký lỗi: `~/.video-detector/host.log` (Windows: `C:\Users\<tên bạn>\.video-detector\host.log`). Gửi file này khi cần hỗ trợ.

## Gỡ cài đặt
```
python native-host/install.py --uninstall
```
rồi xoá extension ở `chrome://extensions`.

## Lưu ý
- Video có DRM (Netflix, Disney+...) không tải được.
- Chỉ tải nội dung bạn có quyền tải; tuân thủ điều khoản website và luật bản quyền.
- Extension giữ nguyên ID cố định (nhờ trường `key` trong manifest) để trình hỗ trợ nhận đúng extension; đừng xoá trường này.
