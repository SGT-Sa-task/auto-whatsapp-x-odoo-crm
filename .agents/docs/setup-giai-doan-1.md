# Hướng Dẫn Setup – Giai Đoạn 1: Thiết Kế Kiến Trúc & Chốt Cấu Hình Môi Trường

**Mục tiêu giai đoạn:** Chốt kiến trúc thành phần, tách bạch đường dẫn dữ liệu với đường dẫn cài đặt, và định nghĩa bộ biến môi trường chuẩn cho mô hình **Desktop All-in-One** sử dụng **Evolution API** (tắt Redis, nhúng PostgreSQL) trước khi dựng môi trường chạy thử ở Giai đoạn 2.

---

## 1. Xác Định Kiến Trúc & Trách Nhiệm Từng Khối

Trước khi tạo thư mục hay cấu hình biến môi trường, cần thống nhất ranh giới giữa các thành phần trên máy người dùng cuối:

- **Desktop Shell (Electron / Tauri):**
  - Quản lý vòng đời ứng dụng (mở, thu nhỏ xuống khay hệ thống, khởi động cùng hệ điều hành, thoát an toàn).
  - Điều phối thứ tự bật/tắt tiến trình con và cung cấp cổng giao tiếp cục bộ cho giao diện / Extension.
- **PostgreSQL Nhúng (Embedded / Portable):**
  - Chạy ở chế độ cục bộ trên cổng nội bộ dành riêng cho ứng dụng.
  - Dữ liệu nằm trong thư mục dữ liệu người dùng (có quyền ghi), tuyệt đối không đặt trong thư mục cài đặt chương trình (thường bị khóa quyền ghi trên hệ điều hành).
- **Evolution API Engine:**
  - Chạy dưới dạng tiến trình con do Desktop Shell quản lý.
  - Đọc cấu hình từ biến môi trường của phiên chạy hiện tại, kết nối trực tiếp vào PostgreSQL cục bộ và tự quản lý cache/queue nội bộ mà không gọi Redis.

---

## 2. Quy Hoạch Cấu Trúc Thư Mục & Phân Tầng Dữ Liệu

Tách rõ **3 vùng lưu trữ** ngay từ giai đoạn thiết kế để tránh lỗi quyền truy cập và tránh mất dữ liệu khi cập nhật ứng dụng:

1. **Thư mục cài đặt (Read-only / App Files):** Chứa mã nguồn/build của Desktop Shell, Evolution API và bộ nhị phân PostgreSQL. Chỉ ghi đè khi nâng cấp phiên bản.
2. **Thư mục dữ liệu người dùng (Persistent User Data):** Chứa thư mục cluster data của PostgreSQL và cấu hình người dùng. Phải giữ nguyên qua các lần cập nhật và hỗ trợ sao lưu/khôi phục.
3. **Thư mục log & tạm (Logs / Temp):** Chứa log riêng cho từng tiến trình (Shell, PostgreSQL, Evolution API) và file tạm; có thể dọn dẹp định kỳ mà không ảnh hưởng dữ liệu phiên làm việc.

---

## 3. Chốt Nguyên Tắc Cấu Hình Môi Trường (Không Dùng Redis)

Thiết lập bộ quy tắc biến môi trường cho môi trường local offline:

- **Tắt Redis & Bật Cache cục bộ:**
  - Đặt cờ tắt Redis (`CACHE_REDIS_ENABLED=false`) để ngăn ứng dụng cố kết nối tới máy chủ Redis ngoài.
  - Đặt cờ bật cache/lưu trữ cục bộ (`CACHE_LOCAL_ENABLED=true`) để xử lý trạng thái tạm thời trong bộ nhớ/cục bộ.
- **Kết nối Database nhúng:**
  - Cấu hình chuỗi kết nối PostgreSQL trỏ tới host nội bộ (`127.0.0.1` hoặc `localhost`) và cổng do tiến trình khởi động cấp phát.
  - Sử dụng tài khoản, mật khẩu và tên database riêng biệt cho ứng dụng thay vì dùng tài khoản mặc định không kiểm soát.
- **Chiến lược cổng (Port Allocation):**
  - Không cố định cứng một cổng duy nhất nếu dễ xung đột trên máy người dùng.
  - Thiết kế cơ chế dò cổng trống khi khởi động và truyền động cổng đó vào biến môi trường của tiến trình con.
- **Bảo mật cấu hình:**
  - Sinh ngẫu nhiên khóa xác thực API (`AUTHENTICATION_API_KEY`) cho từng cài đặt/máy.
  - Giới hạn lắng nghe ở giao diện mạng nội bộ (`127.0.0.1`) thay vì mở ra toàn mạng.

---

## 4. Thiết Kế Vòng Đời Khởi Động & Tắt Ứng Dụng (Lifecycle)

Vẽ sẵn luồng trạng thái để đảm bảo không rớt phiên hoặc kẹt tiến trình:

- **Luồng khởi động (Startup):**
  1. Đọc/tạo cấu hình cục bộ và xác định cổng trống cho PostgreSQL và Evolution API.
  2. Khởi động tiến trình PostgreSQL và chờ kiểm tra sức khỏe (health check) đạt trạng thái sẵn sàng.
  3. Truyền biến môi trường (gồm chuỗi kết nối DB, cấu hình tắt Redis, API key, cổng) và khởi động Evolution API.
  4. Chờ Evolution API sẵn sàng rồi mới mở giao diện / báo hiệu sẵn sàng cho client.
- **Luồng tắt ứng dụng (Shutdown):**
  1. Ngừng nhận yêu cầu mới từ giao diện / Extension.
  2. Dừng tiến trình Evolution API gọn gàng.
  3. Dừng tiến trình PostgreSQL đúng quy trình để flush dữ liệu và giải phóng file khóa (`pid`).

---

## 5. Checklist Nghiệm Thu Giai Đoạn 1

Đánh dấu hoàn tất khi đủ các đầu mục sau:

- [ ] Đã chốt kiến trúc 3 khối (Desktop Shell, PostgreSQL nhúng, Evolution API) và cơ chế giao tiếp nội bộ.
- [ ] Đã phân tách rõ 3 vùng thư mục (cài đặt, dữ liệu người dùng, log/tạm) theo đặc thù hệ điều hành mục tiêu.
- [ ] Đã liệt kê đầy đủ danh sách biến môi trường cho cấu hình **tắt Redis** và **kết nối PostgreSQL cục bộ**.
- [ ] Đã thống nhất cơ chế cấp phát cổng động, quản lý API key cục bộ và luồng khởi động/tắt tuần tự.
- [ ] Đã có bản tài liệu tham chiếu sẵn sàng cho Giai đoạn 2 (dựng và kiểm thử cụm local).
