/**
 * The repository layer. Every SQL statement in the service lives here, so moving to Postgres later is a
 * second implementation of this file rather than a search through the server.
 */
import type { Db } from "./db";
import { hashToken, newId, newToken, slugify } from "./ids";

export type Role = "owner" | "member";

export interface User {
  id: string;
  email: string;
  name: string;
  cursorColour: string;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  createdBy: string;
  createdAt: string;
}

export interface Membership {
  workspace: Workspace;
  role: Role;
  memberCount: number;
  canvasCount: number;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface Canvas {
  id: string;
  workspaceId: string;
  name: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

const now = () => new Date().toISOString();
const PRESENCE = ["presence-1", "presence-2", "presence-3", "presence-4", "presence-5", "presence-6", "presence-7", "presence-8"];

function toUser(row: Record<string, unknown> | undefined): User | null {
  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    cursorColour: String(row.cursor_colour),
    createdAt: String(row.created_at),
  };
}

function toWorkspace(row: Record<string, unknown>): Workspace {
  return { id: String(row.id), name: String(row.name), slug: String(row.slug), createdBy: String(row.created_by), createdAt: String(row.created_at) };
}

function toCanvas(row: Record<string, unknown>): Canvas {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    name: String(row.name),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function createUser(db: Db, input: { email: string; name: string; passwordHash: string }): User {
  const id = newId("usr");
  const colour = PRESENCE[Math.abs([...input.email].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 7)) % PRESENCE.length];
  db.prepare("INSERT INTO users (id, email, name, password_hash, cursor_colour, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    id,
    input.email.toLowerCase(),
    input.name,
    input.passwordHash,
    colour,
    now(),
  );
  return { id, email: input.email.toLowerCase(), name: input.name, cursorColour: colour, createdAt: now() };
}

export function findUserByEmail(db: Db, email: string): (User & { passwordHash: string }) | null {
  const row = db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase());
  const user = toUser(row);
  if (!user || !row) return null;
  return { ...user, passwordHash: String(row.password_hash) };
}

export function findUserById(db: Db, id: string): User | null {
  return toUser(db.prepare("SELECT * FROM users WHERE id = ?").get(id));
}

export function updateUser(db: Db, id: string, patch: { name?: string; cursorColour?: string }): User | null {
  if (patch.name !== undefined) db.prepare("UPDATE users SET name = ? WHERE id = ?").run(patch.name, id);
  if (patch.cursorColour !== undefined) db.prepare("UPDATE users SET cursor_colour = ? WHERE id = ?").run(patch.cursorColour, id);
  return findUserById(db, id);
}

export function setPasswordHash(db: Db, userId: string, passwordHash: string): void {
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, userId);
}

export function createWorkspace(db: Db, input: { name: string; createdBy: string }): Workspace {
  const id = newId("wsp");
  let slug = slugify(input.name);
  const exists = db.prepare("SELECT 1 FROM workspaces WHERE slug = ?");
  let attempt = 1;
  while (exists.get(slug)) slug = `${slugify(input.name)}-${attempt++}`;
  db.prepare("INSERT INTO workspaces (id, name, slug, created_by, created_at) VALUES (?, ?, ?, ?, ?)").run(id, input.name, slug, input.createdBy, now());
  db.prepare("INSERT INTO memberships (user_id, workspace_id, role, created_at) VALUES (?, ?, 'owner', ?)").run(input.createdBy, id, now());
  return { id, name: input.name, slug, createdBy: input.createdBy, createdAt: now() };
}

export function addMember(db: Db, workspaceId: string, userId: string, role: Role = "member"): void {
  db.prepare("INSERT INTO memberships (user_id, workspace_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, workspace_id) DO NOTHING").run(
    userId,
    workspaceId,
    role,
    now(),
  );
}

export function findWorkspace(db: Db, id: string): Workspace | null {
  const row = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(id);
  return row ? toWorkspace(row) : null;
}

export function findWorkspaceBySlug(db: Db, slug: string): Workspace | null {
  const row = db.prepare("SELECT * FROM workspaces WHERE slug = ?").get(slug);
  return row ? toWorkspace(row) : null;
}

