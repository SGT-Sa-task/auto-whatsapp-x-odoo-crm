my-tauri-app/
├── src/ # Frontend (React, Vue, Svelte, Solid...)
│ ├── components/ # UI components thuần túy
│ ├── features/ # Chia theo nghiệp vụ (auth, sync, settings...)
│ ├── services/ipc.ts # Gom toàn bộ hàm gọi invoke() vào một chỗ
│ └── types/ # TypeScript interfaces đồng bộ với Rust structs
│
├── src-tauri/ # Rust Backend
│ ├── capabilities/ # Phân quyền truy cập API cho từng cửa sổ
│ │ └── default.json
│ ├── icons/ # Icon ứng dụng các kích thước
│ ├── src/
│ │ ├── commands/ # Các hàm #[tauri::command] giao tiếp với UI
│ │ │ ├── mod.rs
│ │ │ └── file_ops.rs
│ │ ├── core/ # Business logic thuần Rust (không dính tới Tauri)
│ │ ├── models/ # Structs, DTOs (derive Serialize, Deserialize)
│ │ ├── error.rs # Custom Error enum chuẩn hóa trả về Frontend
│ │ ├── state.rs # Quản lý AppState (DB pool, config, cache...)
│ │ ├── lib.rs # Khởi tạo Builder, đăng ký plugin & handler
│ │ └── main.rs # Entry point desktop (chỉ gọi app_lib::run())
│ ├── Cargo.toml
│ └── tauri.conf.json # Cấu hình build, window, bundle, security
└── package.json
