<div align="center">

# CollabBoard

**One link makes a live board.**
A peer to peer collaborative whiteboard. No accounts. No server holding your data. Works offline.

[Landing page](https://collabboard.baladev.me/) . [Architecture](docs/ARCHITECTURE.md) . [Contributing](CONTRIBUTING.md)

![Board view](docs/screenshots/board.png)

</div>

## Why I built it

I wanted to learn how real-time collaboration works under the hood: CRDTs, peer to peer networking, and what happens when two people edit while offline. Instead of reading about it, I built a whiteboard where the hard parts are the point. Open a link, start drawing, and everyone in the room sees it live, with no sign-up and no database in the middle.

## Features

- **Live whiteboard.** Pen, rectangle, ellipse, text and eraser. Pan, zoom, undo and redo.
- **Live presence.** Named, colored cursors for everyone in the room.
- **Shared notes.** One page that everyone edits together.
- **Project planning.** The Plan tab works like the tools dev teams use, and stays simple enough for a class project.
  - Task cards with priority (P0 to P3), labels, story points, an assignee picked from the people in the room, and a subtask checklist.
  - Board view (To do / Doing / Done, drag to move), list view, and a backlog with sprints that have start and end dates.
  - Milestones on a simple timeline, with progress from the tasks linked to them.
  - Search, plus filters for assignee, label, priority and sprint. Due badges read overdue, due today or due tomorrow.
  - Turn any line in the notes into a task. Everything syncs live and works offline like the rest of the app.
- **Solo or team.** Plan your own project in a room only you have, or press Invite and send the link to your team. No accounts for anyone. A new room offers a one-click starter plan.
- **Export.** Save the board as PNG or PDF.
- **Offline first.** Edits are saved in your browser and merge when you reconnect.
- **Private by design.** Board data goes browser to browser. The key to the room lives in the link and never reaches a server.
- **Self-hostable.** A static site plus a small signaling relay you run yourself. Docker files included.

## Screenshots

| Board | Plan |
| --- | --- |
| ![Board](docs/screenshots/board.png) | ![Plan](docs/screenshots/plan.png) |
| ![Planning board](docs/screenshots/plan-board.png) | ![Sprints](docs/screenshots/plan-sprints.png) |
| ![Timeline](docs/screenshots/plan-timeline.png) | |

## How it works

```
Browser A <==== WebRTC (board data goes direct) ====> Browser B
    \                                                   /
     \__ encrypted handshake __ Signaling relay __ ____/
```

The app is built on [Yjs](https://yjs.dev), a CRDT library, so edits merge without conflicts. [y-webrtc](https://github.com/yjs/y-webrtc) connects browsers directly, and [y-indexeddb](https://github.com/yjs/y-indexeddb) keeps a local copy for offline use. A small relay helps browsers find each other and then steps aside. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Stack:** Vite, React, TypeScript, Yjs, y-webrtc, y-indexeddb, a Node WebSocket relay.

## Run it locally

You need Node.js 20 or newer.

```bash
git clone https://github.com/balasaravanank/CollabBoard.git
cd CollabBoard

npm install
npm install --prefix server
cp .env.example .env

npm run signaling   # terminal 1: the relay on ws://localhost:4444
npm run dev         # terminal 2: the app, usually http://localhost:5173
```

Open the app in two browser windows (use "Copy invite link" in the first). Draw in one and watch the other.

## Self-host with Docker

```bash
docker compose up --build
```

Open http://localhost:8080. To serve other people, give the app your public relay address when you build it:

```bash
VITE_SIGNALING_URL=wss://signal.example.com docker compose up --build -d
```

Put the relay behind HTTPS (so it is `wss://`) when the app itself is served over HTTPS. Browsers block plain `ws://` from secure pages.

### Strict networks

Campus wifi and some corporate networks block direct peer connections. Run a TURN server such as [coturn](https://github.com/coturn/coturn) and pass it in:

```bash
VITE_ICE_SERVERS='[{"urls":"turn:turn.example.com:3478","username":"user","credential":"secret"}]'
```

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_SIGNALING_URL` | `ws://localhost:4444` | Relay address. Comma-separate several. |
| `VITE_ICE_SERVERS` | none | STUN/TURN servers as JSON. |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server. |
| `npm run build` | Type-check and build to `dist/`. |
| `npm run typecheck` | Type-check only. |
| `npm run signaling` | Start the signaling relay. |

## Roadmap

- Drag tasks between sprints in the backlog view
- Turn a sketch on the board into a task
- Hosted one-click deploy flow

## Contributing

Issues and small pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

[MIT](LICENSE) (c) 2026 Bala Saravanan K
