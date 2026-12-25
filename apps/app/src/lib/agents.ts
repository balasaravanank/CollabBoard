/**
 * The agent panel's data, from the room service.
 *
 * The browser never holds an MCP token. The room service asks the gateway with its own token and
 * hands back only the context, so an attached agent's identity cannot be spent from a page.
 */
import { roomServiceHttpUrl } from "./room";
import { ownerHeaders } from "./owner";

export interface AgentClaim {
  taskId: string;
  agent: string;
  at: number;
  commits: number;
  added: number;
  removed: number;
}

export interface AgentStaleClaim {
  taskId: string;
  agent: string;
  since: number;
}

export interface AgentCommit {
  sha: string;
  agent: string;
  message: string;
  taskId?: string;
  added: number;
  removed: number;
  at: number;
  attributed: boolean;
}

export interface AgentContext {
  canvases?: Array<{ id: string; name?: string }>;
  tasks?: Array<{ id: string; title?: string }>;
  claims?: AgentClaim[];
  staleClaims?: AgentStaleClaim[];
  unattributedCommits?: number;
  recentCommits?: AgentCommit[];
}

export type AgentResult =
  | { state: "unconfigured"; reason: string }
  | { state: "down"; reason: string }
  | { state: "ready"; context: AgentContext };

export async function fetchAgents(roomId: string): Promise<AgentResult> {
  const base = roomServiceHttpUrl();
  if (!base) return { state: "unconfigured", reason: "No room service is configured, so no agents can attach." };
  try {
    const response = await fetch(`${base}/rooms/${encodeURIComponent(roomId)}/agents`, { headers: ownerHeaders() });
    if (!response.ok) return { state: "down", reason: `The room service answered ${response.status}.` };
    const body = (await response.json()) as {
      configured?: boolean;
      ok?: boolean;
      reason?: string;
      context?: AgentContext | null;
    };
    if (!body.configured) return { state: "unconfigured", reason: body.reason ?? "No agent gateway is configured." };
    if (!body.ok || !body.context) return { state: "down", reason: body.reason ?? "The gateway did not answer." };
    return { state: "ready", context: body.context };
  } catch {
    return { state: "down", reason: "Could not reach the room service." };
  }
}