export function membershipRole(db: Db, userId: string, workspaceId: string): Role | null {
  const row = db.prepare("SELECT role FROM memberships WHERE user_id = ? AND workspace_id = ?").get(userId, workspaceId);
  return row ? (String(row.role) as Role) : null;
}

export function listMemberships(db: Db, userId: string): Membership[] {
  const rows = db
    .prepare(
      `SELECT w.*, m.role,
              (SELECT COUNT(*) FROM memberships m2 WHERE m2.workspace_id = w.id) AS member_count,
              (SELECT COUNT(*) FROM canvases c WHERE c.workspace_id = w.id) AS canvas_count
       FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
       WHERE m.user_id = ?
       ORDER BY w.created_at ASC`,
    )
    .all(userId);
  return rows.map((row) => ({ workspace: toWorkspace(row), role: String(row.role) as Role, memberCount: Number(row.member_count), canvasCount: Number(row.canvas_count) }));
}

export function listMembers(db: Db, workspaceId: string): Member[] {
  return db
    .prepare(
      `SELECT u.id, u.name, u.email, m.role, m.created_at
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.workspace_id = ?
       ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, u.name COLLATE NOCASE ASC`,
    )
    .all(workspaceId)
    .map((row) => ({ id: String(row.id), name: String(row.name), email: String(row.email), role: String(row.role) as Role, createdAt: String(row.created_at) }));
}

export function countOwners(db: Db, workspaceId: string): number {
  const row = db.prepare("SELECT COUNT(*) AS count FROM memberships WHERE workspace_id = ? AND role = 'owner'").get(workspaceId);
  return Number(row?.count ?? 0);
}

export function setMemberRole(db: Db, workspaceId: string, userId: string, role: Role): void {
  db.prepare("UPDATE memberships SET role = ? WHERE workspace_id = ? AND user_id = ?").run(role, workspaceId, userId);
}

export function removeMember(db: Db, workspaceId: string, userId: string): void {
  db.prepare("DELETE FROM memberships WHERE workspace_id = ? AND user_id = ?").run(workspaceId, userId);
}

export function renameWorkspace(db: Db, id: string, name: string): void {
  db.prepare("UPDATE workspaces SET name = ? WHERE id = ?").run(name, id);
}

export function deleteWorkspace(db: Db, id: string): void {
  db.prepare("DELETE FROM workspaces WHERE id = ?").run(id);
}

/* Sessions: the cookie holds the token, the row holds its hash. */
export function createSession(db: Db, userId: string, userAgent: string): { token: string; expiresAt: string } {
  const token = newToken();
  const createdAt = now();
  const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  db.prepare("INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)").run(hashToken(token), userId, createdAt, createdAt, expiresAt, userAgent.slice(0, 200));
  return { token, expiresAt };
}

export interface SessionRow {
  userId: string;
  expiresAt: string;
  lastSeenAt: string;
}

export function findSession(db: Db, token: string): SessionRow | null {
  const row = db.prepare("SELECT user_id, expires_at, last_seen_at FROM sessions WHERE id = ? AND revoked_at IS NULL").get(hashToken(token));
  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) return null;
  return { userId: String(row.user_id), expiresAt: String(row.expires_at), lastSeenAt: String(row.last_seen_at) };
}

/** Sliding expiry: a session in use is pushed out a day at a time, not on every request. */
export function touchSession(db: Db, token: string, session: SessionRow): void {
  const lastSeen = new Date(session.lastSeenAt).getTime();
  if (Date.now() - lastSeen < 24 * 3600 * 1000) return;
  const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  db.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?").run(now(), expiresAt, hashToken(token));
}

export function revokeSession(db: Db, token: string): void {
  db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").run(now(), hashToken(token));
}

export function revokeUserSessions(db: Db, userId: string, exceptToken?: string): void {
  if (exceptToken) db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ?").run(now(), userId, hashToken(exceptToken));
  else db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ?").run(now(), userId);
}

