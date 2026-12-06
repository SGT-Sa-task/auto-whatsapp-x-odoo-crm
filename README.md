# Auto-WhatsApp (Docker + Caddy VPS + Tauri v2 Thin Client)

Giải pháp vận hành **Evolution API v2** trên **Docker Compose** (PostgreSQL 16 + Redis 7 + Caddy 2 HTTPS) kết hợp ứng dụng desktop **Tauri v2 Thin Client** trên Windows để cấu hình kết nối, quản lý phiên WhatsApp (QR pairing), gửi tin nhắn thử và theo dõi trạng thái qua System Tray.

## Tài Liệu Kiến Trúc

- Kiến trúc Docker + Caddy + Thin Client chi tiết: [.agents/docs/docker-vps-architecture.md](.agents/docs/docker-vps-architecture.md)
- Tài liệu thiết kế ban đầu (lưu trữ tham khảo): [.agents/docs/ke-hoach-trien-khai.md](.agents/docs/ke-hoach-trien-khai.md), [.agents/docs/setup-giai-doan-1.md](.agents/docs/setup-giai-doan-1.md), [.agents/docs/stage-1-reference.md](.agents/docs/stage-1-reference.md)

## Kiến Trúc Tổng Quan

```mermaid
flowchart LR
    Client["Tauri v2 Desktop Thin Client\n(Windows / ureq TLS / System Tray)"]
    Dev["Local Docker Dev\nhttp://127.0.0.1:8080"]
    Caddy["VPS Caddy 2 HTTPS\nhttps://API_DOMAIN (80, 443)"]

    subgraph Docker["Docker Network: auto-whatsapp-net"]
        Evo["evolution-api:v2.3.8\n(:8080 internal)"]
        PG["postgres:16-alpine\n(pg_data volume)"]
        Redis["redis:7-alpine\n(redis_data volume)"]
        Evo --> PG
        Evo --> Redis
    end

    Client -->|"Dev (apikey)"| Dev --> Evo
    Client -->|"Prod (apikey)"| Caddy -->|"reverse_proxy"| Evo
```

## Cấu Trúc Repository

```text
auto-whatsapp/
├── .agents/docs/                 # Tài liệu kiến trúc & lịch sử thiết kế
├── .vscode/                      # Cấu hình VS Code / Antigravity (tasks.json, launch.json)
├── deploy/caddy/Caddyfile        # Reverse proxy + Auto HTTPS + Security headers cho VPS
├── scripts/
│   ├── check-dev-env.ps1         # Kiểm tra toolchain (Git, Docker, Node, Rust, MSVC, WebView2) & .env
│   ├── docker-dev.ps1            # Quản lý Docker dev stack (init, up, down, restart, status, logs, test)
│   ├── vps-bootstrap.sh          # Cài Docker, mở UFW (22/80/443) và khởi tạo .env prod trên VPS
│   ├── backup.sh                 # Sao lưu PostgreSQL + volume evolution_instances vào backups/
│   └── restore.sh                # Khôi phục PostgreSQL + volume evolution_instances từ bản sao lưu
├── src-tauri/                    # Rust Tauri v2 Thin Client (config, client TLS, paths, logger, tray)
├── ui/                           # Giao diện Thin Client (Server profile, Instances/QR, Test Send, Logs)
├── docker-compose.yml            # Stack lõi: postgres, redis, evolution-api (mạng nội bộ auto-whatsapp-net)
├── docker-compose.dev.yml        # Override dev: publish evolution-api chỉ trên 127.0.0.1:8080
├── docker-compose.prod.yml       # Override prod: thêm Caddy HTTPS trên ports 80 & 443
├── .env.example                  # Mẫu biến môi trường Local Docker Dev
├── .env.prod.example             # Mẫu biến môi trường VPS Production
└── package.json                  # Scripts Tauri & Docker wrapper
```

## Hướng Dẫn Phát Triển Local (Windows + Docker Desktop)

