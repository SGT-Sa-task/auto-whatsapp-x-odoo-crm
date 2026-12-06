import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from '@/App.vue';
import router from '@/router';
import { useSettingsStore } from '@/stores';
import '@/assets/styles.css';

async function bootstrap(): Promise<void> {
  const app = createApp(App);
  const pinia = createPinia();

  app.use(pinia);
  app.use(router);

  // Nạp cấu hình bền vững trước khi render khung hình đầu tiên
  const settingsStore = useSettingsStore(pinia);
  await settingsStore.init();

  app.mount('#app');
}

void bootstrap();
