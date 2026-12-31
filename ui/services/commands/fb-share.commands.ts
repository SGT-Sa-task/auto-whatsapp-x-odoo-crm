import { invokeCommand, isTauriRuntime } from "@/services/plugins/tauri";
import type {
  FbShareConfig,
  FbShareRunOutcome,
  FbShareStoreData,
} from "@/types/fb-share.types";

const mockStore: FbShareStoreData = {
  config: {
    fanpageUrl: "",
    profileId: "",
  },
  history: [],
};

export async function fbShareGetState(): Promise<FbShareStoreData> {
  if (!isTauriRuntime()) {
    return {
      config: { ...mockStore.config },
      history: [...mockStore.history],
    };
  }
  return invokeCommand("fb_share_get_state");
}

export async function fbShareSaveConfig(
  config: FbShareConfig,
): Promise<FbShareConfig> {
  if (!isTauriRuntime()) {
    mockStore.config = { ...config };
    return { ...mockStore.config };
  }
  return invokeCommand("fb_share_save_config", { config });
}

export async function fbShareRunLatest(): Promise<FbShareRunOutcome> {
  if (!isTauriRuntime()) {
    const postKey = "fb:posts:mock-latest";
    const isDuplicate = mockStore.history.some(
      (h) => h.shared && h.postKey === postKey,
    );
    const item = {
      id: `mock-${Date.now()}`,
      fanpageUrl: mockStore.config.fanpageUrl,
      profileId: mockStore.config.profileId,
      postKey,
      postUrl: `${mockStore.config.fanpageUrl}/posts/mock-latest`,
      sharedPostUrl: `https://www.facebook.com/permalink.php?story_fbid=mock-${Date.now()}&id=0`,
      isDuplicate,
      liked: true,
      shared: true,
      audiencePublicVerified: true,
      status: "success",
      error: null,
      errorCode: null,
      ranAt: new Date().toISOString(),
    };
    mockStore.history.unshift(item);
    return {
      item,
      duplicateWarning: isDuplicate
        ? "Cảnh báo trùng lặp (mock): bài viết này đã có trong lịch sử nhưng vẫn tiếp tục share."
        : null,
    };
  }
  return invokeCommand("fb_share_run_latest");
}

export async function fbShareStop(profileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  return invokeCommand("fb_share_stop", { profileId });
}

export async function fbShareClearHistory(): Promise<void> {
  if (!isTauriRuntime()) {
    mockStore.history = [];
    return;
  }
  return invokeCommand("fb_share_clear_history");
}
