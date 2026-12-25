/**
 * The auth service: accounts, workspaces, memberships, sessions, invites and canvases.
 *
 * It is the only place that knows a password, and the only place that decides whether a socket may join
 * a room. The relay and the room service ask it, with a service token, rather than trusting the client.
 *
 *   node services/auth/src/server.ts      (npm run auth)
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { openDatabase, type Db } from "./db";
import { clientIp, HttpError, isEmail, optionalStr, parseCookies, readJson, sendJson, str } from "./http";
import { hashPassword, passwordProblem, verifyPassword } from "./passwords";
import { sameSecret } from "./ids";
import * as repo from "./repo";

const COOKIE = "cb_session";
const SESSION_MS = 30 * 24 * 3600 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_EMAIL = 8;
// One address can be a whole office behind a NAT, so the address limit is looser than the account limit.
const LOGIN_MAX_IP = 60;

export interface ServerOptions {
  dataDir?: string;
  port?: number;
  host?: string;
  appOrigins?: string[];
  cookieSecure?: boolean;
  serviceToken?: string;
  inviteBaseUrl?: string;
}

interface Context {
  request: IncomingMessage;
  response: ServerResponse;
  url: URL;
  params: Record<string, string>;
  db: Db;
  config: Required<ServerOptions>;
  user?: repo.User;
  token?: string;
}

type Handler = (context: Context) => Promise<void> | void;

function cookieHeader(token: string, secure: boolean, maxAge: number): string {
  return `${COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function sessionToken(request: IncomingMessage): string | undefined {
  return parseCookies(request.headers.cookie)[COOKIE];
}

function userAgent(request: IncomingMessage): string {
  return typeof request.headers["user-agent"] === "string" ? request.headers["user-agent"] : "";
}

function currentUser(context: Context): repo.User {
  if (!context.user) throw new HttpError(401, "Sign in to continue.", "unauthenticated");
  return context.user;
}

function roleIn(context: Context, workspaceId: string): repo.Role {
  const user = currentUser(context);
  const role = repo.membershipRole(context.db, user.id, workspaceId);
  if (!role) throw new HttpError(403, "You are not a member of this workspace.", "not-a-member");
  return role;
}

function requireOwner(context: Context, workspaceId: string): void {
  if (roleIn(context, workspaceId) !== "owner") throw new HttpError(403, "Only an owner can do that.", "not-an-owner");
}

function workspaceOr404(context: Context, id: string): repo.Workspace {
  const workspace = repo.findWorkspace(context.db, id);
  if (!workspace) throw new HttpError(404, "That workspace does not exist.", "workspace-not-found");
  return workspace;
}

function payload(context: Context, user: repo.User) {
  const memberships = repo.listMemberships(context.db, user.id);
  return {
    user,
    workspaces: memberships.map((membership) => ({ ...membership.workspace, role: membership.role, memberCount: membership.memberCount, canvasCount: membership.canvasCount })),
  };
}

function inviteUrl(context: Context, token: string): string {
  return `${context.config.inviteBaseUrl.replace(/\/+$/, "")}/invite/${token}`;
}

const routes: Array<{ method: string; pattern: RegExp; keys: string[]; handler: Handler }> = [];

function route(method: string, path: string, handler: Handler): void {
  const keys: string[] = [];
  const pattern = new RegExp(
    `^${path.replace(/:[a-zA-Z]+/g, (match) => {
      keys.push(match.slice(1));
      return "([^/]+)";
    })}$`,
  );
  routes.push({ method, pattern, keys, handler });
}


/* ---------------------------------------------------------------- the versioned API */

/**
 * /api/v1 is the same surface under a version, so a client can depend on it without following the app's
 * internal paths. It is an alias, not a second implementation: one handler, one set of rules.
 */
