/**
 * What this room is actually connected to, and what to do when it is not.
 *
 * The old header said "offline" whenever the room service was not connected, which was true of every
 * normal room and told nobody anything useful. This reports the two things that can fail separately:
 * the sync relay that peers use to find each other, and the room service that Studio rooms use. Each
 * one carries the address it tried and the command that fixes it.
 */
import type { Room } from "./room";
import { roomServiceHttpUrl } from "./room";
import { signalUrl } from "./runtimeConfig";

export type LinkState = "live" | "waiting" | "local";

export interface LinkHealth {
  state: LinkState;
  mode: "normal" | "studio";
  peers: number;
  /** The sentence a person reads, in plain words. */
  headline: string;
  /** What is wrong, if anything, with the address it tried. */
  problem: string | null;
  /** The command that fixes it, when there is one. */
  fix: string | null;
}

export function describeLink(input: {
  mode: "normal" | "studio";
  peers: number;
  relayOk: boolean;
  relayUrl: string | null;
  serviceOk: boolean;
  serviceUrl: string | null;
}): LinkHealth {
  const { mode, peers, relayOk, relayUrl, serviceOk, serviceUrl } = input;

  if (mode === "studio") {
    if (!serviceUrl) {
      return {
        state: "local",
        mode,
        peers,
        headline: "Studio is off: no room service is configured",
        problem: "This build was given no room service address, so drawings stay in this browser.",
        fix: "Set ROOM_URL in .env to the room service, then restart the web container: docker compose up -d web",
      };
    }
    if (!serviceOk) {
      return {
        state: "local",
        mode,
        peers,
        headline: "Cannot reach the room service",
        problem: `${serviceUrl} is not answering, so jobs and keys do not work.`,
        fix: "Run ./scripts/doctor.sh, then ./scripts/logs.sh room",
      };
    }
    return {
      state: peers > 0 ? "live" : "waiting",
      mode,
      peers,
      headline: peers > 0 ? `Live · ${peers} other ${peers === 1 ? "person" : "people"}` : "Connected, nobody else here yet",
      problem: null,
      fix: null,
    };
  }

  if (!relayOk) {
    return {
      state: "local",
      mode,
      peers,
      headline: "Local only: cannot reach the sync relay",
      problem: `${relayUrl ?? "the relay"} is not answering, so nobody else can see this board.`,
      fix: "Run ./scripts/doctor.sh, then ./scripts/logs.sh signaling",
    };
  }
  if (peers === 0) {
    return {
      state: "waiting",
      mode,
      peers,
      headline: "Relay ready, nobody else here yet",
      problem: null,
      fix: null,
    };
  }
  return {
    state: "live",
    mode,
    peers,
    headline: `Live · ${peers} other ${peers === 1 ? "person" : "people"}`,
    problem: null,
    fix: null,
  };
}

/** Probe a websocket address once. A relay that refuses is as broken as one that never answers. */
export function probeWebsocket(url: string, timeoutMs = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let socket: WebSocket | null = null;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      try {
        socket?.close();
      } catch {
        // already gone
      }
      resolve(value);
    };
    try {
      socket = new WebSocket(url);
    } catch {
      finish(false);
      return;
    }
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.onopen = () => {
      clearTimeout(timer);
      finish(true);
    };
    socket.onerror = () => {
      clearTimeout(timer);
      finish(false);
    };
  });
}

export function relayAddress(): string | null {
  return signalUrl();
}

export function serviceAddress(_room: Room): string | null {
  return roomServiceHttpUrl();
}

/** With a room service every room syncs through it, so its health is the one that matters. */
export function roomMode(_room: Room): "normal" | "studio" {
  return roomServiceHttpUrl() ? "studio" : "normal";
}
