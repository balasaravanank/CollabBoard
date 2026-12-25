import { useEffect, useRef } from "react";
import type { Peer, UserInfo } from "../../lib/types";
import { initials } from "../../lib/identity";

interface Props {
  orgName: string;
  user: UserInfo;
  peers: Peer[];
  connected: boolean;
  onInvite: () => void;
  onSettings: () => void;
  onLeave: () => void;
  onClose: () => void;
}

/** The account menu on the avatar: workspace, who you are, invite, settings, leave. */
export function AccountMenu({ orgName, user, peers, connected, onInvite, onSettings, onLeave, onClose }: Props) {
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!card.current?.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="account-menu" ref={card} role="menu">
      <div className="account-head">
        <span className="account-mark" style={{ background: user.color }}>
          {initials(user.name)}
        </span>
        <div className="account-head-text">
          <span className="account-org">{orgName || "This room"}</span>
          <span className="account-status">
            {connected ? "Shared room" : "Local only"} · {peers.length + 1} {peers.length === 0 ? "person" : "people"}
          </span>
        </div>
      </div>

      <button className="account-primary" role="menuitem" onClick={onInvite}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Invite people
      </button>

      <div className="account-group">
        <span className="account-label">Current account</span>
        <div className="account-person">
          <span className="account-avatar" style={{ background: user.color }}>
            {initials(user.name)}
          </span>
          <div>
            <span className="account-name">{user.name}</span>
            <span className="account-note">This browser, no account needed</span>
          </div>
        </div>
      </div>

      <div className="account-group">
        <button className="account-item" role="menuitem" onClick={onSettings}>
          Settings
        </button>
        <button className="account-item" role="menuitem" onClick={onLeave}>
          Leave this room
        </button>
      </div>
    </div>
  );
}
