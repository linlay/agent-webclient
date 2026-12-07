import { getClientStorage } from "@/shared/utils/clientStorage";

const DISMISSED_PLANS_STORAGE_KEY = "agent-webclient.dismissedPlans.v1";
const MAX_DISMISSED_PLANS = 200;

const fallbackDismissedKeys = new Set<string>();

function readStoredKeys(): string[] {
  try {
    const raw = getClientStorage("local").getItem(DISMISSED_PLANS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

export function buildDismissedPlanKey(chatId: unknown, planId: unknown): string {
  const normalizedChatId = String(chatId || "").trim();
  if (!normalizedChatId) return "";
  const normalizedPlanId = String(planId || "").trim() || "plan";
  return `${encodeURIComponent(normalizedChatId)}:${encodeURIComponent(normalizedPlanId)}`;
}

export function isPlanDismissed(key: string): boolean {
  if (!key) return false;
  if (fallbackDismissedKeys.has(key)) return true;
  return readStoredKeys().includes(key);
}

export function dismissPlan(key: string): void {
  if (!key) return;
  try {
    const next = readStoredKeys().filter((item) => item !== key);
    next.push(key);
    if (next.length > MAX_DISMISSED_PLANS) {
      next.splice(0, next.length - MAX_DISMISSED_PLANS);
    }
    getClientStorage("local").setItem(
      DISMISSED_PLANS_STORAGE_KEY,
      JSON.stringify(next),
    );
  } catch {
    fallbackDismissedKeys.add(key);
  }
}