const V1_ROUTES: Array<{ method: string; path: string; summary: string; auth: string }> = [
  { method: "post", path: "/api/auth/signup", summary: "Create an account through an invite. Only the first account on a server needs none.", auth: "none" },
  { method: "post", path: "/api/auth/login", summary: "Sign in and receive the session cookie.", auth: "none" },
  { method: "post", path: "/api/auth/logout", summary: "Revoke the current session.", auth: "session" },
  { method: "get", path: "/api/auth/me", summary: "The signed-in person and their workspaces.", auth: "session" },
  { method: "post", path: "/api/auth/password", summary: "Change your password; other sessions end.", auth: "session" },
  { method: "patch", path: "/api/account", summary: "Rename yourself or change your cursor colour.", auth: "session" },
  { method: "get", path: "/api/workspaces", summary: "Your workspaces with your role and their counts.", auth: "session" },
  { method: "post", path: "/api/workspaces", summary: "Create a workspace; you become its owner.", auth: "session" },
  { method: "get", path: "/api/workspaces/{id}", summary: "One workspace with its members and invites.", auth: "member" },
  { method: "patch", path: "/api/workspaces/{id}", summary: "Rename a workspace.", auth: "owner" },
  { method: "delete", path: "/api/workspaces/{id}", summary: "Delete a workspace and everything in it.", auth: "owner" },
  { method: "patch", path: "/api/workspaces/{id}/members/{userId}", summary: "Change a member's role.", auth: "owner" },
  { method: "delete", path: "/api/workspaces/{id}/members/{userId}", summary: "Remove someone from the workspace.", auth: "owner" },
  { method: "post", path: "/api/workspaces/{id}/members/{userId}/password", summary: "Set a member's password, because there is no mail server.", auth: "owner" },
  { method: "post", path: "/api/workspaces/{id}/invites", summary: "Mint a single-use invite link.", auth: "owner" },
  { method: "get", path: "/api/invites/{token}", summary: "What an invite link points at.", auth: "none" },
  { method: "post", path: "/api/invites/{token}/accept", summary: "Join a workspace through an invite.", auth: "session" },
  { method: "get", path: "/api/workspaces/{id}/canvases", summary: "The canvases in a workspace.", auth: "member" },
  { method: "post", path: "/api/workspaces/{id}/canvases", summary: "Create a canvas.", auth: "member" },
  { method: "get", path: "/api/canvases/{id}", summary: "One canvas with its workspace and your role.", auth: "member" },
  { method: "patch", path: "/api/canvases/{id}", summary: "Rename a canvas.", auth: "member" },
  { method: "delete", path: "/api/canvases/{id}", summary: "Delete a canvas.", auth: "owner or its creator" },
  { method: "get", path: "/api/session/check", summary: "Whether a session may join a canvas. Services only.", auth: "service token" },
];

function openapi(context: Context) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const entry of V1_ROUTES) {
    const path = entry.path.replace(/^\/api/, "/api/v1").replace(/\{id\}/g, "{workspaceId}");
    paths[path] = {
      ...(paths[path] ?? {}),
      [entry.method]: {
        summary: entry.summary,
        description: `Authentication: ${entry.auth}.`,
        responses: { "200": { description: "OK" }, "400": { description: "The request was not valid" }, "401": { description: "Sign in first" }, "403": { description: "Not allowed" } },
      },
    };
  }
  return {
    openapi: "3.0.3",
    info: { title: "CollabBoard API", version: "1.0.0", description: "Accounts, workspaces, members, invites and canvases. The session is an HttpOnly cookie; service calls carry x-collabboard-service-token." },
    servers: [{ url: context.config.appOrigins[0] ?? "http://localhost:5199" }],
    paths,
  };
}

/* ---------------------------------------------------------------- health */

route("GET", "/health", (context) => {
  sendJson(context.response, 200, { ok: true, service: "auth", users: repo.countUsers(context.db) });
});

/* ---------------------------------------------------------------- accounts */

