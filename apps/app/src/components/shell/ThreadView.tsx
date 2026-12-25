import { useEffect, useRef, useState } from "react";
import { Button, Chip, Dialog, Field, IconButton, Input, Select } from "../ui";
import type { Room } from "../../lib/room";
import { readEndpoint, setEndpoint } from "../../lib/room";
import type { Project, ThreadMessage, ThreadRecord } from "../../lib/workspace";
import { addMessage, newId, patchMessage, updateThread, useMessages } from "../../lib/workspace";
import { drawForMessage, EFFORT_TOKENS, postUserMessage, type Effort } from "../../lib/studioThread";
import { ModelPicker } from "./ModelPicker";
import { MicButton } from "./MicButton";
import { providerLabel } from "../../lib/providers";
import type { ProviderId } from "../../lib/providers";
import type { UserInfo } from "../../lib/types";

interface Props {
  room: Room;
  thread: ThreadRecord;
  project: Project;
  user: UserInfo;
  onOpenCanvas: (canvasId: string) => void;
}

function StepLine({ message }: { message: ThreadMessage }) {
  const steps = message.steps ?? [];
  if (steps.length === 0) return null;
  return (
    <details className="step-line">
      <summary>
        <span>{steps.map((step) => step.label).join(" · ")}</span>
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </summary>
      <ul>
        {steps.map((step) => (
          <li key={step.id}>
            <span>{step.label}</span>
            {step.detail ? <em>{step.detail}</em> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

function ArtifactCard({ message, onOpen }: { message: ThreadMessage; onOpen: (canvasId: string) => void }) {
  const artifact = message.artifact;
  if (!artifact) return null;
  const drawing = artifact.status === "drawing";
  return (
    <div className={`artifact ${artifact.status}`}>
      <div className="artifact-main">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7">
          <path d="M6 3h8l4 4v14H6z" />
          <path d="M14 3v5h4" />
        </svg>
        <div>
          <p className="artifact-name">{artifact.name}</p>
          <p className="artifact-status">
            {drawing ? <span className="spinner" aria-hidden="true" /> : null}
            {artifact.status === "failed" ? "Failed" : drawing ? "Drawing" : `${artifact.nodes} nodes, ${artifact.edges} edges`}
            {artifact.provider ? <span className="artifact-model">{artifact.provider} · {artifact.model}</span> : null}
          </p>
        </div>
      </div>
      <Button variant="secondary" size="sm" onClick={() => onOpen(artifact.canvasId)} disabled={drawing}>
        Open
      </Button>
    </div>
  );
}

export function ThreadView({ room, thread, project, user, onOpenCanvas }: Props) {
  const messages = useMessages(room, thread.id);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [effort, setEffort] = useState<Effort>("high");
  const [askFirst, setAskFirst] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(thread.title);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [provider, setProvider] = useState<ProviderId>("local");
  const [model, setModel] = useState("Qwen3 4B");
  const [endpointOpen, setEndpointOpen] = useState(false);
  const [endpoint, setEndpointDraft] = useState(() => readEndpoint(room));
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!chipRef.current?.contains(event.target as Node)) setPickerOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    setEndpointDraft(readEndpoint(room));
  }, [room]);

  const run = async (text: string, messageId: string) => {
    setBusy(true);
    setError(null);
    try {
      await drawForMessage(room, thread, project, text, messageId, {
        author: user.name,
        endpoint: readEndpoint(room),
        maxTokens: EFFORT_TOKENS[effort],
        provider,
        model,
        onFirstNodes: () => undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    postUserMessage(room, thread, text);
    const agentMessageId = newId("m");
    addMessage(room, {
      id: agentMessageId,
      threadId: thread.id,
      role: "agent",
      text: "",
      at: Date.now() + 1,
      steps: [],
      ...(askFirst ? { awaitingApproval: true, text: `I will draw “${text}” as a flowchart on the board. Run it?` } : {}),
    });
    if (askFirst) return;
    await run(text, agentMessageId);
  };

  return (
    <section className="thread">
      <header className="thread-head">
        <span className={`project-avatar tone-${project.tone}`}>{project.initial}</span>
        <span className="thread-project">{project.name}</span>
        <span className="branch-pill">
          <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="7" cy="6" r="2" />
            <circle cx="7" cy="18" r="2" />
            <circle cx="17" cy="9" r="2" />
            <path d="M7 8v8M9 6h5a3 3 0 0 1 3 3v0" />
          </svg>
          {project.branch}
        </span>
        <span className="crumb-sep">/</span>
        <h1 className="thread-title">{thread.title}</h1>
        <IconButton
          label="Rename conversation"
          onClick={() => setRenaming(true)}
          icon={
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M4 20h4L20 8l-4-4L4 16z" />
            </svg>
          }
        />
      </header>

      <div className="thread-body" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="thread-empty">
            <h2 className="thread-empty-title">Say what you want to see</h2>
            <p className="thread-empty-line">
              One sentence becomes a diagram on the board, and everyone in this room sees it appear.
            </p>
            <div className="thread-empty-chips">
              {["Draw the approval flow", "Map our deploy pipeline", "Sketch the onboarding steps"].map((example) => (
                <Chip key={example} onClick={() => setDraft(example)}>
                  {example}
                </Chip>
              ))}
            </div>
          </div>
        ) : null}
        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="bubble-row">
              <p className="bubble">{message.text}</p>
            </div>
          ) : (
            <div key={message.id} className="agent-turn">
              {message.text ? <p className="agent-text">{message.text}</p> : null}
              <StepLine message={message} />
              <ArtifactCard message={message} onOpen={onOpenCanvas} />
              {message.error ? <p className="agent-error">{message.error}</p> : null}
              {message.awaitingApproval ? (
                <div className="approval-row">
                  <Button variant="primary" onClick={() => void run(message.text.replace(/^I will draw /, "").replace(/ as a flowchart.*$/, ""), message.id)}>
                    Run it
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => patchMessage(room, message.id, { awaitingApproval: false, text: "Dropped it. Ask me again when you are ready." })}
                  >
                    Not now
                  </Button>
                </div>
              ) : null}
            </div>
          ),
        )}
        {error ? <p className="agent-error">{error}</p> : null}
      </div>

      <div className="composer">
        <div className="composer-box">
          <div className="composer-main">
            <MicButton
              canvasId={room.id}
              onText={(text) => setDraft((current) => (current ? `${current} ${text}` : text))}
              onError={(message) => setError(message)}
            />
            <IconButton
              label="Add context"
              icon={
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              }
            />
            <textarea
              rows={1}
              className="composer-input"
              value={draft}
              placeholder="Reply, / for presets"
              aria-label="Message the studio"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            <button
              className={`send-button ${draft.trim() ? "is-ready" : ""}`}
              aria-label="Send"
              onClick={() => void send()}
              disabled={!draft.trim() || busy}
            >
              {busy ? (
                <span className="spinner light" aria-hidden="true" />
              ) : (
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M12 19V5M6 11l6-6 6 6" />
                </svg>
              )}
            </button>
          </div>
          <p className="composer-target">
            {provider === "local"
              ? `Sends to ${model} on this room's inference box, not to any outside service.`
              : `Sends to ${providerLabel(provider)} · ${model}, on the key saved in this browser.`}
          </p>
          <div className="composer-row">
            <div className="chip-wrap" ref={chipRef}>
              <Button variant="chip" onClick={() => setPickerOpen((open) => !open)} aria-haspopup="dialog" aria-expanded={pickerOpen}>
                <span className={`model-dot tone-${provider}`} />
                {model}
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </Button>
              {pickerOpen && (
                <ModelPicker
                  provider={provider}
                  onProvider={(id, nextModel) => {
                    setProvider(id);
                    setModel(nextModel);
                  }}
                  onClose={() => setPickerOpen(false)}
                />
              )}
              <Button variant="chip" aria-label="Local inference address" title="Local inference address" onClick={() => setEndpointOpen((open) => !open)}>
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M12 4v2M12 18v2M4 12h2M18 12h2" />
                </svg>
              </Button>
              {endpointOpen && (
                <div className="chip-pop">
                  <label>
                    Inference box
                    <Input
                      value={endpoint}
                      spellCheck={false}
                      onChange={(event) => setEndpointDraft(event.target.value)}
                      onBlur={() => {
                        const next = endpoint.trim();
                        if (next) setEndpoint(room, next);
                        setEndpointDraft(readEndpoint(room));
                      }}
                    />
                  </label>
                  <p>The workstation running llama.cpp. Shared with this room.</p>
                </div>
              )}
            </div>
            <Select
              variant="chip"
              value={effort}
              onChange={(event) => setEffort(event.target.value as Effort)}
              aria-label="Effort"
              options={[
                { value: "low", label: "Low" },
                { value: "medium", label: "Medium" },
                { value: "high", label: "High" },
              ]}
            />
            <Button variant="chip" aria-pressed={askFirst} onClick={() => setAskFirst((on) => !on)}>
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.7">
                <circle cx="12" cy="12" r="8" />
                <path d="M12 8v4M12 15.5v.5" />
              </svg>
              Ask first
            </Button>
            <div className="composer-spacer" />
            <span className="composer-hint">Ctrl + Enter to send</span>
          </div>
        </div>
      </div>

      {renaming ? (
        <Dialog
          title="Rename this conversation"
          description="Everyone in this canvas sees the new name."
          onClose={() => setRenaming(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!titleDraft.trim()}
                onClick={() => {
                  updateThread(room, thread.id, { title: titleDraft.trim() });
                  setRenaming(false);
                }}
              >
                Rename
              </Button>
            </>
          }
        >
          <Field label="Conversation name">
            {(props) => <Input {...props} value={titleDraft} onChange={(event) => setTitleDraft(event.target.value)} autoFocus />}
          </Field>
        </Dialog>
      ) : null}
    </section>
  );
}
