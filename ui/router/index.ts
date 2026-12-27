import AutoOdooCrmDeal from "@/views/AutoOdooCrmDeal.vue";
import ConnectionView from "@/views/ConnectionView.vue";
import DashboardView from "@/views/DashboardView.vue";
import FbAutoShareView from "@/views/FbAutoShareView.vue";
import FbChromeView from "@/views/FbChromeView.vue";
import InstancesView from "@/views/InstancesView.vue";
import LogsView from "@/views/LogsView.vue";
import MessagingView from "@/views/MessagingView.vue";
import SgtAutoCommentView from "@/views/SgtAutoCommentView.vue";
import WaCrmWorkspaceView from "@/views/WaCrmWorkspaceView.vue";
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
      path: "/settings",
      name: "settings",
      component: ConnectionView,
    },
    {
      path: "/instances",
      name: "instances",
      component: InstancesView,
    },
    {
      path: "/messaging",
      name: "messaging",
      component: MessagingView,
    },
    {
      path: "/logs",
      name: "logs",
      component: LogsView,
    },
    {
      path: "/crm-deals",
      name: "crm-deals",
      component: AutoOdooCrmDeal,
    },
    {
      path: "/wa-crm",
      name: "wa-crm",
      component: WaCrmWorkspaceView,
    },
    {
      path: "/fb-chrome",
      name: "fb-chrome",
      component: FbChromeView,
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
  ],
});

export default router;
