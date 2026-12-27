---
trigger: model_decision
description: Quy định đường dẫn lưu tài liệu khi dùng skill /build hoặc tạo RESEARCH.md, IMPLEMENTATION.md, PROGRESS.md cho tính năng mới.
---

# Quy Định Đường Dẫn Tài Liệu Skill `/build`

Khi thực hiện quy trình của skill `/build` (bao gồm các lệnh `research`, `implementation`, `progress`, `phase`, `status`) hoặc tạo các tài liệu nghiên cứu, kế hoạch triển khai và theo dõi tiến độ cho một tính năng (`{name}`):

- **Thư mục lưu bắt buộc:** `.agents/docs/{name}/` (tính từ thư mục gốc của workspace) thay cho đường dẫn mặc định `docs/{name}/` trong hướng dẫn của skill `/build`.
- **Các file tương ứng:**
  - `.agents/docs/{name}/RESEARCH.md`
  - `.agents/docs/{name}/IMPLEMENTATION.md`
  - `.agents/docs/{name}/PROGRESS.md`
- **Lưu ý:** Giữ nguyên quy tắc kiểm tra định dạng `{name}` (`^[a-z0-9]+(?:-[a-z0-9]+)*$`) và không ghi đè hoặc xóa các tài liệu hiện có ngoài phạm vi tính năng đang làm.
