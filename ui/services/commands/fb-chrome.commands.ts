import { invokeCommand, isTauriRuntime } from "@/services/plugins/tauri";
import type {
  CreateFbProfileInput,
  FbProfile,
  FbTaskConfig,
} from "@/types/fb-chrome.types";

const mockProfiles: FbProfile[] = [];

export async function fbListProfiles(): Promise<FbProfile[]> {
  if (!isTauriRuntime()) {
    return [...mockProfiles];
  }
  return invokeCommand("fb_list_profiles");
}

export async function fbCreateProfile(
  input: CreateFbProfileInput,
): Promise<FbProfile> {
  if (!isTauriRuntime()) {
    const profile: FbProfile = {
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
  return invokeCommand("fb_create_profile", { input });
}

export async function fbDeleteProfile(profileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    const idx = mockProfiles.findIndex((p) => p.id === profileId);
    if (idx !== -1) mockProfiles.splice(idx, 1);
    return;
  }
  return invokeCommand("fb_delete_profile", { profileId });
}

export async function fbOpenManual(
  profileId: string,
  url?: string,
): Promise<void> {
  if (!isTauriRuntime()) {
    const target = mockProfiles.find((p) => p.id === profileId);
    if (target) target.status = "running";
    return;
  }
  return invokeCommand("fb_open_manual", { profileId, url: url ?? null });
}

export async function fbRunTask(
  profileId: string,
  task: FbTaskConfig,
): Promise<void> {
  if (!isTauriRuntime()) {
    const target = mockProfiles.find((p) => p.id === profileId);
    if (target) target.status = "running";
    return;
  }
  return invokeCommand("fb_run_task", { profileId, task });
}

export async function fbResumeTask(profileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    const target = mockProfiles.find((p) => p.id === profileId);
    if (target) target.status = "running";
    return;
  }
  return invokeCommand("fb_resume_task", { profileId });
}

export async function fbStopTask(profileId: string): Promise<void> {
  if (!isTauriRuntime()) {
    const target = mockProfiles.find((p) => p.id === profileId);
    if (target) target.status = "idle";
    return;
  }
  return invokeCommand("fb_stop_task", { profileId });
}
