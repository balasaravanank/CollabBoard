import { useState } from "react";
import type { Room } from "../../lib/room";
import { workspace, type Project } from "../../lib/workspace";
import { Overlay } from "./Overlay";
import { Button, Input } from "../ui";

interface Props {
  room: Room;
  project: Project;
  onClose: () => void;
}

/** The same calm pattern as Settings, with two tabs. */
export function ProjectSettingsOverlay({ room, project, onClose }: Props) {
  const [tab, setTab] = useState<"general" | "danger">("general");
  const [editing, setEditing] = useState<"name" | "branch" | null>(null);
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const save = (patch: Partial<Project>) => {
    workspace(room.doc).projects.set(project.id, { ...project, ...patch });
    setEditing(null);
    setMessage("Saved.");
    window.setTimeout(() => setMessage(null), 1500);
  };

  return (
    <Overlay label="Project settings" onClose={onClose}>
      <div className="set-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "general"} className={`set-tab ${tab === "general" ? "is-on" : ""}`} onClick={() => setTab("general")}>
          General
        </button>
        <button role="tab" aria-selected={tab === "danger"} className={`set-tab ${tab === "danger" ? "is-on" : ""}`} onClick={() => setTab("danger")}>
          Danger
        </button>
        <button className="set-close" onClick={onClose} aria-label="Close project settings">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div className="set-body">
        {tab === "general" ? (
          <>
            <section className="set-block">
              <h3>Name</h3>
              <p className="set-value">{project.name}</p>
              <p className="set-note">Shown in the tree and at the top of every conversation in this project.</p>
              {editing === "name" ? (
                <div className="set-inline">
                  <Input autoFocus value={draft} maxLength={40} onChange={(event) => setDraft(event.target.value)} />
                  <Button variant="primary" onClick={() => save({ name: draft.trim() || project.name })}>
                    Save
                  </Button>
                  <button className="set-action" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  className="set-action"
                  onClick={() => {
                    setEditing("name");
                    setDraft(project.name);
                  }}
                >
                  Change name
                </button>
              )}
            </section>

            <section className="set-block">
              <h3>Branch label</h3>
              <p className="set-value">{project.branch}</p>
              <p className="set-note">A label on this project. Nothing is pushed anywhere.</p>
              {editing === "branch" ? (
                <div className="set-inline">
                  <Input autoFocus value={draft} maxLength={24} onChange={(event) => setDraft(event.target.value)} />
                  <Button variant="primary" onClick={() => save({ branch: draft.trim() || "main" })}>
                    Save
                  </Button>
                  <button className="set-action" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  className="set-action"
                  onClick={() => {
                    setEditing("branch");
                    setDraft(project.branch);
                  }}
                >
                  Change branch
                </button>
              )}
            </section>
            {message ? <p className="set-note">{message}</p> : null}
          </>
        ) : null}

        {tab === "danger" ? (
          <section className="set-block">
            <h3>Remove this project</h3>
            <p className="set-note">
              Removes the project row and its canvases from this room for everyone. Conversations stay in the room until they are deleted one by
              one. Nothing is deleted from anyone's browser that is offline.
            </p>
            {confirming ? (
              <div className="set-inline">
                <button className="set-action" onClick={() => setConfirming(false)}>
                  Keep it
                </button>
                <button
                  className="set-action is-danger"
                  onClick={() => {
                    workspace(room.doc).projects.delete(project.id);
                    onClose();
                  }}
                >
                  Remove project
                </button>
              </div>
            ) : (
              <button className="set-action is-danger" onClick={() => setConfirming(true)}>
                Remove project
              </button>
            )}
          </section>
        ) : null}
      </div>
    </Overlay>
  );
}
