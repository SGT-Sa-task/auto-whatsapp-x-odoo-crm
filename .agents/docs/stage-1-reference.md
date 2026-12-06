# Tài Liệu Tham Chiếu Kiến Trúc & Cấu Hình – Giai Đoạn 1 (Stage 1 Reference)

> **Phạm vi:** Tài liệu thiết kế chi tiết cho mô hình **Desktop All-in-One** (`auto-whatsapp`), chuẩn hóa toàn bộ đầu mục nghiệm thu của [setup-giai-doan-1.md](./setup-giai-doan-1.md) và làm căn cứ triển khai [ke-hoach-trien-khai.md](./ke-hoach-trien-khai.md) từ Giai đoạn 2 trở đi.

---

## 1. Kiến Trúc 3 Khối & Ranh Giới Giao Tiếp Nội Bộ (`127.0.0.1`)

Ứng dụng vận hành theo mô hình **Desktop All-in-One offline-first** trên máy người dùng cuối, không phụ thuộc Docker, không phụ thuộc Redis ngoài và không mở cổng ra mạng LAN/Internet.

```mermaid
flowchart LR
    subgraph OS["Máy Người Dùng Cuối (Localhost Only)"]
        UI["UI / Browser Extension"]

        subgraph Shell["1. Desktop Shell (Electron / Tauri)"]
            Lifecycle["Process Supervisor & Lifecycle"]
            PortMgr["Dynamic Port Prober (127.0.0.1)"]
            SecretMgr["Key / Config Manager"]
        end

        subgraph API["2. Evolution API Engine (Child Process)"]
            EvoHTTP["HTTP / WebSocket Server<br/>127.0.0.1:&lt;api_port&gt;"]
            EvoCache["In-Memory Local Cache<br/>(CACHE_LOCAL_ENABLED=true)"]
            Baileys["WhatsApp Session Runtime"]
        end

        subgraph DB["3. Embedded PostgreSQL (Child Process)"]
            PG["postgres / pg_ctl<br/>127.0.0.1:&lt;pg_port&gt;"]
            PGData[("Persistent pgdata/")]
        end
    end

    UI -->|"HTTP + apikey header<br/>127.0.0.1:&lt;api_port&gt;"| EvoHTTP
    UI <-->|"IPC / Local Bridge"| Lifecycle
    Lifecycle -->|"1. Start & pg_isready"| PG
    Lifecycle -->|"2. Inject ENV & Spawn"| API
    PG <-->|"Read / Write"| PGData
    EvoHTTP <--> EvoCache
    Baileys -->|"DATABASE_CONNECTION_URI<br/>127.0.0.1:&lt;pg_port&gt;"| PG
```

### 1.1. Trách nhiệm từng khối

| Khối thành phần                                          | Vai trò & Trách nhiệm chính                                                                                                                                                                                                                                                                                                                                                         | Ràng buộc bắt buộc                                                                                                                                                                                               |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Desktop Shell** _(Electron hoặc Tauri)_             | - Quản lý vòng đời ứng dụng: Single-instance lock, System Tray, chạy nền/khởi động cùng OS, thoát an toàn.<br>- Điều phối thứ tự bật/tắt tiến trình con (`PostgreSQL` → `Evolution API`).<br>- Dò cổng trống động trên `127.0.0.1`, sinh & lưu khóa `AUTHENTICATION_API_KEY` cục bộ.<br>- Cung cấp cầu nối giao tiếp (IPC / local HTTP) cho giao diện Desktop và Browser Extension. | - Không đóng vai trò database hay xử lý giao thức WhatsApp trực tiếp.<br>- Phải dọn sạch toàn bộ tiến trình con khi thoát (tránh zombie process).                                                                |
| **2. Embedded PostgreSQL** _(Portable / Bundled Binary)_ | - Lưu trữ bền vững toàn bộ dữ liệu ứng dụng: instances, phiên đăng nhập WhatsApp (auth state), tin nhắn, danh bạ, lịch sử chat, cài đặt.<br>- Chạy cục bộ theo phiên do Desktop Shell bật/tắt (`initdb` lần đầu, `pg_ctl` / `postgres` khi vận hành).                                                                                                                               | - Chỉ lắng nghe trên `127.0.0.1:<pg_port>` (`listen_addresses = '127.0.0.1'`).<br>- Thư mục dữ liệu (`pgdata/`) **bắt buộc** nằm ở vùng Persistent User Data, tuyệt đối không nằm trong thư mục cài đặt chỉ đọc. |
| **3. Evolution API Engine** _(Child Process)_            | - Chạy Node.js/NestJS + Baileys dưới dạng tiến trình con do Desktop Shell spawn.<br>- Đọc cấu hình hoàn toàn từ biến môi trường của phiên chạy hiện tại.<br>- Kết nối trực tiếp PostgreSQL nội bộ để lưu dữ liệu và chạy migration tự động.<br>- Tự quản lý cache/trạng thái tạm thời trong bộ nhớ tiến trình (`CACHE_LOCAL_ENABLED=true`).                                         | - **Tắt hoàn toàn Redis** (`CACHE_REDIS_ENABLED=false`).<br>- Chỉ phục vụ trên `127.0.0.1:<api_port>`, mọi yêu cầu quản trị bắt buộc xác thực qua header `apikey`.                                               |