route("POST", "/api/auth/signup", async (context) => {
  const body = await readJson(context.request);
  const email = str(body.email, "Email", 200).toLowerCase();
  const name = str(body.name, "Name", 60);
  const password = str(body.password, "Password", 200);
  const inviteToken = optionalStr(body.invite, "Invite", 200);
  const workspaceName = optionalStr(body.workspaceName, "Workspace name", 60);

  if (!isEmail(email)) throw new HttpError(400, "That does not look like an email address.", "bad-email");
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, problem, "weak-password");
  // Hashed first: nothing below awaits, so two sign-ups cannot race for one email or one invite.
  const passwordHash = await hashPassword(password);
  if (repo.findUserByEmail(context.db, email)) throw new HttpError(409, "An account already uses that email. Sign in instead.", "email-taken");

  // The first account sets the server up; everyone after that needs an invite.
  if (!inviteToken && repo.countUsers(context.db) > 0) throw new HttpError(403, "You need an invite link to create an account here. Ask someone who already has one.", "invite-required");

  let invite: repo.InviteRow | null = null;
  if (inviteToken) {
    invite = repo.findInvite(context.db, inviteToken);
    if (!invite) throw new HttpError(400, "That invite link is not valid. Ask for a new one.", "invite-invalid");
    if (invite.usedAt) throw new HttpError(400, "That invite link has already been used. Ask for a new one.", "invite-used");
    if (new Date(invite.expiresAt).getTime() < Date.now()) throw new HttpError(400, "That invite link has expired. Ask for a new one.", "invite-expired");
  }

  const user = repo.createUser(context.db, { email, name, passwordHash });
  if (invite) {
    repo.addMember(context.db, invite.workspaceId, user.id, "member");
    repo.useInvite(context.db, invite.id, user.id);
  } else {
    repo.createWorkspace(context.db, { name: workspaceName ?? `${name.split(" ")[0]}'s workspace`, createdBy: user.id });
  }
  const session = repo.createSession(context.db, user.id, userAgent(context.request));
  context.response.setHeader("set-cookie", cookieHeader(session.token, context.config.cookieSecure, Math.floor(SESSION_MS / 1000)));
  sendJson(context.response, 201, payload(context, user));
});

route("POST", "/api/auth/login", async (context) => {
  const body = await readJson(context.request);
  const email = str(body.email, "Email", 200).toLowerCase();
  const password = str(body.password, "Password", 200);
  const ip = clientIp(context.request);
  const keys = [`email:${email}`, `ip:${ip}`];

  const blocked = keys.find((key) => repo.recentAttempts(context.db, key, LOGIN_WINDOW_MS) >= (key.startsWith("email:") ? LOGIN_MAX_EMAIL : LOGIN_MAX_IP));
  if (blocked) {
    context.response.setHeader("retry-after", String(Math.ceil(LOGIN_WINDOW_MS / 1000)));
    throw new HttpError(429, "Too many sign-in attempts. Wait fifteen minutes and try again.", "rate-limited");
  }

  const found = repo.findUserByEmail(context.db, email);
  const ok = found ? await verifyPassword(found.passwordHash, password) : false;
  if (!found || !ok) {
    for (const key of keys) repo.recordAttempt(context.db, key);
    // A short pause on every failure, so guessing is slower than reading the message.
    await new Promise((resolve) => setTimeout(resolve, 180));
    throw new HttpError(401, "That email and password do not match an account.", "bad-credentials");
  }

  for (const key of keys) repo.clearAttempts(context.db, key);
  const session = repo.createSession(context.db, found.id, userAgent(context.request));
  context.response.setHeader("set-cookie", cookieHeader(session.token, context.config.cookieSecure, Math.floor(SESSION_MS / 1000)));
  const { passwordHash: _hash, ...user } = found;
  sendJson(context.response, 200, payload(context, user));
});

route("POST", "/api/auth/logout", (context) => {
  if (context.token) repo.revokeSession(context.db, context.token);
  context.response.setHeader("set-cookie", cookieHeader("", context.config.cookieSecure, 0));
  sendJson(context.response, 200, { ok: true });
});

