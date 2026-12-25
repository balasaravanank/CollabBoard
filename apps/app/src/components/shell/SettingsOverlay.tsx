import { useEffect, useState } from "react";
import type { Room } from "../../lib/room";
import { readEndpoint, readOrgName, roomServiceHttpUrl, setEndpoint, setOrgName, startFreshRoom } from "../../lib/room";
import { listProviders, removeProviderKey, saveProviderKey, testProviderKey, type ProviderInfo, type ProviderId } from "../../lib/providers";
import { forgetRooms } from "../../lib/join";
import { saveName } from "../../lib/identity";
import type { Peer, UserInfo } from "../../lib/types";
import { workspace, type Project } from "../../lib/workspace";
import { Overlay } from "./Overlay";
import { PALETTE } from "../../lib/types";
import { Button, Input } from "../ui";

interface Props {
  room: Room;
  user: UserInfo;
  peers: Peer[];
  project: Project | null;
  onClose: () => void;
  onUserChange: (user: UserInfo) => void;
  onInvite: () => void;
}

type Tab = "account" | "workspace" | "members" | "models" | "services";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "account", label: "Account" },
  { id: "workspace", label: "Workspace" },
  { id: "members", label: "Members" },
  { id: "models", label: "Models" },
  { id: "services", label: "Services" },
];

/** A value you read, and a quiet action under it that changes it. Nothing is a form until you ask. */
function Row({
  label,
  value,
  note,
  action,
  editing,
  onAction,
  children,
}: {
  label: string;
  value: string;
  note?: string;
  action: string;
  editing: boolean;
  onAction: () => void;
  children?: React.ReactNode;
}) {
  return (
    <section className="set-block">
      <h3>{label}</h3>
      <p className="set-value">{value}</p>
      {note ? <p className="set-note">{note}</p> : null}
      {editing ? children : null}
      {!editing ? (
        <button className="set-action" onClick={onAction}>
          {action}
        </button>
      ) : null}
    </section>
  );
}

