/**
 * Projects as a nested tree: a project row, then its groups, then the canvases inside them.
 *
 * Every row is the TreeRow primitive, so the indent, the caret, the selected state and the keyboard
 * behaviour are the same here as anywhere else in the app.
 */
import { useState } from "react";
import type { Room } from "../../lib/room";
import type { CanvasRecord, Project, ThreadRecord } from "../../lib/workspace";
import { addCanvas, removeCanvas, removeProject, updateCanvas, updateProject } from "../../lib/workspace";
import { Badge, Button, Checkbox, Dialog, Field, IconButton, Input, Menu, Popover, Select, TreeRow } from "../ui";

interface Props {
  room: Room;
  projects: Project[];
  canvases: CanvasRecord[];
  threads: ThreadRecord[];
  activeProjectId: string | null;
  activeCanvasId: string | null;
  activeThreadId: string | null;
  onOpenProject: (projectId: string) => void;
  onOpenCanvas: (canvas: CanvasRecord) => void;
  onOpenThread: (threadId: string) => void;
  onAddProject: () => void;
}

interface Filters {
  projectId: string | "all";
  canvases: boolean;
  conversations: boolean;
  sort: "name" | "recent";
}

const DEFAULT_FILTERS: Filters = { projectId: "all", canvases: true, conversations: false, sort: "name" };

function activeCount(filters: Filters): number {
  let count = 0;
  if (filters.projectId !== "all") count += 1;
  if (!filters.canvases) count += 1;
  if (filters.conversations) count += 1;
  if (filters.sort !== "name") count += 1;
  return count;
}

const FOLDER = (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </svg>
);

