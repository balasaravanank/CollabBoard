/**
 * The app's routes.
 *
 * Landing, sign in, sign up and an invite are public. Everything else lives under /app behind a session,
 * so a signed-out visit goes to sign in and comes back to where it was going. Each screen owns its own
 * URL, so refresh keeps your place and back works.
 */
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { Landing } from "./components/marketing/Landing";
import { AuthScreen, InviteScreen } from "./components/auth/AuthScreen";
import { WorkspaceHome } from "./components/app/WorkspaceHome";
import { Spinner, ToastProvider, EmptyState, Button } from "./components/ui";
import { AuthProvider, useAuth } from "./lib/auth";

// The canvas shell is the heaviest part of the app - Yjs, the relay client, the board engine - and a
// visitor reading the landing page or signing in does not need any of it. Both are loaded on demand, so
// the first load is the landing and the form.
const Shell = lazy(() => import("./components/shell/Shell").then((module) => ({ default: module.Shell })));
const DesignSystem = lazy(() => import("./components/DesignSystem").then((module) => ({ default: module.DesignSystem })));
import { navigate, useRoute } from "./lib/router";
import { createRoom, type Room } from "./lib/room";
import { seedWorkspace } from "./lib/workspace";
import { api } from "./lib/api";
import { useConnected, usePeers } from "./lib/usePeers";
import type { UserInfo } from "./lib/types";

function Loading({ label }: { label: string }) {
  return (
    <div className="app-shell">
      <main className="app-main" style={{ alignItems: "center", paddingTop: "20vh" }}>
        <Spinner label={label} />
      </main>
    </div>
  );
}

/** One canvas: the room for this canvas id, joined with the signed-in person's own name and colour. */
function CanvasScreen({ canvasId }: { canvasId: string }) {
  const { user, status, updateUser } = useAuth();
  const [record, setRecord] = useState<{ name: string; workspaceName: string } | null>(null);
  const [missing, setMissing] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .canvas(canvasId)
      .then((detail) => {
        if (!live) return;
        setRecord({ name: detail.canvas.name, workspaceName: detail.workspace.name });
        document.title = `${detail.canvas.name} · CollabBoard`;
      })
      .catch((problem: unknown) => {
        if (live) setMissing(problem instanceof Error ? problem.message : "That canvas could not be opened.");
      });
    return () => {
      live = false;
    };
  }, [canvasId]);

  const identity = useMemo<UserInfo | null>(() => (user ? { name: user.name, color: `var(--${user.cursorColour})` } : null), [user]);

  const room: Room | null = useMemo(() => {
    if (!identity) return null;
    // The room key is derived from the canvas id, so every member lands in the same document without a
    // secret in the URL; access itself is decided by the relay and the room service against the session.
    return createRoom({ id: canvasId, key: `collabboard-canvas-${canvasId}` }, identity);
  }, [canvasId, identity]);

  const [readyRoom, setReadyRoom] = useState<Room | null>(null);

  // The hooks are called with a placeholder until the room exists, so the order never changes.
  const peers = usePeers(room);
  const connected = useConnected(room);

  // A benchmark hook, not a feature: ?bench=1000 fills the board with a thousand rectangles so frame
  // times can be measured on a real production build instead of guessed at.
  useEffect(() => {
    if (!room || !record) return;
    const count = Number(new URLSearchParams(window.location.search).get("bench") ?? 0);
    if (!count || room.shapes.size > 0) return;
    room.doc.transact(() => {
      for (let index = 0; index < count; index += 1) {
        const x = (index % 40) * 150;
        const y = Math.floor(index / 40) * 100;
        room.shapes.set(`bench-${index}`, { id: `bench-${index}`, canvasId: "c-board", z: index, color: "#1b1b19", size: 1, kind: "rect", x, y, w: 120, h: 70 });
        // Labelled, so a benchmark canvas never looks like a placeholder in a screenshot.
        room.shapes.set(`bench-label-${index}`, {
          id: `bench-label-${index}`,
          canvasId: "c-board",
          z: index + 0.5,
          color: "#1b1b19",
          size: 1,
          kind: "text",
          x: x + 10,
          y: y + 26,
          text: `Node ${index + 1}`,
          fontSize: 13,
        });
      }
    });
  }, [room, record]);

  useEffect(() => {
    if (!room || !record) return;
    let live = true;
    // After the saved board has arrived, so the defaults never overwrite a name someone changed.
    void room.ready.then(() => {
      if (!live) return;
      seedWorkspace(room, { project: record.workspaceName, canvas: record.name });
      setReadyRoom(room);
    });
    return () => {
      live = false;
      room.destroy();
    };
  }, [room, record]);

  useEffect(() => {
    if (!room || !identity) return;
    room.provider.awareness.setLocalStateField("user", identity);
  }, [room, identity]);

  if (status === "loading" || (!record && !missing)) return <Loading label="Opening your canvas" />;
  if (missing) {
    return (
      <div className="app-shell">
        <main className="app-main">
          <EmptyState
            title="That canvas cannot be opened"
            body={missing}
            action={
              <Button variant="primary" onClick={() => navigate("/app")}>
                Back to your workspace
              </Button>
            }
          />
        </main>
      </div>
    );
  }
  if (!user || !room || !identity) return null;
  if (readyRoom !== room) return <Loading label="Opening your canvas" />;

  const rename = (next: UserInfo) => {
    updateUser({ ...user, name: next.name });
    void api.updateAccount({ name: next.name }).catch(() => {});
  };

  return (
    <Suspense fallback={<Loading label="Opening your canvas" />}>
      <Shell room={room} user={identity} peers={peers} connected={connected} onUserChange={rename} initialView={{ kind: "canvas", canvasId: "c-board" }} />
    </Suspense>
  );
}

