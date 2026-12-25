import * as Y from "yjs";
import { WebrtcProvider } from "y-webrtc";
import { WebsocketProvider } from "y-websocket";
import { IndexeddbPersistence } from "y-indexeddb";
import {
  diagramMaps,
  type DiagramEdgeRecord,
  type DiagramJobRecord,
  type DiagramNodeRecord,
} from "@collabboard/diagram";
import { DEFAULT_ENDPOINT } from "@collabboard/diagram";
import type { Milestone, Shape, Sprint, Task, UserInfo } from "./types";
import { roomUrl, signalUrl } from "./runtimeConfig";

/** Origin tag for local edits, so undo only touches this user's own changes. */
export const LOCAL_ORIGIN = "collabboard-local";

/** Origin tag for diagram records written by the studio pipeline, which undo leaves alone. */
export const STUDIO_ORIGIN = "collabboard-studio";

/**
 * Whether someone in the room has started a Studio conversation. Every room syncs through the room
 * service when there is one, so a canvas is there for the next person even if nobody is online.
 */
export type RoomMode = "normal" | "studio";

export interface Room {
  id: string;
  doc: Y.Doc;
  provider: WebrtcProvider;
  persistence: IndexeddbPersistence;
  shapes: Y.Map<Shape>;
  tasks: Y.Map<Task>;
  /** Small shared settings: the project name, the mode, the inference address. */
  meta: Y.Map<string>;
  sprints: Y.Map<Sprint>;
  milestones: Y.Map<Milestone>;
  notes: Y.Text;
  /** Diagram nodes and edges, beside the freehand shapes rather than inside them. */
  diagramNodes: Y.Map<DiagramNodeRecord>;
  diagramEdges: Y.Map<DiagramEdgeRecord>;
  diagramJobs: Y.Map<DiagramJobRecord>;
  undo: Y.UndoManager;
  /** Settles once saved content has loaded, or after a few seconds offline. Seed defaults only after it. */
  ready: Promise<void>;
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

/**
 * Leave this room and start a new one on this device.
 *
 * The link in the address bar is the whole room, so a new pair of tokens is a new room: anyone still
 * holding the old link keeps the old one and cannot reach this.
 */
export function startFreshRoom(): void {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  const token = (length: number) =>
    Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, length);
  params.set("r", token(6));
  params.set("k", token(12));
  window.location.hash = params.toString();
  window.location.reload();
}

/**
 * Does this room still exist on the room service?
 *
 * With no room service every room lives in its own link and its peers, so there is nothing to check.
 * With one, a room that was never written or was wiped answers 404, and that is the case the join
 * screen has to handle honestly instead of showing an empty board.
 */
export async function roomExists(roomId: string): Promise<boolean> {
  const base = roomServiceHttpUrl();
  if (!base) return true;
  try {
    const response = await fetch(`${base}/rooms/${encodeURIComponent(roomId)}/state`, { signal: AbortSignal.timeout(2500) });
    if (response.status === 404) return false;
    return true;
  } catch {
    // The service being unreachable is not the same as the room being gone.
    return true;
  }
}

function signalingUrls(): string[] {
  const single = signalUrl();
  return single ? [single] : ["ws://localhost:4444"];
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
  const diagrams = diagramMaps(doc);

  // Offline first: edits are saved in the browser and merge when peers reconnect.
  const persistence = new IndexeddbPersistence(`collabboard-${link.id}`, doc);

  const servers = iceServers();
  const provider = new WebrtcProvider(`collabboard-${link.id}`, doc, {
    signaling: signalingUrls(),
    password: link.key,
    peerOpts: servers ? { config: { iceServers: servers } } : {},
  });
  provider.awareness.setLocalStateField("user", user);

  // Sharing one awareness means people see each other even when their networks block peer connections.
  const base = roomServiceUrl();
  const service = base ? new WebsocketProvider(base, `sync/${link.id}`, doc, { awareness: provider.awareness }) : null;
  const loaded = Promise.all([
    persistence.whenSynced,
    service ? new Promise<void>((resolve) => service.once("sync", () => resolve())) : null,
  ]);
  const ready = Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, 4000))]).then(() => undefined);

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
    diagramNodes: diagrams.nodes,
    diagramEdges: diagrams.edges,
    diagramJobs: diagrams.jobs,
    undo,
    ready,
    isConnected: () => {
      if (service?.wsconnected) return true;
      const conns = (provider as unknown as { signalingConns: { connected: boolean }[] }).signalingConns;
      return conns.some((c) => c.connected);
    },
    destroy: () => {
      service?.destroy();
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

/** The room service as a websocket address. Null when this build has none, and rooms are peer to peer. */
export function roomServiceUrl(): string | null {
  const raw = roomUrl();
  if (!raw) return null;
  return raw.replace(/^http/, "ws");
}

/** The room service as an http address, for jobs. Null when this build has none. */
export function roomServiceHttpUrl(): string | null {
  return roomUrl();
}

/** The drawn preview of one board in this room, or null when there is no service to draw it. */
export function previewUrl(room: Room, canvasId: string): string | null {
  const base = roomServiceHttpUrl();
  return base ? `${base}/rooms/${encodeURIComponent(room.id)}/canvas/${encodeURIComponent(canvasId)}.svg` : null;
}

/** The mode is shared: everyone in the room sees the same one. */
export function readMode(room: Room): RoomMode {
  return room.meta.get("mode") === "studio" ? "studio" : "normal";
}

export function setMode(room: Room, mode: RoomMode): void {
  transactLocal(room, () => room.meta.set("mode", mode));
}

/** The workspace name, shared with everyone in the room. */
export function readOrgName(room: Room): string {
  return room.meta.get("orgName") ?? "";
}

export function setOrgName(room: Room, name: string): void {
  transactLocal(room, () => room.meta.set("orgName", name.trim().slice(0, 48)));
}

/** The inference box everyone in this room will use. */
export function readEndpoint(room: Room): string {
  const saved = room.meta.get("aiEndpoint")?.trim();
  if (saved) return saved;
  const fromEnv = import.meta.env.VITE_AI_ENDPOINT as string | undefined;
  return fromEnv?.trim() || DEFAULT_ENDPOINT;
}

export function setEndpoint(room: Room, endpoint: string): void {
  transactLocal(room, () => room.meta.set("aiEndpoint", endpoint.trim()));
}
