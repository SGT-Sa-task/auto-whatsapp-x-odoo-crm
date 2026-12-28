import { defineStore } from "pinia";
import { ref } from "vue";
import { useStoreSync } from "@/composables/useStoreSync";

export type ThemeMode = "light" | "dark" | "system";
export type AppLanguage = "vi" | "en";

/**
 * Persistent UI preferences via `@tauri-apps/plugin-store` (`settings.json`).
 */
export const useSettingsStore = defineStore("settings", () => {
  const theme = ref<ThemeMode>("light");
  const language = ref<AppLanguage>("vi");
  const sidebarCollapsed = ref(false);
  const isInitialized = ref(false);

  const storeSync = useStoreSync({
    storePath: "settings.json",
    autoSaveMs: 300,
    vueState: {
      theme,
      language,
      sidebarCollapsed,
    },
    rustState: {},
  });

  async function init(): Promise<void> {
    if (isInitialized.value) return;
    await storeSync.init();
    isInitialized.value = true;
  }

  return {
    theme,
    language,
    sidebarCollapsed,
    isInitialized,
    init,
  };
});
