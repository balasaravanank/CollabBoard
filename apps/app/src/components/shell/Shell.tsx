import { useEffect, useRef, useState } from "react";
import type { Room } from "../../lib/room";
import type { Peer, UserInfo } from "../../lib/types";
import type { CanvasRecord } from "../../lib/workspace";
import { addProject, createThread, useCanvases, useProjects, useThreads } from "../../lib/workspace";
import { TopBar } from "./TopBar";
import { ProjectTree } from "./ProjectTree";
import { ThreadView } from "./ThreadView";
import { Conversations } from "./Conversations";
import { CanvasPrompt } from "./CanvasPrompt";
import { SettingsOverlay } from "./SettingsOverlay";
import { ProjectSettingsOverlay } from "./ProjectSettingsOverlay";
import { InviteDialog } from "./InviteDialog";
import { ConnectionPill } from "./ConnectionPill";
import { Home } from "./Home";
import { Avatar, Button, IconButton } from "../ui";
import { AccountMenu } from "./AccountMenu";
import { readOrgName, startFreshRoom } from "../../lib/room";
import { Board } from "../Board";
import { exportPdf, exportPng } from "../../lib/export";
import { readGroups } from "../../lib/diagrams";

export type ShellView =
  | { kind: "home" }
  | { kind: "thread"; threadId: string }
  | { kind: "canvas"; canvasId: string; threadId?: string };

interface Props {
  room: Room;
  user: UserInfo;
  peers: Peer[];
  connected: boolean;
  onUserChange: (user: UserInfo) => void;
  /** Where to open: the canvas route opens straight onto the board, not the room's home. */
  initialView?: ShellView;
}

