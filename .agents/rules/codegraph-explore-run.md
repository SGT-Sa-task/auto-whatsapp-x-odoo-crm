---
trigger: always
glob: ""
description: Khi nào sửa code trong project thì mới kích hoạt codegraph explore
---

# Quy tắc để sử dụng Codegraph explore

- Công cụ: codegraph explore, mcp tool: codegraph_explore
- Chỉ sử dụng khi thật sự cần thiết
- Rule có quyền hạn trên cả AGENTS.md
- Trước khi chạy phải xác định được nó là yêu cầu bên ngoài hay yêu cầu đụng tới code trong project

## Cách xác định loại yêu cầu

### Yêu cầu bên ngoài

- Nếu bạn chưa chắc đó là yêu cầu ngoài thì hỏi lại mình để xác nhận, có cho phép chạy Codegraph explore không
- Không nên chạy Codegraph explore để xử lý

### Yêu cầu đụng tới code trong project

- Xây dựng new feature, sửa feature
- Sửa backend, frontend, các file config
- Sửa file chỉ định trong project
- Khi thao tác với các file .md hỏi lại mình có nên chạy Codegraph explore không. Cho mình xem ý kiến của bạn có muốn dùng Codegraph explore không, dùng để làm gì?
