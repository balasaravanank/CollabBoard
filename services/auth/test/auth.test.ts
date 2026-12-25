/**
 * The auth service, end to end over HTTP: sign up, sign in, sessions, invites, roles, canvases and the
 * membership check the relay and the room service depend on.
 *
 *   npm run test -w @collabboard/auth-service
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { get } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createAuthServer } from "../src/server.ts";

const dataDir = mkdtempSync(path.join(tmpdir(), "cb-auth-"));
const app = createAuthServer({ dataDir, port: 0, host: "127.0.0.1", appOrigins: ["http://localhost:5199"], serviceToken: "test-token", inviteBaseUrl: "http://localhost:5199" });
let base = "";
const jar = new Map<string, string>();

before(async () => {
  const port = await app.listen();
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function call(method: string, url: string, body?: unknown, as: string | null = "default", extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: "http://localhost:5199", ...extra };
  const cookie = as ? jar.get(as) : undefined;
  if (cookie) headers.cookie = cookie;
  const response = await fetch(`${base}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie && as) {
    const value = setCookie.split(";")[0];
    if (value.endsWith("=")) jar.delete(as);
    else jar.set(as, value);
  }
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

/** An account with no membership in the owner's first workspace: it comes in through another one. */
async function newcomer(person: { email: string; name: string; password: string }, as: string | null) {
  const door = await call("POST", "/api/workspaces", { name: "Door" }, "owner");
  const invite = await call("POST", `/api/workspaces/${door.body.workspace.id}/invites`, {}, "owner");
  return call("POST", "/api/auth/signup", { ...person, invite: invite.body.token }, as);
}

test("signup creates a person, a workspace and a session cookie", async () => {
  const created = await call("POST", "/api/auth/signup", { email: "bala@example.com", name: "Bala", password: "correct horse 7" }, "owner");
  assert.equal(created.status, 201);
  assert.equal(created.body.user.email, "bala@example.com");
  assert.equal(created.body.workspaces.length, 1);
  assert.equal(created.body.workspaces[0].role, "owner");
  assert.match(created.headers.get("set-cookie") ?? "", /HttpOnly/);
  assert.match(created.headers.get("set-cookie") ?? "", /SameSite=Lax/);
});

test("after the first account, signing up takes an invite", async () => {
  const refused = await call("POST", "/api/auth/signup", { email: "stranger@example.com", name: "Stranger", password: "let me in 1" }, "stranger");
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, "invite-required");
  const login = await call("POST", "/api/auth/login", { email: "stranger@example.com", password: "let me in 1" }, "stranger");
  assert.equal(login.status, 401, "no account was left behind");
});

test("the session cookie is the only thing that identifies the user", async () => {
  const anonymous = await call("GET", "/api/auth/me", undefined, null);
  assert.equal(anonymous.status, 401);
  const signedIn = await call("GET", "/api/auth/me", undefined, "owner");
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.user.name, "Bala");
});

test("a wrong password is refused, and repeated failures are rate limited per account", async () => {
  await newcomer({ email: "target@example.com", name: "Target", password: "target pass 2" }, null);
  const wrong = await call("POST", "/api/auth/login", { email: "target@example.com", password: "nope nope 1" }, null);
  assert.equal(wrong.status, 401);
  let last = 0;
  for (let attempt = 0; attempt < 9; attempt += 1) {
    const response = await call("POST", "/api/auth/login", { email: "target@example.com", password: "nope nope 1" }, null);
    last = response.status;
  }
  assert.equal(last, 429);
  const right = await call("POST", "/api/auth/login", { email: "bala@example.com", password: "correct horse 7" }, null);
  assert.equal(right.status, 200, "another account from the same address is not locked out");
});

test("an invite joins the workspace instead of making an empty one", async () => {
  const me = await call("GET", "/api/auth/me", undefined, "owner");
  const workspaceId = me.body.workspaces[0].id;
  const invite = await call("POST", `/api/workspaces/${workspaceId}/invites`, {}, "owner");
  assert.equal(invite.status, 201);
  assert.match(invite.body.url, /\/invite\//);

  const publicView = await call("GET", `/api/invites/${invite.body.token}`, undefined, null);
  assert.equal(publicView.status, 200);
  assert.equal(publicView.body.workspaceName, me.body.workspaces[0].name);

  const joined = await call("POST", "/api/auth/signup", { email: "friend@example.com", name: "Friend", password: "another pass 9", invite: invite.body.token }, "friend");
  assert.equal(joined.status, 201);
  assert.equal(joined.body.workspaces[0].id, workspaceId);
  assert.equal(joined.body.workspaces[0].role, "member");

  const reused = await call("POST", "/api/auth/signup", { email: "third@example.com", name: "Third", password: "another pass 9", invite: invite.body.token }, "third");
  assert.equal(reused.status, 400);
  assert.equal(reused.body.code, "invite-used");
});

test("a member cannot do an owner's work", async () => {
  const me = await call("GET", "/api/auth/me", undefined, "owner");
  const workspaceId = me.body.workspaces[0].id;
  const renamed = await call("PATCH", `/api/workspaces/${workspaceId}`, { name: "Hijacked" }, "friend");
  assert.equal(renamed.status, 403);
  const ownerRename = await call("PATCH", `/api/workspaces/${workspaceId}`, { name: "Studio" }, "owner");
  assert.equal(ownerRename.status, 200);
  assert.equal(ownerRename.body.workspace.name, "Studio");
});

test("a canvas belongs to a workspace, and the room check agrees with membership", async () => {
  const me = await call("GET", "/api/auth/me", undefined, "owner");
  const workspaceId = me.body.workspaces[0].id;
  const canvas = await call("POST", `/api/workspaces/${workspaceId}/canvases`, { name: "Flow" }, "owner");
  assert.equal(canvas.status, 201);
  const id = canvas.body.canvas.id;

  const allowed = await call("GET", `/api/session/check?canvas=${id}`, undefined, "friend", { "x-collabboard-service-token": "test-token" });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.workspaceId, workspaceId);

  const noService = await call("GET", `/api/session/check?canvas=${id}`, undefined, "friend");
  assert.equal(noService.status, 401);

  const anonymous = await call("GET", `/api/session/check?canvas=${id}`, undefined, null, { "x-collabboard-service-token": "test-token" });
  assert.equal(anonymous.status, 401);

  const outsider = await newcomer({ email: "outsider@example.com", name: "Outsider", password: "outside pass 4" }, "outsider");
  assert.equal(outsider.status, 201);
  const refused = await call("GET", `/api/session/check?canvas=${id}`, undefined, "outsider", { "x-collabboard-service-token": "test-token" });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, "not-a-member");
});

