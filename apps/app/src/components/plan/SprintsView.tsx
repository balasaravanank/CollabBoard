import { useState } from "react";
import { deleteSprint, formatDay, newTask, saveSprint, saveTask, sortByPriority, sprintState, startOfToday, toIso, totalPoints } from "../../lib/plan";
import type { FullTask } from "../../lib/plan";
import type { Room } from "../../lib/room";
import { PRIORITIES } from "../../lib/types";
import type { Priority, Sprint } from "../../lib/types";
import { Assignee, DueBadge, Labels, PointsBadge } from "./Badges";

interface Props {
  room: Room;
  tasks: FullTask[];
  allTasks: FullTask[];
  sprints: Sprint[];
  onOpen: (id: string) => void;
}

const TWO_WEEKS_MS = 13 * 86_400_000;

/** Backlog plus one section per sprint, with dates, point totals and a move-to-sprint control. */
export function SprintsView({ room, tasks, allTasks, sprints, onOpen }: Props) {
  const [name, setName] = useState("");
  const [start, setStart] = useState(() => toIso(startOfToday()));
  const [end, setEnd] = useState(() => toIso(startOfToday() + TWO_WEEKS_MS));

  const createSprint = () => {
    const clean = name.trim() || `Sprint ${sprints.length + 1}`;
    if (end < start) return;
    saveSprint(room, { id: crypto.randomUUID(), name: clean, start, end });
    setName("");
  };

  const section = (sprint: Sprint | null) => {
    const id = sprint?.id ?? "";
    const items = tasks.filter((t) => t.sprintId === id).sort(sortByPriority);
    const all = allTasks.filter((t) => t.sprintId === id);
    const done = all.filter((t) => t.status === "done");
    const state = sprint ? sprintState(sprint) : null;
    return (
      <section key={id || "backlog"} className="sprint-block">
        <header className="sprint-head">
          <div>
            <h3>
              {sprint ? sprint.name : "Backlog"}
              {state === "active" && <span className="state active">Active</span>}
              {state === "upcoming" && <span className="state">Upcoming</span>}
              {state === "past" && <span className="state past">Ended</span>}
            </h3>
            {sprint && (
              <p className="muted">
                {formatDay(sprint.start)} to {formatDay(sprint.end)}
              </p>
            )}
          </div>
          <div className="sprint-stats">
            <span>{all.length} tasks</span>
            <span>
              {totalPoints(done)}/{totalPoints(all)} pts done
            </span>
            {sprint && (
              <button className="link-btn" aria-label={`Delete ${sprint.name}`} onClick={() => deleteSprint(room, sprint.id)}>
                Delete sprint
              </button>
            )}
          </div>
        </header>

        {sprint && (
          <div className="sprint-dates">
            <label>
              Start
              <input type="date" value={sprint.start} onChange={(e) => saveSprint(room, { ...sprint, start: e.target.value })} />
            </label>
            <label>
              End
              <input type="date" value={sprint.end} min={sprint.start} onChange={(e) => saveSprint(room, { ...sprint, end: e.target.value })} />
            </label>
          </div>
        )}

        <ul className="sprint-rows">
          {items.map((task) => (
            <li key={task.id}>
              <select
                className={`prio-select prio-${task.priority.toLowerCase()}`}
                aria-label={`Priority for ${task.title}`}
                value={task.priority}
                onChange={(e) => saveTask(room, { ...task, priority: e.target.value as Priority })}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <button className="row-title" onClick={() => onOpen(task.id)}>
                {task.title}
              </button>
              <Labels labels={task.labels} />
              <span className="spacer" />
              <DueBadge task={task} />
              <PointsBadge points={task.points} />
              <Assignee name={task.owner} />
              <select aria-label={`Move ${task.title} to sprint`} value={task.sprintId} onChange={(e) => saveTask(room, { ...task, sprintId: e.target.value })}>
                <option value="">Backlog</option>
                {sprints.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </li>
          ))}
          {items.length === 0 && <li className="empty-row">Nothing here yet.</li>}
        </ul>

        <form
          className="add-task"
          onSubmit={(e) => {
            e.preventDefault();
            const input = e.currentTarget.elements.namedItem("title") as HTMLInputElement;
            const title = input.value.trim();
            if (title) saveTask(room, newTask(title, "todo", id));
            input.value = "";
          }}
        >
          <input name="title" placeholder={`Add a task to ${sprint ? sprint.name : "the backlog"}`} aria-label={`Add a task to ${sprint ? sprint.name : "the backlog"}`} />
        </form>
      </section>
    );
  };

  return (
    <div className="sprints-view">
      <form
        className="sprint-create"
        onSubmit={(e) => {
          e.preventDefault();
          createSprint();
        }}
      >
        <strong>New sprint</strong>
        <input placeholder={`Sprint ${sprints.length + 1}`} aria-label="Sprint name" value={name} onChange={(e) => setName(e.target.value)} />
        <label>
          Start <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          End <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <button className="btn primary" type="submit" disabled={end < start}>
          Create sprint
        </button>
      </form>
      {sprints.map((s) => section(s))}
      {section(null)}
    </div>
  );
}