/* Invites: signed by being unguessable, single use, and expiring. */
export function createInvite(db: Db, workspaceId: string, createdBy: string, days = 7): { token: string; expiresAt: string } {
  const token = newToken();
  const expiresAt = new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
  db.prepare("INSERT INTO invites (id, workspace_id, token_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").run(newId("inv"), workspaceId, hashToken(token), createdBy, now(), expiresAt);
  return { token, expiresAt };
}

export interface InviteRow {
  id: string;
  workspaceId: string;
  createdBy: string;
  expiresAt: string;
  usedAt: string | null;
}

export function findInvite(db: Db, token: string): InviteRow | null {
  const row = db.prepare("SELECT id, workspace_id, created_by, expires_at, used_at FROM invites WHERE token_hash = ?").get(hashToken(token));
  if (!row) return null;
  return { id: String(row.id), workspaceId: String(row.workspace_id), createdBy: String(row.created_by), expiresAt: String(row.expires_at), usedAt: row.used_at ? String(row.used_at) : null };
}

export function useInvite(db: Db, inviteId: string, userId: string): void {
  db.prepare("UPDATE invites SET used_at = ?, used_by = ? WHERE id = ?").run(now(), userId, inviteId);
}

export function listInvites(db: Db, workspaceId: string): Array<{ id: string; createdAt: string; expiresAt: string; usedAt: string | null }> {
  return db
    .prepare("SELECT id, created_at, expires_at, used_at FROM invites WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50")
    .all(workspaceId)
    .map((row) => ({ id: String(row.id), createdAt: String(row.created_at), expiresAt: String(row.expires_at), usedAt: row.used_at ? String(row.used_at) : null }));
}

export function revokeInvite(db: Db, workspaceId: string, inviteId: string): void {
  db.prepare("DELETE FROM invites WHERE id = ? AND workspace_id = ?").run(inviteId, workspaceId);
}

/* Canvases: the board a room id points at. */
export function listCanvases(db: Db, workspaceId: string): Canvas[] {
  return db.prepare("SELECT * FROM canvases WHERE workspace_id = ? ORDER BY updated_at DESC").all(workspaceId).map(toCanvas);
}

export function createCanvas(db: Db, input: { workspaceId: string; name: string; createdBy: string }): Canvas {
  const id = newId("cnv");
  const stamp = now();
  db.prepare("INSERT INTO canvases (id, workspace_id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, input.workspaceId, input.name, input.createdBy, stamp, stamp);
  return { id, workspaceId: input.workspaceId, name: input.name, createdBy: input.createdBy, createdAt: stamp, updatedAt: stamp };
}

export function findCanvas(db: Db, id: string): Canvas | null {
  const row = db.prepare("SELECT * FROM canvases WHERE id = ?").get(id);
  return row ? toCanvas(row) : null;
}

export function renameCanvas(db: Db, id: string, name: string): void {
  db.prepare("UPDATE canvases SET name = ?, updated_at = ? WHERE id = ?").run(name, now(), id);
}

export function touchCanvas(db: Db, id: string): void {
  db.prepare("UPDATE canvases SET updated_at = ? WHERE id = ?").run(now(), id);
}

export function deleteCanvas(db: Db, id: string): void {
  db.prepare("DELETE FROM canvases WHERE id = ?").run(id);
}

/* Login attempts: counted per email and per address, so neither one can be hammered. */
export function recentAttempts(db: Db, key: string, windowMs: number): number {
  const since = new Date(Date.now() - windowMs).toISOString();
  const row = db.prepare("SELECT COUNT(*) AS count FROM login_attempts WHERE key = ? AND at >= ?").get(key, since);
  return Number(row?.count ?? 0);
}

export function recordAttempt(db: Db, key: string): void {
  db.prepare("INSERT INTO login_attempts (key, at) VALUES (?, ?)").run(key, now());
}

export function clearAttempts(db: Db, key: string): void {
  db.prepare("DELETE FROM login_attempts WHERE key = ?").run(key);
}

export function pruneAttempts(db: Db): void {
  db.prepare("DELETE FROM login_attempts WHERE at < ?").run(new Date(Date.now() - 24 * 3600 * 1000).toISOString());
}

export function countUsers(db: Db): number {
  const row = db.prepare("SELECT COUNT(*) AS count FROM users").get();
  return Number(row?.count ?? 0);
}
