import { computed, ref } from "vue";
import {
  useAutoCrmDealStore,
  useChromeProfilesStore,
  useFbShareStore,
  useSgtCommentStore,
  useUiStore,
  useWaBaileysStore,
} from "@/stores";
import type {
  BotTaskActionKind,
  BotTaskStatus,
  UnifiedBotTask,
} from "@/types/unified-logs.types";
import { BOT_META_MAP } from "@/utils/unified-logs.utils";

function formatTaskError(err: unknown): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return err instanceof Error ? err.message : String(err);
}

export function useUnifiedBotTasks() {
  const autoCrmStore = useAutoCrmDealStore();
  const waBaileysStore = useWaBaileysStore();
  const fbShareStore = useFbShareStore();
  const sgtCommentStore = useSgtCommentStore();
  const chromeStore = useChromeProfilesStore();
  const uiStore = useUiStore();

  const busyTaskId = ref<string | null>(null);
  const confirmStopTaskId = ref<string | null>(null);

  const defaultProfileId = computed(
    () =>
      chromeStore.selectedProfileId ||
      fbShareStore.profileId ||
      chromeStore.profiles[0]?.id ||
      "",
  );

  const tasks = computed<UnifiedBotTask[]>(() => {
    const list: UnifiedBotTask[] = [];

    // 1. Chrome Sidecar — show active/paused/error profiles, or selected/first profile when idle
    const chromeMeta = BOT_META_MAP.chrome;
    const interestingProfiles = chromeStore.profiles.filter(
      (p) =>
        p.status === "running" ||
        p.status === "paused_for_human" ||
        p.status === "error",
    );
    const chromeTargets =
      interestingProfiles.length > 0
        ? interestingProfiles
        : chromeStore.profiles.slice(0, 1);

    if (chromeTargets.length > 0) {
      for (const profile of chromeTargets) {
        const status = (
          profile.status === "paused_for_human" ||
          profile.status === "running" ||
          profile.status === "error"
            ? profile.status
            : "idle"
        ) as BotTaskStatus;
        const isActive = status === "running" || status === "paused_for_human";
        list.push({
          id: `chrome:${profile.id}`,
          botId: "chrome",
          botName: chromeMeta.name,
          avatarCode: chromeMeta.avatarCode,
          avatarBgClass: chromeMeta.avatarBgClass,
          sourceTag: "CHROME",
          status,
          statusLabel: status.toUpperCase(),
          isActive,
          title: `Profile: ${profile.name}`,
          subtitle:
            status === "paused_for_human"
              ? "Waiting for human verification"
              : `${profile.actionsToday}/${profile.dailyLimit} actions today`,
          routeTo: "/chrome-profiles",
          canRun: status === "idle" || status === "error",
          canResume: status === "paused_for_human",
          canStop: isActive,
          canShow: isActive,
          runLabel: "Open Browser",
        });
      }
    } else {
      list.push({
        id: "chrome:none",
        botId: "chrome",
        botName: chromeMeta.name,
        avatarCode: chromeMeta.avatarCode,
        avatarBgClass: chromeMeta.avatarBgClass,
        sourceTag: "CHROME",
        status: "idle",
        statusLabel: "IDLE",
        isActive: false,
        title: "No Chrome profile yet",
        subtitle: "Create a profile to run browser tasks",
        routeTo: "/chrome-profiles",
        canRun: false,
        canResume: false,
        canStop: false,
        canShow: false,
      });
    }

    // 2. Facebook Bot — Auto Comment
    const fbMeta = BOT_META_MAP.facebook;
    const snap = sgtCommentStore.snapshot;
    const cmtStatus: BotTaskStatus =
      snap.state === "paused_for_human"
        ? "paused_for_human"
        : snap.state === "stopping"
          ? "stopping"
          : snap.state === "running"
            ? "running"
            : "idle";
    const cmtActive =
      cmtStatus === "running" ||
      cmtStatus === "paused_for_human" ||
      cmtStatus === "stopping";
    const cmtProfileId = snap.profile_id || defaultProfileId.value;
    list.push({
      id: "fb:sgt-comment",
      botId: "facebook",
      botName: fbMeta.name,
      avatarCode: fbMeta.avatarCode,
      avatarBgClass: fbMeta.avatarBgClass,
      sourceTag: "CMT",
      status: cmtStatus,
      statusLabel: cmtStatus.toUpperCase(),
      isActive: cmtActive,
      title:
        snap.current_task_id !== null
          ? `Task #${snap.current_task_id} · ${snap.done}/${snap.total} done`
          : "Auto Comment",
      subtitle:
        cmtStatus === "paused_for_human" && snap.pause_reason
          ? `Reason: ${snap.pause_reason}`
          : cmtProfileId
            ? `Profile ID: ${cmtProfileId}`
            : "Select a Chrome profile first",
      progress:
        cmtActive && snap.total > 0
          ? { done: snap.done, total: snap.total }
          : undefined,
      routeTo: "/sgt-auto-comment",
      canRun: cmtStatus === "idle" && Boolean(cmtProfileId),
      canResume: cmtStatus === "paused_for_human",
      canStop: cmtStatus === "running" || cmtStatus === "paused_for_human",
      canShow: false,
      runLabel: "Run",
    });

    // 3. Facebook Bot — FB Auto Share
    const shareStatus: BotTaskStatus = fbShareStore.isPaused
      ? "paused_for_human"
      : fbShareStore.isWaitingQueue
        ? "waiting_queue"
        : fbShareStore.isRunning
          ? "running"
          : "idle";
    const shareActive =
      shareStatus === "running" ||
      shareStatus === "paused_for_human" ||
      shareStatus === "waiting_queue";
    const shareConfigured = Boolean(
      fbShareStore.fanpageUrl.trim() && fbShareStore.profileId.trim(),
    );
    list.push({
      id: "fb:auto-share",
      botId: "facebook",
      botName: fbMeta.name,
      avatarCode: fbMeta.avatarCode,
      avatarBgClass: fbMeta.avatarBgClass,
      sourceTag: "FB",
      status: shareStatus,
      statusLabel: shareStatus.toUpperCase(),
      isActive: shareActive,
      title: "Fanpage Auto Share",
      subtitle: fbShareStore.profileId
        ? `Profile ID: ${fbShareStore.profileId}`
        : "Configure Fanpage & Profile",
      routeTo: "/fb-auto-share",
      canRun: shareStatus === "idle" && shareConfigured,
      canResume: shareStatus === "paused_for_human",
      canStop: shareActive && Boolean(fbShareStore.profileId),
      canShow: false,
      runLabel: "Run",
    });

    // 4. CRM & WhatsApp Bot
    const crmWaMeta = BOT_META_MAP.crm_wa;
    const crmBusy = autoCrmStore.isSending || autoCrmStore.isOpeningLogin;
    const waStatus: BotTaskStatus = crmBusy
      ? "running"
      : waBaileysStore.status === "open"
        ? "connected"
        : waBaileysStore.status === "connecting"
          ? "connecting"
          : "idle";
    const crmProfile = chromeStore.profiles.find(
      (p) => p.id === defaultProfileId.value,
    );
    list.push({
      id: "crm-wa:bot",
      botId: "crm_wa",
      botName: crmWaMeta.name,
      avatarCode: crmWaMeta.avatarCode,
      avatarBgClass: crmWaMeta.avatarBgClass,
      sourceTag: crmBusy ? "CRM" : "WA",
      status: waStatus,
      statusLabel: waStatus.toUpperCase(),
      isActive: crmBusy || waStatus === "connecting",
      title:
        waBaileysStore.status === "open"
          ? `WA Baileys (${waBaileysStore.phone ?? "connected"})`
          : "WA Baileys (Read-Only)",
      subtitle: autoCrmStore.isSending
        ? `Sending CRM deal: ${autoCrmStore.selectedDeal?.name ?? ""}`
        : `Auto CRM Deal: ${autoCrmStore.selectedDeal?.waStatus ?? "idle"}`,
      routeTo: crmBusy ? "/auto-crm-lead-deal" : "/wa-baileys",
      canRun:
        !crmBusy &&
        (waBaileysStore.status === "idle" ||
          waBaileysStore.status === "close" ||
          Boolean(crmProfile)),
      canResume: false,
      canStop: false,
      canShow: false,
      runLabel:
        waBaileysStore.status === "idle" || waBaileysStore.status === "close"
          ? "Connect WA"
          : "Send CRM",
    });

    return list;
  });

  const activeTaskCount = computed(
    () => tasks.value.filter((t) => t.isActive).length,
  );

  function requestStopConfirm(taskId: string): void {
    confirmStopTaskId.value = taskId;
  }

  function cancelStopConfirm(): void {
    confirmStopTaskId.value = null;
  }

  async function executeAction(
    task: UnifiedBotTask,
    action: BotTaskActionKind,
  ): Promise<void> {
    if (busyTaskId.value) return;
    if (action === "stop" && confirmStopTaskId.value !== task.id) {
      confirmStopTaskId.value = task.id;
      return;
    }

    confirmStopTaskId.value = null;
    busyTaskId.value = task.id;

    try {
      if (task.id.startsWith("chrome:")) {
        const profileId = task.id.slice("chrome:".length);
        if (action === "run") {
          await chromeStore.openManual(profileId);
        } else if (action === "resume") {
          await chromeStore.resumeTask(profileId);
        } else if (action === "stop") {
          await chromeStore.stopTask(profileId);
        } else if (action === "show") {
          await chromeStore.showWindow(profileId);
        }
      } else if (task.id === "fb:sgt-comment") {
        if (action === "run") {
          const profileId =
            sgtCommentStore.snapshot.profile_id || defaultProfileId.value;
          if (profileId) {
            await sgtCommentStore.startRun({
              profile_id: profileId,
              target: 10,
            });
          }
        } else if (action === "resume") {
          await sgtCommentStore.resumeRun();
        } else if (action === "stop") {
          await sgtCommentStore.stopRun();
        }
      } else if (task.id === "fb:auto-share") {
        if (action === "run") {
          await fbShareStore.runLatest();
        } else if (action === "resume") {
          await fbShareStore.resume();
        } else if (action === "stop") {
          await fbShareStore.stop();
        }
      } else if (task.id === "crm-wa:bot" && action === "run") {
        if (
          waBaileysStore.status === "idle" ||
          waBaileysStore.status === "close"
        ) {
          await waBaileysStore.connect();
        } else {
          const profile = chromeStore.profiles.find(
            (p) => p.id === defaultProfileId.value,
          );
          if (profile) {
            await autoCrmStore.sendWaToSelectedDeal(profile.id, profile.name);
          }
        }
      }
    } catch (err) {
      uiStore.setFeedback(`Task action failed: ${formatTaskError(err)}`, true);
    } finally {
      busyTaskId.value = null;
    }
  }

  return {
    tasks,
    activeTaskCount,
    busyTaskId,
    confirmStopTaskId,
    requestStopConfirm,
    cancelStopConfirm,
    executeAction,
  };
}
