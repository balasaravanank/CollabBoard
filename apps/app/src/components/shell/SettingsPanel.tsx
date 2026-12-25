import { useEffect, useState } from "react";
import type { Room } from "../../lib/room";
import { readEndpoint, roomServiceHttpUrl, setEndpoint } from "../../lib/room";
import { listProviders } from "../../lib/providers";
import { startFreshRoom } from "../../lib/room";
import { forgetRooms } from "../../lib/join";
import { Button, Input } from "../ui";

interface Props {
  room: Room;
  onClose: () => void;
}

/** Settings: only what actually does something. */
export function SettingsPanel({ room, onClose }: Props) {
  const [endpoint, setEndpointDraft] = useState(() => readEndpoint(room));
  const [providers, setProviders] = useState<string>("checking");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void listProviders().then((list) => {
      const connected = list.filter((provider) => provider.connected).map((provider) => provider.label);
      setProviders(connected.join(", ") || "none");
    });
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const leaveRoom = () => {
    if (!window.confirm("Leave this room? A new room starts with an empty board, and this link keeps working for everyone else.")) return;
    startFreshRoom();
  };

  return (
    <div className="sheet-backdrop" role="presentation" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
        <header className="sheet-head">
          <h2>Settings</h2>
          <button className="picker-close" onClick={onClose} aria-label="Close settings">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <section className="sheet-row">
          <h3>Models</h3>
          <p>
            Connected: {providers}. Keys are held by the room service, encrypted at rest; this page never sees them. Change them from
            the model chip in the composer.
          </p>
        </section>

        <section className="sheet-row">
          <h3>Local inference address</h3>
          <div className="key-row">
            <Input
              value={endpoint}
              spellCheck={false}
              onChange={(event) => setEndpointDraft(event.target.value)}
              onBlur={() => setEndpoint(room, endpoint)}
            />
          </div>
          <p>Where llama.cpp runs for this room. Saved with the room, so everyone uses the same box.</p>
        </section>

        <section className="sheet-row">
          <h3>This room</h3>
          <div className="key-row">
            <Input value={window.location.href} readOnly onFocus={(event) => event.currentTarget.select()} />
            <Button variant="ghost" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p>
            Anyone with this link joins the same board and sees the same conversations. Leaving starts a fresh room on this device.
          </p>
          <div className="sheet-actions">
            <Button variant="danger" onClick={leaveRoom}>
              Leave and start a new room
            </Button>
            <Button variant="ghost" onClick={() => {
                forgetRooms();
                window.location.reload();
              }}
          >
              Show the join screen again
            </Button>
          </div>
        </section>

        <section className="sheet-row">
          <h3>Services</h3>
          <ul className="sheet-list">
            <li>Room service: {roomServiceHttpUrl() ?? "not configured, drawing happens in this browser"}</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
