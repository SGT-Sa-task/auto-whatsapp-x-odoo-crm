---
trigger: model_decision
glob: "*.vue"
description: khi thiết kế giao diện (ui) cho app, phong cách đơn giản
---

# UI Coding Rules: Unreleased App (Simple Black-Border Mockup)

## 1. Mục tiêu thiết kế (Design Philosophy)

- **Ưu tiên cấu trúc & luồng sử dụng:** Giao diện ở giai đoạn prototype/unreleased, tập trung vào bố cục (layout), phân cấp thông tin (hierarchy) và trải nghiệm người dùng thay vì trang trí phức tạp.
- **Phong cách Mockup / Wireframe:** Tối giản, sắc nét, sử dụng các khối hộp (box/card) viền đen trên nền sáng để phân tách rõ ràng từng khu vực chức năng.

## 2. Hệ thống màu sắc (Color Palette)

- **Đơn sắc làm chủ đạo (Monochrome):**
  - Nền trang (Page background): `bg-white` hoặc `bg-neutral-50`.
  - Nền Card / Box: `bg-white`.
  - Nền phụ / Vùng nhấn nhẹ / Hover: `bg-neutral-100` hoặc `bg-neutral-200`.
  - Chữ chính: `text-black` hoặc `text-neutral-900`.
  - Chữ phụ / Mô tả / Placeholder: `text-neutral-600` hoặc `text-neutral-500`.
- **Màu nhấn (Accent):** Hạn chế tối đa. Dùng chính tương phản **Đen - Trắng** (`bg-black text-white`) cho nút hành động chính (Primary CTA) và trạng thái đang chọn (Active state). Nếu bắt buộc dùng màu trạng thái (lỗi, thành công), chỉ dùng cho text hoặc badge nhỏ.

## 3. Quy tắc Box, Card & Viền (Borders & Surfaces)

- **Viền đen rõ nét:** Mọi container, card, input, modal, sidebar đều dùng viền đen `border border-black` (hoặc `border-2 border-black` cho khối cần nhấn mạnh như modal/header).
- **Bo góc tối thiểu:** Giữ nét vuông vức đặc trưng của mockup bằng `rounded-none` hoặc `rounded-sm` (tối đa `rounded-md`). Không dùng `rounded-2xl` hay `rounded-full` (trừ avatar hoặc radio button).
- **Đổ bóng (Shadows):** Mặc định là phẳng (`shadow-none`). Không dùng shadow mờ (`shadow-md`, `shadow-lg`). Nếu muốn tạo cảm giác nổi khối kiểu wireframe/neo-brutalism nhẹ, chỉ dùng hard-shadow đen: `shadow-[2px_2px_0px_0px_#000]`.
- **Đường phân cách:** Dùng `border-b border-black` hoặc `divide-y divide-black` thay vì khoảng trống mơ hồ.

## 4. Typography & Khoảng cách (Spacing)

- **Font chữ:**
  - Nội dung chính & Tiêu đề: `font-sans`, tiêu đề dùng `font-semibold` hoặc `font-bold tracking-tight`.
  - Nhãn kỹ thuật, badge trạng thái (`[UNRELEASED]`, `[BETA]`), số liệu, tag: `font-mono text-xs uppercase`.
- **Spacing chuẩn:** Tuân thủ hệ lưới bội số của 4 (`p-4`, `p-6`, `gap-4`, `gap-6`). Giữ khoảng thở đều bên trong các box viền đen để nội dung không bị dính sát viền.

## 5. Hiệu ứng & Tương tác (Simple Transitions)

- **Chỉ dùng hiệu ứng cơ bản, phản hồi nhanh:**
  - Thời gian chuyển đổi ngắn: `transition-colors duration-150` hoặc `transition-transform duration-150`.
  - **Hover:** Đổi nền sang xám nhạt (`hover:bg-neutral-100`) với card/row, hoặc đảo/giảm sắc độ (`hover:bg-neutral-800`) với nút đen.
  - **Active (Click):** Nhấn nhẹ xuống 1–2px (`active:translate-y-0.5`).
- **Cấm tuyệt đối:** Không dùng glassmorphism (`backdrop-blur`), gradient nhiều màu (`bg-gradient-to-*`), animation nhấp nháy/nảy (`animate-bounce`, `animate-pulse` trừ skeleton loading), hoặc hiệu ứng 3D/parallax phức tạp.

## 6. Placeholder & Thành phần phụ trợ

- **Hình ảnh / Media:** Khi chưa có asset thật, render khung giữ chỗ viền đen: `bg-neutral-100 border border-black flex items-center justify-center font-mono text-xs text-neutral-500` kèm nhãn mô tả kích thước hoặc nội dung (ví dụ: `[Image: Product Preview]`).
- **Icons:** Dùng thư viện icon nét mảnh đồng nhất (như `lucide-react`), kích thước chuẩn `w-4 h-4` hoặc `w-5 h-5`  , màu `text-black`.

## 7. Quy chuẩn code Tailwind CSS

- **Ưu tiên Dynamic Spacing Scale & Utility chuẩn Tailwind v4:** Luôn dùng cú pháp hệ số `--spacing` chuẩn (`min-h-150`, `w-65`, `max-h-190`, `p-4`, `gap-3` — mỗi đơn vị = `0.25rem` = `4px`) thay cho Arbitrary Values (`min-h-[600px]`, `w-[260px]`). Dùng `wrap-break-word` thay cho `break-words` đã deprecated ở Tailwind v4. Chỉ dùng `[...]` khi là giá trị phức tạp không biểu diễn được bằng bội số 4px (như `calc(100vh-220px)`, `grid-cols-[260px_minmax(0,1fr)_290px]`).
- **Mobile-first Responsive:** Luôn khai báo từ màn hình nhỏ trước (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3`).
- **Không viết CSS rời:** Chỉ sử dụng utility classes của Tailwind CSS; không tạo file `.css` riêng hay dùng inline `style={{...}}`.
- **Tách biệt Mock Data:** Gom dữ liệu giả lập thành các mảng/object riêng ở đầu file hoặc file `mock.ts` để dễ dàng thay thế bằng API thật sau này.
