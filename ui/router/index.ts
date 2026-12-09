import AutoOdooCrmDeal from "@/views/AutoOdooCrmDeal.vue";
import ConnectionView from "@/views/ConnectionView.vue";
import DashboardView from "@/views/DashboardView.vue";
import InstancesView from "@/views/InstancesView.vue";
import LogsView from "@/views/LogsView.vue";
import MessagingView from "@/views/MessagingView.vue";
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
  ],
});

export default router;