function NotFound({ path }: { path: string }) {
  return (
    <div className="app-shell">
      <main className="app-main">
        <EmptyState
          title="That page does not exist"
          body={`Nothing is served at ${path}. It may have been renamed, or the link may have been cut short.`}
          action={
            <Button variant="primary" onClick={() => navigate("/app")}>
              Go to your workspace
            </Button>
          }
        />
      </main>
    </div>
  );
}

function Routes() {
  const route = useRoute();
  const { status } = useAuth();
  const inviteFromQuery = new URLSearchParams(window.location.search).get("invite") ?? undefined;

  // A page that needs an account sends a signed-out visitor to sign in, then back here.
  useEffect(() => {
    if (status !== "signed-out") return;
    if (route.name === "workspace" || route.name === "canvas") {
      const next = encodeURIComponent(window.location.pathname);
      navigate(`/login?next=${next}`, { replace: true });
    }
  }, [status, route]);

  // And a signed-in visitor never sits on the sign-in or sign-up page, whichever order the two state
  // updates above land in.
  useEffect(() => {
    if (status === "signed-in" && (route.name === "login" || route.name === "signup")) navigate("/app", { replace: true });
  }, [status, route]);

  switch (route.name) {
    case "landing":
      return <Landing />;
    case "login":
      return status === "signed-in" ? <WorkspaceHome /> : <AuthScreen mode="login" />;
    case "signup":
      return status === "signed-in" ? <WorkspaceHome /> : <AuthScreen mode="signup" inviteToken={inviteFromQuery} />;
    case "invite":
      return <InviteScreen token={route.token} />;
    case "design":
      return (
        <Suspense fallback={<Loading label="Loading the design system" />}>
          <DesignSystem />
        </Suspense>
      );
    case "workspace":
      if (status === "loading") return <Loading label="Loading your workspace" />;
      return status === "signed-in" ? <WorkspaceHome /> : <AuthScreen mode="login" />;
    case "canvas":
      if (status === "signed-out") return <AuthScreen mode="login" />;
      return <CanvasScreen key={route.canvasId} canvasId={route.canvasId} />;
    default:
      return <NotFound path={route.path} />;
  }
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Routes />
      </ToastProvider>
    </AuthProvider>
  );
}
