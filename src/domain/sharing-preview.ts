export const GENERIC_SHARE_TITLE = "Preview — Shared document";
export const GENERIC_SHARE_DESCRIPTION = "View a shared document in Preview.";
export const SHARE_IMAGE_ALT = "Preview — Interactive work, shared with deliberate boundaries.";

export interface SharingSettings { title: string; description: string | null; enabled: boolean }

export function resolveSharingPreview(settings: SharingSettings, appOrigin: string) {
  return {
    enabled: settings.enabled,
    description: settings.description,
    effectiveTitle: settings.enabled ? settings.title : GENERIC_SHARE_TITLE,
    effectiveDescription: settings.enabled && settings.description ? settings.description : GENERIC_SHARE_DESCRIPTION,
    imageUrl: `${new URL(appOrigin).origin}/assets/preview-social.png`,
  };
}

export function normalizeSharingSettings(value: unknown): SharingSettings {
  if (!value || typeof value !== "object") throw new Error("Invalid sharing preview settings");
  const { title, description, enabled } = value as Record<string, unknown>;
  if (typeof title !== "string" || title.trim().length < 1 || title.trim().length > 160) throw new Error("Title must be between 1 and 160 characters");
  if (description !== null && typeof description !== "string") throw new Error("Description must be text or null");
  const normalized = typeof description === "string" ? description.trim() : "";
  if (normalized.length > 200 || (typeof description === "string" && /[\u0000-\u001f\u007f-\u009f]/u.test(description))) throw new Error("Description must be at most 200 characters without control characters");
  if (typeof enabled !== "boolean") throw new Error("Enabled must be a boolean");
  return { title: title.trim(), description: normalized || null, enabled };
}
