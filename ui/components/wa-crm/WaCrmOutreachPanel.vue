<script setup lang="ts">
import AppButton from "@/components/common/AppButton.vue";
import AppCard from "@/components/common/AppCard.vue";
import type {
  WaCrmDealRow,
  WaCrmStageItem,
  WaMessageTemplateItem,
  WaMessageTemplateStoreJson,
  WaOutreachMedia,
  WaOutreachRunState,
} from "@/types/wa-crm.types";
import {
  extractTemplateVariableKeys,
  renderTemplateMessage,
} from "@/utils/wa-crm-template.utils";
import { computed, ref, watch } from "vue";

export interface Props {
  templateStore: WaMessageTemplateStoreJson;
  templateEntries: Array<[string, WaMessageTemplateItem]>;
  activeTemplate: WaMessageTemplateItem | null;
  previewDeal: WaCrmDealRow | null;
  media: WaOutreachMedia | null;
  stages: WaCrmStageItem[];
  delaySeconds: number;
  guardEnabled: boolean;
  guardStageIds: number[];
  requireValidWa: boolean;
  autoSyncOdoo: boolean;
  sentStageId: number;
  noWaStageId: number;
  invalidSyncPendingCount: number;
  isSyncingInvalidOdoo: boolean;
  runState: WaOutreachRunState;
  progress: { done: number; total: number };
  readyCount: number;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  "select-template": [templateId: string];
  "upsert-template": [templateId: string, item: WaMessageTemplateItem];
  "delete-template": [templateId: string];
  "import-json": [rawJson: string];
  "update:media": [media: WaOutreachMedia | null];
  "update:delaySeconds": [seconds: number];
  "update:guardEnabled": [enabled: boolean];
  "toggle-guard-stage": [stageId: number];
  "update:requireValidWa": [val: boolean];
  "update:autoSyncOdoo": [val: boolean];
  "update:sentStageId": [stageId: number];
  "update:noWaStageId": [stageId: number];
  "sync-invalid-odoo": [];
  "start-outreach": [];
  pause: [];
  resume: [];
  cancel: [];
}>();

const isBusy = computed(() => props.runState !== "idle");

const draftName = ref("");
const draftValue = ref("");
const draftVars = ref<Record<string, string>>({});
const newVarKey = ref("");
const newVarVal = ref("");

const showNewTemplateBox = ref(false);
const newTemplateId = ref("");
const newTemplateName = ref("");

const showJsonPanel = ref(false);
const jsonText = ref("");
const jsonError = ref<string | null>(null);

const fileInputRef = ref<HTMLInputElement | null>(null);
const mediaPreviewUrl = computed(() => {
  if (!props.media || props.media.mediaType !== "image") return null;
  return `data:${props.media.mimeType};base64,${props.media.base64}`;
});

watch(
  () => [props.templateStore.selectedTemplate, props.activeTemplate],
  () => {
    const tpl = props.activeTemplate;
    if (!tpl) return;
    draftName.value = tpl.templateName;
    draftValue.value = tpl.value;
    draftVars.value = { ...(tpl.variablesValue || {}) };
    for (const key of extractTemplateVariableKeys(tpl.value)) {
      if (draftVars.value[key] === undefined) {
        draftVars.value[key] = "";
      }
    }
  },
  { immediate: true, deep: true },
);

const detectedKeys = computed(() =>
  Array.from(
    new Set([
      ...extractTemplateVariableKeys(draftValue.value),
      ...Object.keys(draftVars.value),
    ]),
  ),
);

const renderedPreview = computed(() =>
  renderTemplateMessage(
    {
      templateName: draftName.value,
      value: draftValue.value,
      variablesValue: draftVars.value,
    },
    props.previewDeal,
  ),
);

function saveCurrentTemplate(): void {
  const id = props.templateStore.selectedTemplate || "TP00";
  emit("upsert-template", id, {
    templateName: draftName.value.trim() || id,
    value: draftValue.value,
    variablesValue: { ...draftVars.value },
  });
}