route("GET", "/api/auth/me", (context) => {
  const user = currentUser(context);
  sendJson(context.response, 200, payload(context, user));
});

route("POST", "/api/auth/password", async (context) => {
  const user = currentUser(context);
  const body = await readJson(context.request);
  const current = str(body.current, "Current password", 200);
  const next = str(body.next, "New password", 200);
  const found = repo.findUserByEmail(context.db, user.email);
  if (!found || !(await verifyPassword(found.passwordHash, current))) throw new HttpError(400, "That is not your current password.", "bad-password");
  const problem = passwordProblem(next);
  if (problem) throw new HttpError(400, problem, "weak-password");
  repo.setPasswordHash(context.db, user.id, await hashPassword(next));
  repo.revokeUserSessions(context.db, user.id, context.token);
  sendJson(context.response, 200, { ok: true, revokedOtherSessions: true });
});

route("PATCH", "/api/account", async (context) => {
  const user = currentUser(context);
  const body = await readJson(context.request);
  const name = optionalStr(body.name, "Name", 60);
  const cursorColour = optionalStr(body.cursorColour, "Cursor colour", 40);
  if (cursorColour && !/^presence-[1-8]$/.test(cursorColour)) throw new HttpError(400, "Pick one of the eight cursor colours.", "bad-colour");
  const updated = repo.updateUser(context.db, user.id, { name, cursorColour });
  sendJson(context.response, 200, { user: updated });
});

/* ---------------------------------------------------------------- workspaces */

route("GET", "/api/workspaces", (context) => {
  const user = currentUser(context);
  sendJson(context.response, 200, payload(context, user));
});

route("POST", "/api/workspaces", async (context) => {
  const user = currentUser(context);
  const body = await readJson(context.request);
  const name = str(body.name, "Workspace name", 60);
  const workspace = repo.createWorkspace(context.db, { name, createdBy: user.id });
  sendJson(context.response, 201, { workspace });
});

route("GET", "/api/workspaces/:id", (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  roleIn(context, workspace.id);
  sendJson(context.response, 200, { workspace, members: repo.listMembers(context.db, workspace.id), invites: repo.listInvites(context.db, workspace.id) });
});

route("PATCH", "/api/workspaces/:id", async (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  requireOwner(context, workspace.id);
  const body = await readJson(context.request);
  const name = str(body.name, "Workspace name", 60);
  repo.renameWorkspace(context.db, workspace.id, name);
  sendJson(context.response, 200, { workspace: repo.findWorkspace(context.db, workspace.id) });
});

route("DELETE", "/api/workspaces/:id", async (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  requireOwner(context, workspace.id);
  const body = await readJson(context.request);
  const confirm = str(body.confirm, "Workspace name", 60);
  if (confirm !== workspace.name) throw new HttpError(400, "Type the workspace name to confirm.", "confirm-mismatch");
  if (repo.countOwners(context.db, workspace.id) !== 1) throw new HttpError(400, "Promote someone else to owner before deleting this workspace.", "sole-owner");
  repo.deleteWorkspace(context.db, workspace.id);
  sendJson(context.response, 200, { ok: true });
});

/* ---------------------------------------------------------------- members */

route("PATCH", "/api/workspaces/:id/members/:userId", async (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  requireOwner(context, workspace.id);
  const body = await readJson(context.request);
  const role = str(body.role, "Role", 20);
  if (role !== "owner" && role !== "member") throw new HttpError(400, "Role must be owner or member.", "bad-role");
  const target = context.params.userId;
  if (!repo.membershipRole(context.db, target, workspace.id)) throw new HttpError(404, "That person is not in this workspace.", "not-a-member");
  if (role === "member" && repo.membershipRole(context.db, target, workspace.id) === "owner" && repo.countOwners(context.db, workspace.id) === 1) {
    throw new HttpError(400, "A workspace needs an owner. Make someone else an owner first.", "sole-owner");
  }
  repo.setMemberRole(context.db, workspace.id, target, role);
  sendJson(context.response, 200, { members: repo.listMembers(context.db, workspace.id) });
});

