import { useEffect, useMemo, useState } from "react";
import { Header } from "./components/Header";
import type { View } from "./components/Header";
import { Board } from "./components/Board";
import { Notes } from "./components/Notes";
import { Plan } from "./components/Plan";
import { createRoom, resolveRoomLink } from "./lib/room";
import { loadIdentity } from "./lib/identity";
import { exportPdf, exportPng } from "./lib/export";
import { useConnected, usePeers } from "./lib/usePeers";
import type { UserInfo } from "./lib/types";

export default function App() {
  const [user, setUser] = useState<UserInfo>(() => loadIdentity());
  const room = useMemo(() => createRoom(resolveRoomLink(), loadIdentity()), []);
  const [view, setView] = useState<View>("board");
  const [toast, setToast] = useState<string | null>(null);
  const peers = usePeers(room);
  const connected = useConnected(room);

  // Close the connection and release the local database on unmount.
  useEffect(() => () => room.destroy(), [room]);

  // Let peers see a renamed user right away.
  useEffect(() => {
    room.provider.awareness.setLocalStateField("user", user);
  }, [room, user]);

  // Auto-hide the toast.
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const shapes = () => Array.from(room.shapes.values());

  return (
    <div className="app">
      <Header
        view={view}
        onView={setView}
        user={user}
        onRename={(name) => setUser((u) => ({ ...u, name }))}
        peers={peers}
        connected={connected}
        onExportPng={() => exportPng(shapes())}
        onExportPdf={() => void exportPdf(shapes())}
        onCopied={() => setToast("Invite link copied")}
      />
      <main className="stage">
        {/* The board stays mounted so your view and cursor survive tab switches. */}
        <div className="pane" hidden={view !== "board"}>
          <Board room={room} user={user} />
        </div>
        {view === "notes" && <Notes room={room} onTaskCreated={(t) => setToast(`Task added: ${t}`)} />}
        {view === "plan" && <Plan room={room} user={user} peers={peers} />}
      </main>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
