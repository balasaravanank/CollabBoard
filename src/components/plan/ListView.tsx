import { newTask, saveTask, sortByPriority } from "../../lib/plan";
import type { Filters, FullTask } from "../../lib/plan";
import type { Room } from "../../lib/room";
import { PRIORITIES } from "../../lib/types";
import type { Priority, Sprint, TaskStatus } from "../../lib/types";
import { Assignee, DueBadge, Labels, PointsBadge } from "./Badges";

interface Props {
  room: Room;
  tasks: FullTask[];
  sprints: Sprint[];
  filters: Filters;
  onOpen: (id: string) => void;
}

/** A dense table, sorted by priority. Priority, status and sprint can be changed in place. */
export function ListView({ room, tasks, sprints, filters, onOpen }: Props) {
  const rows = [...tasks].sort(sortByPriority);
  const defaultSprint = filters.scope !== "all" && filters.scope !== "backlog" ? filters.scope : "";

  return (
    <div className="list-view">
      <form
        className="add-task wide-add"
        onSubmit={(e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem("title") as HTMLInputElement;
          const title = input.value.trim();
          if (title) saveTask(room, newTask(title, "todo", defaultSprint));
          input.value = "";
        }}
      >
        <input name="title" placeholder="Add a task and press Enter" aria-label="Add a task" />
      </form>

      <table className="task-table">
        <thead>
          <tr>
            <th>Pri</th>
            <th>Task</th>
            <th>Status</th>
            <th>Assignee</th>
            <th>Pts</th>
            <th>Sprint</th>
            <th>Due</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((task) => (
            <tr key={task.id}>
              <td>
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
              </td>
              <td>
                <button className="row-title" onClick={() => onOpen(task.id)}>
                  {task.title}
                </button>
                <Labels labels={task.labels} />
              </td>
              <td>
                <select
                  aria-label={`Status for ${task.title}`}
                  value={task.status}
                  onChange={(e) => saveTask(room, { ...task, status: e.target.value as TaskStatus })}
                >
                  <option value="todo">To do</option>
                  <option value="doing">Doing</option>
                  <option value="done">Done</option>
                </select>
              </td>
              <td>
                <span className="meta">
                  <Assignee name={task.owner} />
                  {task.owner}
                </span>
              </td>
              <td>
                <PointsBadge points={task.points} />
              </td>
              <td>
                <select aria-label={`Sprint for ${task.title}`} value={task.sprintId} onChange={(e) => saveTask(room, { ...task, sprintId: e.target.value })}>
                  <option value="">Backlog</option>
                  {sprints.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <DueBadge task={task} />
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="empty-row">
                No tasks match. Add one above or clear the filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