route("DELETE", "/api/workspaces/:id/members/:userId", (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  requireOwner(context, workspace.id);
  const target = context.params.userId;
  const targetRole = repo.membershipRole(context.db, target, workspace.id);
  if (!targetRole) throw new HttpError(404, "That person is not in this workspace.", "not-a-member");
  if (targetRole === "owner" && repo.countOwners(context.db, workspace.id) === 1) throw new HttpError(400, "A workspace needs an owner.", "sole-owner");
  repo.removeMember(context.db, workspace.id, target);
  repo.revokeUserSessions(context.db, target);
  sendJson(context.response, 200, { members: repo.listMembers(context.db, workspace.id) });
});

route("POST", "/api/workspaces/:id/members/:userId/password", async (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  requireOwner(context, workspace.id);
  const body = await readJson(context.request);
  const password = str(body.password, "Password", 200);
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, problem, "weak-password");
  const target = context.params.userId;
  if (!repo.membershipRole(context.db, target, workspace.id)) throw new HttpError(404, "That person is not in this workspace.", "not-a-member");
  // Otherwise inviting someone into a throwaway workspace would be a way to take over their account.
  if (repo.listMemberships(context.db, target).length > 1) throw new HttpError(403, "This person also belongs to another workspace, so only they can change their password.", "not-allowed");
  repo.setPasswordHash(context.db, target, await hashPassword(password));
  repo.revokeUserSessions(context.db, target);
  sendJson(context.response, 200, { ok: true });
});

/* ---------------------------------------------------------------- invites */

route("POST", "/api/workspaces/:id/invites", (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  requireOwner(context, workspace.id);
  const user = currentUser(context);
  const invite = repo.createInvite(context.db, workspace.id, user.id);
  sendJson(context.response, 201, { token: invite.token, url: inviteUrl(context, invite.token), expiresAt: invite.expiresAt });
});

route("DELETE", "/api/workspaces/:id/invites/:inviteId", (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  requireOwner(context, workspace.id);
  repo.revokeInvite(context.db, workspace.id, context.params.inviteId);
  sendJson(context.response, 200, { ok: true });
});

route("POST", "/api/invites/:token/accept", (context) => {
  const user = currentUser(context);
  const invite = repo.findInvite(context.db, context.params.token);
  if (!invite) throw new HttpError(404, "That invite link is not valid. Ask for a new one.", "invite-invalid");
  const workspace = repo.findWorkspace(context.db, invite.workspaceId);
  if (!workspace) throw new HttpError(404, "That workspace no longer exists.", "workspace-not-found");
  if (repo.membershipRole(context.db, user.id, workspace.id)) {
    sendJson(context.response, 200, { workspace, alreadyMember: true });
    return;
  }
  if (invite.usedAt) throw new HttpError(400, "That invite link has already been used. Ask for a new one.", "invite-used");
  if (new Date(invite.expiresAt).getTime() < Date.now()) throw new HttpError(400, "That invite link has expired. Ask for a new one.", "invite-expired");
  repo.addMember(context.db, workspace.id, user.id, "member");
  repo.useInvite(context.db, invite.id, user.id);
  sendJson(context.response, 200, { workspace });
});

route("GET", "/api/invites/:token", (context) => {
  const invite = repo.findInvite(context.db, context.params.token);
  if (!invite) throw new HttpError(404, "That invite link is not valid. Ask for a new one.", "invite-invalid");
  const workspace = repo.findWorkspace(context.db, invite.workspaceId);
  if (!workspace) throw new HttpError(404, "That workspace no longer exists.", "workspace-not-found");
  const inviter = repo.findUserById(context.db, invite.createdBy);
  sendJson(context.response, 200, {
    workspaceName: workspace.name,
    workspaceSlug: workspace.slug,
    invitedBy: inviter?.name ?? "Someone",
    expiresAt: invite.expiresAt,
    used: Boolean(invite.usedAt),
    expired: new Date(invite.expiresAt).getTime() < Date.now(),
  });
});

