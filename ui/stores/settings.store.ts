import { ref } from 'vue';
import { defineStore } from 'pinia';
import { useStoreSync } from '@/composables/useStoreSync';
import { getConnectionConfig, saveConnectionConfig } from '@/services/commands';
import { ENV_LOCAL_DOCKER, type ConnectionConfig, type EnvironmentType } from '@/types/models';
import { formatIpcError } from '@/utils/format.utils';
import { useUiStore } from './ui.store';
import { useWorkspaceStore } from './workspace.store';

export type ThemeMode = 'light' | 'dark' | 'system';
export type AppLanguage = 'vi' | 'en';
export type SyncStatus = 'disconnected' | 'reachable' | 'connected';

/**
 * Tier 2 Store (Persistent Settings via `@tauri-apps/plugin-store` `settings.json`)
 * + Tier 3 ConnectionConfig bridge (`client.json` managed by Rust).
 */
export const useSettingsStore = defineStore('settings', () => {
  // Vue-owned persistent preferences (settings.json)
  const theme = ref<ThemeMode>('light');
  const language = ref<AppLanguage>('vi');
  const sidebarCollapsed = ref(false);

  // Rust-owned status keys (read-only on Vue side, updated via onKeyChange)
  const syncStatus = ref<SyncStatus>('disconnected');
  const lastConnectionCheck = ref<string | null>(null);

  const isInitialized = ref(false);

  // Tier 3 ConnectionConfig (persisted in client.json by Rust)
  const config = ref<ConnectionConfig>({
    environment: ENV_LOCAL_DOCKER,
    profile_name: 'Local Docker',
    server_url: 'http://127.0.0.1:8080',
    api_key: '',
  });

  const isLoadingConfig = ref(false);
  const isSavingConfig = ref(false);

  const storeSync = useStoreSync({
    storePath: 'settings.json',
    autoSaveMs: 300,
    vueState: {
      theme,
      language,
      sidebarCollapsed,
    },
    rustState: {
      syncStatus,
      lastConnectionCheck,
    },
  });

  async function init(): Promise<void> {
    if (isInitialized.value) return;
    await Promise.all([storeSync.init(), loadConfig()]);
    isInitialized.value = true;
  }

  function applyEnvironmentPreset(environment: EnvironmentType): void {
    config.value.environment = environment;
    if (environment === ENV_LOCAL_DOCKER) {
      config.value.profile_name = 'Local Docker';
      if (!config.value.server_url || config.value.server_url.startsWith('https://')) {
        config.value.server_url = 'http://127.0.0.1:8080';
      }
    } else {
      config.value.profile_name = 'VPS Caddy HTTPS';
      if (config.value.server_url === 'http://127.0.0.1:8080') {
        config.value.server_url = 'https://';
      }
    }
  }

  async function loadConfig(): Promise<ConnectionConfig | null> {
    const uiStore = useUiStore();
    isLoadingConfig.value = true;
    try {
      const loaded = await getConnectionConfig();
      config.value = {
        environment: loaded.environment || ENV_LOCAL_DOCKER,
        profile_name: loaded.profile_name || 'Local Docker',
        server_url: loaded.server_url || 'http://127.0.0.1:8080',
        api_key: loaded.api_key || '',
      };
      return config.value;
    } catch (err) {
      uiStore.setFeedback(`Failed to load connection config: ${formatIpcError(err)}`, true);
      return null;
    } finally {
      isLoadingConfig.value = false;
    }
  }

  async function saveAndTestConfig(): Promise<boolean> {
    const uiStore = useUiStore();
    const workspaceStore = useWorkspaceStore();
    isSavingConfig.value = true;
    try {
      const saved = await saveConnectionConfig({
        environment: config.value.environment,
        profile_name: config.value.profile_name.trim(),
        server_url: config.value.server_url.trim(),
        api_key: config.value.api_key.trim(),
      });
      config.value.server_url = saved.server_url;
      config.value.profile_name = saved.profile_name;
      config.value.environment = saved.environment;
      config.value.api_key = saved.api_key;
      await workspaceStore.runTestConnection();
      return true;
    } catch (err) {
      uiStore.setFeedback(formatIpcError(err), true);
      return false;
    } finally {
      isSavingConfig.value = false;
    }
  }

  return {
    theme,
    language,
    sidebarCollapsed,
    syncStatus,
    lastConnectionCheck,
    isInitialized,
    config,
    isLoadingConfig,
    isSavingConfig,
    init,
    applyEnvironmentPreset,
    loadConfig,
    saveAndTestConfig,
  };
});
