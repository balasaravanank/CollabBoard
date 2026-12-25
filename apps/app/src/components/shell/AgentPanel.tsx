import { useEffect, useState } from "react";
import type { Room } from "../../lib/room";
import { fetchAgents, type AgentResult } from "../../lib/agents";
import { Button } from "../ui";

interface Props {
  room: Room;
}

/** Attached agents, their claims, commits with plus and minus, and the work nobody claimed. */
export function AgentPanel({ room }: Props) {
  const [result, setResult] = useState<AgentResult | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void fetchAgents(room.id).then((next) => {
      if (live) setResult(next);
    });
    return () => {
      live = false;
    };
  }, [room.id, tick]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 10000);
    return () => window.clearInterval(timer);
  }, []);

  if (!result) return <p className="agent-empty">Checking for attached agents…</p>;
  if (result.state === "unconfigured") return <p className="agent-empty">{result.reason}</p>;
  if (result.state === "down") {
    return (
      <div className="agent-empty">
        <p>The agent gateway is not answering.</p>
        <p className="agent-reason">{result.reason}</p>
        <Button variant="ghost" onClick={() => setTick((value) => value + 1)}>
          Try again
        </Button>
      </div>
    );
  }

  const { context } = result;
  const claims = context.claims ?? [];
  const commits = context.recentCommits ?? [];
  const stale = context.staleClaims ?? [];
  const unattributed = commits.filter((commit) => !commit.attributed);
  const agents = [...new Set([...claims.map((claim) => claim.agent), ...commits.map((commit) => commit.agent)])];

  return (
    <div className="agent-panel">
      {agents.length === 0 && claims.length === 0 && commits.length === 0 ? (
        <p className="agent-empty">
          No agent has attached yet. Add this gateway to a coding agent with a token from the room's AGENT_TOKENS.
        </p>
      ) : null}

      <section>
        <h3>Attached</h3>
        {agents.length === 0 ? (
          <p className="agent-empty">None.</p>
        ) : (
          agents.map((agent) => (
            <div key={agent} className="agent-row">
              <span className="agent-name">{agent}</span>
              <span className="agent-meta">{claims.filter((claim) => claim.agent === agent).length} claimed</span>
            </div>
          ))
        )}
      </section>

      <section>
        <h3>Claims</h3>
        {claims.length === 0 ? (
          <p className="agent-empty">No task is claimed.</p>
        ) : (
          claims.map((claim) => {
            const added = claim.added;
            const removed = claim.removed;
            const isStale = stale.some((entry) => entry.taskId === claim.taskId && entry.agent === claim.agent);
            return (
              <div key={`${claim.agent}-${claim.taskId}`} className="agent-claim">
                <span className="agent-name">{claim.taskId}</span>
                <span className="agent-meta">
                  {claim.agent} · {claim.commits} commit{claim.commits === 1 ? "" : "s"}
                </span>
                <span className="agent-diff">
                  <span className="plus">+{added}</span> <span className="minus">−{removed}</span>
                </span>
                {isStale ? <span className="agent-stale">stale: claimed, nothing committed yet</span> : null}
              </div>
            );
          })
        )}
      </section>

      <section>
        <h3>Not attributed</h3>
        {unattributed.length === 0 ? (
          <p className="agent-empty">Every commit names a claimed task.</p>
        ) : (
          unattributed.map((commit) => (
            <div key={commit.sha} className="agent-commit">
              <span className="agent-name">{commit.message}</span>
              <span className="agent-meta">
                {commit.agent} · {commit.sha.slice(0, 7)}
              </span>
              <span className="agent-diff">
                <span className="plus">+{commit.added}</span> <span className="minus">−{commit.removed}</span>
              </span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
