---
trigger: model_decision
description: Quy định bắt buộc đọc và tuân thủ tài liệu architecture-playbook (Rust backend & UI frontend) khi thiết kế, thêm mới hoặc chỉnh sửa code trong src-tauri/ và ui/.
---

# Quy Định Tuân Thủ Architecture Playbook

Trước khi thiết kế kiến trúc, tạo module/tính năng mới hoặc chỉnh sửa cấu trúc code trong dự án, agent **bắt buộc** đọc và tuân thủ các playbook tương ứng với phạm vi công việc:

- **Backend (Rust / Tauri — `src-tauri/`):**
  Đọc và tuân thủ `.agents/agent-docs/architecture-playbook/rust-backend-playbook.md` khi làm việc với commands, core services, models, state, error handling và IPC.

- **Frontend (Vue 3 / TypeScript — `ui/`):**
  Đọc và tuân thủ `.agents/agent-docs/architecture-playbook/ui-architecture-playbook.md` khi làm việc với views, components, composables, stores, types và command wrappers.

**Nguyên tắc:**
- Giữ đúng ranh giới tầng (layering) và quy ước đặt tên đã mô tả trong playbook.
- Nếu đề xuất thay đổi khác với playbook, phải nêu rõ lý do và hỏi ý kiến người dùng trước khi thực hiện.