/* ---------------------------------------------------------------- canvases */

route("GET", "/api/workspaces/:id/canvases", (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  roleIn(context, workspace.id);
  sendJson(context.response, 200, { canvases: repo.listCanvases(context.db, workspace.id) });
});

route("POST", "/api/workspaces/:id/canvases", async (context) => {
  const workspace = workspaceOr404(context, context.params.id);
  roleIn(context, workspace.id);
  const user = currentUser(context);
  const body = await readJson(context.request);
  const name = optionalStr(body.name, "Canvas name", 80) ?? "Untitled canvas";
  const canvas = repo.createCanvas(context.db, { workspaceId: workspace.id, name, createdBy: user.id });
  sendJson(context.response, 201, { canvas });
});

route("GET", "/api/canvases/:id", (context) => {
  const canvas = repo.findCanvas(context.db, context.params.id);
  if (!canvas) throw new HttpError(404, "That canvas does not exist.", "canvas-not-found");
  const role = roleIn(context, canvas.workspaceId);
  const workspace = repo.findWorkspace(context.db, canvas.workspaceId);
  sendJson(context.response, 200, { canvas, workspace, role });
});

route("PATCH", "/api/canvases/:id", async (context) => {
  const canvas = repo.findCanvas(context.db, context.params.id);
  if (!canvas) throw new HttpError(404, "That canvas does not exist.", "canvas-not-found");
  roleIn(context, canvas.workspaceId);
  const body = await readJson(context.request);
  const name = str(body.name, "Canvas name", 80);
  repo.renameCanvas(context.db, canvas.id, name);
  sendJson(context.response, 200, { canvas: repo.findCanvas(context.db, canvas.id) });
});

route("DELETE", "/api/canvases/:id", (context) => {
  const canvas = repo.findCanvas(context.db, context.params.id);
  if (!canvas) throw new HttpError(404, "That canvas does not exist.", "canvas-not-found");
  const role = roleIn(context, canvas.workspaceId);
  const user = currentUser(context);
  if (role !== "owner" && canvas.createdBy !== user.id) throw new HttpError(403, "Only an owner, or the person who made it, can delete a canvas.", "not-allowed");
  repo.deleteCanvas(context.db, canvas.id);
  sendJson(context.response, 200, { ok: true });
});

/* ------------------------------------------------- services: may this socket join? */

route("GET", "/api/session/check", (context) => {
  const service = context.request.headers["x-collabboard-service-token"];
  if (typeof service !== "string" || !sameSecret(service, context.config.serviceToken)) throw new HttpError(401, "Service token required.", "service-only");
  const canvasId = context.url.searchParams.get("canvas");
  if (!canvasId) throw new HttpError(400, "canvas is required.", "missing-canvas");
  const canvas = repo.findCanvas(context.db, canvasId);
  if (!canvas) throw new HttpError(404, "That canvas does not exist.", "canvas-not-found");
  const user = currentUser(context);
  const role = repo.membershipRole(context.db, user.id, canvas.workspaceId);
  if (!role) throw new HttpError(403, "You are not a member of this workspace.", "not-a-member");
  sendJson(context.response, 200, { ok: true, userId: user.id, name: user.name, cursorColour: user.cursorColour, workspaceId: canvas.workspaceId, canvasId: canvas.id, role });
});

/* ---------------------------------------------------------------- plumbing */

