/**
 * The workspace: every canvas, every person, and the door you hand someone.
 *
 * This is the screen a signed-in person lands on, so it holds the three things the app is for - the work,
 * the people, and the settings that belong to the workspace - without a second level of navigation.
 */
import { useCallback, useEffect, useState } from "react";
import { Avatar, Badge, Banner, Button, Dialog, EmptyState, Field, Input, ListItem, Row, Select, SkeletonRows } from "../ui";
import { navigate } from "../../lib/router";
import { useAuth } from "../../lib/auth";
import { api, ApiError, type ApiCanvas, type ApiMember } from "../../lib/api";

function relative(iso: string): string {
  const then = new Date(iso).getTime();
  const minutes = Math.round((Date.now() - then) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export function WorkspaceHome() {
  const { user, activeWorkspace, workspaces, signOut, setActiveWorkspace } = useAuth();
  const [canvases, setCanvases] = useState<ApiCanvas[] | null>(null);
  const [members, setMembers] = useState<ApiMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [resetFor, setResetFor] = useState<ApiMember | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetDone, setResetDone] = useState<string | null>(null);

  const workspace = activeWorkspace;

  const load = useCallback(async () => {
    if (!workspace) return;
    setError(null);
    try {
      const [canvasList, detail] = await Promise.all([api.canvases(workspace.id), api.workspace(workspace.id)]);
      setCanvases(canvasList.canvases);
      setMembers(detail.members);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Could not load this workspace.");
      setCanvases([]);
      setMembers([]);
    }
  }, [workspace]);

  useEffect(() => {
    void load();
  }, [load]);

  const createCanvas = async () => {
    if (!workspace || busy) return;
    setBusy(true);
    setCreateError(null);
    try {
      const created = await api.createCanvas(workspace.id, name.trim() || "Untitled canvas");
      setCreating(false);
      setName("");
      navigate(`/app/c/${created.canvas.id}`);
    } catch (problem) {
      // The failure belongs where the action was taken, not behind the dialog.
      setCreateError(problem instanceof ApiError ? problem.message : "Could not create that canvas. Check that the server is running.");
    } finally {
      setBusy(false);
    }
  };

  const makeInvite = async () => {
    if (!workspace) return;
    setError(null);
    try {
      const invite = await api.createInvite(workspace.id);
      setInviteLink(invite.url);
      setCopied(false);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Could not create an invite.");
    }
  };

  const copyInvite = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
    } catch {
      setError("The browser blocked the clipboard. Select the link and copy it by hand.");
    }
  };

  const changeRole = async (member: ApiMember, role: "owner" | "member") => {
    if (!workspace) return;
    try {
      const result = await api.setMemberRole(workspace.id, member.id, role);
      setMembers(result.members);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Could not change that role.");
    }
  };

  const remove = async (member: ApiMember) => {
    if (!workspace) return;
    try {
      const result = await api.removeMember(workspace.id, member.id);
      setMembers(result.members);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Could not remove that person.");
    }
  };

  const handOverPassword = async () => {
    if (!workspace || !resetFor) return;
    setBusy(true);
    try {
      await api.resetMemberPassword(workspace.id, resetFor.id, resetPassword);
      setResetDone(`Password set for ${resetFor.name}. Give it to them yourself: there is no mail server here.`);
      setResetFor(null);
      setResetPassword("");
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Could not set that password.");
    } finally {
      setBusy(false);
    }
  };

  if (!user || !workspace) return null;
  const isOwner = workspace.role === "owner";

  return (
    <div className="app-shell">
      <header className="app-top">
        <div className="app-top-left">
          <span className="app-mark">CollabBoard</span>
          {workspaces.length > 1 ? (
            <Select
              size="sm"
              aria-label="Workspace"
              value={workspace.id}
              onChange={(event) => setActiveWorkspace(event.target.value)}
              options={workspaces.map((entry) => ({ value: entry.id, label: entry.name }))}
            />
          ) : (
            <span className="app-workspace">{workspace.name}</span>
          )}
          <Badge tone={isOwner ? "accent" : "neutral"}>{isOwner ? "Owner" : "Member"}</Badge>
        </div>
        <div className="app-top-right">
          <Button variant="primary" size="sm" leadingIcon={<span aria-hidden="true">+</span>} onClick={() => setCreating(true)}>
            New canvas
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setAccountOpen(true)} leadingIcon={<Avatar name={user.name} colour={`var(--${user.cursorColour})`} size="xs" />}>
            {user.name}
          </Button>
        </div>
      </header>

      <main className="app-main">
        {error ? (
          <Banner tone="danger" action={<Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>}>
            {error}
          </Banner>
        ) : null}
        {resetDone ? <Banner tone="success">{resetDone}</Banner> : null}

        <section className="app-section">
          <div className="app-section-head">
            <h1>Canvases</h1>
            {canvases && canvases.length > 0 ? <span className="app-count">{canvases.length}</span> : null}
          </div>
          {canvases === null ? (
            <SkeletonRows rows={2} />
          ) : canvases.length === 0 ? (
            <EmptyState
              title="No canvases yet"
              body="A canvas holds the board and the conversation beside it. Make one, then share it with your team."
              action={
                <Button variant="primary" onClick={() => setCreating(true)}>
                  Make the first canvas
                </Button>
              }
            />
          ) : (
            <div className="canvas-grid">
              {canvases.map((canvas) => (
                <button key={canvas.id} type="button" className="canvas-tile" onClick={() => navigate(`/app/c/${canvas.id}`)}>
                  <span className="canvas-tile-preview" aria-hidden="true">
                    <span className="canvas-tile-dots" />
                  </span>
                  <span className="canvas-tile-body">
                    <span className="canvas-tile-name">{canvas.name}</span>
                    <span className="canvas-tile-meta">Edited {relative(canvas.updatedAt)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <div className="app-columns">
          <section className="app-section">
            <div className="app-section-head">
              <h2>People</h2>
              {members && members.length > 0 ? <span className="app-count">{members.length}</span> : null}
            </div>
            {members === null ? (
              <SkeletonRows rows={3} />
            ) : (
              <div className="app-list">
                {members.map((member) => (
                  <div key={member.id} className="member-row">
                    <Avatar name={member.name} colour={`var(--${member.role === "owner" ? "presence-3" : "presence-6"})`} />
                    <div className="member-main">
                      <span className="member-name">
                        {member.name}
                        {member.id === user.id ? <span className="member-you">you</span> : null}
                      </span>
                      <span className="member-email">{member.email}</span>
                    </div>
                    {isOwner && member.id !== user.id ? (
                      <div className="member-actions">
                        <Select
                          size="sm"
                          aria-label={`Role for ${member.name}`}
                          value={member.role}
                          onChange={(event) => void changeRole(member, event.target.value as "owner" | "member")}
                          options={[
                            { value: "member", label: "Member" },
                            { value: "owner", label: "Owner" },
                          ]}
                        />
                        <Button variant="ghost" size="sm" onClick={() => setResetFor(member)}>
                          Set password
                        </Button>
                        <Button variant="danger" size="sm" onClick={() => void remove(member)}>
                          Remove
                        </Button>
                      </div>
                    ) : (
                      <Badge tone={member.role === "owner" ? "accent" : "neutral"}>{member.role === "owner" ? "Owner" : "Member"}</Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="app-section">
            <div className="app-section-head">
              <h2>Invite someone</h2>
            </div>
            {inviteLink ? (
              <>
                <Field label="Invite link" hint="Single use, expires in seven days. Opening it joins this workspace.">
                  {(props) => <Input {...props} readOnly value={inviteLink} onFocus={(event) => event.currentTarget.select()} trailing="single use" />}
                </Field>
                <div className="app-invite-actions">
                  <Button variant="secondary" onClick={() => void copyInvite()}>
                    {copied ? "Copied" : "Copy link"}
                  </Button>
                  <Button variant="ghost" onClick={() => setInviteLink(null)}>
                    Done
                  </Button>
                </div>
              </>
            ) : (
              <Row label="New invite link" description={isOwner ? "Only an owner can invite people to this workspace." : "Ask an owner to send you a link."} trailing={<Button variant="secondary" size="sm" disabled={!isOwner} onClick={() => void makeInvite()}>Create link</Button>} />
            )}
          </section>
        </div>
      </main>

      {creating ? (
        <Dialog
          title="New canvas"
          description="A canvas holds the board and the conversation beside it."
          onClose={() => setCreating(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy} disabled={busy} onClick={() => void createCanvas()}>
                Create canvas
              </Button>
            </>
          }
        >
          {createError ? <Banner tone="danger">{createError}</Banner> : null}
          <Field label="Canvas name">
            {(props) => <Input {...props} value={name} onChange={(event) => setName(event.target.value)} placeholder="Onboarding flow" autoFocus onKeyDown={(event) => event.key === "Enter" && void createCanvas()} />}
          </Field>
        </Dialog>
      ) : null}

      {resetFor ? (
        <Dialog
          title={`Set a password for ${resetFor.name}`}
          description="There is no mail server on a self-hosted box, so you hand this over yourself. Their other sessions end."
          onClose={() => setResetFor(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setResetFor(null)}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy} disabled={resetPassword.length < 10} onClick={() => void handOverPassword()}>
                Set password
              </Button>
            </>
          }
        >
          <Field label="New password" hint="At least 10 characters, with a letter and a number.">
            {(props) => <Input {...props} value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} autoFocus />}
          </Field>
        </Dialog>
      ) : null}

      {accountOpen ? (
        <Dialog
          title="Your account"
          description={`Signed in as ${user.email}`}
          onClose={() => setAccountOpen(false)}
          footer={
            <Button
              variant="secondary"
              onClick={() => {
                void signOut().then(() => navigate("/", { replace: true }));
              }}
            >
              Sign out
            </Button>
          }
        >
          <div className="app-account">
            <ListItem title={user.name} subtitle={user.email} leading={<Avatar name={user.name} colour={`var(--${user.cursorColour})`} />} />
            <Row label="Workspaces" description={workspaces.map((entry) => entry.name).join(", ")} />
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
