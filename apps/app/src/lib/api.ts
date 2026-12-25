/**
 * The client for the auth service. Every call goes to the app's own origin under /api, so the session
 * cookie is same-site and never travels through a third-party host.
 */

export interface ApiUser {
  id: string;
  email: string;
  name: string;
  cursorColour: string;
  createdAt: string;
}

export interface ApiWorkspace {
  id: string;
  name: string;
  slug: string;
  role: "owner" | "member";
  memberCount: number;
  canvasCount: number;
  createdBy: string;
  createdAt: string;
}

export interface ApiCanvas {
  id: string;
  workspaceId: string;
  name: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiMember {
  id: string;
  name: string;
  email: string;
  role: "owner" | "member";
  createdAt: string;
}

export interface SessionPayload {
  user: ApiUser;
  workspaces: ApiWorkspace[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "The server did not answer. Check that it is running, then try again.", "network");
  }
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    if (text) data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // A proxy answering for a service that is restarting sends HTML; the status still tells the story.
    if (response.ok) throw new ApiError(response.status, "The server sent an answer this page could not read.", "bad-response");
  }
  if (!response.ok) {
    throw new ApiError(response.status, typeof data.error === "string" ? data.error : "Something went wrong.", typeof data.code === "string" ? data.code : "error");
  }
  return data as T;
}

export const api = {
  me: () => request<SessionPayload>("GET", "/api/auth/me"),
  signup: (input: { email: string; name: string; password: string; invite?: string; workspaceName?: string }) => request<SessionPayload>("POST", "/api/auth/signup", input),
  login: (input: { email: string; password: string }) => request<SessionPayload>("POST", "/api/auth/login", input),
  logout: () => request<{ ok: boolean }>("POST", "/api/auth/logout", {}),
  updateAccount: (input: { name?: string; cursorColour?: string }) => request<{ user: ApiUser }>("PATCH", "/api/account", input),
  changePassword: (input: { current: string; next: string }) => request<{ ok: boolean }>("POST", "/api/auth/password", input),

  workspace: (id: string) => request<{ workspace: ApiWorkspace; members: ApiMember[]; invites: Array<{ id: string; createdAt: string; expiresAt: string; usedAt: string | null }> }>("GET", `/api/workspaces/${id}`),
  createWorkspace: (name: string) => request<{ workspace: ApiWorkspace }>("POST", "/api/workspaces", { name }),
  renameWorkspace: (id: string, name: string) => request<{ workspace: ApiWorkspace }>("PATCH", `/api/workspaces/${id}`, { name }),
  deleteWorkspace: (id: string, confirm: string) => request<{ ok: boolean }>("DELETE", `/api/workspaces/${id}`, { confirm }),
  setMemberRole: (workspaceId: string, userId: string, role: "owner" | "member") => request<{ members: ApiMember[] }>("PATCH", `/api/workspaces/${workspaceId}/members/${userId}`, { role }),
  removeMember: (workspaceId: string, userId: string) => request<{ members: ApiMember[] }>("DELETE", `/api/workspaces/${workspaceId}/members/${userId}`),
  resetMemberPassword: (workspaceId: string, userId: string, password: string) => request<{ ok: boolean }>("POST", `/api/workspaces/${workspaceId}/members/${userId}/password`, { password }),

  createInvite: (workspaceId: string) => request<{ token: string; url: string; expiresAt: string }>("POST", `/api/workspaces/${workspaceId}/invites`, {}),
  acceptInvite: (token: string) => request<{ workspace: ApiWorkspace }>("POST", `/api/invites/${token}/accept`, {}),
  invite: (token: string) => request<{ workspaceName: string; workspaceSlug: string; invitedBy: string; expiresAt: string; used: boolean; expired: boolean }>("GET", `/api/invites/${token}`),

  canvas: (id: string) => request<{ canvas: ApiCanvas; workspace: ApiWorkspace; role: "owner" | "member" }>("GET", `/api/canvases/${id}`),
  canvases: (workspaceId: string) => request<{ canvases: ApiCanvas[] }>("GET", `/api/workspaces/${workspaceId}/canvases`),
  createCanvas: (workspaceId: string, name: string) => request<{ canvas: ApiCanvas }>("POST", `/api/workspaces/${workspaceId}/canvases`, { name }),
  renameCanvas: (id: string, name: string) => request<{ canvas: ApiCanvas }>("PATCH", `/api/canvases/${id}`, { name }),
  deleteCanvas: (id: string) => request<{ ok: boolean }>("DELETE", `/api/canvases/${id}`),
};

/** The presence colour a person was given at sign-up, as a CSS value. */
export function cursorColour(user: { cursorColour: string } | null | undefined): string {
  const name = user?.cursorColour ?? "presence-6";
  return /^presence-[1-8]$/.test(name) ? `var(--${name})` : "var(--presence-6)";
}
