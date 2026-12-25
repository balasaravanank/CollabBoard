import { useState } from "react";
import { deleteMilestone, formatDay, parseDay, saveMilestone, sprintState, startOfToday, toIso } from "../../lib/plan";
import type { FullTask } from "../../lib/plan";
import type { Room } from "../../lib/room";
import type { Milestone, Sprint } from "../../lib/types";

interface Props {
  room: Room;
  tasks: FullTask[];
  sprints: Sprint[];
  milestones: Milestone[];
}

const DAY_MS = 86_400_000;

/** Sprints as bars and milestones as diamonds on one date axis, with a marker for today. */
export function TimelineView({ room, tasks, sprints, milestones }: Props) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => toIso(startOfToday() + 14 * DAY_MS));
  const today = startOfToday();

  const stamps = [today, ...sprints.flatMap((s) => [parseDay(s.start), parseDay(s.end)]), ...milestones.map((m) => parseDay(m.date))].filter(
    (n) => !Number.isNaN(n),
  );
  const min = Math.min(...stamps) - 2 * DAY_MS;
  const max = Math.max(...stamps) + 3 * DAY_MS;
  const span = max - min;
  const pct = (ms: number) => `${(((ms - min) / span) * 100).toFixed(2)}%`;

  // Month ticks along the axis.
  const ticks: number[] = [];
  const cursor = new Date(min);
  cursor.setDate(1);
  cursor.setHours(0, 0, 0, 0);
  cursor.setMonth(cursor.getMonth() + 1);
  while (cursor.getTime() < max) {
    ticks.push(cursor.getTime());
    cursor.setMonth(cursor.getMonth() + 1);
  }

  const addMilestone = () => {
    const clean = title.trim();
    if (!clean || !date) return;
    saveMilestone(room, { id: crypto.randomUUID(), title: clean, date, done: false });
    setTitle("");
  };

  const progress = (m: Milestone) => {
    const linked = tasks.filter((t) => t.milestoneId === m.id);
    return { done: linked.filter((t) => t.status === "done").length, total: linked.length };
  };

  return (
    <div className="timeline-view">
      <form
        className="sprint-create"
        onSubmit={(e) => {
          e.preventDefault();
          addMilestone();
        }}
      >
        <strong>New milestone</strong>
        <input placeholder="Beta release" aria-label="Milestone title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label>
          Target <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button className="btn primary" type="submit" disabled={!title.trim()}>
          Add milestone
        </button>
      </form>

      <div className="timeline" aria-label="Project timeline">
        <div className="axis">
          {ticks.map((t) => (
            <span key={t} className="tick" style={{ left: pct(t) }}>
              {new Date(t).toLocaleDateString(undefined, { month: "short", year: "numeric" })}
            </span>
          ))}
        </div>
        <div className="tl-overlay" aria-hidden="true">
          <span className="today-line" style={{ left: pct(today) }}>
            <em>Today</em>
          </span>
        </div>

        {sprints.map((s) => (
          <div key={s.id} className="tl-row">
            <span className="tl-name">{s.name}</span>
            <div className="tl-track">
              <div className={`tl-bar ${sprintState(s)}`} style={{ left: pct(parseDay(s.start)), width: `calc(${pct(parseDay(s.end) + DAY_MS)} - ${pct(parseDay(s.start))})` }}>
                {formatDay(s.start)} to {formatDay(s.end)}
              </div>
            </div>
          </div>
        ))}

        {milestones.map((m) => {
          return (
            <div key={m.id} className="tl-row">
              <span className="tl-name">{m.title}</span>
              <div className="tl-track">
                <div className={`tl-diamond ${m.done ? "done" : ""}`} style={{ left: pct(parseDay(m.date)) }} title={`${m.title}: ${formatDay(m.date)}`} />
              </div>
            </div>
          );
        })}

        {sprints.length === 0 && milestones.length === 0 && <p className="muted empty-row">Add a sprint or a milestone to see the timeline.</p>}
      </div>

      <h3 className="section-title">Milestones</h3>
      <ul className="milestone-list">
        {milestones.map((m) => {
          const p = progress(m);
          const late = !m.done && parseDay(m.date) < today;
          return (
            <li key={m.id}>
              <input type="checkbox" aria-label={`Mark ${m.title} reached`} checked={m.done} onChange={(e) => saveMilestone(room, { ...m, done: e.target.checked })} />
              <span className={m.done ? "ms-title done" : "ms-title"}>{m.title}</span>
              <span className={`due ${m.done ? "ok" : late ? "late" : "none"}`}>{m.done ? "Reached" : late ? `Missed ${formatDay(m.date)}` : formatDay(m.date)}</span>
              <span className="muted">
                {p.total === 0 ? "No tasks linked" : `${p.done}/${p.total} tasks done`}
              </span>
              {p.total > 0 && (
                <span className="meter" aria-hidden="true">
                  <i style={{ width: `${(p.done / p.total) * 100}%` }} />
                </span>
              )}
              <button className="link-btn" aria-label={`Delete milestone ${m.title}`} onClick={() => deleteMilestone(room, m.id)}>
                Delete
              </button>
            </li>
          );
        })}
        {milestones.length === 0 && <li className="empty-row">No milestones yet. Link tasks to one from the task panel.</li>}
      </ul>
    </div>
  );
}
