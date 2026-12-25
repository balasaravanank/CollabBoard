import { useEffect, useState } from "react";
import type { Room } from "../../lib/room";
import { previewUrl, readEndpoint } from "../../lib/room";
import type { CanvasRecord, ThreadRecord } from "../../lib/workspace";
import { createThread, useAllMessages, useCanvases, useProjects, useThreads, type ThreadMessage } from "../../lib/workspace";
import { readGroups } from "../../lib/diagrams";
import { Button, Chip } from "../ui";

interface Props {
  room: Room;
  onOpenThread: (threadId: string) => void;
  onOpenCanvas: (canvasId: string) => void;
  onStart: () => void;
  query: string;
}

const EXAMPLES = ["Draw the approval flow", "Map our deploy pipeline", "Sketch the onboarding steps"];

function ago(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/** The real preview the board service renders for a canvas, or a quiet placeholder. */
function CanvasThumb({ room, canvas, nodes }: { room: Room; canvas: CanvasRecord; nodes: number }) {
  const [failed, setFailed] = useState(false);
  const src = previewUrl(room, canvas.id);
  if (!src || failed || nodes === 0) {
    return (
      <div className="canvas-thumb is-empty" aria-hidden="true">
        {nodes === 0 ? <span>Empty canvas</span> : <span>No preview</span>}
      </div>
    );
  }
  return (
    <div className="canvas-thumb">
      <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
    </div>
  );
}

/** A conversation row: what it produced, its title, when, and a state that reads as a state. */
function ThreadRow({ room, thread, messages, onOpen }: { room: Room; thread: ThreadRecord; messages: ThreadMessage[]; onOpen: () => void }) {
  const [showReason, setShowReason] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const lastAgent = [...messages].reverse().find((message) => message.role === "agent");
  const artifact = lastAgent?.artifact;
  const error = lastAgent?.error;
  const state = error ? "failed" : artifact ? "drawn" : "empty";
  const preview = artifact?.canvasId && artifact.status !== "failed" ? previewUrl(room, artifact.canvasId) : null;
  return (
    <button
      className={`thread-row is-${state}`}
      onClick={onOpen}
      onMouseEnter={() => setShowReason(true)}
      onMouseLeave={() => setShowReason(false)}
      onFocus={() => setShowReason(true)}
      onBlur={() => setShowReason(false)}
    >
      <span className={`thread-thumb is-${state}`} aria-hidden="true">
        {state === "drawn" && preview && !previewFailed ? (
          <img src={preview} alt="" loading="lazy" onError={() => setPreviewFailed(true)} />
        ) : state === "drawn" ? (
          <span>{artifact?.nodes ?? 0}</span>
        ) : state === "failed" ? (
          <span>!</span>
        ) : null}
      </span>
      <span className="thread-row-body">
        <span className="thread-row-title">{thread.title}</span>
        <span className="thread-row-meta">
          {ago(thread.updatedAt)}
          {state === "drawn" ? ` · ${artifact?.nodes ?? 0} nodes, ${artifact?.edges ?? 0} edges` : null}
          {state === "empty" ? " · nothing drawn yet" : null}
          {state === "failed" ? " · failed" : null}
        </span>
        {state === "failed" && showReason ? <span className="thread-row-reason">{error}</span> : null}
      </span>
    </button>
  );
}

export function Home({ room, onOpenThread, onOpenCanvas, onStart, query }: Props) {
  const projects = useProjects(room);
  const canvases = useCanvases(room);
  const threads = useThreads(room);
  const messages = useAllMessages(room);
  const [showEmpty, setShowEmpty] = useState(false);

  useEffect(() => {
    void readEndpoint(room);
  }, [room]);

  const groups = readGroups(room);
  const nodeCount = (canvasId: string) => groups.find((group) => group.id === canvasId)?.nodes.length ?? 0;

  const match = (text: string) => !query || text.toLowerCase().includes(query.toLowerCase());
  const shownCanvases = canvases.filter((canvas) => match(canvas.name));
  const stateOf = (thread: ThreadRecord) => {
    const lastAgent = [...(messages.get(thread.id) ?? [])].reverse().find((message) => message.role === "agent");
    if (lastAgent?.error) return "failed" as const;
    if (lastAgent?.artifact) return "drawn" as const;
    return "empty" as const;
  };
  const drawn = threads.filter((thread) => stateOf(thread) === "drawn" && match(thread.title));
  const emptyThreads = threads.filter((thread) => stateOf(thread) === "empty");
  const failed = threads.filter((thread) => stateOf(thread) === "failed" && match(thread.title));
  const recent = [...failed, ...drawn].sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <section className="home-view">
      <header className="home-head">
        <h1>Home</h1>
        <div className="home-meta">
          <span>
            {projects.length} project{projects.length === 1 ? "" : "s"}
          </span>
          <span className="home-meta-sep" aria-hidden="true" />
          <span>
            {canvases.length} canvas{canvases.length === 1 ? "" : "es"}
          </span>
          <span className="home-meta-sep" aria-hidden="true" />
          <span>
            {threads.length} conversation{threads.length === 1 ? "" : "s"}
          </span>
        </div>
      </header>

      <div className="home-actions">
        <Button variant="primary" onClick={onStart}>
          Start a conversation
        </Button>
        {EXAMPLES.map((example) => (
          <Chip
            key={example}
            onClick={() => {
              const project = projects[0];
              if (!project) return;
              const created = createThread(room, project.id, example);
              onOpenThread(created.id);
            }}
          >
            {example}
          </Chip>
        ))}
      </div>

      <section className="home-section">
        <div className="home-section-head">
          <h2>Canvases</h2>
          <span className="home-section-count">{shownCanvases.length}</span>
        </div>
        {shownCanvases.length === 0 ? (
          <p className="home-empty">{query ? "No canvas matches that." : "No canvases yet. They appear here as soon as a conversation draws one."}</p>
        ) : (
          <div className="canvas-grid">
            {shownCanvases.map((canvas) => (
              <button key={canvas.id} className="canvas-card" onClick={() => onOpenCanvas(canvas.id)}>
                <CanvasThumb room={room} canvas={canvas} nodes={nodeCount(canvas.id)} />
                <span className="canvas-card-body">
                  <span className="canvas-card-name">{canvas.name}</span>
                  <span className="canvas-card-meta">
                    {projects.find((project) => project.id === canvas.projectId)?.name ?? ""} · {nodeCount(canvas.id)} nodes
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="home-section">
        <div className="home-section-head">
          <h2>Conversations</h2>
          <span className="home-section-count">{recent.length}</span>
        </div>
        {recent.length === 0 ? (
          <p className="home-empty">{query ? "Nothing matches that." : "No conversation has drawn anything yet. Start one above."}</p>
        ) : (
          <div className="thread-rows">
            {recent.slice(0, 8).map((thread) => (
              <ThreadRow key={thread.id} room={room} thread={thread} messages={messages.get(thread.id) ?? []} onOpen={() => onOpenThread(thread.id)} />
            ))}
          </div>
        )}
        {emptyThreads.length > 0 ? (
          <div className="home-empty-threads">
            {showEmpty ? (
              <>
                {emptyThreads.map((thread) => (
                  <button key={thread.id} className="thread-row is-empty is-quiet" onClick={() => onOpenThread(thread.id)}>
                    <span className="thread-thumb is-empty" aria-hidden="true" />
                    <span className="thread-row-body">
                      <span className="thread-row-title">{thread.title}</span>
                      <span className="thread-row-meta">{ago(thread.updatedAt)} · nothing drawn yet</span>
                    </span>
                  </button>
                ))}
                <button className="link-button" onClick={() => setShowEmpty(false)}>
                  Hide empty conversations
                </button>
              </>
            ) : (
              <button className="link-button" onClick={() => setShowEmpty(true)}>
                {emptyThreads.length} empty conversation{emptyThreads.length === 1 ? "" : "s"}
              </button>
            )}
          </div>
        ) : null}
      </section>
    </section>
  );
}
