# What to do, step by step

Everything is in this one folder. No git clone, no downloading pieces.

## 1. Install

Open a terminal in this folder and run:

```bash
npm install
```

That is the only install step. Node 20 or newer.

## 2. Start the app

```bash
npm run dev
```

It prints a link, usually `http://localhost:5173`. Open it.

## 3. Start the relay (needed for two browsers on one machine, or for anyone else to join)

In a second terminal, in the same folder:

```bash
npm run signaling
```

Leave it running. One browser still works without it; the relay is only how browsers find each
other.

## 4. Make a diagram

1. The app opens on **Home**. Click **Start a conversation**, or pick a project on the left.
2. The middle column is the conversation. Point it at the model once: click the **Qwen3 4B** chip
   at the bottom right of the composer and put the workstation address in, for example
   `http://192.168.1.20:8080`. Leave it as `http://localhost:8080` if the model runs on this
   machine. It is saved in the room, so nobody has to set it twice.
3. Type one sentence, like "draw the approval flow: request, review, approve, ship", and press
   Enter. The agent's steps appear as they happen, then a card with the artifact and an **Open**
   button.
4. **Open** puts the diagram on the canvas. Drag any node: it stays where you put it.
5. The link in your address bar ends with `#r=…&k=…`. That is the room. Send it to someone and
   they see the same conversation, the same canvas, the same nodes.

## 4b. Optional: run the room service

Studio rooms can keep their document on your VPS instead of only between browsers. In a third
terminal, in this folder:

```bash
npm run room
```

It listens on `:8091` and keeps each room in `data/`. To have the app use it, build the app with
the address:

```bash
VITE_ROOM_URL=http://localhost:8091 npm run build
```

or run everything with `docker compose up -d`. Without it the app still works: a normal room is
peer to peer, and Studio rooms fall back to the browsers talking to each other.

## 5. The three columns

- **Left**: projects. The `+` beside a group adds a canvas to it. `Add Projects` at the top adds a
  project.
- **Middle**: the conversation, or the canvas once you open one. `Conversation` at the top right of
  a canvas goes back.
- **Right**: every conversation in the room, newest first. Click one to reopen it.

## 6. Check it is healthy

```bash
npm test        # the diagram pipeline: 15 tests
npm run build   # typecheck plus production build
```

## If something looks wrong

- **"No answer from the inference box at …"**: the address is wrong, the server is not running, or
  it is not sending CORS headers. Open the address in a browser tab; llama.cpp answers there.
- **"The inference box did not answer within 60s"**: the box is up but the model is not producing.
  Check the llama.cpp terminal.
- **Nodes appear but no arrows**: the model wrote edges the grammar could not read. Bad lines are
  dropped one at a time instead of breaking the diagram; ask again with a shorter sentence.
- **A second browser does not see the diagram**: the relay is not running, or the two browsers are
  on different invite links.

## Not in this build yet

- The board service (server-side layout and previews) and the MCP agent gateway. The room service
  and the compose file are in. `docs/ARCHITECTURE.md` has the boundaries and the wire contracts.
- The MCP tools (`claim_task`, `log_commit`, `attach`, `note`, `board_context`) and the git hook.
- The llama.cpp run and probe scripts for the workstation.
- Subgraph boxes drawn around grouped nodes (they are recorded, not drawn).
