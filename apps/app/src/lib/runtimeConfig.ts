/**
 * Where the browser finds the room service and the sync relay.
 *
 * The web container writes /config.js when it starts, from its environment, so moving the stack to a
 * new hostname is a restart rather than a rebuild. A build made with VITE_ROOM_URL still works: that
 * value is the fallback when no runtime config was served.
 */
interface RuntimeConfig {
  roomUrl?: string;
  signalUrl?: string;
}

declare global {
  interface Window {
    __COLLABBOARD__?: RuntimeConfig;
  }
}

function runtimeValue(key: keyof RuntimeConfig): string | null {
  if (typeof window === "undefined") return null;
  const value = window.__COLLABBOARD__?.[key];
  const clean = typeof value === "string" ? value.trim() : "";
  // A path means "on the origin that served this page", which is what keeps the session cookie with it.
  return clean ? (clean.startsWith("/") ? window.location.origin + clean : clean).replace(/\/+$/, "") : null;
}

function buildValue(name: "VITE_ROOM_URL" | "VITE_SIGNALING_URL"): string | null {
  const raw = (import.meta.env[name] as string | undefined)?.trim();
  return raw ? raw.replace(/\/+$/, "") : null;
}

/** The room service, as an http address. Null when this build has none. */
export function roomUrl(): string | null {
  return runtimeValue("roomUrl") ?? buildValue("VITE_ROOM_URL");
}

/**
 * The sync relay.
 *
 * When the page is served from the app container there is no separate hostname for the relay: nginx
 * proxies /signal to it on the same origin, so peers on other machines can reach it through the same
 * tunnel as the app. A build-time value still wins when one was given.
 */
export function signalUrl(): string | null {
  const runtime = runtimeValue("signalUrl");
  if (runtime) return runtime.replace(/^http/, "ws");
  const build = buildValue("VITE_SIGNALING_URL");
  if (build) return build;
  if (typeof window === "undefined") return null;
  const { protocol, host } = window.location;
  if (protocol !== "http:" && protocol !== "https:") return null;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}/signal`;
}

/** True when the address came from the container rather than the build, which the doctor reports. */
export function configFromRuntime(): boolean {
  return runtimeValue("roomUrl") !== null;
}
