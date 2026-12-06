# Thiết kế bài học: Ẩn / hiện element trong Vue 3

## 1. Understanding Summary

- **Nội dung:** Tài liệu & ví dụ thực hành trực quan về **Ẩn / hiện element trong Vue 3** (`<script setup>`).
- **Mục tiêu:** Giúp người mới bắt đầu nắm vững cách ẩn/hiện phần tử đúng cách, hiểu sự khác biệt bản chất giữa `v-if` và `v-show`, và biết áp dụng hiệu ứng `<Transition>`.
- **Đối tượng:** Người mới bắt đầu học Vue 3 (Composition API với `<script setup>`).
- **Phạm vi 3 lớp:**
  1. Cơ bản: `v-if`, `v-else-if`, `v-else`, `<template v-if>`, `v-show`.
  2. Bản chất DOM, hiệu năng & edge cases: Khi nào dùng `v-if` vs `v-show`, tránh lỗi `v-if` + `v-for`.
  3. Hiệu ứng: Dùng `<Transition>` để làm mượt quá trình ẩn/hiện + Mini-challenge FAQ Accordion.
- **Explicit Non-goals:** Không chỉnh sửa codebase hiện tại của dự án `auto-whatsapp`, không dùng Vue 2 / Options API, không đi sâu vào routing hoặc state management (Pinia).

## 2. Assumptions (Giả định)