export function ProjectTree({ room, projects, canvases, threads, activeProjectId, activeCanvasId, activeThreadId, onOpenProject, onOpenCanvas, onOpenThread, onAddProject }: Props) {
  if (typeof window !== "undefined") {
    const counters = ((window as unknown as { __cbRender?: Record<string, number> }).__cbRender ??= {});
    counters.treeRenders = (counters.treeRenders ?? 0) + 1;
  }
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState<{ projectId: string; group: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: "canvas" | "project"; id: string; name: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const toggle = (id: string) => setCollapsed((state) => ({ ...state, [id]: !state[id] }));
  const count = activeCount(filters);

  const commit = () => {
    const name = draft.trim();
    if (adding && name) addCanvas(room, adding.projectId, adding.group, name);
    setAdding(null);
    setDraft("");
  };

  const visibleProjects = filters.projectId === "all" ? projects : projects.filter((project) => project.id === filters.projectId);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

  return (
    <nav className="tree" aria-label="Projects">
      <div className="tree-section">
        <span className="tree-label">Projects</span>
        <span className="tree-tools">
          <Popover
            label="Filter the tree"
            align="start"
            trigger={({ toggle: openFilter, open }) => (
              <IconButton
                label={count > 0 ? `Filter projects, ${count} active` : "Filter projects"}
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={openFilter}
                icon={
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M4 7h16M7 12h10M10 17h4" />
                  </svg>
                }
              />
            )}
          >
            <div className="tree-filter">
              {count > 0 ? <Badge tone="accent">{`${count} active`}</Badge> : null}
              <Field label="Project">
                {(props) => (
                  <Select
                    {...props}
                    value={filters.projectId}
                    onChange={(event) => setFilters({ ...filters, projectId: event.target.value })}
                    options={[{ value: "all", label: "All projects" }, ...projects.map((project) => ({ value: project.id, label: project.name }))]}
                  />
                )}
              </Field>
              <Checkbox label="Canvases" checked={filters.canvases} onChange={(event) => setFilters({ ...filters, canvases: event.target.checked })} />
              <Checkbox label="Conversations" checked={filters.conversations} onChange={(event) => setFilters({ ...filters, conversations: event.target.checked })} />
              <Field label="Sort">
                {(props) => (
                  <Select
                    {...props}
                    value={filters.sort}
                    onChange={(event) => setFilters({ ...filters, sort: event.target.value as Filters["sort"] })}
                    options={[
                      { value: "name", label: "Name" },
                      { value: "recent", label: "Recently changed" },
                    ]}
                  />
                )}
              </Field>
              <Button variant="ghost" size="sm" disabled={count === 0} onClick={() => setFilters(DEFAULT_FILTERS)}>
                Clear all
              </Button>
            </div>
          </Popover>
          <IconButton label="Add project" onClick={onAddProject} icon={<span aria-hidden="true">+</span>} />
        </span>
      </div>

      {count > 0 ? (
        <Button variant="link" size="sm" onClick={() => setFilters(DEFAULT_FILTERS)}>
          Filtered · {count} active · clear
        </Button>
      ) : null}

      {confirmDelete ? (
        <Dialog
          title={confirmDelete.kind === "canvas" ? `Delete ${confirmDelete.name}?` : `Delete ${confirmDelete.name} and its canvases?`}
          description={
            confirmDelete.kind === "canvas"
              ? "The canvas and the shapes on it go away for everyone in this workspace. This cannot be undone."
              : "The project, its canvases and its conversations go away for everyone in this workspace. This cannot be undone."
          }
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
                Keep it
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (confirmDelete.kind === "canvas") removeCanvas(room, confirmDelete.id);
                  else removeProject(room, confirmDelete.id);
                  setConfirmDelete(null);
                }}
              >
                Delete
              </Button>
            </>
          }
        >
          <p className="tree-delete-note">Everyone else sees it disappear as soon as you confirm.</p>
        </Dialog>
      ) : null}

      {visibleProjects.map((project) => {
        const open = collapsed[project.id] !== true;
        const projectCanvases = canvases.filter((canvas) => canvas.projectId === project.id);
        const projectThreads = threads
          .filter((thread) => thread.projectId === project.id)
          .sort((a, b) => (filters.sort === "recent" ? b.updatedAt - a.updatedAt : a.title.localeCompare(b.title)));
        const groups = [...new Set(projectCanvases.map((canvas) => canvas.group))].sort();
        return (
          <div key={project.id} className="tree-project">
            <TreeRow
              label={project.name}
              depth={0}
              selected={activeProjectId === project.id}
              hasChildren
              expanded={open}
              onToggle={() => toggle(project.id)}
              onSelect={() => onOpenProject(project.id)}
              icon={<span className={`project-avatar tone-${project.tone}`}>{project.initial}</span>}
              trailing={
                <Popover
                  label={`Actions for ${project.name}`}
                  align="end"
                  trigger={({ toggle: openMenu, open: menuOpen }) => (
                    <IconButton label={`Actions for ${project.name}`} size="xs" aria-haspopup="menu" aria-expanded={menuOpen} onClick={openMenu} icon={<span aria-hidden="true">⋯</span>} />
                  )}
                >
                  <Menu
                    label={`Actions for ${project.name}`}
                    onClose={() => {}}
                    items={[
                      { id: "rename", label: "Rename", onSelect: () => setRenaming(project.id) },
                      "separator",
                      { id: "delete", label: "Delete project", danger: true, onSelect: () => setConfirmDelete({ kind: "project", id: project.id, name: project.name }) },
                    ]}
                  />
                </Popover>
              }
              onRename={(name) => updateProject(room, project.id, { name, initial: name.slice(0, 1).toUpperCase() })}
              editing={renaming === project.id}
              onEditEnd={() => setRenaming(null)}
              dropActive={dropOn === project.id}
              onDragOver={() => setDropOn(project.id)}
              onDrop={() => {
                if (dragging) updateCanvas(room, dragging, { projectId: project.id, group: groups[0] ?? "Canvases" });
                setDragging(null);
                setDropOn(null);
              }}
            />

            {open ? (
              <div className="tree-children">
                {filters.canvases
                  ? groups.map((group) => {
                      const key = `${project.id}-${group}`;
                      const groupOpen = !collapsed[key];
                      const groupCanvases = projectCanvases.filter((canvas) => canvas.group === group).sort(byName);
                      return (
                        <div key={key} className="tree-group">
                          <TreeRow
                            label={group}
                            depth={1}
                            icon={FOLDER}
                            count={groupCanvases.length}
                            hasChildren
                            expanded={groupOpen}
                            onToggle={() => toggle(key)}
                            onSelect={() => toggle(key)}
                            dropActive={dropOn === key}
                            onDragOver={() => setDropOn(key)}
                            onDrop={() => {
                              if (dragging) updateCanvas(room, dragging, { projectId: project.id, group });
                              setDragging(null);
                              setDropOn(null);
                            }}
                          />
                          {groupOpen ? (
                            <div className="tree-canvases">
                              {groupCanvases.map((canvas) => (
                                <TreeRow
                                  key={canvas.id}
                                  label={canvas.name}
                                  depth={2}
                                  selected={activeCanvasId === canvas.id}
                                  onSelect={() => onOpenCanvas(canvas)}
                                  onDragStart={() => setDragging(canvas.id)}
                                  onRename={(name) => updateCanvas(room, canvas.id, { name })}
                                  editing={renaming === canvas.id}
                                  onEditEnd={() => setRenaming(null)}
                                  trailing={
                                    <Popover
                                      label={`Actions for ${canvas.name}`}
                                      align="end"
                                      trigger={({ toggle: openMenu, open: menuOpen }) => (
                                        <IconButton label={`Actions for ${canvas.name}`} size="xs" aria-haspopup="menu" aria-expanded={menuOpen} onClick={openMenu} icon={<span aria-hidden="true">⋯</span>} />
                                      )}
                                    >
                                      <Menu
                                        label={`Actions for ${canvas.name}`}
                                        onClose={() => {}}
                                        items={[
                                          { id: "open", label: "Open", onSelect: () => onOpenCanvas(canvas) },
                                          { id: "rename", label: "Rename", onSelect: () => setRenaming(canvas.id) },
                                          "separator",
                                          { id: "delete", label: "Delete canvas", danger: true, onSelect: () => setConfirmDelete({ kind: "canvas", id: canvas.id, name: canvas.name }) },
                                        ]}
                                      />
                                    </Popover>
                                  }
                                />
                              ))}
                              {adding && adding.projectId === project.id && adding.group === group ? (
                                <Input
                                  autoFocus
                                  size="sm"
                                  value={draft}
                                  placeholder="Canvas name"
                                  onChange={(event) => setDraft(event.target.value)}
                                  onBlur={commit}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") commit();
                                    if (event.key === "Escape") {
                                      setAdding(null);
                                      setDraft("");
                                    }
                                  }}
                                />
                              ) : (
                                <TreeRow label="New canvas" depth={2} onSelect={() => {
                                  setAdding({ projectId: project.id, group });
                                  setDraft("");
                                }} />
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  : null}

                {filters.conversations
                  ? projectThreads.slice(0, 6).map((thread) => (
                      <TreeRow key={thread.id} label={thread.title} depth={1} selected={activeThreadId === thread.id} onSelect={() => onOpenThread(thread.id)} />
                    ))
                  : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
