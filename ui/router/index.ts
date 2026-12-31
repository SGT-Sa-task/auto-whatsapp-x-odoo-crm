import AutoCrmLeadDealView from "@/views/AutoCrmLeadDealView.vue";
import ChromeProfilesView from "@/views/ChromeProfilesView.vue";
import DashboardView from "@/views/DashboardView.vue";
import FbAutoShareView from "@/views/FbAutoShareView.vue";
import LogsView from "@/views/LogsView.vue";
import SgtAutoCommentView from "@/views/SgtAutoCommentView.vue";
import WaBaileysView from "@/views/WaBaileysView.vue";
import { createRouter, createWebHashHistory } from "vue-router";

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: "/",
      name: "dashboard",
      component: DashboardView,
    },
    {
      path: "/auto-crm-lead-deal",
      name: "auto-crm-lead-deal",
      component: AutoCrmLeadDealView,
    },
    {
      path: "/chrome-profiles",
      name: "chrome-profiles",
      component: ChromeProfilesView,
    },
    {
      path: "/fb-auto-share",
      name: "fb-auto-share",
      component: FbAutoShareView,
    },
    {
      path: "/sgt-auto-comment",
      name: "sgt-auto-comment",
      component: SgtAutoCommentView,
    },
    {
      path: "/wa-baileys",
      name: "wa-baileys",
      component: WaBaileysView,
    },
    {
      path: "/logs",
      name: "logs",
      component: LogsView,
    },
  ],
});

export default router;