test("a password change ends the other sessions", async () => {
  const first = await call("POST", "/api/auth/login", { email: "bala@example.com", password: "correct horse 7" }, "owner");
  assert.equal(first.status, 200);
  const other = await call("POST", "/api/auth/login", { email: "bala@example.com", password: "correct horse 7" }, "owner2");
  assert.equal(other.status, 200);
  const changed = await call("POST", "/api/auth/password", { current: "correct horse 7", next: "brand new pass 3" }, "owner2");
  assert.equal(changed.status, 200);
  const stillIn = await call("GET", "/api/auth/me", undefined, "owner2");
  assert.equal(stillIn.status, 200);
  const kicked = await call("GET", "/api/auth/me", undefined, "owner");
  assert.equal(kicked.status, 401);
  const fresh = await call("POST", "/api/auth/login", { email: "bala@example.com", password: "brand new pass 3" }, "owner");
  assert.equal(fresh.status, 200);
});

test("logout revokes the session", async () => {
  const out = await call("POST", "/api/auth/logout", {}, "friend");
  assert.equal(out.status, 200);
  const after = await call("GET", "/api/auth/me", undefined, "friend");
  assert.equal(after.status, 401);
});

test("an owner can reset a member's password, because there is no mail server", async () => {
  const me = await call("GET", "/api/auth/me", undefined, "owner");
  const workspaceId = me.body.workspaces[0].id;
  const members = await call("GET", `/api/workspaces/${workspaceId}`, undefined, "owner");
  const friend = members.body.members.find((member: { email: string }) => member.email === "friend@example.com");
  const reset = await call("POST", `/api/workspaces/${workspaceId}/members/${friend.id}/password`, { password: "handed over 5" }, "owner");
  assert.equal(reset.status, 200);
  const login = await call("POST", "/api/auth/login", { email: "friend@example.com", password: "handed over 5" }, "friend");
  assert.equal(login.status, 200);
});

test("the versioned API answers, and describes itself", async () => {
  const index = await call("GET", "/api/v1", undefined, null);
  assert.equal(index.status, 200);
  assert.equal(index.body.version, "v1");
  assert.ok(Array.isArray(index.body.endpoints) && index.body.endpoints.length > 10);

  const spec = await call("GET", "/api/v1/openapi.json", undefined, null);
  assert.equal(spec.status, 200);
  assert.equal(spec.body.openapi, "3.0.3");
  assert.ok(spec.body.paths["/api/v1/workspaces"], "the spec lists workspaces");
  assert.ok(spec.body.paths["/api/v1/canvases/{workspaceId}"], "and canvases");

  // The version is an alias for the same handler, not a second implementation.
  const me = await call("GET", "/api/v1/auth/me", undefined, "owner");
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, "bala@example.com");
});

test("inviting someone who has their own workspace is not a way to set their password", async () => {
  const victim = await newcomer({ email: "victim@example.com", name: "Victim", password: "my own pass 1" }, "victim");
  assert.equal(victim.status, 201);
  const workspaceId = (await call("GET", "/api/auth/me", undefined, "owner")).body.workspaces[0].id;
  const invite = await call("POST", `/api/workspaces/${workspaceId}/invites`, {}, "owner");
  assert.equal((await call("POST", `/api/invites/${invite.body.token}/accept`, {}, "victim")).status, 200);
  const reset = await call("POST", `/api/workspaces/${workspaceId}/members/${victim.body.user.id}/password`, { password: "taken over 1" }, "owner");
  assert.equal(reset.status, 403);
});

test("an address that is not a URL gets an answer instead of ending the process", async () => {
  const status = await new Promise((resolve, reject) => {
    get({ port: new URL(base).port, host: "127.0.0.1", path: "//:99999/../api/health" }, (response) => resolve(response.statusCode)).on("error", reject);
  });
  assert.equal(status, 400);
});
