# UI Architecture Playbook — `auto-whatsapp` (`ui/`)

> Tài liệu chuẩn hóa tư duy chia, quản lý và xây dựng **Component**, **Composable**, **State (Pinia)** và **Types (`type` vs `interface`)** cho frontend `ui/` của `auto-whatsapp` (Tauri v2 + Vue 3.5 + Pinia 4 + TypeScript + Tailwind v4).

---

## 1. Tóm tắt hiểu biết (Understanding Summary)

- **Mục tiêu:** Xây dựng bộ tư duy và quy tắc phân tầng rõ ràng cho `ui/` (Component vs. Composable vs. Pinia Store vs. Service + Quy ước `type` vs `interface`), kèm đường dẫn thăng cấp để tránh phình to view hoặc lúng túng khi đặt code.
- **Đối tượng sử dụng:** Solo dev / team nhỏ (1–2 người) và AI coding agent làm việc trên dự án.
- **Ràng buộc chính:**
  - Ưu tiên đơn giản, dễ đọc, ít boilerplate, dễ sửa nhanh (YAGNI).
  - Tương thích với cấu trúc `ui/` hiện có (`components/`, `composables/`, `stores/`, `services/`, `views/`, `types/`).
  - Tuân thủ phong cách giao diện mockup viền đen trong `.agents/rules/unreleased-app-ui-style.md`.
- **Ngoài phạm vi (Non-goals):** Không thiết kế backend Rust (`src-tauri`), Docker/Evolution API, và không áp đặt kiến trúc enterprise nặng nề (DDD nhiều tầng trừu tượng).

---

## 2. Giả định & Yêu cầu phi chức năng (Assumptions & NFRs)

- **Hiệu năng & DX:** Desktop thin-client hiển thị danh sách instances, logs, messaging và trạng thái kết nối real-time; tránh rò rỉ polling/listener khi unmount component; ưu tiên thông báo lỗi `vue-tsc` rõ ràng.
- **Quy mô:** 1 người dùng desktop; số lượng instances vừa phải, log stream liên tục.
- **Bảo mật / Ranh giới I/O:** Mọi lệnh Tauri `invoke` / event đi qua `services/`, không gọi trực tiếp từ UI component.
- **Độ tin cậy:** Chạy đồng nhất cả chế độ Tauri thật và chế độ `mock.ts` khi dev trên trình duyệt (`npm run dev`).
- **Bảo trì:** Cấu trúc phẳng vừa đủ, áp dụng co-location mặc định, dễ tìm theo vai trò và feature.

---

## 3. Nhật ký quyết định (Decision Log)

| Hạng mục | Quyết định đã chọn | Phương án thay thế đã xét | Lý do chọn |
| :--- | :--- | :--- | :--- |
| **Kiến trúc tổng thể** | **Layered Role-Based + Promotion Path** (giữ `views/`, `components/`, `composables/`, `stores/`, `services/`) | 1) Feature-Sliced (`features/<domain>/...`)<br>2) Composable-First (tối giản Pinia) | Khớp 90% cấu trúc `ui/` hiện tại, ít boilerplate cho 1–2 dev, tránh over-engineering và giữ được Pinia DevTools + global source of truth. |
| **Phân tầng Component** | Chia 3 cấp: `components/common/` (Dumb), `components/<feature>/` (Domain), `views/` (Page Shell) | Gộp hết vào `components/` phẳng hoặc nhồi trực tiếp trong `views/` | Tách rõ UI tái sử dụng thuần túy khỏi UI nghiệp vụ và giữ `views/` gọn nhẹ như một nhạc trưởng. |
| **Phân loại Composable** | Chia 2 nhóm: Utility/Lifecycle (`usePolling`, `useTauriEvent`) và Feature/Controller (`useInstanceActions`) | Gom tất cả logic vào Pinia Store hoặc giữ hết trong `<script setup>` | Giữ Store sạch (chỉ chứa canonical state), đồng thời giúp `.vue` không bị phình to bởi logic thao tác/side-effect. |
| **Chế độ Dual-Mode (Tauri/Mock)** | Ẩn toàn bộ nhánh Tauri vs `mock.ts` bên dưới tầng `services/` | Kiểm tra `isTauri` rải rác trong component hoặc composable | Đảm bảo UI và Composable không quan tâm nguồn dữ liệu thật hay giả. |
| **Định nghĩa `type` vs `interface`** | **Semantic Split + Co-location First** (`interface` cho Object/Contract, `type` cho Union/Alias/Utility) | 1) `type`-Only Everywhere<br>2) `interface`-First Strict | Khớp 100% với `models.ts`, `ipc.types.ts` và `Props` hiện có; thông báo lỗi `vue-tsc` gọn hơn với `interface` và linh hoạt với `type` cho union/alias. |

---

## 4. Thiết kế chi tiết (Final Design)

### 4.1. Kiến trúc phân tầng & Luồng dữ liệu một chiều

Mọi module trong `ui/` tuân theo **4 tầng phụ thuộc một chiều** (tầng trên gọi tầng dưới, **tuyệt đối không import ngược**):