### 1.2. Ranh giới giao tiếp & Bảo mật cục bộ (`127.0.0.1`)

1. **Cô lập giao diện mạng (Loopback-only Binding):**
   - PostgreSQL cấu hình `listen_addresses = '127.0.0.1'` và tắt Unix socket không cần thiết trên Windows (`-k ""` hoặc chỉ TCP loopback). Tệp `pg_hba.conf` chỉ cho phép kết nối từ `127.0.0.1/32` với cơ chế xác thực mật khẩu (`scram-sha-256`).
   - Evolution API lắng nghe cổng động `<api_port>` và khai báo `SERVER_URL=http://127.0.0.1:<api_port>`.
   - **Lưu ý kiểm thử Giai đoạn 2–3:** Mặc định một số bản phát hành Evolution API gọi `app.listen(SERVER_PORT)` không truyền tham số host (khiến Node.js bind `0.0.0.0` / `::`). Ở Giai đoạn 2, cần kiểm tra trực tiếp mã nguồn/nhánh Evolution API được chọn; nếu biến host chưa được hỗ trợ gốc, Desktop Shell phải truyền wrapper/patch bind cứng `127.0.0.1` để chặn truy cập từ máy khác trong cùng mạng LAN.
2. **Xác thực nội bộ:**
   - Giao tiếp từ Desktop UI / Extension tới Evolution API sử dụng `AUTHENTICATION_API_KEY` duy nhất cho từng máy/cài đặt.
   - Không lưu thông tin nhạy cảm (`AUTHENTICATION_API_KEY`, mật khẩu DB) vào thư mục cài đặt hay file log.
3. **Truyền cấu hình qua Process Environment:**
   - Desktop Shell truyền biến môi trường trực tiếp vào `env` khi spawn tiến trình Evolution API, hạn chế ghi file `.env` chứa secret dạng plaintext vào thư mục cài đặt.

---

## 2. Quy Hoạch Cấu Trúc Thư Mục & Phân Tầng Dữ Liệu (3 Tầng)

Tách biệt hoàn toàn **3 vùng lưu trữ** giúp tránh lỗi phân quyền (`EACCES` / UAC trên Windows) và bảo toàn phiên đăng nhập WhatsApp khi nâng cấp phiên bản mới.

| Tầng       | Tên logic                     | Nội dung lưu trữ                                                                                                                                                | Quyền truy cập runtime       | Chính sách khi Update / Cleanup                                                                      |
| ---------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Tầng 1** | **App Install** _(Read-only)_ | Binary Desktop Shell, bundle Evolution API (`dist/`, `node_modules/`), runtime Node.js nhúng (nếu đóng gói), bộ nhị phân PostgreSQL (`bin/`, `lib/`, `share/`). | **Chỉ đọc** (`Read-only`)    | Ghi đè toàn bộ khi nâng cấp phiên bản. **Không bao giờ** chứa `pgdata/`, `.env` người dùng hay log.  |
| **Tầng 2** | **Persistent User Data**      | `pgdata/` (cụm dữ liệu PostgreSQL), `config/` (cấu hình ứng dụng, salt/secret cục bộ, cấu hình cổng ưu tiên), `backups/` (bản sao lưu người dùng).              | **Đọc / Ghi** (`Read-Write`) | **Giữ nguyên tuyệt đối** qua mọi lần cập nhật hoặc gỡ cài đặt nâng cấp. Hỗ trợ backup/restore.       |
| **Tầng 3** | **Logs / Temp**               | `logs/` (`shell.log`, `postgres.log`, `evolution-api.log`), `temp/` (file tạm media, runtime lock/port state không bền vững).                                   | **Đọc / Ghi** (`Read-Write`) | Cho phép xoay vòng (log rotation) và dọn dẹp định kỳ mà không ảnh hưởng dữ liệu hoặc phiên WhatsApp. |

### 2.1. Ánh xạ đường dẫn chuẩn theo hệ điều hành mục tiêu

