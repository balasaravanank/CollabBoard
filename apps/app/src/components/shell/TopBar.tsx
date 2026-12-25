/**
 * The app header: navigation on the left, the working actions in the middle, people on the right.
 *
 * Every control here is a primitive, so the header has one button style, one round mark button and one
 * search field, the same as the rest of the app.
 */
import type { ReactNode } from "react";
import { Avatar, Button, IconButton, Input } from "../ui";
import type { Peer, UserInfo } from "../../lib/types";

interface Props {
  peers: Peer[];
  user: UserInfo;
  query: string;
  onQuery: (value: string) => void;
  onHome: () => void;
  onToggleSidebar: () => void;
  onAddProject: () => void;
  onProjectSettings: () => void;
  onSettings: () => void;
  onPlus: () => void;
  plusOpen: boolean;
  connection?: ReactNode;
  account?: ReactNode;
}

export function TopBar({ peers, user, query, onQuery, onHome, onToggleSidebar, onAddProject, onProjectSettings, onSettings, onPlus, plusOpen, connection, account }: Props) {
  const people = [...peers.map((peer) => peer.user), user];
  return (
    <div className="shell-top">
      <div className="shell-top-left">
        <IconButton
          label="Toggle the sidebar"
          onClick={onToggleSidebar}
          icon={
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="3" />
              <path d="M9 5v14" />
            </svg>
          }
        />
        <IconButton
          label="Home"
          onClick={onHome}
          icon={
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M4 11l8-7 8 7v8a2 2 0 0 1-2 2h-4v-6h-4v6H6a2 2 0 0 1-2-2z" />
            </svg>
          }
        />
      </div>

      <div className="shell-top-pill">
        <Button variant="ghost" size="sm" onClick={onAddProject} leadingIcon={<span aria-hidden="true">+</span>}>
          Add project
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onProjectSettings}
          leadingIcon={
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="10" cy="17" r="2" />
            </svg>
          }
        >
          Project settings
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onSettings}
          leadingIcon={
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <circle cx="12" cy="12" r="3.2" />
              <path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7" />
            </svg>
          }
        >
          Settings
        </Button>
        <Input size="sm" value={query} placeholder="Search" aria-label="Search conversations and canvases" onChange={(event) => onQuery(event.target.value)} />
      </div>

      <div className="shell-top-right">
        {connection}
        {people.slice(0, 4).map((person, index) => (
          <Avatar key={`${person.name}-${index}`} name={person.name} colour={person.color} size="sm" />
        ))}
        {account}
        <Button variant="primary" size="sm" onClick={onPlus} aria-haspopup="menu" aria-expanded={plusOpen} leadingIcon={<span aria-hidden="true">+</span>}>
          New
        </Button>
      </div>
    </div>
  );
}