### 1. Kiểm Tra Môi Trường

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\check-dev-env.ps1
```

Hoặc dùng VS Code / Antigravity task (`Ctrl+Shift+P` → **Tasks: Run Task**) → **Env: Check Dev Environment**.

> **Lưu ý PowerShell trên Windows:** Nếu `ExecutionPolicy` là `Restricted`, dùng `npm.cmd` (ví dụ `npm.cmd install`, `npm.cmd run dev`) thay cho `npm`, và chạy script `.ps1` với `-ExecutionPolicy Bypass`.

### 2. Khởi Tạo `.env` & Chạy Docker Dev Stack

```powershell
# Tạo .env từ .env.example với CSPRNG secrets (POSTGRES_PASSWORD, REDIS_PASSWORD, AUTHENTICATION_API_KEY)
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\docker-dev.ps1 -Action init

# Bật stack (postgres, redis, evolution-api) trên 127.0.0.1:8080
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\docker-dev.ps1 -Action up

# Chạy kiểm thử end-to-end (healthcheck, Redis cache, auth 401, instance QR, restart persistence)
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\docker-dev.ps1 -Action test

# Xem logs hoặc tắt stack
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\docker-dev.ps1 -Action logs
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\docker-dev.ps1 -Action down
```

Các tác vụ tương ứng cũng có sẵn trong [.vscode/tasks.json](.vscode/tasks.json):
`Docker: Init Dev .env`, `Docker: Up (Dev)`, `Docker: Down`, `Docker: Logs`, `Docker: Test Stack`.

### 3. Chạy Tauri v2 Desktop Thin Client

```powershell
npm.cmd install
npm.cmd run dev
```

Các lệnh kiểm tra Rust (khi chỉ cần compile/test Rust crate):

```powershell
cargo.exe check --manifest-path src-tauri\Cargo.toml
cargo.exe test --manifest-path src-tauri\Cargo.toml
```

> Lưu ý: Để build/link file thực thi `.exe` trên Windows (`npm.cmd run dev` hoặc `npm.cmd run build:debug`), máy cần cài **MSVC C++ Build Tools** (`Microsoft.VisualStudio.Workload.VCTools`) và **WebView2 Runtime**.

## Triển Khai Production Trên VPS (Caddy HTTPS)

1. Trỏ bản ghi DNS `A`/`AAAA` của tên miền API (ví dụ `wa-api.example.com`) về IP của VPS Ubuntu/Debian.
2. Chạy bootstrap trên VPS để cài Docker Engine/Compose, bật **UFW** mở các cổng **`22/tcp`, `80/tcp`, `443/tcp`, `443/udp`**, và tạo `.env` từ `.env.prod.example`:

   ```bash
   sudo bash scripts/vps-bootstrap.sh
   ```

3. Chỉnh sửa `.env` trên VPS để điền domain thật:

   ```dotenv
   API_DOMAIN=wa-api.example.com
   SERVER_URL=https://wa-api.example.com
   CORS_ORIGIN=https://wa-api.example.com
   ```

4. Kiểm tra cấu hình và khởi chạy stack production:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml config --quiet
   docker run --rm -v "$PWD/deploy/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env up -d
   ```

5. Trên **Tauri Desktop Thin Client**, chọn môi trường **VPS**, nhập `https://wa-api.example.com` và `AUTHENTICATION_API_KEY`, sau đó nhấn **Save & Test Connection**.

## Sao Lưu & Khôi Phục Dữ Liệu (Backup & Restore)

- **Sao lưu** cơ sở dữ liệu PostgreSQL (`pg_<db>_<timestamp>.sql.gz`) và volume session WhatsApp (`instances_<timestamp>.tar.gz`) vào thư mục `backups/` (tự giữ tối đa `BACKUP_RETENTION_DAYS=14` ngày):

  ```bash
  bash scripts/backup.sh --env-file .env
  ```

- **Khôi phục** từ các tệp sao lưu (tự dừng `evolution-api`, nạp SQL vào PostgreSQL, giải nén volume `evolution_instances`, rồi bật lại `evolution-api`):

  ```bash
  bash scripts/restore.sh backups/pg_evolution_YYYYMMDDTHHMMSSZ.sql.gz backups/instances_YYYYMMDDTHHMMSSZ.tar.gz --env-file .env
  ```
