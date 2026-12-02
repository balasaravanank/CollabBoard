import * as Y from "yjs";
import { WebrtcProvider } from "y-webrtc";
import { IndexeddbPersistence } from "y-indexeddb";
import type { Milestone, Shape, Sprint, Task, UserInfo } from "./types";

/** Origin tag for local edits, so undo only touches this user's own changes. */
export const LOCAL_ORIGIN = "collabboard-local";

export interface Room {
  id: string;
  doc: Y.Doc;
  provider: WebrtcProvider;
  persistence: IndexeddbPersistence;
  shapes: Y.Map<Shape>;
  tasks: Y.Map<Task>;
  /** Small shared settings, currently just the project name. */
  meta: Y.Map<string>;
  sprints: Y.Map<Sprint>;
  milestones: Y.Map<Milestone>;
  notes: Y.Text;
  undo: Y.UndoManager;
  isConnected: () => boolean;
  destroy: () => void;
}

interface RoomLink {
  id: string;
  key: string;
}

function randomToken(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The room lives in the URL hash: #r=<room id>&k=<key>.
 * The hash never reaches a server. The key encrypts signaling traffic, so a
 * relay can route peers together without being able to read who is in a room.
 * A fresh visit gets a new room and the URL is rewritten so it can be shared.
 */
export function resolveRoomLink(): RoomLink {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  let id = params.get("r");
  let key = params.get("k");
  if (!id || !key) {
    id = id ?? randomToken(6);
    key = key ?? randomToken(12);
    params.set("r", id);
    params.set("k", key);
    window.history.replaceState(null, "", `#${params.toString()}`);
  }
  return { id, key };
}

function signalingUrls(): string[] {
  const raw = import.meta.env.VITE_SIGNALING_URL ?? "ws://localhost:4444";
  return raw
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);
}

function iceServers(): RTCIceServer[] | undefined {
  const raw = import.meta.env.VITE_ICE_SERVERS;
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RTCIceServer[]) : undefined;
  } catch {
    console.warn("VITE_ICE_SERVERS is not valid JSON. Falling back to default STUN.");
    return undefined;
  }
}

export function createRoom(link: RoomLink, user: UserInfo): Room {
  const doc = new Y.Doc();
  const shapes = doc.getMap<Shape>("shapes");
  const tasks = doc.getMap<Task>("tasks");
  const meta = doc.getMap<string>("meta");
  const sprints = doc.getMap<Sprint>("sprints");
  const milestones = doc.getMap<Milestone>("milestones");
  const notes = doc.getText("notes");

  // Offline first: edits are saved in the browser and merge when peers reconnect.
  const persistence = new IndexeddbPersistence(`collabboard-${link.id}`, doc);

  const servers = iceServers();
  const provider = new WebrtcProvider(`collabboard-${link.id}`, doc, {
    signaling: signalingUrls(),
    password: link.key,
    peerOpts: servers ? { config: { iceServers: servers } } : {},
  });
  provider.awareness.setLocalStateField("user", user);

  const undo = new Y.UndoManager([shapes], { trackedOrigins: new Set([LOCAL_ORIGIN]) });

  return {
    id: link.id,
    doc,
    provider,
    persistence,
    shapes,
    tasks,
    meta,
    sprints,
    milestones,
    notes,
    undo,
    isConnected: () => {
      const conns = (provider as unknown as { signalingConns: { connected: boolean }[] }).signalingConns;
      return conns.some((c) => c.connected);
    },
    destroy: () => {
      provider.destroy();
      void persistence.destroy();
      doc.destroy();
    },
  };
}

/** Run a Yjs change tagged as local so the undo manager tracks it. */
export function transactLocal(room: Room, fn: () => void): void {
  room.doc.transact(fn, LOCAL_ORIGIN);
}