export function SettingsOverlay({ room, user, peers, project, onClose, onUserChange, onInvite }: Props) {
  const [tab, setTab] = useState<Tab>("account");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [health, setHealth] = useState<Record<string, string>>({});
  const [orgName, setOrgDraft] = useState(() => readOrgName(room));
  const [endpoint, setEndpointDraft] = useState(() => readEndpoint(room));

  const refresh = async () => setProviders(await listProviders());
  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (tab !== "services") return;
    const urls: Array<[string, string | null, string]> = [
      ["Room service", roomServiceHttpUrl(), "/health"],
      ["This page", window.location.origin, "/config.js"],
    ];
    for (const [name, url, route] of urls) {
      if (!url) {
        setHealth((current) => ({ ...current, [name]: "not configured" }));
        continue;
      }
      fetch(`${url}${route}`, { signal: AbortSignal.timeout(2500) })
        .then((response) => setHealth((current) => ({ ...current, [name]: response.ok ? "answering" : `answered ${response.status}` })))
        .catch(() => setHealth((current) => ({ ...current, [name]: "not answering" })));
    }
  }, [tab]);

  const startEdit = (key: string, initial: string) => {
    setEditing(key);
    setDraft(initial);
  };

  const saveUser = (name: string) => {
    const clean = name.trim().slice(0, 28);
    if (!clean) return;
    saveName(clean);
    onUserChange({ ...user, name: clean });
    setEditing(null);
  };

  const saveColour = (colour: string) => {
    onUserChange({ ...user, color: colour });
    try {
      window.localStorage.setItem("collabboard:color", colour);
    } catch {
      // storage blocked, the change still holds for this session
    }
  };

  const saveProject = (patch: Partial<Project>) => {
    if (!project) return;
    workspace(room.doc).projects.set(project.id, { ...project, ...patch });
    setEditing(null);
  };

  return (
    <Overlay label="Settings" onClose={onClose}>
      <div className="set-tabs" role="tablist">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            role="tab"
            aria-selected={tab === entry.id}
            className={`set-tab ${tab === entry.id ? "is-on" : ""}`}
            onClick={() => {
              setTab(entry.id);
              setEditing(null);
            }}
          >
            {entry.label}
          </button>
        ))}
        <button className="set-close" onClick={onClose} aria-label="Close settings">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div className="set-body">
        {tab === "account" ? (
          <>
            <div className="set-avatar-block">
              <span className="set-avatar" style={{ background: user.color }}>
                {user.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="set-note">Your colour is what everyone sees on your cursor.</span>
            </div>

            <Row
              label="Name"
              value={user.name}
              note="Shown on your cursor and to everyone else in the room, the moment you change it."
              action="Change name"
              editing={editing === "name"}
              onAction={() => startEdit("name", user.name)}
            >
              <div className="set-inline">
                <Input autoFocus value={draft} maxLength={28} onChange={(event) => setDraft(event.target.value)} />
                <Button variant="primary" onClick={() => saveUser(draft)}>
                  Save
                </Button>
                <button className="set-action" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            </Row>

            <Row
              label="Cursor colour"
              value=""
              action="Change colour"
              editing={editing === "colour"}
              onAction={() => setEditing("colour")}
            >
              <div className="set-swatches">
                {PALETTE.slice(1).map((colour) => (
                  <button
                    key={colour}
                    className={`set-swatch ${user.color === colour ? "is-on" : ""}`}
                    style={{ background: colour }}
                    aria-label={`Use ${colour}`}
                    onClick={() => saveColour(colour)}
                  />
                ))}
              </div>
            </Row>

            <Row
              label="How you are identified"
              value="This browser, with no account"
              note="There is no sign-in yet. The room link is the only thing that gets you in, and your name lives in this browser."
              action=""
              editing={false}
              onAction={() => undefined}
            />
          </>
        ) : null}

        {tab === "workspace" ? (
          <>
            <Row
              label="Organisation name"
              value={orgName || "Not set"}
              note="The name this workspace goes by, shared with everyone in the room."
              action="Change name"
              editing={editing === "org"}
              onAction={() => startEdit("org", orgName)}
            >
              <div className="set-inline">
                <Input autoFocus value={draft} maxLength={48} onChange={(event) => setDraft(event.target.value)} />
                <Button
                  variant="primary"
                  onClick={() => {
                    setOrgName(room, draft);
                    setOrgDraft(draft.trim());
                    setEditing(null);
                  }}
                >
                  Save
                </Button>
                <button className="set-action" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            </Row>

            <Row
              label="Room name"
              value={project?.name ?? "No project yet"}
              note="The room takes its name from its first project. Renaming it here renames it for everyone."
              action="Change name"
              editing={editing === "room"}
              onAction={() => startEdit("room", project?.name ?? "")}
            >
              <div className="set-inline">
                <Input autoFocus value={draft} maxLength={40} onChange={(event) => setDraft(event.target.value)} />
                <Button variant="primary" onClick={() => saveProject({ name: draft.trim() || project?.name || "Room" })}>
                  Save
                </Button>
                <button className="set-action" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            </Row>

            <Row
              label="Room link"
              value={window.location.href}
              note="Anyone with this link can join and draw. There is no approval step."
              action="Copy link"
              editing={false}
              onAction={() => {
                void navigator.clipboard.writeText(window.location.href).then(
                  () => setMessage("Link copied."),
                  () => setMessage("Copy the link from the address bar."),
                );
              }}
            />
            {message ? <p className="set-note">{message}</p> : null}
          </>
        ) : null}

        {tab === "members" ? (
          <>
            <section className="set-block">
              <h3>In this room</h3>
              <div className="set-members">
                <span className="set-member">
                  <span className="set-member-dot" style={{ background: user.color }} />
                  {user.name}
                  <span className="set-you">you</span>
                </span>
                {peers.map((peer) => (
                  <span key={peer.clientId} className="set-member">
                    <span className="set-member-dot" style={{ background: peer.user.color }} />
                    {peer.user.name}
                  </span>
                ))}
              </div>
              <button className="set-action" onClick={onInvite}>
                Invite people
              </button>
            </section>

            <section className="set-block">
              <h3>Removing someone</h3>
              <p className="set-value">There is no per-person removal yet</p>
              <p className="set-note">
                With no accounts, anyone holding the link can join again the moment they reload, so removing a name would be a promise this build
                cannot keep. Starting a fresh link is what actually cuts people off: it makes a new, empty room, and the old link keeps the old
                board for whoever still has it.
              </p>
              <button className="set-action is-danger" onClick={startFreshRoom}>
                Start a fresh link
              </button>
            </section>
          </>
        ) : null}

        {tab === "models" ? (
          <>
            <section className="set-block">
              <h3>Providers</h3>
              <p className="set-note">
                A key belongs to you, not to the room: it is stored by the room service for this browser only, and nobody else can see or use it.
              </p>
              <div className="set-rows">
                {(providers ?? []).map((provider) => (
                  <div key={provider.id} className="set-row">
                    <div>
                      <span className="set-row-title">{provider.label}</span>
                      <span className="set-note">
                        {provider.needsKey
                          ? provider.connected
                            ? `your key, ending ${provider.hint}`
                            : "no key saved in this browser"
                          : "runs on this machine"}
                      </span>
                    </div>
                    {provider.needsKey ? (
                      <div className="set-row-actions">
                        {editing === `key-${provider.id}` ? (
                          <>
                            <Input
                              type="password"
                              autoFocus
                              value={draft}
                              placeholder="paste the key"
                              onChange={(event) => setDraft(event.target.value)}
                            />
                            <button
                              className="set-action"
                              onClick={async () => {
                                const result = await saveProviderKey(provider.id as ProviderId, draft);
                                setMessage(result.message);
                                setEditing(null);
                                await refresh();
                              }}
                            >
                              Save
                            </button>
                          </>
                        ) : (
                          <>
                            <button className="set-action" onClick={() => startEdit(`key-${provider.id}`, "")}>
                              {provider.connected ? "Replace key" : "Add key"}
                            </button>
                            {provider.connected ? (
                              <>
                                <button
                                  className="set-action"
                                  onClick={async () => {
                                    const result = await testProviderKey(provider.id as ProviderId);
                                    setMessage(`${provider.label}: ${result.message}`);
                                  }}
                                >
                                  Test
                                </button>
                                <button
                                  className="set-action is-danger"
                                  onClick={async () => {
                                    const result = await removeProviderKey(provider.id as ProviderId);
                                    setMessage(result.message);
                                    await refresh();
                                  }}
                                >
                                  Remove
                                </button>
                              </>
                            ) : null}
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
              {message ? <p className="set-note">{message}</p> : null}
            </section>

            <Row
              label="Local model address"
              value={endpoint}
              note="Where llama.cpp runs for this room. Saved with the room, so everyone uses the same box."
              action="Change address"
              editing={editing === "endpoint"}
              onAction={() => startEdit("endpoint", endpoint)}
            >
              <div className="set-inline">
                <Input autoFocus value={draft} spellCheck={false} onChange={(event) => setDraft(event.target.value)} />
                <Button variant="primary" onClick={() => {
                    setEndpoint(room, draft);
                    setEndpointDraft(draft.trim());
                    setEditing(null);
                  }}
              >
                  Save
                </Button>
                <button className="set-action" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            </Row>

            <section className="set-block">
              <h3>Where keys live</h3>
              <p className="set-note">
                Encrypted with AES-256-GCM in the room service volume, in provider-keys.json and provider-keys.secret, mode 0600. To wipe every key
                on the machine, stop the stack with <code>./scripts/down.sh --wipe</code>.
              </p>
            </section>
          </>
        ) : null}

        {tab === "services" ? (
          <>
            <section className="set-block">
              <h3>Services</h3>
              <p className="set-note">This stack runs on your machine, so this is the fastest place to see what is answering.</p>
              <div className="set-rows">
                {([
                  ["Room service", roomServiceHttpUrl()],
                  ["This page", window.location.origin],
                ] as Array<[string, string | null]>).map(([name, url]) => (
                  <div key={name} className="set-row">
                    <div>
                      <span className="set-row-title">{name}</span>
                      <span className="set-note">{url ?? "not configured in this build"}</span>
                    </div>
                    <span className={`set-state ${health[name] === "answering" ? "is-ok" : url ? "is-bad" : ""}`}>{health[name] ?? "checking"}</span>
                  </div>
                ))}
              </div>
              <p className="set-note">
                If one is not answering, run <code>./scripts/doctor.sh</code> on the machine running the stack.
              </p>
            </section>

            <section className="set-block">
              <h3>Leave this room</h3>
              <p className="set-note">Leaving starts a new, empty room on this device. The old link keeps working for everyone else.</p>
              <div className="set-inline">
                <button className="set-action is-danger" onClick={startFreshRoom}>
                  Leave and start a new room
                </button>
                <button
                  className="set-action"
                  onClick={() => {
                    forgetRooms();
                    window.location.reload();
                  }}
                >
                  Show the join screen again
                </button>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </Overlay>
  );
}