- **Hiệu năng & Thực hành:** Ví dụ giữ gọn nhẹ, minh họa rõ chi phí render ban đầu (`v-if`) so với chi phí toggle nhiều lần (`v-show`).
- **Môi trường chạy thử:** Code mẫu viết chuẩn Vue 3 SFC (`<script setup>`) để copy chạy ngay trên [Vue SFC Playground](https://play.vuejs.org/) mà không cần cài đặt vào workspace.
- **Ngôn ngữ:** Tiếng Việt, ngắn gọn, trực quan, có bài tập tự kiểm tra.

## 3. Decision Log

| # | Quyết định | Các lựa chọn đã cân nhắc | Lý do chọn |
| :--- | :--- | :--- | :--- |
| 1 | Hình thức học: Giải thích lý thuyết + ví dụ trực quan | 1. Lý thuyết + ví dụ trực quan<br>2. Tạo trang/component demo<br>3. Lộ trình tổng quát | Phù hợp cho người mới nắm chắc khái niệm trước khi tự code project. |
| 2 | Phiên bản & API: Vue 3 `<script setup>` | 1. Vue 3 Composition API (`<script setup>`)<br>2. Đào sâu best practices Vue 3<br>3. Vue 2 / Options API | `<script setup>` là chuẩn khuyến nghị hiện tại của Vue 3. |
| 3 | Độ sâu: Đầy đủ 3 lớp (Cơ bản → So sánh → `<Transition>`) | 1. Đầy đủ 3 lớp<br>2. Chỉ cơ bản<br>3. Case thực tế (Modal, Tab...) | Đi từ nền tảng đến hiệu ứng giúp hiểu trọn vẹn luồng xử lý. |
| 4 | Cách triển khai: Tài liệu chuẩn SFC chạy trên Vue Playground | 1. Tài liệu SFC + Playground<br>2. File HTML dùng Vue CDN<br>3. Cheat-sheet thuần | Tránh khác biệt cú pháp CDN vs SFC thật và không làm rác workspace. |

## 4. Final Design (Nội dung chi tiết 3 lớp)

### Lớp 1: Cơ bản (`v-if`, `v-else-if`, `v-else`, `v-show`)

- Dùng `ref(true/false)` để quản lý trạng thái hiển thị.
- `v-if` / `v-else-if` / `v-else` phải đặt trên các thẻ **liền kề nhau**.
- Dùng `<template v-if="...">` khi muốn ẩn/hiện một nhóm nhiều thẻ mà không muốn sinh thêm thẻ `<div>` bọc ngoài.
- `v-show` chỉ nhận một biểu thức boolean đơn, không đi kèm `v-else`.

**Ví dụ 1 (Copy chạy thử trên Vue SFC Playground):**

```vue
<script setup>
import { ref } from 'vue'

const isLoggedIn = ref(false)
const role = ref('guest') // 'admin' | 'user' | 'guest'
const showTip = ref(true)
</script>

<template>
  <div class="box">
    <button @click="isLoggedIn = !isLoggedIn">
      {{ isLoggedIn ? 'Đăng xuất' : 'Đăng nhập' }}
    </button>

    <!-- 1. v-if / v-else -->
    <p v-if="isLoggedIn" style="color: green">Chào mừng bạn quay lại!</p>
    <p v-else style="color: gray">Vui lòng đăng nhập để tiếp tục.</p>

    <!-- 2. v-if / v-else-if / v-else -->
    <div style="margin-top: 8px">
      <button @click="role = 'admin'">Admin</button>
      <button @click="role = 'user'">User</button>
      <button @click="role = 'guest'">Guest</button>

      <p v-if="role === 'admin'">Quyền: Quản trị viên</p>
      <p v-else-if="role === 'user'">Quyền: Thành viên</p>
      <p v-else>Quyền: Khách</p>
    </div>

    <!-- 3. <template v-if> gom nhóm không sinh thẻ thừa -->
    <template v-if="isLoggedIn">
      <h4>Thông tin tài khoản</h4>
      <p>Trạng thái: Đang hoạt động</p>
    </template>

    <!-- 4. v-show -->
    <button @click="showTip = !showTip">Ẩn/hiện ghi chú (v-show)</button>
    <p v-show="showTip">Mẹo: Mở DevTools Inspect để thấy thẻ này vẫn nằm trong DOM!</p>
  </div>
</template>
```

---

### Lớp 2: So sánh `v-if` vs `v-show`, Hiệu năng & Edge cases

| Tiêu chí | `v-if` | `v-show` |
| :--- | :--- | :--- |
| **Cơ chế DOM** | Thêm / xóa hẳn element khỏi DOM | Luôn giữ trong DOM, chỉ đổi `display: none` |
| **Chi phí ban đầu** | Thấp (nếu `false`, không render gì cả) | Cao hơn (luôn render ngay từ đầu) |
| **Chi phí khi toggle** | Cao hơn (tạo/hủy DOM & lifecycle con) | Rất thấp (chỉ đổi CSS) |
| **Lifecycle con** | `onMounted` / `onUnmounted` chạy lại mỗi lần bật/tắt | Chỉ chạy 1 lần lúc mount đầu tiên |
| **Dùng với `<template>`** | Có | Không |
| **Khi nào nên dùng?** | Ít thay đổi lúc runtime, nội dung nặng/bảo mật, cần reset state con | Bật/tắt liên tục (Tab, Dropdown, Tooltip) |

**Edge case quan trọng:**
- **Tránh dùng `v-if` và `v-for` trên cùng một element:** Trong Vue 3, `v-if` chạy trước `v-for`, nên biến trong `v-for` sẽ bị `undefined`. Cách đúng là bọc `<template v-for="...">` bên ngoài rồi mới đặt `v-if` ở thẻ con bên trong.

---

### Lớp 3: Hiệu ứng `<Transition>` & Mini-challenge

#### 3.1. Hiệu ứng với `<Transition>`

`<Transition name="slide-fade">` tự động gắn các class CSS khi element bên trong (`v-if` hoặc `v-show`) thay đổi trạng thái:
- **Enter (Hiện):** `slide-fade-enter-from` → `slide-fade-enter-active` → `slide-fade-enter-to`
- **Leave (Ẩn):** `slide-fade-leave-from` → `slide-fade-leave-active` → `slide-fade-leave-to`

**Ví dụ 2 (Modal / Alert có hiệu ứng mượt):**

```vue
<script setup>
import { ref } from 'vue'

const showAlert = ref(false)
</script>

<template>
  <button @click="showAlert = !showAlert">
    {{ showAlert ? 'Đóng thông báo' : 'Mở thông báo' }}
  </button>

  <Transition name="slide-fade">
    <div v-if="showAlert" class="alert-box">
      Đây là hộp thông báo có hiệu ứng trượt + mờ dần!
    </div>
  </Transition>
</template>

<style scoped>
.alert-box {
  margin-top: 12px;
  padding: 12px 16px;
  background: #ecfdf5;
  border: 1px solid #10b981;
  border-radius: 8px;
}

.slide-fade-enter-active {
  transition: all 0.25s ease-out;
}
.slide-fade-leave-active {
  transition: all 0.2s cubic-bezier(1, 0.5, 0.8, 1);
}
.slide-fade-enter-from,
.slide-fade-leave-to {
  transform: translateY(-8px);
  opacity: 0;
}
</style>
```

#### 3.2. Mini-challenge tự luyện: FAQ Accordion

- **Đề bài:** Tạo danh sách 3 câu hỏi thường gặp (FAQ). Khi bấm vào tiêu đề câu hỏi nào thì câu trả lời của câu đó mở ra (hoặc đóng lại nếu đang mở).
- **Gợi ý:**
  - Lưu `activeIndex = ref(null)` (hoặc `ref(-1)`).
  - Khi bấm vào câu `i`: nếu `activeIndex === i` thì gán về `null`, ngược lại gán `activeIndex = i`.
  - Dùng `v-show="activeIndex === i"` (vì người dùng bấm qua lại nhiều lần) kết hợp `<Transition>` nếu muốn mượt.
