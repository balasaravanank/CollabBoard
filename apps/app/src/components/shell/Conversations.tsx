/**
 * The conversation column, beside the directory tree. One row per thread, newest first, with what the
 * thread produced: a diagram preview when the board service has laid it out, a count when it has not.
 */
import type { Room } from "../../lib/room";
import { previewUrl } from "../../lib/room";
import type { ThreadRecord } from "../../lib/workspace";
import { useMessages } from "../../lib/workspace";
import { EmptyState, ListItem } from "../ui";

interface Props {
  room: Room;
  threads: ThreadRecord[];
  activeThreadId: string | null;
  onOpen: (threadId: string) => void;
}

function relative(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "Yesterday" : `${days}d`;
}

function ThreadRow({ room, thread, active, onOpen }: { room: Room; thread: ThreadRecord; active: boolean; onOpen: (id: string) => void }) {
  const messages = useMessages(room, thread.id);
  const artifact = [...messages].reverse().find((message) => message.artifact)?.artifact;
  const failed = artifact?.status === "failed";
  const preview = artifact && artifact.status !== "failed" ? previewUrl(room, artifact.canvasId) : null;

  const subtitle = failed ? "failed" : artifact ? `${artifact.nodes} nodes, ${artifact.edges} edges` : "nothing drawn yet";
  const leading = preview ? (
    <img className="convo-preview" src={preview} alt="" loading="lazy" />
  ) : (
    <span className={`convo-dot ${failed ? "is-failed" : artifact?.status === "drawing" ? "is-drawing" : ""}`} aria-hidden="true" />
  );

  return <ListItem title={thread.title} subtitle={subtitle} meta={relative(thread.updatedAt)} leading={leading} selected={active} onSelect={() => onOpen(thread.id)} />;
}

export function Conversations({ room, threads, activeThreadId, onOpen }: Props) {
  if (typeof window !== "undefined") {
    const counters = ((window as unknown as { __cbRender?: Record<string, number> }).__cbRender ??= {});
    counters.conversationsRenders = (counters.conversationsRenders ?? 0) + 1;
  }
  return (
    <aside className="conversations" aria-label="Conversations">
      <header className="conversations-head">Conversations</header>
      <div className="conversations-list">
        {threads.length === 0 ? (
          <EmptyState title="No conversations yet" body="Describe an idea in the middle column and the thread lands here with the diagram it made." />
        ) : (
          <>
            {threads.map((thread) => (
              <ThreadRow key={thread.id} room={room} thread={thread} active={thread.id === activeThreadId} onOpen={onOpen} />
            ))}
            <p className="conversations-hint">Threads are shared: whoever opens this canvas sees the same list.</p>
          </>
        )}
      </div>
    </aside>
  );
}
