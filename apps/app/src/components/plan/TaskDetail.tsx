import { useState } from "react";
import { deleteTask, saveTask } from "../../lib/plan";
import type { FullTask } from "../../lib/plan";
import type { Room } from "../../lib/room";
import { PRIORITIES } from "../../lib/types";
import type { Milestone, Priority, Sprint, TaskStatus } from "../../lib/types";

interface Props {
  room: Room;
  task: FullTask;
  sprints: Sprint[];
  milestones: Milestone[];
  assignees: string[];
  onClose: () => void;
}

const POINT_OPTIONS = [1, 2, 3, 5, 8, 13, 21];

/** Side panel with every field of a task. Each edit is written to the shared doc right away. */
export function TaskDetail({ room, task, sprints, milestones, assignees, onClose }: Props) {
  const [newLabel, setNewLabel] = useState("");
  const [newSubtask, setNewSubtask] = useState("");
  const update = (patch: Partial<FullTask>) => saveTask(room, { ...task, ...patch });

  const addLabel = () => {
    const label = newLabel.trim().toLowerCase();
    setNewLabel("");
    if (label && !task.labels.includes(label)) update({ labels: [...task.labels, label] });
  };

  const addSubtask = () => {
    const text = newSubtask.trim();
    setNewSubtask("");
    if (text) update({ subtasks: [...task.subtasks, { id: crypto.randomUUID(), text, done: false }] });
  };

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-label="Task details">
        <header className="drawer-head">
          <input className="drawer-title" aria-label="Task title" value={task.title} onChange={(e) => update({ title: e.target.value })} />
          <button className="icon-btn" aria-label="Close task details" onClick={onClose}>
            ✕
          </button>
        </header>

        <div className="field-grid">
          <label>
            Status
            <select value={task.status} onChange={(e) => update({ status: e.target.value as TaskStatus })}>
              <option value="todo">To do</option>
              <option value="doing">Doing</option>
              <option value="done">Done</option>
            </select>
          </label>
          <label>
            Priority
            <select value={task.priority} onChange={(e) => update({ priority: e.target.value as Priority })}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label>
            Assignee
            <input list="assignee-options" placeholder="Unassigned" value={task.owner} onChange={(e) => update({ owner: e.target.value })} />
            <datalist id="assignee-options">
              {assignees.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </label>
          <label>
            Story points
            <select value={task.points ?? ""} onChange={(e) => update({ points: e.target.value === "" ? null : Number(e.target.value) })}>
              <option value="">Not estimated</option>
              {POINT_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label>
            Due date
            <input type="date" value={task.due} onChange={(e) => update({ due: e.target.value })} />
          </label>
          <label>
            Sprint
            <select value={task.sprintId} onChange={(e) => update({ sprintId: e.target.value })}>
              <option value="">Backlog</option>
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="wide">
            Milestone
            <select value={task.milestoneId} onChange={(e) => update({ milestoneId: e.target.value })}>
              <option value="">None</option>
              {milestones.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </label>
        </div>

        <section className="drawer-section">
          <h4>Labels</h4>
          <div className="label-edit">
            {task.labels.map((l) => (
              <span key={l} className="label removable">
                {l}
                <button aria-label={`Remove label ${l}`} onClick={() => update({ labels: task.labels.filter((x) => x !== l) })}>
                  ✕
                </button>
              </span>
            ))}
            <input
              placeholder="Add label, press Enter"
              aria-label="Add label"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addLabel();
                }
              }}
            />
          </div>
        </section>

        <section className="drawer-section">
          <h4>
            Subtasks{" "}
            {task.subtasks.length > 0 && (
              <span className="muted">
                {task.subtasks.filter((s) => s.done).length}/{task.subtasks.length}
              </span>
            )}
          </h4>
          <ul className="checklist">
            {task.subtasks.map((s) => (
              <li key={s.id} className={s.done ? "done" : ""}>
                <input
                  type="checkbox"
                  aria-label={`Mark ${s.text} done`}
                  checked={s.done}
                  onChange={(e) => update({ subtasks: task.subtasks.map((x) => (x.id === s.id ? { ...x, done: e.target.checked } : x)) })}
                />
                <span>{s.text}</span>
                <button className="link-btn" aria-label={`Remove subtask ${s.text}`} onClick={() => update({ subtasks: task.subtasks.filter((x) => x.id !== s.id) })}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <input
            className="add-line"
            placeholder="Add a subtask, press Enter"
            aria-label="Add a subtask"
            value={newSubtask}
            onChange={(e) => setNewSubtask(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addSubtask();
              }
            }}
          />
        </section>

        <footer className="drawer-foot">
          <button
            className="btn danger"
            onClick={() => {
              deleteTask(room, task.id);
              onClose();
            }}
          >
            Delete task
          </button>
        </footer>
      </aside>
    </div>
  );
}