> **Lưu ý quan trọng cho Windows (`%APPDATA%` vs `%LOCALAPPDATA%`):**
> Trên Windows, `%APPDATA%` (`Roaming`) có thể bị đồng bộ qua mạng nội bộ doanh nghiệp hoặc OneDrive/Folder Redirection, gây hỏng hoặc khóa file dữ liệu PostgreSQL. Vì vậy, **`pgdata/` phải đặt trong `%LOCALAPPDATA%`**, còn cấu hình nhẹ của người dùng có thể đặt tại `%APPDATA%` (hoặc gom thống nhất dưới `%LOCALAPPDATA%\AutoWhatsApp\` nếu không dùng Roaming).

| Hệ điều hành      | Tầng 1: Read-only App Install                                                                                                | Tầng 2: Persistent User Data                                                                                                                                                                        | Tầng 3: Logs / Temp                                                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Windows**       | - Cài theo user (NSIS/MSIX):<br>`%LOCALAPPDATA%\Programs\AutoWhatsApp\`<br>- Cài toàn máy:<br>`%ProgramFiles%\AutoWhatsApp\` | - Dữ liệu DB (`pgdata/`):<br>`%LOCALAPPDATA%\AutoWhatsApp\data\pgdata\`<br>- Cấu hình & key cục bộ:<br>`%APPDATA%\AutoWhatsApp\config\` _(hoặc `%LOCALAPPDATA%\AutoWhatsApp\config\`)_              | - Logs:<br>`%LOCALAPPDATA%\AutoWhatsApp\logs\`<br>- Temp:<br>`%LOCALAPPDATA%\AutoWhatsApp\temp\`                                                                                             |
| **macOS**         | `/Applications/AutoWhatsApp.app/Contents/Resources/`                                                                         | `~/Library/Application Support/AutoWhatsApp/data/pgdata/`<br>`~/Library/Application Support/AutoWhatsApp/config/`                                                                                   | - Logs:<br>`~/Library/Logs/AutoWhatsApp/`<br>- Temp / Cache:<br>`~/Library/Caches/AutoWhatsApp/`                                                                                             |
| **Linux** _(XDG)_ | `/opt/AutoWhatsApp/` _(hoặc `~/.local/share/AutoWhatsApp/app/`)_                                                             | - Dữ liệu DB:<br>`$XDG_DATA_HOME/AutoWhatsApp/pgdata/` _(mặc định `~/.local/share/AutoWhatsApp/pgdata/`)_<br>- Cấu hình:<br>`$XDG_CONFIG_HOME/AutoWhatsApp/` _(mặc định `~/.config/AutoWhatsApp/`)_ | - Logs:<br>`$XDG_STATE_HOME/AutoWhatsApp/logs/` _(mặc định `~/.local/state/AutoWhatsApp/logs/`)_<br>- Temp / Cache:<br>`$XDG_CACHE_HOME/AutoWhatsApp/` _(mặc định `~/.cache/AutoWhatsApp/`)_ |

### 2.2. Cấu trúc thư mục trong môi trường Dev (Giai đoạn 1–2)

Trong giai đoạn phát triển local trên repo `auto-whatsapp`, các thư mục dữ liệu và log mô phỏng Tầng 2 & Tầng 3 được đặt cục bộ trong workspace và **loại trừ khỏi Git** (`.gitignore`):

```text
auto-whatsapp/
├── .agents/docs/              # Tài liệu kiến trúc & kế hoạch triển khai
├── .vscode/                   # Cấu hình IDE dùng chung cho nhóm dev
├── scripts/                   # Script kiểm tra môi trường & tiện ích dev
├── .env.example               # Mẫu biến môi trường chuẩn Stage 1 (tracked)
├── .env                       # Cấu hình chạy thử máy dev (gitignored)
├── .dev-data/                 # Mô phỏng Tầng 2 trên máy dev (gitignored)
│   ├── pgdata/                # Cluster PostgreSQL local
│   └── config/                # Cấu hình/key thử nghiệm
└── logs/                      # Mô phỏng Tầng 3 trên máy dev (gitignored)
    ├── postgres.log
    ├── evolution-api.log
    └── shell.log
```

---

## 3. Đặc Tả Biến Môi Trường Chuẩn (Không Dùng Redis)

### 3.1. Nhóm biến môi trường của Evolution API

Tất cả các biến dưới đây được Desktop Shell (hoặc `.env` ở Giai đoạn 2) nạp vào tiến trình Evolution API:

#### A. Server & Network Binding (`127.0.0.1` + Dynamic Port)

| Biến môi trường    | Giá trị chuẩn (Stage 1 / Local)          | Mô tả & Quy tắc                                                                                                                      |
| ------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `SERVER_TYPE`      | `http`                                   | Giao thức phục vụ nội bộ trên máy người dùng (không cần TLS nội bộ trên `127.0.0.1`).                                                |
| `SERVER_PORT`      | `<dynamic_api_port>` _(dev mẫu: `8080`)_ | Cổng TCP do Desktop Shell dò và cấp phát động khi khởi động.                                                                         |
| `SERVER_URL`       | `http://127.0.0.1:<dynamic_api_port>`    | URL gốc để Evolution API dựng link nội bộ, QR/callback; luôn dùng `127.0.0.1`.                                                       |
| `SERVER_HOST`      | `127.0.0.1`                              | Địa chỉ lắng nghe nội bộ. _(Cần xác nhận/bổ sung wrapper ở Giai đoạn 2 nếu bản Evolution API upstream không đọc biến này mặc định)._ |
| `CORS_ORIGIN`      | `http://127.0.0.1,app://localhost`       | Giới hạn nguồn gọi từ Desktop UI / Extension cục bộ; tránh dùng `*` ở bản phân phối nếu không cần thiết.                             |
| `CORS_METHODS`     | `GET,POST,PUT,DELETE`                    | Các HTTP method cho phép qua CORS.                                                                                                   |
| `CORS_CREDENTIALS` | `true`                                   | Cho phép gửi header/credentials từ UI cục bộ.                                                                                        |

#### B. Cache (Tắt Redis, Bật Local Cache)

| Biến môi trường              | Giá trị bắt buộc         | Mô tả & Lý do                                                                                                           |
| ---------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `CACHE_REDIS_ENABLED`        | **`false`**              | **Bắt buộc `false`**. Ngăn Evolution API khởi tạo kết nối Redis hoặc crash khi không có Redis server.                   |
| `CACHE_REDIS_URI`            | _(để trống / không đặt)_ | Không cấu hình URI Redis để tránh kết nối nhầm dịch vụ bên ngoài.                                                       |
| `CACHE_REDIS_SAVE_INSTANCES` | `false`                  | Không lưu trạng thái instance vào Redis; dữ liệu phiên đi thẳng vào PostgreSQL nhúng.                                   |
| `CACHE_LOCAL_ENABLED`        | **`true`**               | **Bắt buộc `true`**. Kích hoạt cache cục bộ trong bộ nhớ tiến trình (in-memory) thay thế tầng cache tạm thời của Redis. |
| `CACHE_LOCAL_TTL`            | `86400`                  | Thời gian sống mặc định (giây) cho dữ liệu cache cục bộ trong RAM.                                                      |

#### C. Embedded PostgreSQL & Persistence

| Biến môi trường                   | Giá trị chuẩn (Stage 1 / Local)                                                  | Mô tả & Quy tắc                                                                                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_PROVIDER`               | **`postgresql`**                                                                 | Khai báo sử dụng PostgreSQL.                                                                                                                        |
| `DATABASE_CONNECTION_URI`         | `postgresql://<pg_user>:<pg_password>@127.0.0.1:<pg_port>/<pg_db>?schema=public` | Trỏ tới **127.0.0.1** và **cổng động `<pg_port>`** của PostgreSQL nhúng. Không dùng user `postgres` mặc định không có mật khẩu trên bản production. |
| `DATABASE_CONNECTION_CLIENT_NAME` | `auto_whatsapp_desktop`                                                          | Tên định danh kết nối trong PostgreSQL (`application_name`).                                                                                        |
| `DATABASE_SAVE_DATA_INSTANCE`     | `true`                                                                           | Lưu cấu hình & trạng thái instance vào PostgreSQL.                                                                                                  |
| `DATABASE_SAVE_DATA_NEW_MESSAGE`  | `true`                                                                           | Lưu tin nhắn mới vào PostgreSQL.                                                                                                                    |
| `DATABASE_SAVE_DATA_CONTACTS`     | `true`                                                                           | Lưu danh bạ vào PostgreSQL.                                                                                                                         |
| `DATABASE_SAVE_DATA_CHATS`        | `true`                                                                           | Lưu hội thoại vào PostgreSQL.                                                                                                                       |
| `DATABASE_SAVE_DATA_LABELS`       | `true`                                                                           | Lưu nhãn phân loại vào PostgreSQL.                                                                                                                  |
| `DATABASE_SAVE_DATA_HISTORIC`     | `true`                                                                           | Lưu đồng bộ lịch sử hội thoại.                                                                                                                      |

#### D. Bảo Mật & Xác Thực (`AUTHENTICATION_API_KEY`)

| Biến môi trường                            | Giá trị chuẩn            | Mô tả & Quy tắc                                                                                                        |
| ------------------------------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `AUTHENTICATION_TYPE`                      | `apikey`                 | Phương thức xác thực chuẩn của Evolution API v2.                                                                       |
| `AUTHENTICATION_API_KEY`                   | `<csprng_random_64_hex>` | Khóa API master sinh ngẫu nhiên duy nhất cho từng cài đặt/máy. Mọi request tới Evolution API phải kèm header `apikey`. |
| `AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES` | `false`                  | Không lộ API key/token nhạy cảm khi liệt kê danh sách instance.                                                        |

#### E. Logging, Phiên & Telemetry Nội Bộ

| Biến môi trường          | Giá trị khuyến nghị                          | Mô tả & Quy tắc                                                                                                |
| ------------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `LOG_LEVEL`              | `ERROR,WARN,LOG` _(dev có thể thêm `DEBUG`)_ | Kiểm soát mức log để tránh phình file `evolution-api.log`.                                                     |
| `LOG_COLOR`              | `false`                                      | Tắt mã màu ANSI khi ghi ra file log trong Tầng 3.                                                              |
| `LOG_BAILEYS`            | `error`                                      | Giảm nhiễu log từ thư viện Baileys khi chạy nền.                                                               |
| `DEL_INSTANCE`           | `false`                                      | Ngăn tự động xóa instance khỏi DB khi mất kết nối tạm thời; bảo vệ phiên WhatsApp qua các lần restart.         |
| `TELEMETRY_ENABLED`      | `false`                                      | Tắt telemetry ra bên ngoài trong môi trường offline/desktop.                                                   |
| `WEBHOOK_GLOBAL_ENABLED` | `false`                                      | Tắt webhook global mặc định; chỉ bật khi Desktop Shell hoặc Extension đăng ký endpoint cục bộ ở Giai đoạn 2–3. |

### 3.2. Nhóm biến quản lý của Desktop Shell / Môi trường Dev

Các biến này phục vụ Desktop Shell hoặc script khởi chạy cục bộ (không phải biến nội tại của Evolution API, dùng để tổng hợp chuỗi kết nối và đường dẫn 3 tầng):

| Biến môi trường | Giá trị mẫu (Dev)                 | Mục đích                                               |
| --------------- | --------------------------------- | ------------------------------------------------------ |
| `PG_HOST`       | `127.0.0.1`                       | Host lắng nghe của PostgreSQL nhúng.                   |
| `PG_PORT`       | `55432` _(hoặc `0` = auto probe)_ | Cổng mặc định thử nghiệm hoặc cổng được cấp phát động. |
| `PG_USER`       | `evo_local`                       | Tài khoản PostgreSQL riêng của ứng dụng.               |
| `PG_PASSWORD`   | `<generated_local_password>`      | Mật khẩu riêng cho tài khoản ứng dụng.                 |
| `PG_DATABASE`   | `evolution_local`                 | Tên database riêng cho Evolution API.                  |
| `PG_DATA_DIR`   | `./.dev-data/pgdata`              | Đường dẫn thư mục dữ liệu cluster PostgreSQL (Tầng 2). |
| `APP_LOG_DIR`   | `./logs`                          | Đường dẫn thư mục log tiến trình (Tầng 3).             |
| `APP_TEMP_DIR`  | `./.dev-data/tmp`                 | Đường dẫn file tạm (Tầng 3).                           |

### 3.3. Chiến lược cấp phát cổng động (Dynamic Port Allocation)

Không gán cứng duy nhất cổng `5432` hoặc `8080` vì máy người dùng cuối có thể đã cài PostgreSQL, Docker, IIS, hoặc phần mềm khác chiếm cổng.

1. **Quy trình dò cổng trống:**
   - Desktop Shell thử bind socket TCP trên `127.0.0.1` tại cổng ưu tiên trong dải riêng của app (ví dụ `55432–55450` cho PostgreSQL, `18080–18100` cho Evolution API), hoặc bind `127.0.0.1:0` để hệ điều hành cấp một cổng ephemeral rảnh.
   - Đóng socket thăm dò ngay trước khi truyền cổng vào tiến trình con.
2. **Xử lý tranh chấp cổng (TOCTOU Fallback):**
   - Trong khoảng thời gian giữa lúc đóng socket thăm dò và lúc tiến trình con bind cổng, nếu cổng bị tiến trình khác chiếm (`EADDRINUSE` / exit code lỗi port), Desktop Shell thực hiện retry tối đa 3 lần với cổng mới.
3. **Truyền động vào tiến trình con:**
   - Cập nhật đồng bộ `PG_PORT`, `DATABASE_CONNECTION_URI`, `SERVER_PORT`, `SERVER_URL` trong bộ nhớ và truyền qua `env` khi spawn tiến trình, không ghi đè file trong Tầng 1.

### 3.4. Quy trình sinh & lưu trữ `AUTHENTICATION_API_KEY`

- **Thời điểm sinh:** Lần khởi chạy đầu tiên (First-run initialization), trước khi spawn Evolution API.
- **Thuật toán:** Sinh tối thiểu 32 byte ngẫu nhiên bằng CSPRNG của nền tảng (Node.js `crypto.randomBytes(32).toString('hex')` hoặc Rust `rand::rngs::OsRng`), cho ra chuỗi 64 ký tự hex (256-bit entropy).
- **Lưu trữ:** Lưu trong Tầng 2 (`USER_DATA_DIR/config/`), ưu tiên mã hóa bằng cơ chế bảo vệ bí mật của OS khi lên Desktop Shell (Windows DPAPI / macOS Keychain / Linux Secret Service) hoặc phân quyền file chỉ chủ sở hữu được đọc (`0600`).
- **Tuyệt đối tránh:** Không commit key thật vào Git, không gán key cố định trong bộ cài đặt, và không in giá trị `AUTHENTICATION_API_KEY` ra log.

---

## 4. Vòng Đời Khởi Động & Tắt Ứng Dụng (Startup & Shutdown Lifecycle)

### 4.1. Sơ đồ luồng trạng thái (Mermaid Flowchart)

```mermaid
flowchart TD
    Start(["Khởi động Desktop App"]) --> Lock{"Kiểm tra Single-Instance Lock"}
    Lock -->|"Đã có instance chạy"| FocusExisting(["Focus cửa sổ hiện có & Thoát"])
    Lock -->|"Chưa có instance"| InitDirs["Khởi tạo 3 tầng thư mục<br/>Đọc/Tạo config & AUTHENTICATION_API_KEY"]

    InitDirs --> ProbePorts["Dò cổng trống trên 127.0.0.1<br/>(pg_port, api_port)"]
    ProbePorts --> CheckPGData{"pgdata/PG_VERSION tồn tại?"}
    CheckPGData -->|"Chưa"| RunInitDB["Chạy initdb (UTF-8, scram-sha-256)"]
    CheckPGData -->|"Rồi"| CheckPID{"postmaster.pid tồn tại?"}
    RunInitDB --> StartPG

    CheckPID -->|"Có"| VerifyPID{"PID trong file còn sống?"}
    VerifyPID -->|"Còn sống (lỗi kẹt)"| ErrorHandle(["Báo lỗi / Dọn tiến trình cũ an toàn"])
    VerifyPID -->|"Đã chết (stale lock)"| CleanPID["Xóa stale postmaster.pid"] --> StartPG
    CheckPID -->|"Không"| StartPG

    StartPG["Khởi động PostgreSQL<br/>(127.0.0.1:pg_port)"] --> WaitPG{"Health Check PostgreSQL<br/>(pg_isready + SELECT 1)"}
    WaitPG -->|"Chưa sẵn sàng (chưa hết timeout)"| WaitPG
    WaitPG -->|"Timeout / Lỗi cổng"| RetryPG{"Còn lượt retry cổng?"}
    RetryPG -->|"Có"| ProbePorts
    RetryPG -->|"Hết lượt"| FailStartup(["Ghi log lỗi & Thoát sạch"])

    WaitPG -->|"Ready"| EnsureDB["Đảm bảo Database ứng dụng tồn tại"]
    EnsureDB --> SpawnEvo["Spawn Evolution API với ENV động<br/>(CACHE_REDIS_ENABLED=false, CACHE_LOCAL_ENABLED=true)"]
    SpawnEvo --> WaitEvo{"Health Check Evolution API<br/>(GET http://127.0.0.1:api_port/)"}
    WaitEvo -->|"Chưa sẵn sàng"| WaitEvo
    WaitEvo -->|"Timeout / Crash"| ShutdownEvoFirst
    WaitEvo -->|"Ready"| AppReady(["Trạng thái READY<br/>Mở UI / System Tray / Báo Extension"])

    AppReady -->|"Người dùng chọn Quit / OS Shutdown"| DrainReq["Ngừng nhận request mới từ UI / Extension"]
    DrainReq --> ShutdownEvoFirst["Gửi tín hiệu dừng Evolution API<br/>(Chờ tối đa 5-10s; quá hạn mới force-kill)"]
    ShutdownEvoFirst --> ShutdownPG["Dừng PostgreSQL: pg_ctl -m fast stop<br/>(Flush WAL & xóa postmaster.pid)"]
    ShutdownPG --> VerifyClean["Xác nhận hết process con & nhả Single-Instance Lock"]
    VerifyClean --> End(["Thoát ứng dụng hoàn tất"])
```

### 4.2. Chi tiết luồng Khởi động (Startup Sequence)

1. **Khóa đơn phiên (Single-Instance Lock):** Đảm bảo tại một thời điểm chỉ có một Desktop Shell quản lý thư mục `pgdata/`, tránh lỗi corrupt dữ liệu hoặc xung đột `postmaster.pid`.
2. **Chuẩn bị thư mục & bí mật:** Tạo các thư mục Tầng 2 và Tầng 3 nếu chưa tồn tại; nạp `AUTHENTICATION_API_KEY` và thông tin đăng nhập DB (hoặc sinh mới ở lần chạy đầu tiên).
3. **Cấp phát cổng động:** Tìm `<pg_port>` và `<api_port>` khả dụng trên `127.0.0.1`.
4. **Kiểm tra & Khởi tạo PostgreSQL:**
   - Nếu là lần đầu (`pgdata/PG_VERSION` chưa có): chạy `initdb` với encoding `UTF8`, tài khoản riêng `<pg_user>` và cơ chế `scram-sha-256`.
   - Nếu phát hiện `postmaster.pid` sót lại do mất điện hoặc crash ở phiên trước: kiểm tra PID ghi trong dòng đầu của `postmaster.pid`; **chỉ xóa `postmaster.pid` khi chắc chắn tiến trình PostgreSQL cũ không còn tồn tại** trong hệ thống.
5. **Khởi động PostgreSQL & Health Check:**
   - Chạy PostgreSQL bind `127.0.0.1:<pg_port>`, ghi log về `logs/postgres.log`.
   - Kiểm tra sẵn sàng bằng `pg_isready -h 127.0.0.1 -p <pg_port> -U <pg_user>` (và có thể kiểm tra thêm truy vấn `SELECT 1`) với cơ chế polling (ví dụ mỗi 250ms, timeout 15–30s).
   - Ở lần đầu tiên, tạo database `<pg_database>` nếu chưa tồn tại.
6. **Khởi động Evolution API:**
   - Tạo tập biến môi trường trong bộ nhớ gồm `DATABASE_CONNECTION_URI`, `CACHE_REDIS_ENABLED=false`, `CACHE_LOCAL_ENABLED=true`, `SERVER_PORT`, `SERVER_URL`, `AUTHENTICATION_API_KEY`.
   - Spawn tiến trình con Evolution API, điều hướng `stdout`/`stderr` vào `logs/evolution-api.log`.
   - Theo dõi đồng thời sự kiện thoát sớm (crash listener) và polling HTTP `GET http://127.0.0.1:<api_port>/` cho tới khi trả về HTTP ready.
7. **Sẵn sàng phục vụ:** Hiển thị cửa sổ UI / cập nhật trạng thái System Tray sang Ready và thông báo cho Browser Extension (nếu kết nối).

### 4.3. Chi tiết luồng Tắt Ứng Dụng (Graceful Shutdown Sequence)

Thứ tự dừng **bắt buộc ngược lại** thứ tự khởi động để không làm đứt ghi dữ liệu vào PostgreSQL:

1. **Đóng cổng nhận lệnh:** Desktop Shell chuyển sang trạng thái `ShuttingDown`, đóng kết nối IPC/UI và ngừng chuyển tiếp yêu cầu từ Extension.
2. **Dừng Evolution API trước:**
   - Gửi tín hiệu dừng gọn gàng tới tiến trình Evolution API (`SIGTERM` trên Unix; trên Windows đóng theo process group / `taskkill` mềm trước khi ép buộc) và chờ tối đa 5–10 giây để Evolution API đóng socket WhatsApp và hoàn tất transaction DB đang dở.
   - Chỉ force-kill (`SIGKILL` / `taskkill /F /T`) nếu quá thời gian chờ.
3. **Dừng PostgreSQL đúng quy trình:**
   - Chạy `pg_ctl -D "<pgdata>" -m fast stop` (chế độ `fast` từ chối kết nối mới, rollback transaction đang mở, flush buffer/WAL xuống đĩa và tự động giải phóng `postmaster.pid`).
   - Nếu `fast` vượt timeout (ví dụ 10–15s), mới fallback sang `-m immediate`; tránh kill đột ngột ở mức OS để giảm rủi ro phải recovery ở lần bật sau.
4. **Dọn dẹp cuối phiên:** Xác nhận không còn tiến trình con mồ côi (trên Windows sử dụng Job Object gắn với Desktop Shell để đảm bảo an toàn khi shell gặp sự cố), nhả Single-Instance Lock và kết thúc.

---

## 5. Ghi Chú Sẵn Sàng Cho Giai Đoạn 2 (Stage 2 Readiness Notes)

Giai đoạn 2 ([ke-hoach-trien-khai.md](./ke-hoach-trien-khai.md)) tập trung vào việc **dựng và kiểm thử cụm Local (`PostgreSQL nhúng + Evolution API không Redis`)** trước khi tích hợp vào Desktop Shell ở Giai đoạn 3.

### 5.1. Đầu việc kiểm thử ưu tiên ở Giai đoạn 2

1. **Khởi tạo & vòng đời PostgreSQL local:**
   - Tải/cấu hình bản PostgreSQL binary (hoặc gói portable) trỏ vào `.dev-data/pgdata`.
   - Kiểm chứng kịch bản: chạy `initdb` lần đầu → tạo user/database riêng → `pg_ctl start` → `pg_isready` → `pg_ctl -m fast stop` → kiểm tra `postmaster.pid` biến mất sạch sẽ.
   - Kiểm thử giả lập crash (kill process) và xác minh logic phát hiện/xử lý stale `postmaster.pid`.
2. **Chạy Evolution API không Redis:**
   - Chốt phiên bản Evolution API v2 cụ thể và kiểm tra migration Prisma/schema tự động tạo đầy đủ bảng trên PostgreSQL local.
   - Xác nhận log khởi động không báo lỗi kết nối Redis khi `CACHE_REDIS_ENABLED=false` và `CACHE_LOCAL_ENABLED=true`.
   - Kiểm tra netstat (`netstat -ano` trên Windows) để xác nhận tiến trình chỉ mở socket ở `127.0.0.1` (nếu Evolution API bind `0.0.0.0`, ghi nhận task bổ sung wrapper/patch bind `127.0.0.1`).
3. **Kiểm thử chức năng WhatsApp & Bền vững phiên (Session Persistence):**
   - Tạo instance qua API kèm header `apikey` (`AUTHENTICATION_API_KEY`).
   - Sinh QR code / pairing code và kết nối thử một tài khoản WhatsApp test.
   - Gửi tin nhắn text/media và nhận webhook về endpoint cục bộ (`127.0.0.1`).
   - **Bài test bắt buộc:** Tắt hẳn Evolution API và PostgreSQL, khởi động lại theo đúng trình tự Stage 1, xác minh phiên WhatsApp tự kết nối lại thành công mà **không cần quét lại QR**.

### 5.2. Hiện trạng môi trường Dev & Quy ước Repo liên quan (SaigonTrade)

Theo kết quả kiểm tra thực tế trên máy dev Windows và các thư mục anh em trong `E:\ProjectArchive\SaigonTrade`:

- **Ngữ cảnh tích hợp trong `SaigonTrade`:**
  - Repo có sẵn thư mục extension (`extensions/auto-whatsapp-siro-team`, `extendsions/siro-extendsion` Chrome MV3) và mẫu kiểm thử webhook cục bộ (`external-project-test/test-webhook-whatsapp` lắng nghe trên `127.0.0.1:5000`). Kiến trúc `127.0.0.1` + `AUTHENTICATION_API_KEY` của Stage 1 đảm bảo Extension và webhook test local giao tiếp an toàn với Evolution API.
  - Khác với `intern-tasks/*` (vốn ignore `.vscode/`), repo `auto-whatsapp` giữ `.vscode/` trong Git để đồng bộ cấu hình IDE (cspell tiếng Việt, formatter, task kiểm tra môi trường).
- **Công cụ đã sẵn sàng vs. Cần bổ sung cho Giai đoạn 2–3:**
  - **Đã có sẵn:** Node.js (`v23.11.0` active và `20.10.0` trong `nvm`), `npm` (`10.9.2`), `Git` (`2.43.0`), `Python` (`3.11.9`), `Docker` (`29.9.2`), `VS Code` / `Antigravity`.
  - **Chưa có PostgreSQL binaries cục bộ:** `psql`, `pg_ctl`, `postgres` chưa có trên máy. Bước đầu Giai đoạn 2 cần tải/ghim bản **PostgreSQL Portable/Binaries** riêng cho Windows (không dùng chung với Docker hay cài đặt global) trỏ dữ liệu vào `.dev-data/pgdata/`.
  - **Lựa chọn Desktop Shell (Electron vs. Tauri):** Tiền đề cho **Electron** (Node.js + `npm.cmd`) đã sẵn sàng; nếu chọn **Tauri** ở Giai đoạn 3 sẽ cần cài thêm **Rust (`rustup`/`cargo`)** và **MSVC C++ Build Tools** (hiện chưa cài trên máy).
  - **Lưu ý PowerShell trên Windows:** `LocalMachine` ExecutionPolicy đang ở mức `Restricted`, nên gọi `npm` trực tiếp trong PowerShell sẽ bị chặn ở `npm.ps1`. Mọi script/task tự động trên Windows cần chạy `powershell -ExecutionPolicy Bypass -File ...` và dùng `npm.cmd` (hoặc `cmd /c`) khi gọi npm từ PowerShell.
  - **Chốt phiên bản Node.js cho Evolution API:** Ở Giai đoạn 2 nên đối chiếu yêu cầu Engine của bản Evolution API v2 được chọn (thường là Node 20 LTS như `20.10.0` qua `nvm`) để tránh lỗi tương thích dependency khi build/chạy cục bộ.

### 5.3. Rủi ro kỹ thuật cần theo dõi khi bước vào Giai đoạn 2

- **Ràng buộc `127.0.0.1` của Evolution API:** Vì NestJS/Express mặc định thường gọi `listen(port)` không chỉ định hostname, cần kiểm tra cụ thể file bootstrap (`src/main.ts`) của phiên bản Evolution API được chọn ở Giai đoạn 2.
- **Tín hiệu dừng trên Windows:** Node.js trên Windows không xử lý `SIGTERM` giống POSIX; Giai đoạn 2–3 cần xác định cơ chế dừng Evolution API sạch trên Windows (ví dụ IPC channel, endpoint shutdown nội bộ bảo vệ bằng `apikey`, hoặc `CTRL_BREAK_EVENT`).
- **Bộ nhớ & Dọn dẹp `CACHE_LOCAL_ENABLED=true`:** Theo dõi mức RAM khi chạy dài giờ với local cache bật để tinh chỉnh `CACHE_LOCAL_TTL` nếu cần.
- **Khóa file trên Windows (`pgdata/`):** Đảm bảo thư mục `.dev-data/pgdata` và `%LOCALAPPDATA%\AutoWhatsApp\data\pgdata` không bị phần mềm đồng bộ (OneDrive) quét hoặc khóa file.

---

## 6. Đối Chiếu Checklist Nghiệm Thu Giai Đoạn 1

Đối chiếu với mục 5 của [setup-giai-doan-1.md](./setup-giai-doan-1.md):

1. **Kiến trúc 3 khối & giao tiếp nội bộ:** Đã chốt tại Mục 1 (Desktop Shell, Embedded PostgreSQL, Evolution API Engine và ranh giới `127.0.0.1`).
2. **Phân tách 3 vùng thư mục theo OS:** Đã quy hoạch tại Mục 2 cho Windows (`%LOCALAPPDATA%` / `%APPDATA%`), macOS, Linux (XDG) và môi trường dev.
3. **Biến môi trường tắt Redis & kết nối PostgreSQL cục bộ:** Đã đặc tả đầy đủ tại Mục 3 (`CACHE_REDIS_ENABLED=false`, `CACHE_LOCAL_ENABLED=true`, `DATABASE_PROVIDER=postgresql`, `DATABASE_CONNECTION_URI`, bảo mật & logging).
4. **Cổng động, API key cục bộ & Lifecycle:** Đã thống nhất tại Mục 3.3, 3.4 và Mục 4 (kèm sơ đồ Mermaid Startup/Shutdown và xử lý `postmaster.pid`).
5. **Tài liệu tham chiếu sẵn sàng cho Giai đoạn 2:** Tài liệu này hoàn thiện đầu mục tham chiếu và kế hoạch kiểm chứng chuyển tiếp sang Giai đoạn 2 tại Mục 5.
