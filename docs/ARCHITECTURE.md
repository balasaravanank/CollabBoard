# Architecture

CollabBoard has two parts: a static web app and a tiny signaling relay.

```
 Browser A                                          Browser B
 +-------------------------+                        +-------------------------+
 | React UI                |                        | React UI                |
 | Yjs document            |<====== WebRTC ========>| Yjs document            |
 |  shapes / tasks / notes |   (data goes direct)   |  shapes / tasks / notes |
 | IndexedDB (offline copy)|                        | IndexedDB (offline copy)|
 +------------+------------+                        +------------+------------+
              |  encrypted handshake only                          |
              +----------------->  Signaling relay  <--------------+
                                   (WebSocket, stores nothing)
```

## Why this shape

- **No server holds your data.** Board content moves browser to browser over WebRTC data channels.
- **Signaling is only matchmaking.** Two browsers cannot find each other without help, so they swap WebRTC handshakes through a relay. After that the relay is out of the loop.
- **The invite link carries the key.** The URL looks like `/#r=<room>&k=<key>`. The part after `#` never goes to any server. `k` encrypts the handshake messages, so the relay can route them without reading them.
- **Offline first.** Every edit is saved in IndexedDB. If you go offline, you keep working. When peers reconnect, Yjs merges the changes with no conflicts to resolve by hand.

## Data model (one Yjs document per room)

| Name | Type | Contents |
| --- | --- | --- |
| `shapes` | `Y.Map<Shape>` | Pen strokes, rectangles, ellipses, text. Keyed by id. |
| `tasks` | `Y.Map<Task>` | Task cards: title, assignee (`owner`), due date, status, priority, labels, story points, subtasks, sprint and milestone ids. |
| `sprints` | `Y.Map<Sprint>` | Sprints with a name and start and end dates. A task with no sprint is in the backlog. |
| `milestones` | `Y.Map<Milestone>` | Milestones with a target date and a reached flag. |
| `meta` | `Y.Map<string>` | Small shared settings. Currently the project name. |
| `notes` | `Y.Text` | The shared notes page. |

Shapes and tasks are plain JSON values. Changing one writes a whole new value under the same key, so two people editing the same item resolve last-writer-wins per item, while edits to different items never conflict. Notes use `Y.Text`, which merges character level edits.

Presence (names, colors, live cursors) travels through the Yjs awareness protocol. It is never saved.

## Source map

| Path | Role |
| --- | --- |
| `src/lib/room.ts` | Creates the Yjs doc, WebRTC provider, IndexedDB persistence and undo manager. |
| `src/lib/types.ts` | The shared data model. |
| `src/lib/draw.ts` | Drawing, bounding boxes and hit testing for shapes. |
| `src/lib/export.ts` | Board to PNG and PDF. |
| `src/lib/usePeers.ts` | React hooks for presence and connection status. |
| `src/components/Board.tsx` | Canvas, tools, pan and zoom, remote cursors. |
| `src/components/Notes.tsx` | Shared notes, make-task action. |
| `src/lib/plan.ts` | Planning hooks, writers, filters and date labels. Fills defaults so older tasks still load. |
| `src/lib/starter.ts` | The one-click starter plan for a new room. |
| `src/components/Plan.tsx` | The planning workspace: view switcher, filters, board lanes. |
| `src/components/plan/` | Board card, task detail panel, list view, backlog and sprints view, timeline view, toolbar and badges. |
| `server/signaling.mjs` | The signaling relay. |

## Limits

- Peer to peer needs the network to allow it. Strict networks may need a TURN server. Set `VITE_ICE_SERVERS`.
- With no peers online, a new device sees an empty board until someone with the data joins. Data lives on participants' devices, not on a server.
- Undo covers the board only, not notes or tasks.