export function createAuthServer(options: ServerOptions = {}) {
  const config: Required<ServerOptions> = {
    dataDir: options.dataDir ?? process.env.DATA_DIR ?? "/tmp/collabboard-auth",
    port: options.port ?? Number(process.env.PORT ?? 8093),
    host: options.host ?? process.env.HOST ?? "0.0.0.0",
    appOrigins: options.appOrigins ?? (process.env.APP_ORIGINS ?? "http://localhost:5173,http://localhost:5199,http://localhost:8080").split(","),
    // An https deployment gets Secure cookies without anyone having to remember a flag.
    cookieSecure: options.cookieSecure ?? (process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "1" : (process.env.INVITE_BASE_URL ?? "").startsWith("https:")),
    serviceToken: options.serviceToken ?? process.env.SERVICE_TOKEN ?? "dev-service-token",
    inviteBaseUrl: options.inviteBaseUrl ?? process.env.INVITE_BASE_URL ?? "http://localhost:5199",
  };
  const db = openDatabase(config.dataDir);
  repo.pruneAttempts(db);

  const server = createServer(async (request, response) => {
    try {
      if (!URL.canParse(request.url ?? "/", "http://localhost")) throw new HttpError(400, "That address is not valid.", "bad-url");
      const url = new URL(request.url ?? "/", "http://localhost");
      const context: Context = { request, response, url, params: {}, db, config };

      // A request that carries a cookie from another site is refused, so a form on another origin cannot act as the user.
      const origin = request.headers.origin;
      if (origin && !config.appOrigins.includes(origin)) throw new HttpError(403, "That origin is not allowed.", "bad-origin");
      if (origin) {
        response.setHeader("access-control-allow-origin", origin);
        response.setHeader("access-control-allow-credentials", "true");
        response.setHeader("vary", "origin");
      }
      if (request.method === "OPTIONS") {
        response.writeHead(204, {
          "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
          "access-control-allow-headers": "content-type, x-collabboard-service-token",
          "access-control-max-age": "600",
        });
        response.end();
        return;
      }

      const token = sessionToken(request);
      if (token) {
        const session = repo.findSession(db, token);
        if (session) {
          const user = repo.findUserById(db, session.userId);
          if (user) {
            context.user = user;
            context.token = token;
            repo.touchSession(db, token, session);
          }
        }
      }

      // The versioned surface: an index, a spec, and the same handlers under /api/v1.
      if (url.pathname === "/api/v1") {
        sendJson(response, 200, { name: "CollabBoard API", version: "v1", openapi: "/api/v1/openapi.json", endpoints: V1_ROUTES.map((entry) => `${entry.method.toUpperCase()} ${entry.path.replace(/^\/api/, "/api/v1")}`) });
        return;
      }
      if (url.pathname === "/api/v1/openapi.json") {
        sendJson(response, 200, openapi(context));
        return;
      }
      if (url.pathname.startsWith("/api/v1/")) url.pathname = url.pathname.replace("/api/v1", "/api");

      const match = routes.find((entry) => entry.method === request.method && entry.pattern.test(url.pathname));
      if (!match) throw new HttpError(404, "No such endpoint.", "not-found");
      const values = url.pathname.match(match.pattern)?.slice(1) ?? [];
      match.keys.forEach((key, index) => {
        context.params[key] = decodeURIComponent(values[index] ?? "");
      });
      await match.handler(context);
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(response, error.status, { error: error.message, code: error.code });
      } else {
        console.error("[auth] unhandled", error);
        sendJson(response, 500, { error: "Something went wrong on the server.", code: "internal" });
      }
    }
  });

  return {
    server,
    db,
    config,
    listen(): Promise<number> {
      return new Promise((resolve) => {
        server.listen(config.port, config.host, () => {
          const address = server.address();
          const port = typeof address === "object" && address ? address.port : config.port;
          console.log(`[auth] listening on http://${config.host}:${port} (data ${config.dataDir})`);
          resolve(port);
        });
      });
    },
    close(): Promise<void> {
      return new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      });
    },
  };
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) {
  const app = createAuthServer();
  await app.listen();
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      void app.close().then(() => process.exit(0));
    });
  }
}
