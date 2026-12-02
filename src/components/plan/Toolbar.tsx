import { EMPTY_FILTERS, hasActiveFilters } from "../../lib/plan";
import type { Filters, FullTask } from "../../lib/plan";
import { PRIORITIES } from "../../lib/types";
import type { Priority, Sprint } from "../../lib/types";

export type PlanView = "board" | "list" | "sprints" | "timeline";

const VIEWS: { id: PlanView; label: string }[] = [
  { id: "board", label: "Board" },
  { id: "list", label: "List" },
  { id: "sprints", label: "Backlog & sprints" },
  { id: "timeline", label: "Timeline" },
];

interface Props {
  view: PlanView;
  onView: (v: PlanView) => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  tasks: FullTask[];
  sprints: Sprint[];
  assignees: string[];
}

export function Toolbar({ view, onView, filters, onFilters, tasks, sprints, assignees }: Props) {
  const labels = Array.from(new Set(tasks.flatMap((t) => t.labels))).sort();
  const set = (patch: Partial<Filters>) => onFilters({ ...filters, ...patch });
  // The sprints and timeline views group by sprint themselves, so scope only applies to board and list.
  const showScope = view === "board" || view === "list";

  return (
    <div className="plan-toolbar">
      <div className="segmented" role="tablist" aria-label="Plan view">
        {VIEWS.map((v) => (
          <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? "active" : ""} onClick={() => onView(v.id)}>
            {v.label}
          </button>
        ))}
      </div>

      {view !== "timeline" && (
        <div className="filters">
          <input
            className="search"
            type="search"
            placeholder="Search tasks"
            aria-label="Search tasks"
            value={filters.search}
            onChange={(e) => set({ search: e.target.value })}
          />
          <select aria-label="Filter by assignee" value={filters.assignee} onChange={(e) => set({ assignee: e.target.value })}>
            <option value="">Any assignee</option>
            <option value="__none">Unassigned</option>
            {assignees.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select aria-label="Filter by label" value={filters.label} onChange={(e) => set({ label: e.target.value })}>
            <option value="">Any label</option>
            {labels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <select aria-label="Filter by priority" value={filters.priority} onChange={(e) => set({ priority: e.target.value as Priority | "" })}>
            <option value="">Any priority</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          {showScope && (
            <select aria-label="Show sprint" value={filters.scope} onChange={(e) => set({ scope: e.target.value })}>
              <option value="all">All work</option>
              <option value="backlog">Backlog only</option>
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          {hasActiveFilters(filters) && (
            <button className="link-btn clear" onClick={() => onFilters(EMPTY_FILTERS)}>
              Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}
