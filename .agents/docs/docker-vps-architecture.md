# Kiến Trúc Docker + Caddy (VPS) & Tauri v2 Thin Client

Tài liệu này mô tả kiến trúc hiện tại của **Auto-WhatsApp** sau khi chuyển từ mô hình nhúng cục bộ (Embedded PostgreSQL + Node child process, tắt Redis) sang mô hình **Backend Containerized (Docker Compose + Redis + PostgreSQL + Evolution API + Caddy HTTPS)** kết hợp với **Tauri v2 Desktop Thin Client** trên Windows.

> [!NOTE]
> Các tài liệu lịch sử của Giai đoạn 1 (`setup-giai-doan-1.md`, `ke-hoach-trien-khai.md`, `stage-1-reference.md`) được giữ nguyên làm tham chiếu quá trình thiết kế ban đầu; toàn bộ vận hành hiện tại tuân theo tài liệu này.

---

## 1. Sơ Đồ Kiến Trúc Tổng Thể

```mermaid
flowchart LR
    subgraph Desktop["Windows Desktop (Tauri v2 Thin Client)"]
        UI["UI (ui/index.html + app.js)"]
        Rust["Rust Core (ureq TLS + System Tray + client.json)"]
        UI <-->|"Tauri IPC"| Rust
    end

    subgraph DevHost["Local Docker Dev (docker-compose.dev.yml)"]
        DevPort["127.0.0.1:8080 -> evolution-api:8080"]
    end

    subgraph VPS["VPS Production (docker-compose.prod.yml + UFW 22,80,443)"]
        Caddy["Caddy 2 (caddy:2-alpine)\nPorts 80, 443 TCP/UDP\nAuto HTTPS + Security Headers"]
    end

    subgraph Net["Docker Internal Network: auto-whatsapp-net"]
        Evo["evolution-api\nevoapicloud/evolution-api:v2.3.8\nPort 8080 (internal)"]
        PG["postgres\npostgres:16-alpine\nPort 5432 (internal)"]
        Redis["redis\nredis:7-alpine\nPort 6379 (internal, AOF + requirepass)"]
        VolEvo[("evolution_instances\n/evolution/instances")]
        VolPG[("pg_data\n/var/lib/postgresql/data")]
        VolRedis[("redis_data\n/data")]

        Evo --> PG
        Evo --> Redis
        Evo --- VolEvo
        PG --- VolPG
        Redis --- VolRedis
    end

    Rust -->|"HTTP + apikey (Dev)"| DevPort --> Evo
    Rust -->|"HTTPS + apikey (VPS)"| Caddy -->|"reverse_proxy evolution-api:8080"| Evo
```

### Nguyên Tắc Tách Biệt & Bảo Mật Mạng

1. **Network Isolation (`auto-whatsapp-net`)**:
   - `postgres` (`postgres:16-alpine`) và `redis` (`redis:7-alpine`) **không publish port ra host** trong cả môi trường dev lẫn prod; chỉ giao tiếp nội bộ trong bridge network `auto-whatsapp-net`.
   - `evolution-api` (`evoapicloud/evolution-api:${EVOLUTION_API_VERSION:-v2.3.8}`) chạy với:
     - `CACHE_REDIS_ENABLED=true`, `CACHE_REDIS_URI=redis://:${REDIS_PASSWORD}@redis:6379/0`, `CACHE_REDIS_SAVE_INSTANCES=true`, `CACHE_LOCAL_ENABLED=false`
     - `DATABASE_PROVIDER=postgresql`, `DATABASE_CONNECTION_URI=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}?schema=public`
     - `DEL_INSTANCE=false`, volume `evolution_instances:/evolution/instances` để giữ phiên WhatsApp qua các lần restart.
     - Log rotation qua Docker `json-file` (`max-size: 10m`, `max-file: 5`).
2. **Local Dev vs VPS Production**:
   - **Dev (`docker-compose.dev.yml`)**: chỉ publish `127.0.0.1:${SERVER_PORT:-8080}:8080`, tránh lộ cổng API ra LAN.
   - **Prod (`docker-compose.prod.yml` + `deploy/caddy/Caddyfile`)**: thêm dịch vụ `caddy:2-alpine` lắng nghe `80/tcp`, `443/tcp`, `443/udp` (HTTP/3), tự động cấp/gia hạn chứng chỉ TLS cho `{$API_DOMAIN}`, nén `zstd`/`gzip`, gắn security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `-Server`), và `reverse_proxy evolution-api:8080`.
3. **Desktop Thin Client (`src-tauri/`)**:
   - Không còn nhúng PostgreSQL, Node.js hay quản lý tiến trình con (`env_builder`, `supervisor`, `job_object`, `pidfile`, `ports`, `secrets` đã được gỡ bỏ).
   - Giao tiếp trực tiếp qua HTTP/HTTPS (`ureq` bật feature `tls`) với header `apikey`.
   - Lưu profile kết nối (`server_url`, `api_key`, `profile_name`, `environment`: `"local-docker"` hoặc `"vps"`) tại `%LOCALAPPDATA%\AutoWhatsApp\config\client.json` (khi dev, nếu chưa có `client.json`, client đọc fallback `SERVER_PORT` và `AUTHENTICATION_API_KEY` từ `.env` của workspace).
   - Ghi log client tại `%LOCALAPPDATA%\AutoWhatsApp\logs\shell.log` (hoặc `APP_LOG_DIR` / `logs/` tùy cấu hình).
   - Hỗ trợ Single-Instance lock (`tauri-plugin-single-instance`) và System Tray (`Connected` / `Disconnected`, Show/Hide, Test Connection, Open Logs Folder, Quit).

---

## 2. Quy Trình Phát Triển Local (Windows + Docker Desktop)

