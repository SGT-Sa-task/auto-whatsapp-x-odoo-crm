import { invokeCommand, isTauriRuntime } from "@/services/plugins/tauri";
import type {
  ChromeProfile,
  ChromeTaskConfig,
  CreateChromeProfileInput,
} from "@/types/chrome-profiles.types";

const mockProfiles: ChromeProfile[] = [];

export async function chromeListProfiles(): Promise<ChromeProfile[]> {
  if (!isTauriRuntime()) {
    return [...mockProfiles];
  }
  return invokeCommand("chrome_list_profiles");
}

export async function chromeCreateProfile(
  input: CreateChromeProfileInput,
): Promise<ChromeProfile> {
  if (!isTauriRuntime()) {
    const profile: ChromeProfile = {
      id: `mock-${Date.now()}`,
      name: input.name,
      userDataDir: `C:\\Users\\Mock\\AutoWhatsApp\\chrome_profiles\\mock-${Date.now()}`,
      notes: input.notes,
      dailyLimit: input.dailyLimit ?? 20,
      actionsToday: 0,
      lastRunDate: null,
      status: "idle",
      createdAt: new Date().toISOString(),
    };
    mockProfiles.push(profile);
    return profile;
  }
  return invokeCommand("chrome_create_profile", { input });
}

export async function chromeDeleteProfile(profileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    const idx = mockProfiles.findIndex((p) => p.id === profileId);
    if (idx !== -1) mockProfiles.splice(idx, 1);
    return;
  }
  return invokeCommand("chrome_delete_profile", { profileId });
}

export async function chromeOpenManual(
  profileId: string,
  url?: string,
): Promise<void> {
  if (!isTauriRuntime()) {
    const target = mockProfiles.find((p) => p.id === profileId);
    if (target) target.status = "running";
    return;
  }
  return invokeCommand("chrome_open_manual", { profileId, url: url ?? null });
}

export async function chromeRunTask(
  profileId: string,
  task: ChromeTaskConfig,
): Promise<void> {
  if (!isTauriRuntime()) {
    const target = mockProfiles.find((p) => p.id === profileId);
    if (target) target.status = "running";
    return;
  }
  return invokeCommand("chrome_run_task", { profileId, task });
}

export async function chromeResumeTask(profileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    const target = mockProfiles.find((p) => p.id === profileId);
    if (target) target.status = "running";
    return;
  }
  return invokeCommand("chrome_resume_task", { profileId });
}

export async function chromeStopTask(profileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    const target = mockProfiles.find((p) => p.id === profileId);
    if (target) target.status = "idle";
    return;
  }
  return invokeCommand("chrome_stop_task", { profileId });
}

export async function chromeShowWindow(profileId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invokeCommand("chrome_show_window", { profileId });
}

export async function chromeCloseBrowser(profileId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invokeCommand("chrome_close_browser", { profileId });
}
