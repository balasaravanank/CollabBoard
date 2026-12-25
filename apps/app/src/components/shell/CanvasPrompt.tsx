import { useEffect, useRef, useState } from "react";
import type { Room } from "../../lib/room";
import { readEndpoint } from "../../lib/room";
import type { CanvasRecord, ThreadRecord } from "../../lib/workspace";
import { createThread, newId, addMessage, updateThread, useMessages, workspace } from "../../lib/workspace";
import { drawForMessage, EFFORT_TOKENS, postUserMessage } from "../../lib/studioThread";
import type { UserInfo } from "../../lib/types";
import { AgentPanel } from "./AgentPanel";
import { Button } from "../ui";
import { MicButton } from "./MicButton";

interface Props {
  room: Room;
  user: UserInfo;
  canvas: CanvasRecord;
  onOpenThread: (threadId: string) => void;
}

/** The canvas rail: type while you look at the board, and see the last few lines of the thread. */
export function CanvasPrompt({ room, user, canvas, onOpenThread }: Props) {
  const threads = workspace(room.doc).threads;
  const [threadId, setThreadId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [tab, setTab] = useState<"prompt" | "agents">("prompt");
  const [busy, setBusy] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  // The thread that drew this canvas, if one did.
  useEffect(() => {
    let found: ThreadRecord | null = null;
    threads.forEach((thread) => {
      if (thread.canvasId === canvas.id) found = thread;
    });
    setThreadId((found as ThreadRecord | null)?.id ?? null);
  }, [threads, canvas.id]);

  const messages = useMessages(room, threadId);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    setBusy(true);
    try {
      let thread = threadId ? threads.get(threadId) : undefined;
      if (!thread) {
        const created = createThread(room, canvas.projectId, text.slice(0, 60));
        updateThread(room, created.id, { canvasId: canvas.id });
        thread = workspace(room.doc).threads.get(created.id);
        setThreadId(created.id);
      }
      if (!thread) return;
      postUserMessage(room, thread, text);
      const agentMessageId = newId("m");
      addMessage(room, { id: agentMessageId, threadId: thread.id, role: "agent", text: "", at: Date.now() + 1, steps: [] });
      await drawForMessage(room, thread, { id: canvas.projectId, name: "", initial: "", tone: "violet", branch: "main", order: 0, createdAt: 0 }, text, agentMessageId, {
        author: user.name,
        endpoint: readEndpoint(room),
        maxTokens: EFFORT_TOKENS.high,
        provider: "local",
        model: "Qwen3 4B",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="canvas-rail" aria-label="Prompt">
      <header className="canvas-rail-head">
        <button className={`rail-tab ${tab === "prompt" ? "is-on" : ""}`} onClick={() => setTab("prompt")}>
          Prompt
        </button>
        <button className={`rail-tab ${tab === "agents" ? "is-on" : ""}`} onClick={() => setTab("agents")}>
          Agents
        </button>
      </header>
      {tab === "agents" ? (
        <div className="canvas-rail-log">
          <AgentPanel room={room} />
        </div>
      ) : (
      <>
      <div className="canvas-rail-log">
        {messages.length === 0 ? (
          <p className="canvas-rail-empty">Ask for a change and it lands on this canvas while you watch.</p>
        ) : (
          messages.slice(-4).map((message) => (
            <div key={message.id} className={`rail-line is-${message.role}`}>
              {message.role === "agent" ? (
                <>
                  {message.steps?.length ? <span className="rail-steps">{message.steps.map((step) => step.label).join(" · ")}</span> : null}
                  {message.artifact ? <span className="rail-artifact">{message.artifact.nodes} nodes · {message.artifact.model}</span> : null}
                  {message.error ? <span className="rail-error">{message.error}</span> : null}
                </>
              ) : (
                <span className="rail-text">{message.text}</span>
              )}
            </div>
          ))
        )}
        <div ref={bottom} />
      </div>
      {micError ? (
        <p className="rail-error" role="alert">
          {micError}
        </p>
      ) : null}
      <div className="canvas-rail-composer">
        <textarea
          rows={3}
          className="rail-input"
          value={draft}
          placeholder="Change something on this canvas"
          aria-label="Prompt for this canvas"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="rail-actions">
          <MicButton canvasId={room.id} onText={(text) => setDraft((current) => (current ? `${current} ${text}` : text))} onError={(message) => setMicError(message)} />
          {threadId ? (
            <Button variant="ghost" size="sm" onClick={() => onOpenThread(threadId)}>
              Open thread
            </Button>
          ) : null}
          <Button variant="primary" disabled={!draft.trim() || busy} onClick={() => void send()}>
            {busy ? "Drawing" : "Send"}
          </Button>
        </div>
      </div>
      </>
      )}
    </aside>
  );
}