function handleCreateTemplate(): void {
  const cleanId = newTemplateId.value.trim();
  if (!cleanId) return;
  emit("upsert-template", cleanId, {
    templateName: newTemplateName.value.trim() || cleanId,
    value: draftValue.value,
    variablesValue: { ...draftVars.value },
  });
  newTemplateId.value = "";
  newTemplateName.value = "";
  showNewTemplateBox.value = false;
}

function handleAddVariable(): void {
  const cleanKey = newVarKey.value.trim();
  if (!cleanKey) return;
  draftVars.value = {
    ...draftVars.value,
    [cleanKey]: newVarVal.value,
  };
  newVarKey.value = "";
  newVarVal.value = "";
  saveCurrentTemplate();
}

function openJsonPanel(): void {
  jsonError.value = null;
  jsonText.value = JSON.stringify(props.templateStore, null, 2);
  showJsonPanel.value = !showJsonPanel.value;
}

function applyJsonImport(): void {
  try {
    jsonError.value = null;
    emit("import-json", jsonText.value);
    showJsonPanel.value = false;
  } catch (err) {
    jsonError.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64 = btoa(binary);
  const mimeType = file.type || "application/octet-stream";
  const mediaType: WaOutreachMedia["mediaType"] = mimeType.startsWith("image/")
    ? "image"
    : mimeType.startsWith("video/")
      ? "video"
      : mimeType.startsWith("audio/")
        ? "audio"
        : "document";

  emit("update:media", {
    base64,
    fileName: file.name,
    mimeType,
    mediaType,
  });
}

function clearMedia(): void {
  emit("update:media", null);
  if (fileInputRef.value) {
    fileInputRef.value.value = "";
  }
}
</script>

<template>
  <AppCard title="Cấu hình &amp; Gửi tin nhắn tiếp cận (Phase 3)">
    <template #actions>
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="px-2 py-0.5 border border-black bg-neutral-100 font-mono text-xs uppercase text-black"
        >
          Sẵn sàng: {{ readyCount }} Deal
        </span>
        <span
          v-if="progress.total > 0"
          class="px-2 py-0.5 border border-black bg-white font-mono text-xs uppercase text-black"
        >
          Tiến độ: {{ progress.done }} / {{ progress.total }}
        </span>
      </div>
    </template>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <!-- Left: Template Manager -->
      <div class="flex flex-col gap-3 border border-black rounded-sm p-3 bg-neutral-50">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            1. Mẫu tin nhắn (JSON)
          </span>
          <div class="flex flex-wrap gap-1.5">
            <AppButton
              size="sm"
              variant="secondary"
              :disabled="isBusy"
              @click="showNewTemplateBox = !showNewTemplateBox"
            >
              + Mẫu mới
            </AppButton>
            <AppButton
              size="sm"
              variant="secondary"
              :disabled="isBusy"
              @click="openJsonPanel"
            >
              {{ showJsonPanel ? "Đóng JSON" : "JSON Import/Export" }}
            </AppButton>
            <AppButton
              v-if="templateEntries.length > 1"
              size="sm"
              variant="danger"
              :disabled="isBusy"
              @click="emit('delete-template', templateStore.selectedTemplate)"
            >
              Xóa mẫu
            </AppButton>
          </div>
        </div>

        <!-- New template inline box -->
        <div
          v-if="showNewTemplateBox"
          class="border border-black bg-white p-2.5 rounded-sm flex flex-wrap items-end gap-2"
        >
          <label class="flex flex-col gap-1">
            <span class="font-mono text-[11px] uppercase text-neutral-600">
              Mã (VD: TP01)
            </span>
            <input
              v-model="newTemplateId"
              type="text"
              placeholder="TP01"
              class="w-24 bg-white border border-black rounded-sm px-2 py-1 font-mono text-xs"
            />
          </label>
          <label class="flex-1 min-w-36 flex flex-col gap-1">
            <span class="font-mono text-[11px] uppercase text-neutral-600">
              Tên mẫu
            </span>
            <input
              v-model="newTemplateName"
              type="text"
              placeholder="Tên chiến dịch..."
              class="bg-white border border-black rounded-sm px-2 py-1 text-xs"
            />
          </label>
          <AppButton size="sm" @click="handleCreateTemplate">Lưu mẫu</AppButton>
        </div>

        <!-- JSON Import/Export -->
        <div
          v-if="showJsonPanel"
          class="border border-black bg-white p-2.5 rounded-sm flex flex-col gap-2"
        >
          <textarea
            v-model="jsonText"
            rows="7"
            class="w-full bg-neutral-50 border border-black rounded-sm p-2 font-mono text-xs text-black"
          />
          <p v-if="jsonError" class="text-xs text-red-700 m-0">
            {{ jsonError }}
          </p>
          <div class="flex justify-end gap-2">
            <AppButton size="sm" @click="applyJsonImport">
              Áp dụng JSON
            </AppButton>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label class="flex flex-col gap-1">
            <span class="font-mono text-xs uppercase text-neutral-700">
              Chọn mẫu
            </span>
            <select
              :value="templateStore.selectedTemplate"
              :disabled="isBusy"
              class="bg-white border border-black rounded-sm px-2.5 py-1.5 text-sm text-black"
              @change="
                emit(
                  'select-template',
                  ($event.target as HTMLSelectElement).value,
                )
              "
            >
              <option
                v-for="[id, item] in templateEntries"
                :key="id"
                :value="id"
              >
                [{{ id }}] {{ item.templateName }}
              </option>
            </select>
          </label>

          <label class="flex flex-col gap-1">
            <span class="font-mono text-xs uppercase text-neutral-700">
              Tên mẫu
            </span>
            <input
              v-model="draftName"
              type="text"
              :disabled="isBusy"
              class="bg-white border border-black rounded-sm px-2.5 py-1.5 text-sm text-black"
              @blur="saveCurrentTemplate"
            />
          </label>
        </div>

        <label class="flex flex-col gap-1">
          <span class="font-mono text-xs uppercase text-neutral-700">
            Nội dung mẫu (hỗ trợ <code v-pre>{{booth}}</code>,
            <code v-pre>{{partner_name}}</code>,
            <code v-pre>{{contact_name}}</code>...)
          </span>
          <textarea
            v-model="draftValue"
            rows="5"
            :disabled="isBusy"
            class="w-full bg-white border border-black rounded-sm p-2.5 text-sm text-black focus:outline-none focus:ring-1 focus:ring-black"
            @blur="saveCurrentTemplate"
          />
        </label>

        <!-- Variables Editor -->
        <div class="border-t border-black pt-2 flex flex-col gap-2">
          <span class="font-mono text-xs uppercase font-semibold text-black">
            Biến mặc định (variablesValue)
          </span>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label
              v-for="vKey in detectedKeys"
              :key="vKey"
              class="flex items-center gap-2 bg-white border border-black rounded-sm px-2 py-1"
            >
              <span class="font-mono text-xs text-neutral-700 shrink-0">
                {{ vKey }}:
              </span>
              <input
                v-model="draftVars[vKey]"
                type="text"
                :disabled="isBusy"
                placeholder="(auto từ Deal)"
                class="w-full bg-transparent text-xs text-black focus:outline-none"
                @blur="saveCurrentTemplate"
              />
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <input
              v-model="newVarKey"
              type="text"
              placeholder="Tên biến mới"
              :disabled="isBusy"
              class="w-32 bg-white border border-black rounded-sm px-2 py-1 font-mono text-xs"
            />
            <input
              v-model="newVarVal"
              type="text"
              placeholder="Giá trị mặc định"
              :disabled="isBusy"
              class="flex-1 min-w-32 bg-white border border-black rounded-sm px-2 py-1 text-xs"
            />
            <AppButton
              size="sm"
              variant="secondary"
              :disabled="isBusy"
              @click="handleAddVariable"
            >
              + Thêm biến
            </AppButton>
          </div>
        </div>
      </div>

      <!-- Right: Preview, Media, Guard & Run Controls -->
      <div class="flex flex-col gap-3">
        <!-- Live Preview -->
        <div class="border border-black rounded-sm p-3 bg-white flex flex-col gap-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono text-xs uppercase font-semibold text-black">
              2. Xem trước tin nhắn
            </span>
            <span
              v-if="previewDeal"
              class="font-mono text-[11px] uppercase text-neutral-600"
            >
              Deal #{{ previewDeal.id }}
              <template v-if="previewDeal.booth">
                · Booth {{ previewDeal.booth }}
              </template>
            </span>
          </div>
          <pre
            class="m-0 whitespace-pre-wrap break-words bg-neutral-50 border border-black rounded-sm p-2.5 text-xs text-black font-sans max-h-40 overflow-y-auto"
          >{{ renderedPreview || "(Trống)" }}</pre>
        </div>

        <!-- Media Attachment -->
        <div class="border border-black rounded-sm p-3 bg-neutral-50 flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono text-xs uppercase font-semibold text-black">
              3. Đính kèm ảnh / file (Tùy chọn)
            </span>
            <AppButton
              v-if="media"
              size="sm"
              variant="danger"
              :disabled="isBusy"
              @click="clearMedia"
            >
              Xóa file
            </AppButton>
          </div>
          <input
            ref="fileInputRef"
            type="file"
            accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.mp4"
            :disabled="isBusy"
            class="text-xs text-black file:mr-3 file:px-2.5 file:py-1 file:border file:border-black file:rounded-sm file:bg-white file:font-mono file:text-xs file:uppercase file:cursor-pointer"
            @change="handleFileChange"
          />
          <div
            v-if="media"
            class="flex items-center gap-3 bg-white border border-black rounded-sm p-2"
          >
            <img
              v-if="mediaPreviewUrl"
              :src="mediaPreviewUrl"
              alt="Preview"
              class="w-12 h-12 object-cover border border-black rounded-sm shrink-0"
            />
            <div class="min-w-0 flex-1">
              <div class="text-xs font-semibold text-black truncate">
                {{ media.fileName }}
              </div>
              <div class="font-mono text-[11px] uppercase text-neutral-600">
                {{ media.mediaType }} · {{ media.mimeType }}
              </div>
            </div>
          </div>
        </div>

        <!-- Guard & Delay Settings + Actions -->
        <div class="border border-black rounded-sm p-3 bg-white flex flex-col gap-2.5">
          <div class="flex flex-wrap items-center gap-4">
            <label class="flex items-center gap-2 text-xs text-black">
              <span class="font-mono uppercase font-semibold">Delay (giây):</span>
              <input
                :value="delaySeconds"
                type="number"
                min="0"
                max="120"
                :disabled="isBusy"
                class="w-16 bg-white border border-black rounded-sm px-2 py-1 font-mono text-xs text-black"
                @input="
                  emit(
                    'update:delaySeconds',
                    Math.max(0, Number(($event.target as HTMLInputElement).value) || 0),
                  )
                "
              />
            </label>

            <label class="flex items-center gap-1.5 text-xs text-black cursor-pointer">
              <input
                type="checkbox"
                :checked="requireValidWa"
                :disabled="isBusy"
                class="w-4 h-4 accent-black"
                @change="
                  emit(
                    'update:requireValidWa',
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />
              <span>Chỉ gửi số Có WA</span>
            </label>

            <label class="flex items-center gap-1.5 text-xs text-black cursor-pointer">
              <input
                type="checkbox"
                :checked="guardEnabled"
                :disabled="isBusy"
                class="w-4 h-4 accent-black"
                @change="
                  emit(
                    'update:guardEnabled',
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />
              <span>Guard Deal trên Odoo</span>
            </label>
          </div>

          <!-- Phase 4: Odoo Sync Config -->
          <div class="border-t border-black pt-2 flex flex-wrap items-center gap-3">
            <label class="flex items-center gap-1.5 text-xs text-black cursor-pointer">
              <input
                type="checkbox"
                :checked="autoSyncOdoo"
                :disabled="isBusy"
                class="w-4 h-4 accent-black"
                @change="
                  emit(
                    'update:autoSyncOdoo',
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />
              <span class="font-semibold">Tự động Sync Odoo sau khi gửi</span>
            </label>

            <label class="flex items-center gap-1.5 text-xs text-black">
              <span class="font-mono uppercase text-[11px] text-neutral-600">
                Stage đã gửi:
              </span>
              <input
                :value="sentStageId"
                type="number"
                min="1"
                :disabled="isBusy"
                class="w-16 bg-white border border-black rounded-sm px-2 py-0.5 font-mono text-xs text-black"
                @input="
                  emit(
                    'update:sentStageId',
                    Math.max(1, Number(($event.target as HTMLInputElement).value) || 2),
                  )
                "
              />
            </label>

            <label class="flex items-center gap-1.5 text-xs text-black">
              <span class="font-mono uppercase text-[11px] text-neutral-600">
                Stage không WA:
              </span>
              <input
                :value="noWaStageId"
                type="number"
                min="1"
                :disabled="isBusy || isSyncingInvalidOdoo"
                class="w-16 bg-white border border-black rounded-sm px-2 py-0.5 font-mono text-xs text-black"
                @input="
                  emit(
                    'update:noWaStageId',
                    Math.max(1, Number(($event.target as HTMLInputElement).value) || 10),
                  )
                "
              />
            </label>
          </div>

          <div
            v-if="guardEnabled && stages.length > 0"
            class="flex flex-wrap items-center gap-1.5"
          >
            <span class="font-mono text-[11px] uppercase text-neutral-600 mr-1">
              Stage cho phép:
            </span>
            <button
              v-for="stage in stages"
              :key="stage.id"
              type="button"
              :disabled="isBusy"
              :class="[
                'px-2 py-0.5 rounded-sm border border-black font-mono text-[11px] cursor-pointer',
                guardStageIds.includes(stage.id)
                  ? 'bg-black text-white'
                  : 'bg-neutral-50 text-black hover:bg-neutral-100',
              ]"
              @click="emit('toggle-guard-stage', stage.id)"
            >
              {{ stage.name }}
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-1 border-t border-black">
            <AppButton
              v-if="runState === 'idle'"
              :disabled="readyCount === 0"
              @click="emit('start-outreach')"
            >
              Bắt đầu gửi ({{ readyCount }})
            </AppButton>
            <template v-else>
              <AppButton
                v-if="runState === 'running'"
                variant="secondary"
                @click="emit('pause')"
              >
                Tạm dừng
              </AppButton>
              <AppButton v-else variant="primary" @click="emit('resume')">
                Tiếp tục
              </AppButton>
              <AppButton variant="danger" @click="emit('cancel')">
                Hủy gửi
              </AppButton>
            </template>

            <AppButton
              v-if="runState === 'idle' && invalidSyncPendingCount > 0"
              variant="secondary"
              :disabled="isSyncingInvalidOdoo"
              @click="emit('sync-invalid-odoo')"
            >
              {{
                isSyncingInvalidOdoo
                  ? "Đang sync không-WA..."
                  : `Sync không-WA -> Stage ${noWaStageId} (${invalidSyncPendingCount})`
              }}
            </AppButton>
          </div>
        </div>
      </div>
    </div>
  </AppCard>
</template>
