import { dueLabel } from "../../lib/plan";
import type { FullTask } from "../../lib/plan";
import type { Priority } from "../../lib/types";

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <span className={`prio prio-${priority.toLowerCase()}`} title={`Priority ${priority}`}>
      {priority}
    </span>
  );
}

export function PointsBadge({ points }: { points: number | null }) {
  if (points === null) return null;
  return (
    <span className="points" title={`${points} story point${points === 1 ? "" : "s"}`}>
      {points}
    </span>
  );
}

/** Due-date badge: overdue, due today, due tomorrow, or days left. Done tasks read "Finished". */
export function DueBadge({ task }: { task: FullTask }) {
  if (task.status === "done") return <span className="due ok">Finished</span>;
  const due = dueLabel(task.due);
  if (due.tone === "none") return null;
  return <span className={`due ${due.tone}`}>{due.text}</span>;
}

export function Assignee({ name }: { name: string }) {
  if (!name) return <span className="avatar empty" title="Unassigned">?</span>;
  return (
    <span className="avatar" title={name}>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function Labels({ labels }: { labels: string[] }) {
  if (labels.length === 0) return null;
  return (
    <span className="labels">
      {labels.map((l) => (
        <span key={l} className="label">
          {l}
        </span>
      ))}
    </span>
  );
}

export function subtaskProgress(task: FullTask): string | null {
  if (task.subtasks.length === 0) return null;
  return `${task.subtasks.filter((s) => s.done).length}/${task.subtasks.length}`;
}
