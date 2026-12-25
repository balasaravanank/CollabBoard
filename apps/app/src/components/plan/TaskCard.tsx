import { Assignee, DueBadge, Labels, PointsBadge, PriorityBadge, subtaskProgress } from "./Badges";
import type { FullTask } from "../../lib/plan";

interface Props {
  task: FullTask;
  dragging: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}

/** A compact card for the board view. Click to open the full editor. */
export function TaskCard({ task, dragging, onOpen, onDragStart, onDragEnd }: Props) {
  const progress = subtaskProgress(task);
  return (
    <article
      className={`card ${dragging ? "dragging" : ""}`}
      draggable
      tabIndex={0}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen();
      }}
    >
      <div className="card-top">
        <PriorityBadge priority={task.priority} />
        <span className="card-title-text">{task.title}</span>
      </div>
      <Labels labels={task.labels} />
      <div className="card-foot">
        <span className="meta">
          <DueBadge task={task} />
          {progress && <span className="subprogress" title="Subtasks done">{progress} subtasks</span>}
        </span>
        <span className="meta">
          <PointsBadge points={task.points} />
          <Assignee name={task.owner} />
        </span>
      </div>
    </article>
  );
}