### Bước 1: Kiểm Tra Môi Trường

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check-dev-env.ps1
```

Script kiểm tra: Git, Docker CLI + Docker Compose v2+, Docker Engine daemon, Node.js / `npm.cmd`, Rust/Cargo, MSVC C++ Build Tools (cần để link binary Tauri trên Windows), WebView2 Runtime, `.env` so với `.env.example` (`CACHE_REDIS_ENABLED=true`, các secret không còn placeholder), và thư mục `logs/`, `backups/`.

### Bước 2: Khởi Tạo `.env` Local

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/docker-dev.ps1 -Action init
```

Lệnh này tạo `.env` từ `.env.example` và tự sinh bằng CSPRNG (64 ký tự hex) cho `AUTHENTICATION_API_KEY`, `POSTGRES_PASSWORD`, và `REDIS_PASSWORD`.

### Bước 3: Khởi Động & Kiểm Thử Stack Docker

```powershell
# Khởi động postgres, redis, evolution-api (chờ healthy)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/docker-dev.ps1 -Action up

# Chạy bộ kiểm thử end-to-end (health, Redis cache, auth 401, instance QR, restart persistence, cleanup)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/docker-dev.ps1 -Action test

# Xem logs / trạng thái / dừng stack
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/docker-dev.ps1 -Action logs
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/docker-dev.ps1 -Action status
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/docker-dev.ps1 -Action down
```

### Bước 4: Chạy Tauri Thin Client

```powershell
npm.cmd install
npm.cmd run dev
```

Hoặc kiểm tra Rust không cần link MSVC (nếu host chưa cài MSVC Build Tools):

```powershell
cargo.exe check --manifest-path src-tauri/Cargo.toml
cargo.exe test --manifest-path src-tauri/Cargo.toml
```

---

## 3. Triển Khai Production Trên VPS (Ubuntu/Debian + Caddy HTTPS)

### Bước 1: Trỏ DNS & Bootstrap VPS

1. Trỏ bản ghi DNS `A` (và `AAAA` nếu có IPv6) của domain API (ví dụ `wa-api.example.com`) về IP public của VPS.
2. Clone repository lên VPS và chạy script bootstrap với quyền root:

```bash
sudo bash scripts/vps-bootstrap.sh
```

Script `scripts/vps-bootstrap.sh` thực hiện:

- Cài đặt Docker Engine & Docker Compose plugin (`docker-ce`, `docker-ce-cli`, `containerd.io`, `docker-buildx-plugin`, `docker-compose-plugin`).
- Cấu hình tường lửa **UFW** chỉ mở các cổng cần thiết:
  - `22/tcp` (SSH)
  - `80/tcp` (HTTP – ACME HTTP-01 challenge & redirect sang HTTPS)
  - `443/tcp` và `443/udp` (HTTPS / HTTP/3 qua Caddy)
- Tạo `.env` từ `.env.prod.example` (chmod `600`) và sinh CSPRNG 64-hex cho `AUTHENTICATION_API_KEY`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`.

### Bước 2: Cập Nhật Tên Miền Trong `.env`

Mở `.env` trên VPS và thay `wa-api.example.com` bằng domain thật:

```dotenv
API_DOMAIN=wa-api.example.com
SERVER_URL=https://wa-api.example.com
CORS_ORIGIN=https://wa-api.example.com
```

### Bước 3: Kiểm Tra Config & Khởi Chạy Production Stack

```bash
# Kiểm tra cú pháp Compose & Caddyfile
docker compose -f docker-compose.yml -f docker-compose.prod.yml config --quiet
docker run --rm -v "$PWD/deploy/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile

# Khởi chạy nền
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env up -d
```

### Bước 4: Kết Nối Tauri Thin Client Tới VPS

Mở ứng dụng desktop, chọn profile **VPS (Caddy HTTPS)**, nhập:

- **Server URL**: `https://wa-api.example.com`
- **API Key**: giá trị `AUTHENTICATION_API_KEY` trong `.env` trên VPS
- Nhấn **Save & Test Connection**, sau đó tạo instance và quét mã QR WhatsApp.

---

## 4. Quy Trình Sao Lưu & Khôi Phục (Backup & Restore)

### Sao Lưu (`scripts/backup.sh`)

```bash
bash scripts/backup.sh --env-file .env
```

- Dump PostgreSQL bằng `pg_dump --clean --if-exists` nén gzip vào `backups/pg_<POSTGRES_DB>_<UTC_TIMESTAMP>.sql.gz`.
- Đóng gói volume `evolution_instances` (`/evolution/instances`) bằng container `alpine:3.20` vào `backups/instances_<UTC_TIMESTAMP>.tar.gz`.
- Tự động dọn các bản sao lưu cũ hơn `BACKUP_RETENTION_DAYS` (mặc định `14` ngày).
- Khuyến nghị đặt cron hàng ngày trên VPS (ví dụ `0 3 * * * cd /path/to/auto-whatsapp && bash scripts/backup.sh >> logs/backup.log 2>&1`).

### Khôi Phục (`scripts/restore.sh`)

```bash
bash scripts/restore.sh backups/pg_evolution_YYYYMMDDTHHMMSSZ.sql.gz backups/instances_YYYYMMDDTHHMMSSZ.tar.gz --env-file .env
```

Thứ tự thực hiện an toàn của `restore.sh`:

1. Dừng `evolution-api` để tránh ghi đồng thời trong khi khôi phục.
2. Đảm bảo `postgres` đang chạy và vượt qua `pg_isready`.
3. Giải nén và nạp dump SQL vào PostgreSQL qua `psql -v ON_ERROR_STOP=1`.
4. Nếu truyền file `instances_*.tar.gz`, giải nén khôi phục toàn bộ volume `evolution_instances`.
5. Khởi động lại `evolution-api`.
