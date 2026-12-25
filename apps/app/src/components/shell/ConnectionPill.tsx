import { useEffect, useRef, useState } from "react";
import type { Room } from "../../lib/room";
import { describeLink, probeWebsocket, relayAddress, roomMode, serviceAddress, type LinkHealth } from "../../lib/link";
import { Button } from "../ui";

interface Props {
  room: Room;
  peers: number;
}

/**
 * The one place that says whether this board is shared or local, with the reason and the fix.
 *
 * A quiet dot when it is fine, a loud pill when it is not, because "offline" in small grey text is
 * how a person ends up drawing for an hour into a board nobody else can see.
 */
export function ConnectionPill({ room, peers }: Props) {
  const [health, setHealth] = useState<LinkHealth | null>(null);
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  const check = async () => {
    setChecking(true);
    const mode = roomMode(room);
    const relay = relayAddress();
    const service = serviceAddress(room);
    const relayOk = relay ? await probeWebsocket(relay) : false;
    let serviceOk = false;
    if (service) {
      try {
        const response = await fetch(`${service}/health`, { signal: AbortSignal.timeout(2500) });
        serviceOk = response.ok;
      } catch {
        serviceOk = false;
      }
    }
    setHealth(describeLink({ mode, peers, relayOk, relayUrl: relay, serviceOk, serviceUrl: service }));
    setChecking(false);
  };

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), 20000);
    return () => window.clearInterval(timer);
    // peers changing is what makes "live" flip to a count, so it belongs here
  }, [room, peers]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const state = health?.state ?? "waiting";
  const short =
    state === "live" ? (health?.peers ? `Live · ${health.peers}` : "Live") : state === "waiting" ? "Waiting" : "Local only";

  return (
    <div className="link-wrap" ref={wrap}>
      <button
        className={`link-pill is-${state}`}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={health?.headline ?? "Checking the connection"}
      >
        <span className="link-dot" aria-hidden="true" />
        {short}
      </button>
      {open && (
        <div className="link-pop" role="dialog" aria-label="Connection">
          <h3>{health?.headline ?? "Checking…"}</h3>
          {health?.problem ? <p className="link-problem">{health.problem}</p> : null}
          {health?.fix ? <code className="link-fix">{health.fix}</code> : null}
          <p className="link-detail">
            {health?.mode === "studio" ? "Saved on the server" : "Peer-to-peer room"} · {peers} other {peers === 1 ? "person" : "people"} here
          </p>
          <Button variant="ghost" onClick={() => void check()} disabled={checking}>
            {checking ? "Checking…" : "Check again"}
          </Button>
        </div>
      )}
    </div>
  );
}
