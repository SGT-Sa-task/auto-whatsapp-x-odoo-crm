### Giai đoạn 1: Thiết kế kiến trúc & Chốt cấu hình môi trường

Xác định cách các thành phần giao tiếp với nhau trên máy người dùng cuối trước khi đóng gói.

- **Thành phần lõi:**
- **Desktop Shell:** Electron (hoặc Tauri) quản lý vòng đời ứng dụng, System Tray và tự khởi động cùng hệ điều hành.
- **Database nhúng:** PostgreSQL chạy cục bộ (qua gói nhúng hoặc bản portable) trỏ thư mục data vào thư mục dữ liệu ứng dụng của người dùng (`appData` / `userData`), tuyệt đối không ghi vào thư mục cài đặt chỉ đọc.
- **API Engine:** Evolution API chạy dưới dạng tiến trình con (child process) do Desktop Shell quản lý.

- **Cấu hình tắt Redis & bật cache cục bộ:**
- Tắt toàn bộ cơ chế kết nối Redis qua biến môi trường (`CACHE_REDIS_ENABLED=false`) và kích hoạt cache/queue cục bộ (`CACHE_LOCAL_ENABLED=true`) để loại bỏ sự phụ thuộc vào dịch vụ Redis bên ngoài.
- Cấu hình `DATABASE_CONNECTION_URI` trỏ tới cổng nội bộ của PostgreSQL nhúng (ưu tiên dò cổng trống tự động để tránh xung đột port).

- **Tiêu chí hoàn tất Giai đoạn 1:** Có bản sơ đồ luồng khởi động – tắt ứng dụng (lifecycle) và danh sách biến môi trường chuẩn cho môi trường local offline.

---

### Giai đoạn 2: Dựng & Kiểm thử cụm Local (Postgres nhúng + Evolution API không Redis)

Xác minh tính ổn định của database và API trên máy dev trước khi đưa vào Desktop Shell.

1. **Khởi tạo PostgreSQL cục bộ:** Thiết lập cơ chế khởi tạo cluster dữ liệu lần đầu, tạo database/user riêng cho Evolution API và kiểm tra tự động bật/tắt sạch sẽ (tránh kẹt file `postmaster.pid` khi tắt đột ngột).
2. **Chạy Evolution API không Redis:** Khởi chạy Evolution API nối vào PostgreSQL cục bộ, kiểm tra migration bảng dữ liệu tự động chạy thành công.
3. **Kiểm thử chức năng cốt lõi:**

- Tạo instance, sinh mã QR / pairing code và kết nối thử tài khoản WhatsApp.
- Gửi tin nhắn văn bản/media và nhận sự kiện qua Webhook local.
- Tắt hẳn tiến trình rồi bật lại để xác nhận phiên đăng nhập giữ nguyên không cần quét lại QR.

- **Tiêu chí hoàn tất Giai đoạn 2:** Hệ thống chạy ổn định liên tục trên máy local không có Redis, không lỗi thiếu bảng hay rớt phiên sau khi restart.

---

### Giai đoạn 3: Tích hợp vào Desktop Shell & Quản lý vòng đời tiến trình

Đưa PostgreSQL và Evolution API vào dưới sự điều phối của ứng dụng Desktop để người dùng không phải mở terminal.

- **Thứ tự khởi động nghiêm ngặt (Startup Sequence):**

1. Dò cổng trống cho PostgreSQL và Evolution API.
2. Khởi động PostgreSQL nhúng và đợi trạng thái _ready_ (health check) trước khi bật Evolution API.
3. Khởi động Evolution API và xác nhận endpoint phản hồi bình thường.
4. Hiển thị giao diện / System Tray và báo sẵn sàng cho ứng dụng chính hoặc Browser Extension.

- **Thứ tự dừng an toàn (Shutdown Sequence):** Khi người dùng thoát app hoặc tắt máy, dừng Evolution API trước rồi mới đóng PostgreSQL an toàn để tránh hỏng dữ liệu hoặc kẹt tiến trình nền.
- **Xử lý lỗi & Log:** Ghi log riêng cho từng tiến trình (Postgres, Evolution API, Desktop Shell) vào thư mục logs của người dùng để dễ chẩn đoán khi có sự cố.
- **Tiêu chí hoàn tất Giai đoạn 3:** App mở/tắt mượt mà, không để lại tiến trình zombie khi thoát, tự phục hồi khi gặp lỗi cổng hoặc mất kết nối tạm thời.

---

### Giai đoạn 4: Đóng gói bộ cài (Installer) & Phân phối

Biến toàn bộ thành 1 file cài đặt duy nhất cho người dùng cuối.

- **Đóng gói tài nguyên:** Gom binary/gói PostgreSQL nhúng, mã nguồn/build của Evolution API và Desktop Shell vào trình đóng gói (ví dụ NSIS / MSIX cho Windows).
- **Tùy biến trải nghiệm cài đặt:**
- Cho phép cài đặt 1-click (Next → Install), tự tạo shortcut và tùy chọn chạy ngầm cùng hệ điều hành.
- Tách biệt thư mục cài đặt (chỉ đọc) và thư mục dữ liệu/session (ghi đọc) để khi cập nhật phiên bản mới không làm mất dữ liệu WhatsApp của người dùng.

- **Kiểm thử trên máy sạch (Clean Machine Test):** Cài đặt và chạy thử trên một máy ảo / máy trắng chưa cài sẵn Node.js, PostgreSQL hay công cụ dev nào.
- **Tiêu chí hoàn tất Giai đoạn 4:** Cài đặt thành công trên máy sạch, chạy đầy đủ tính năng và cập nhật phiên bản không mất dữ liệu.

---

### Giai đoạn 5: Kiểm thử thực tế, Bảo mật & Vận hành

Hoàn thiện các lớp bảo vệ trước khi bàn giao cho người dùng cuối.

- **Kiểm soát rủi ro tài khoản WhatsApp:** Thiết lập giới hạn tần suất gửi, khoảng nghỉ ngẫu nhiên giữa các tin nhắn và cảnh báo rõ cho người dùng về rủi ro spam/khóa số.
- **Bảo mật cấu hình cục bộ:** Sinh ngẫu nhiên `AUTHENTICATION_API_KEY` cho từng cài đặt hoặc khóa truy cập cổng local chỉ ở `127.0.0.1` để ứng dụng lạ trên cùng máy không gọi trái phép.
- **Kế hoạch backup & hỗ trợ:** Hướng dẫn người dùng cách sao lưu/khôi phục thư mục dữ liệu khi đổi máy hoặc gặp sự cố.
