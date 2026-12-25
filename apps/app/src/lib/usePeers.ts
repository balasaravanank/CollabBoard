import { useEffect, useState } from "react";
import type { Room } from "./room";
import type { CursorState, Peer, UserInfo } from "./types";

/** Subscribe to everyone else in the room (presence and live cursors). */
export function usePeers(room: Room | null): Peer[] {
  const [peers, setPeers] = useState<Peer[]>([]);

  useEffect(() => {
    if (!room) return;
    const { awareness } = room.provider;
    const read = () => {
      const next: Peer[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if (clientId === awareness.clientID) return;
        const user = state.user as UserInfo | undefined;
        if (!user) return;
        next.push({ clientId, user, cursor: (state.cursor as CursorState | null | undefined) ?? null });
      });
      setPeers(next);
    };
    read();
    awareness.on("change", read);
    return () => awareness.off("change", read);
  }, [room]);

  return peers;
}

/** Track whether we can currently reach a signaling relay. */
export function useConnected(room: Room | null): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!room) return;
    const tick = () => setConnected(room.isConnected());
    tick();
    const timer = window.setInterval(tick, 1500);
    return () => window.clearInterval(timer);
  }, [room]);
  return connected;
}
