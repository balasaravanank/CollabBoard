import { useMemo, useState } from "react";
import type { DragEvent } from "react";
import type { Room } from "../lib/room";
import { EMPTY_FILTERS, matchesFilters, newTask, saveTask, setProjectName, sortByPriority, useMilestones, useProjectName, useSprints, useTasks } from "../lib/plan";
import type { Filters } from "../lib/plan";
import { loadStarterPlan } from "../lib/starter";
import type { Peer, TaskStatus, UserInfo } from "../lib/types";
import { ListView } from "./plan/ListView";
import { SprintsView } from "./plan/SprintsView";
import { TaskCard } from "./plan/TaskCard";
import { TaskDetail } from "./plan/TaskDetail";
import { TimelineView } from "./plan/TimelineView";
import { Toolbar } from "./plan/Toolbar";
import type { PlanView } from "./plan/Toolbar";

export { dueLabel } from "../lib/plan";

interface Props {
  room: Room;
  user: UserInfo;
  peers: Peer[];
}

const LANES: { status: TaskStatus; label: string }[] = [
  { status: "todo", label: "To do" },
  { status: "doing", label: "Doing" },
  { status: "done", label: "Done" },
];

/**
 * The planning workspace: board, list, backlog and sprints, timeline.
 * All data lives in the shared Yjs doc, so every view updates live for everyone.
 */
export function Plan({ room, user, peers }: Props) {
  const tasks = useTasks(room);
  const sprints = useSprints(room);
  const milestones = useMilestones(room);
  const projectName = useProjectName(room);
  const [view, setView] = useState<PlanView>("board");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overLane, setOverLane] = useState<TaskStatus | null>(null);

  // Assignee choices come from room presence plus anyone already assigned.
  const assignees = useMemo(
    () => Array.from(new Set([user.name, ...peers.map((p) => p.user.name), ...tasks.map((t) => t.owner)].filter(Boolean))),
    [user.name, peers, tasks],
  );

  const visible = tasks.filter((t) => matchesFilters(t, filters));
  const openTask = tasks.find((t) => t.id === openId) ?? null;
  const isEmpty = tasks.length === 0 && sprints.length === 0 && milestones.length === 0;

  const addTask = (status: TaskStatus, title: string) => {
    const clean = title.trim();
    if (!clean) return;
    const sprintId = filters.scope !== "all" && filters.scope !== "backlog" ? filters.scope : "";
    saveTask(room, newTask(clean, status, sprintId));
  };

  const drop = (status: TaskStatus) => (e: DragEvent) => {
    e.preventDefault();
    const task = dragId ? tasks.find((t) => t.id === dragId) : undefined;
    setDragId(null);
    setOverLane(null);
    if (task && task.status !== status) saveTask(room, { ...task, status });
  };

  return (
    <div className="plan-root">
      <div className="project-head">
        <input
          className="project-name"
          aria-label="Project name"
          placeholder="Name your project"
          value={projectName}
          maxLength={80}
          onChange={(e) => setProjectName(room, e.target.value)}
        />
        <span className="muted">
          {peers.length === 0 ? "Just you here. Plan solo, or invite a team with the link." : `${peers.length + 1} people in this room`}
        </span>
      </div>
      <Toolbar view={view} onView={setView} filters={filters} onFilters={setFilters} tasks={tasks} sprints={sprints} assignees={assignees} />

      <div className="plan-body">
        {isEmpty && (
          <div className="empty-state">
            <h2>Plan your project, solo or with a team</h2>
            <p>
              Working alone? This room is private to you until you share its link, and everything is saved in your browser. Working with a team?
              Press Invite at the top and anyone with the link joins the same live plan. No accounts for anyone.
            </p>
            <div className="empty-actions">
              <button className="btn primary" onClick={() => loadStarterPlan(room)}>
                Start with a project plan
              </button>
              <span className="muted">or add your first task below</span>
            </div>
            <p className="muted small">The starter adds one sprint, a demo-day milestone and a few tasks. Edit or delete anything.</p>
          </div>
        )}

        {view === "board" && (
          <div className="plan">
            {LANES.map((lane) => {
              const items = visible.filter((t) => t.status === lane.status).sort(sortByPriority);
              return (
                <section
                  key={lane.status}
                  className={`lane ${overLane === lane.status ? "over" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOverLane(lane.status);
                  }}
                  onDragLeave={() => setOverLane(null)}
                  onDrop={drop(lane.status)}
                >
                  <header>
                    <h3>{lane.label}</h3>
                    <span className="count">{items.length}</span>
                  </header>
                  {items.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      dragging={dragId === task.id}
                      onOpen={() => setOpenId(task.id)}
                      onDragStart={() => setDragId(task.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverLane(null);
                      }}
                    />
                  ))}
                  <form
                    className="add-task"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const input = e.currentTarget.elements.namedItem("title") as HTMLInputElement;
                      addTask(lane.status, input.value);
                      input.value = "";
                    }}
                  >
                    <input name="title" placeholder="Add a task" aria-label={`Add a task to ${lane.label}`} />
                  </form>
                </section>
              );
            })}
          </div>
        )}

        {view === "list" && <ListView room={room} tasks={visible} sprints={sprints} filters={filters} onOpen={setOpenId} />}
        {view === "sprints" && <SprintsView room={room} tasks={visible} allTasks={tasks} sprints={sprints} onOpen={setOpenId} />}
        {view === "timeline" && <TimelineView room={room} tasks={tasks} sprints={sprints} milestones={milestones} />}
      </div>

      {openTask && <TaskDetail room={room} task={openTask} sprints={sprints} milestones={milestones} assignees={assignees} onClose={() => setOpenId(null)} />}
    </div>
  );
}
