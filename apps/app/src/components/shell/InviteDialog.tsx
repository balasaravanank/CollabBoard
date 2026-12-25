import { useEffect, useState } from "react";
import { Button, Input } from "../ui";
import { startFreshRoom } from "../../lib/room";
import type { Peer, UserInfo } from "../../lib/types";
import { initials } from "../../lib/identity";

interface Props {
  roomName: string;
  user: UserInfo;
  peers: Peer[];
  onClose: () => void;
}

/** The invite surface: the link, who is here, and what the link actually means. */
export function InviteDialog({ roomName, user, peers, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const link = window.location.href;
  const people = [user, ...peers.map((peer) => peer.user)];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="sheet-backdrop" role="presentation" onClick={onClose}>
      <div className="invite-card" role="dialog" aria-label="Invite people" onClick={(event) => event.stopPropagation()}>
        <header className="invite-head">
          <h2>Invite to {roomName || "this room"}</h2>
          <p>Send this link to the people you are working with. It opens straight onto this board.</p>
        </header>

        <div className="invite-link-row">
          <Input value={link} readOnly onFocus={(event) => event.currentTarget.select()} aria-label="Canvas link" />
          <Button variant="primary" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>

        <section className="invite-section">
          <h3>
            In this room now · {people.length}
          </h3>
          <div className="invite-people">
            {people.map((person, index) => (
              <span key={`${person.name}-${index}`} className="invite-person">
                <span className="avatar-chip" style={{ background: person.color }}>
                  {initials(person.name)}
                </span>
                {person.name}
                {index === 0 ? <span className="invite-you">you</span> : null}
              </span>
            ))}
          </div>
        </section>

        <p className="invite-warning">
          This link opens the canvas for anyone who is signed in to this workspace. An owner adds people from Members, and can remove them
          again; the link itself carries no access on its own.
        </p>

        <section className="invite-section">
          <h3>Cut people off</h3>
          {confirming ? (
            <div className="invite-confirm">
              <p>
                A fresh link makes a new, empty room on this device. Everyone holding the old link keeps the old board and cannot reach
                the new one. Nothing is deleted from their copy.
              </p>
              <div className="invite-confirm-actions">
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  Keep this link
                </Button>
                <Button variant="danger" onClick={startFreshRoom}>
                  Start a fresh link
                </Button>
              </div>
            </div>
          ) : (
            <>
              <p className="invite-hint">If the link has gone further than you meant, start a fresh one.</p>
              <Button variant="ghost" onClick={() => setConfirming(true)}>
                Start a fresh link
              </Button>
            </>
          )}
        </section>

        <footer className="invite-footer">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </footer>
      </div>
    </div>
  );
}
