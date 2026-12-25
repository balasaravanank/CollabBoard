/**
 * Providers, from the page's side.
 *
 * The page never sees a key: it sends one once, and from then on only asks which providers are
 * connected and what the last four characters are. Every model request goes through the room
 * service.
 */
import { roomServiceHttpUrl } from "./room";
import { ownerHeaders } from "./owner";

export type ProviderId = "local" | "anthropic" | "openai" | "google";

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  model: string;
  needsKey: boolean;
  connected: boolean;
  hint?: string;
}

const FALLBACK: ProviderInfo[] = [
  { id: "local", label: "Local", model: "Qwen3 4B", needsKey: false, connected: true },
  { id: "anthropic", label: "Claude", model: "claude-sonnet-4-5", needsKey: true, connected: false },
  { id: "openai", label: "ChatGPT", model: "gpt-4.1-mini", needsKey: true, connected: false },
  { id: "google", label: "Gemini", model: "gemini-2.5-flash", needsKey: true, connected: false },
];

export function providerLabel(id: ProviderId): string {
  return FALLBACK.find((provider) => provider.id === id)?.label ?? id;
}

function base(): string | null {
  return roomServiceHttpUrl();
}

export async function listProviders(): Promise<ProviderInfo[]> {
  const url = base();
  if (!url) return FALLBACK;
  try {
    const response = await fetch(`${url}/providers`, { headers: ownerHeaders() });
    if (!response.ok) return FALLBACK;
    const body = (await response.json()) as { providers: ProviderInfo[] };
    return body.providers;
  } catch {
    return FALLBACK;
  }
}

export interface KeyResult {
  ok: boolean;
  message: string;
  hint?: string;
}

export async function saveProviderKey(id: ProviderId, key: string): Promise<KeyResult> {
  const url = base();
  if (!url) return { ok: false, message: "No room service is configured, so a key cannot be stored." };
  try {
    const response = await fetch(`${url}/providers/${id}`, {
      method: "PUT",
      headers: { ...ownerHeaders(), "content-type": "application/json" },
      body: JSON.stringify({ key }),
    });
    const body = (await response.json().catch(() => ({}))) as { provider?: ProviderInfo; error?: string };
    if (!response.ok) return { ok: false, message: body.error ?? `The room service answered ${response.status}.` };
    return { ok: true, message: `Saved. Key ending ${body.provider?.hint ?? ""}`, ...(body.provider?.hint ? { hint: body.provider.hint } : {}) };
  } catch {
    return { ok: false, message: "Could not reach the room service." };
  }
}

export async function testProviderKey(id: ProviderId): Promise<KeyResult> {
  const url = base();
  if (!url) return { ok: false, message: "No room service is configured." };
  try {
    const response = await fetch(`${url}/providers/${id}/test`, { method: "POST", headers: ownerHeaders() });
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string };
    return { ok: Boolean(body.ok), message: body.message ?? `The room service answered ${response.status}.` };
  } catch {
    return { ok: false, message: "Could not reach the room service." };
  }
}

export async function removeProviderKey(id: ProviderId): Promise<KeyResult> {
  const url = base();
  if (!url) return { ok: false, message: "No room service is configured." };
  try {
    const response = await fetch(`${url}/providers/${id}`, { method: "DELETE", headers: ownerHeaders() });
    if (!response.ok) return { ok: false, message: `The room service answered ${response.status}.` };
    return { ok: true, message: "Removed." };
  } catch {
    return { ok: false, message: "Could not reach the room service." };
  }
}
