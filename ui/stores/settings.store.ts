import { ref } from 'vue';
import { defineStore } from 'pinia';
import { getConnectionConfig, saveConnectionConfig } from '@/services/commands';
import { ENV_LOCAL_DOCKER, type ConnectionConfig, type EnvironmentType } from '@/types/models';
import { formatIpcError } from '@/utils/format.utils';
import { useAppStore } from './app.store';

export const useSettingsStore = defineStore('settings', () => {
  const config = ref<ConnectionConfig>({
    environment: ENV_LOCAL_DOCKER,
    profile_name: 'Local Docker',
    server_url: 'http://127.0.0.1:8080',
    api_key: '',
  });

  const isLoadingConfig = ref(false);
  const isSavingConfig = ref(false);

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
    const appStore = useAppStore();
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
      appStore.setFeedback(`Failed to load connection config: ${formatIpcError(err)}`, true);
      return null;
    } finally {
      isLoadingConfig.value = false;
    }
  }

  async function saveAndTestConfig(): Promise<boolean> {
    const appStore = useAppStore();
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
      await appStore.runTestConnection();
      return true;
    } catch (err) {
      appStore.setFeedback(formatIpcError(err), true);
      return false;
    } finally {
      isSavingConfig.value = false;
    }
  }

  return {
    config,
    isLoadingConfig,
    isSavingConfig,
    applyEnvironmentPreset,
    loadConfig,
    saveAndTestConfig,
  };
});