export function Shell({ room, user, peers, onUserChange, initialView }: Props) {
  const projects = useProjects(room);
  const canvases = useCanvases(room);
  const threads = useThreads(room);
  const [view, setView] = useState<ShellView>(initialView ?? { kind: "home" });
  const [sidebar, setSidebar] = useState(true);
  const [addingProject, setAddingProject] = useState(false);
  const [projectDraft, setProjectDraft] = useState("");
  const [query, setQuery] = useState("");
  const [plusOpen, setPlusOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const plusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!plusOpen) return;
    const close = (event: MouseEvent) => {
      if (!plusRef.current?.contains(event.target as Node)) setPlusOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [plusOpen]);

  const activeProjectId =
    view.kind === "thread"
      ? threads.find((thread) => thread.id === view.threadId)?.projectId ?? projects[0]?.id ?? null
      : view.kind === "canvas"
        ? canvases.find((canvas) => canvas.id === view.canvasId)?.projectId ?? projects[0]?.id ?? null
        : projects[0]?.id ?? null;

  const project = projects.find((item) => item.id === activeProjectId) ?? projects[0];
  const thread = view.kind === "thread" ? threads.find((item) => item.id === view.threadId) : undefined;
  const canvas = view.kind === "canvas" ? canvases.find((item) => item.id === view.canvasId) : undefined;

  const openProject = (projectId: string) => {
    const latest = threads.find((item) => item.projectId === projectId);
    if (latest) {
      setView({ kind: "thread", threadId: latest.id });
      return;
    }
    const created = createThread(room, projectId, "New conversation");
    setView({ kind: "thread", threadId: created.id });
  };

  const startThread = () => {
    if (!project) return;
    const created = createThread(room, project.id, "New conversation");
    setView({ kind: "thread", threadId: created.id });
  };

  const openCanvas = (target: CanvasRecord) => {
    setView({ kind: "canvas", canvasId: target.id, threadId: view.kind === "thread" ? view.threadId : undefined });
  };

  const commitProject = () => {
    const name = projectDraft.trim();
    if (name) {
      const created = addProject(room, name);
      setView({ kind: "thread", threadId: createThread(room, created.id, "New conversation").id });
    }
    setAddingProject(false);
    setProjectDraft("");
  };

  const invite = () => {
    setPlusOpen(false);
    setInviteOpen(true);
  };

  const filteredThreads = query
    ? threads.filter((item) => `${item.title} ${item.summary}`.toLowerCase().includes(query.toLowerCase()))
    : threads;

  return (
    <div className="shell">
      <TopBar
        peers={peers}
        user={user}
        query={query}
        onQuery={(value) => {
          setQuery(value);
          if (value) setView({ kind: "home" });
        }}
        onHome={() => setView({ kind: "home" })}
        onToggleSidebar={() => setSidebar((open) => !open)}
        onAddProject={() => setAddingProject(true)}
        onProjectSettings={() => setProjectSettingsOpen(true)}
        onSettings={() => setSettingsOpen(true)}
        onPlus={() => setPlusOpen((open) => !open)}
        plusOpen={plusOpen}
        connection={<ConnectionPill room={room} peers={peers.length} />}
        account={
          <div className="account-wrap">
            <IconButton
              label={`Account menu for ${user.name}`}
              aria-haspopup="menu"
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen((open) => !open)}
              icon={<Avatar name={user.name} colour={user.color} size="sm" />}
            />
            {accountOpen && (
              <AccountMenu
                orgName={readOrgName(room)}
                user={user}
                peers={peers}
                connected={peers.length > 0}
                onInvite={() => {
                  setAccountOpen(false);
                  setInviteOpen(true);
                }}
                onSettings={() => {
                  setAccountOpen(false);
                  setSettingsOpen(true);
                }}
                onLeave={() => {
                  setAccountOpen(false);
                  startFreshRoom();
                }}
                onClose={() => setAccountOpen(false)}
              />
            )}
          </div>
        }
      />

      <div className="shell-card">
        {sidebar && (
          <div className="shell-side">
            <button className="home-row" onClick={() => setView({ kind: "home" })}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M4 11l8-7 8 7v8a2 2 0 0 1-2 2h-4v-6h-4v6H6a2 2 0 0 1-2-2z" />
              </svg>
              Home
            </button>

            {addingProject && (
              <input
                className="tree-add-input is-project"
                autoFocus
                value={projectDraft}
                placeholder="Project name"
                onChange={(event) => setProjectDraft(event.target.value)}
                onBlur={commitProject}
                onKeyDown={(event) => {
                  if (event.key === "Enter") commitProject();
                  if (event.key === "Escape") {
                    setAddingProject(false);
                    setProjectDraft("");
                  }
                }}
              />
            )}

            <ProjectTree
              room={room}
              projects={projects}
              canvases={canvases}
              threads={threads}
              activeProjectId={activeProjectId}
              activeCanvasId={canvas?.id ?? null}
              activeThreadId={view.kind === "thread" ? view.threadId : null}
              onOpenProject={openProject}
              onOpenCanvas={openCanvas}
              onOpenThread={(threadId) => setView({ kind: "thread", threadId })}
              onAddProject={() => setAddingProject(true)}
            />
          </div>
        )}

        {sidebar && (
          <Conversations
            room={room}
            threads={filteredThreads}
            activeThreadId={view.kind === "thread" ? view.threadId : null}
            onOpen={(threadId) => setView({ kind: "thread", threadId })}
          />
        )}

        <main className="shell-main">
          {view.kind === "thread" && thread && project ? (
            <ThreadView
              key={thread.id}
              room={room}
              thread={thread}
              project={project}
              user={user}
              onOpenCanvas={(canvasId) => setView({ kind: "canvas", canvasId, threadId: thread.id })}
            />
          ) : view.kind === "canvas" && canvas && project ? (
            <section className="canvas-view">
              <header className="thread-head">
                <span className={`project-avatar tone-${project.tone}`}>{project.initial}</span>
                <span className="thread-project">{project.name}</span>
                <span className="branch-pill">{project.branch}</span>
                <span className="crumb-sep">/</span>
                <h1 className="thread-title">{canvas.name}</h1>
                <div className="canvas-actions">
                  <Button variant="ghost" size="sm" onClick={() => setView({ kind: "thread", threadId: view.threadId ?? threads[0]?.id ?? "" })}>
                    Conversation
                  </Button>
                  <div className="menu">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-haspopup="menu"
                      aria-expanded={exportOpen}
                      onClick={() => setExportOpen((open) => !open)}
                      trailingIcon={
                        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                          <path d="M6 9l6 6 6-6" />
                        </svg>
                      }
                    >
                      Export
                    </Button>
                    {exportOpen && (
                      <div className="export-menu" role="menu">
                        <button
                          role="menuitem"
                          onClick={() => {
                            setExportOpen(false);
                            exportPng(Array.from(room.shapes.values()), readGroups(room).filter((group) => group.id === canvas.id));
                          }}
                        >
                          Board as PNG
                        </button>
                        <button
                          role="menuitem"
                          onClick={() => {
                            setExportOpen(false);
                            void exportPdf(Array.from(room.shapes.values()), readGroups(room).filter((group) => group.id === canvas.id));
                          }}
                        >
                          Board as PDF
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </header>
              <div className="canvas-body">
                <div className="canvas-stage">
                  <Board room={room} user={user} canvasId={canvas.id} />
                </div>
                <CanvasPrompt
                  room={room}
                  user={user}
                  canvas={canvas}
                  onOpenThread={(threadId) => setView({ kind: "thread", threadId })}
                />
              </div>
            </section>
          ) : (
            <Home
              room={room}
              query={query}
              onOpenThread={(threadId) => setView({ kind: "thread", threadId })}
              onOpenCanvas={(canvasId) => setView({ kind: "canvas", canvasId })}
              onStart={startThread}
            />
          )}
        </main>

      </div>

      {plusOpen && (
        <div className="plus-menu" ref={plusRef} role="menu">
          <button
            role="menuitem"
            onClick={() => {
              setPlusOpen(false);
              startThread();
            }}
          >
            <span className="plus-title">Studio</span>
            <span className="plus-sub">A conversation that draws on the board</span>
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setPlusOpen(false);
              const created = addProject(room, "personal");
              setView({ kind: "thread", threadId: createThread(room, created.id, "Personal space").id });
            }}
          >
            <span className="plus-title">Personal space</span>
            <span className="plus-sub">A project of your own in this room</span>
          </button>
          <button role="menuitem" onClick={invite}>
            <span className="plus-title">Invite</span>
            <span className="plus-sub">The link, and who is already here</span>
          </button>
        </div>
      )}

      {settingsOpen && (
        <SettingsOverlay
          room={room}
          user={user}
          peers={peers}
          project={project ?? null}
          onClose={() => setSettingsOpen(false)}
          onUserChange={onUserChange}
          onInvite={() => {
            setSettingsOpen(false);
            setInviteOpen(true);
          }}
        />
      )}

      {projectSettingsOpen && project && (
        <ProjectSettingsOverlay room={room} project={project} onClose={() => setProjectSettingsOpen(false)} />
      )}

      {inviteOpen && (
        <InviteDialog
          roomName={project?.name ?? projects[0]?.name ?? ""}
          user={user}
          peers={peers}
          onClose={() => setInviteOpen(false)}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          {toast}
        </div>
      )}
    </div>
  );
}
