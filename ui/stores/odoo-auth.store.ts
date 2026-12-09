import { defineStore } from "pinia";
import { ref } from "vue";

export const useOdooAuthStore = defineStore("odoo_auth", () => {
  const isAuthenticate = ref<boolean>(false);
});
