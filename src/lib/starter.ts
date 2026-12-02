import type { Room } from "./room";
import { LOCAL_ORIGIN } from "./room";
import { newTask, startOfToday, toIso } from "./plan";

const DAY_MS = 86_400_000;

/**
 * A ready-made plan for a project, solo or team (for example a college project):
 * one two-week sprint, a demo-day milestone and a few starter tasks.
 * Loaded only when someone clicks the button, so it never overwrites a plan.
 */
export function loadStarterPlan(room: Room): void {
  const today = startOfToday();
  const sprintId = crypto.randomUUID();
  const milestoneId = crypto.randomUUID();

  room.doc.transact(() => {
    room.sprints.set(sprintId, { id: sprintId, name: "Sprint 1", start: toIso(today), end: toIso(today + 13 * DAY_MS) });
    room.milestones.set(milestoneId, { id: milestoneId, title: "Demo day", date: toIso(today + 28 * DAY_MS), done: false });

    const seed = [
      { title: "Write down the project goal and who does what", priority: "P0" as const, points: 2, status: "doing" as const, labels: ["planning"], dueIn: 1 },
      { title: "Set up the shared repo and folder", priority: "P1" as const, points: 1, status: "todo" as const, labels: ["setup"], dueIn: 3 },
      { title: "Sketch the main screens or outline", priority: "P1" as const, points: 3, status: "todo" as const, labels: ["design"], dueIn: 6 },
      { title: "Build the first working version", priority: "P1" as const, points: 8, status: "todo" as const, labels: ["build"], dueIn: 10 },
      { title: "Write the report and prepare slides", priority: "P2" as const, points: 5, status: "todo" as const, labels: ["docs"], dueIn: 13 },
    ];
    seed.forEach((s, i) => {
      const task = newTask(s.title, s.status, sprintId);
      room.tasks.set(task.id, {
        ...task,
        createdAt: task.createdAt + i,
        priority: s.priority,
        points: s.points,
        due: toIso(today + s.dueIn * DAY_MS),
        labels: s.labels,
        milestoneId: i === 4 ? milestoneId : "",
        subtasks: i === 0 ? [{ id: crypto.randomUUID(), text: "Pick a topic", done: true }, { id: crypto.randomUUID(), text: "Split the work", done: false }] : [],
      });
    });
  }, LOCAL_ORIGIN);
}
