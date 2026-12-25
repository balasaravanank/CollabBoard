import { useEffect, useRef, useState } from "react";
import type { Peer, UserInfo } from "../lib/types";
import type { RoomMode } from "../lib/room";
import { initials, saveName } from "../lib/identity";

export type View = "board" | "notes" | "plan";

interface Props {
  view: View;
  onView: (v: View) => void;
  user: UserInfo;
  onRename: (name: string) => void;
  peers: Peer[];
  connected: boolean;
  mode: RoomMode;
  onMode: (mode: RoomMode) => void;
  studioOpen: boolean;
  onOpenStudio: () => void;
  onExportPng: () => void;
  onExportPdf: () => void;
  onCopied: () => void;
}

const TABS: { id: View; label: string }[] = [
  { id: "board", label: "Board" },
  { id: "notes", label: "Notes" },
  { id: "plan", label: "Plan" },
];

export function Header({
  view,
  onView,
  user,
  onRename,
  peers,
  connected,
  mode,
  onMode,
  studioOpen,
  onOpenStudio,
  onExportPng,
  onExportPdf,
  onCopied,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menuOpen]);

  const copyLink = async () => {
    await navigator.clipboard.writeText(window.location.href);
    onCopied();
  };

  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="28" height="28">
            <rect width="64" height="64" rx="16" fill="#2f6bff" />
            <path d="M18 42 L28 20 L36 36 L46 22" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <strong>CollabBoard</strong>
      </div>

      <nav className="tabs" aria-label="Views">
        {TABS.map((t) => (
          <button key={t.id} className={view === t.id ? "active" : ""} aria-current={view === t.id} onClick={() => onView(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      <div className="topbar-right">
        <div className="mode-switch" role="group" aria-label="Room mode">
          <button
            className={mode === "normal" ? "active" : ""}
            aria-pressed={mode === "normal"}
            title="Peer to peer. Nothing leaves your browsers."
            onClick={() => onMode("normal")}
          >
            Normal
          </button>
          <button
            className={mode === "studio" ? "active" : ""}
            aria-pressed={mode === "studio"}
            title="Adds the diagram panel and the inference box."
            onClick={() => onMode("studio")}
          >
            Studio
          </button>
        </div>
        {mode === "studio" && !studioOpen && (
          <button className="btn" onClick={onOpenStudio}>
            Open studio
          </button>
        )}
        <span className={`status ${connected ? "on" : "off"}`} title={connected ? "Connected to a signaling relay" : "Offline. Your edits are saved here and merge later."}>
          <i /> {connected ? "Live" : "Offline"}
        </span>

        <div className="avatars" aria-label={`${peers.length + 1} people in this room`}>
          {peers.slice(0, 4).map((p) => (
            <span key={p.clientId} className="avatar" style={{ background: p.user.color }} title={p.user.name}>
              {initials(p.user.name)}
            </span>
          ))}
          {peers.length > 4 && <span className="avatar more">+{peers.length - 4}</span>}
          <span className="avatar me" style={{ background: user.color }} title={`${user.name} (you)`}>
            {initials(user.name)}
          </span>
        </div>

        <input
          className="name-input"
          value={user.name}
          maxLength={24}
          aria-label="Your display name"
          onChange={(e) => onRename(e.target.value)}
          onBlur={(e) => {
            const clean = e.target.value.trim() || user.name;
            saveName(clean);
            onRename(clean);
          }}
        />

        <div className="menu" ref={menuRef}>
          <button className="btn" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen}>
            Export
          </button>
          {menuOpen && (
            <div className="menu-pop" role="menu">
              <button
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onExportPng();
                }}
              >
                Board as PNG
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onExportPdf();
                }}
              >
                Board as PDF
              </button>
            </div>
          )}
        </div>

        <button className="btn primary" onClick={() => void copyLink()}>
          Copy invite link
        </button>
      </div>
    </header>
  );
}