```text
[1. Views & Components]  ──► Hiển thị UI, bắt tương tác user
         │
         ▼
[2. Composables]         ──► Điều phối hành vi, lifecycle, form, filter, polling
         │
         ▼
[3. Pinia Stores]        ──► Global Source of Truth (sống xuyên suốt các route)
         │
         ▼
[4. Services (IPC/Mock)] ──► Giao tiếp Tauri invoke, Tauri events, mock.ts
```

**Đường thăng cấp (Promotion Path) — Luôn bắt đầu từ mức thấp nhất đủ dùng:**
1. **Local `ref` trong Component:** Mặc định mọi state mới bắt đầu ở đây (vd: `isModalOpen`, `searchText`, `activeTab`).
2. **Thăng cấp lên Composable (`useX`):** Khi logic/state cần **tái sử dụng** ở >= 2 component, hoặc có **lifecycle/side-effect phức tạp** (`onMounted`/`onUnmounted`, polling, debounce, chuỗi gọi nhiều service).
3. **Thăng cấp lên Pinia Store:** Chỉ khi state cần **chia sẻ giữa nhiều màn hình/component không có quan hệ cha-con trực tiếp**, hoặc **cần giữ sống khi chuyển route** (vd: `instances`, `connectionState`, `settings`).

---

### 4.2. Tư duy chia & xây dựng Component

| Cấp | Thư mục | Trách nhiệm & Luật chơi | Ví dụ |
| :--- | :--- | :--- | :--- |
| **UI Primitives (Dumb)** | `ui/components/common/` | Không import Store, không import Service, không biết nghiệp vụ. Chỉ nhận `props`/`slots` và phát `emit`. Tuân thủ `unreleased-app-ui-style.md`. | `AppButton.vue`, `AppCard.vue`, `AppModal.vue`, `StatusPill.vue`, `AppAlert.vue` |
| **Domain Components** | `ui/components/<feature>/` (và `window/`) | Biết kiểu dữ liệu nghiệp vụ (`InstanceInfo`...). Ưu tiên nhận `props` & `emit` lên trên; chỉ đọc trực tiếp Store/Composable khi lồng sâu >= 2 tầng để tránh prop-drilling. | `TopBar.vue`, `StatusBar.vue`, `instances/InstanceCreateForm.vue`, `instances/InstanceListItem.vue`, `instances/InstanceQrPanel.vue` |
| **Page Shell** | `ui/views/` | Nhạc trưởng của màn hình: bố cục layout trang, kết nối Store + Composable, lắp ghép Component con. Không viết template chi tiết dài dòng trực tiếp ở đây. | `DashboardView.vue`, `InstancesView.vue`, `ConnectionView.vue`, `MessagingView.vue`, `LogsView.vue` |

**Dấu hiệu cần tách thêm Component con:**
- Lặp lại >= 2–3 lần với cấu trúc giống nhau (Rule of 3).
- Một khối UI có state riêng biệt (vd: modal có form + validation riêng) hoặc template vượt quá ~120–150 dòng.
- Khối đó cần vòng đời độc lập (chỉ mount khi mở tab/modal).

---

### 4.3. Tư duy State & Composable

#### Bảng quyết định nhanh: State đặt ở đâu?
| Câu hỏi kiểm tra | Đặt ở đâu? | Ví dụ |
| :--- | :--- | :--- |
| Chỉ dùng trong 1 component, đóng/chuyển trang là reset? | **Local `ref`** (Component) | `isModalOpen`, `searchQuery`, `formInput` |
| Là hành vi + state tạm gắn với 1 luồng thao tác (loading/error của nút, timer)? | **Composable** (`useX`) | `isCreating`, `busyInstanceName`, `qrPanel` |
| Cần dùng chung ở >= 2 Views, hoặc giữ nguyên khi chuyển route? | **Pinia Store** (`stores/`) | `instances`, `selectedInstanceName`, `appSettings`, `toastQueue` |

#### Phân biệt 2 loại Composable
1. **Utility / Lifecycle Composables (Không biết nghiệp vụ):**
   - Đóng gói kỹ thuật & tự dọn dẹp ở `onUnmounted`.
   - Ví dụ: `usePolling.ts`, `useTauriEvent.ts`.
   - *Đặc điểm:* Tạo state mới mỗi lần gọi, nhận callback/config làm tham số.
2. **Feature / Controller Composables (Biết nghiệp vụ):**
   - Gom thao tác của 1 màn hình để `View` không bị phình (vd: `useInstanceActions.ts` lo tạo/xóa/check/logout instance + giữ `isCreating`, `busyInstanceName`, `qrPanel` + cập nhật `workspaceStore`).

#### Pinia Store (`ui/stores/`) giữ gì và KHÔNG giữ gì?
- **Giữ:** Dữ liệu gốc (Source of Truth), `computed` dẫn xuất từ dữ liệu đó, và các action đồng bộ từ `services/` (như `useStoreSync.ts`).
- **Không giữ:** State nhập liệu form, trạng thái mở/đóng panel/modal cục bộ, hay biến `loading` cho từng nút bấm lẻ tẻ.

---

### 4.4. Xử lý lỗi, Edge Cases & Kiểm thử

- **Luồng lỗi (Error Handling):**
  - `services/` throw lỗi có cấu trúc (không tự mở alert/toast).
  - `composables/` hoặc `stores/` bọc `try/catch`, bảo toàn state cũ, trả `error` ref cục bộ (cho form/modal) hoặc đẩy thông báo toàn cục vào `ui.store`.
  - `components/` chỉ render `error` qua `AppAlert` hoặc disabled state.
- **Chống rò rỉ Listener & Polling:**
  - Mọi `listen()` Tauri hoặc `setInterval` trong view/component phải đi qua `useTauriEvent` / `usePolling` để tự cleanup khi `onUnmounted`.
  - Sync toàn cục (`useStoreSync`) chỉ khởi tạo **1 lần duy nhất** ở `App.vue` hoặc `MainLayout.vue`.
- **Chống Race Condition:**
  - Nút hành động async giữ cờ `isBusy` / `busyInstanceName` trong Composable để chặn double-click; dữ liệu trả về ưu tiên cập nhật vào Store thay vì giả định component vẫn đang mount.
- **Kiểm thử & Verify:**
  - Luôn chạy `npm run typecheck` (`vue-tsc --noEmit`) để khóa hợp đồng type giữa Component, Store và IPC.
  - Giữ hàm xử lý thuần (`format`, `validate`, `filter`) trong `utils/` để dễ unit test độc lập.
  - Verify 2 lớp: `npm run dev` (mock mode) cho UI/flow và `npm run tauri:dev` cho Tauri IPC thật.

---

### 4.5. Tư duy `type` vs `interface` & Vị trí đặt file

#### 1. Nguyên tắc chọn từ khóa
> **`interface` mô tả "CẤU TRÚC" của một Object. `type` mô tả "BIẾN THỂ" hoặc "PHÉP BIẾN ĐỔI".**

| Khi cần định nghĩa... | Dùng | Ví dụ thực tế trong `auto-whatsapp` |
| :--- | :--- | :--- |
| **Model / Entity / DTO** từ Rust hoặc API | `interface` | `ClientStatus`, `ConnectionConfig`, `EvolutionInstanceItem` |
| **Props của Vue Component** | `interface` | `export interface Props { variant?: ...; loading?: boolean }` |
| **State / Options / Contract** của Composable/Store | `interface` | `QrPanelState`, `StoreSyncOptions` |
| **Union / Literal / Enum thay thế** | `type` | `type EnvironmentType = 'local-docker' \| 'vps' \| (string & {})` |
| **Discriminated Union** (các nhánh theo `kind`/`type`) | `type` | `type AppError = { kind: 'Validation'; ... } \| { kind: 'Api'; ... }` |
| **Function signature / Primitive alias** | `type` | `type UnlistenFn = () => void` |
| **Tạo type mới từ type cũ** (`Pick`, `Omit`, indexed access) | `type` | `type AppErrorKind = AppError['kind']` |

- Với Vue 3 `defineEmits`, viết trực tiếp dạng object tuple syntax (`defineEmits<{ submit: [name: string]; close: [] }>()`).

#### 2. Quy tắc đặt vị trí file (Co-location First)
1. **Trong file `.vue`:** Mọi `interface Props` và `defineEmits<...>()` nằm ngay trong `<script setup lang="ts">`. Không tạo file `.types.ts` riêng cho 1 component.
2. **Trong Composable / Store (`ui/composables/`, `ui/stores/`):** State shape và options gắn với module đó đặt ngay trong file và export ra (re-export qua `index.ts` nếu component khác cần `import type`).
3. **Trong `ui/types/`:** Chỉ chứa **Domain Models & API/Rust DTOs** (`models.ts`), **Hợp đồng IPC/Events** (`ipc.types.ts`), hoặc type dùng chung ở >= 2 module khác tầng. Chỉ tách file mới (vd `campaign.types.ts`) khi có module lớn mới thực sự phát sinh nhu cầu.

---

## 5. Checklist nhanh trước khi tạo file mới trong `ui/`

1. **Tạo Component?** Nó là `common/` (dumb, tái sử dụng) hay `<feature>/` (biết domain)? Đã kiểm tra rule `unreleased-app-ui-style.md` chưa?
2. **Tạo State?** Có thực sự cần chia sẻ giữa nhiều Views hoặc sống qua chuyển route không? Nếu **không** → giữ ở Local `ref` hoặc Composable, **đừng** cho vào Pinia.
3. **Tạo Composable?** Nó là Utility/Lifecycle dùng chung hay Feature Controller? Có dọn dẹp listener/timer ở `onUnmounted` chưa?
4. **Gọi Tauri / API?** Đã đi qua `services/` chưa? (Không gọi `@tauri-apps/api` trực tiếp trong `.vue`).
5. **Định nghĩa Type?** Object shape/contract dùng `interface`, union/alias dùng `type`; đặt cục bộ cạnh nơi dùng trước, chỉ đưa lên `ui/types/` khi chia sẻ đa tầng hoặc phản ánh hợp đồng Rust/API.
