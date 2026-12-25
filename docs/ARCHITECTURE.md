# Architecture: four services, not one program with folders

Milestone one of the split. Today the app is still a single service: the browser talks to the
inference box directly and syncs peer to peer. This document is the target, the boundaries, and
the wire contracts, so the split is a move of code rather than a redesign.

```
                    ┌────────────────────┐
   browser ────────►│  web app (static)  │  apps/app
                    └─────────┬──────────┘
                    wss /sync │ POST /rooms/:id/jobs
                              ▼
                    ┌────────────────────┐        OpenAI-shaped        ┌──────────────┐
                    │    room service    │────── streaming ─────────► │  inference   │
                    │  Yjs doc, queue,   │                            │  llama.cpp   │
                    │  persistence       │ ◄──── Mermaid + records ───┤  (workstation)│
                    └─────────┬──────────┘                            └──────────────┘
                              │ internal HTTP
                              ▼
                    ┌────────────────────┐
                    │   board service    │  parse Mermaid, lay out with ELK,
                    │  geometry + render │  write node and edge records
                    └────────────────────┘
                              ▲
                              │ MCP (JSON-RPC over HTTP)
                    ┌─────────┴──────────┐
                    │   agent gateway    │  claim_task, log_commit, attach,
                    │  MCP tools         │  note, board_context
                    └────────────────────┘
```

## Why these four

- **Web app** owns pixels and the local replica. It can run with no server at all: normal rooms
  stay peer to peer over WebRTC. Nothing about the app requires the other three.
- **Room service** owns the document: the authoritative Yjs state, persistence, presence, and the
  diagram job queue. The board stays up when the workstation is off; only the AI features stop.
- **Board service** owns geometry. Parsing and layout happen once, server-side, so every client
  sees the same picture, a phone does not spend its battery on ELK, and two people never disagree
  about where a node sits. It also renders thumbnails for the conversation list and PNG/PDF export.
- **Agent gateway** owns the agent-facing protocol. It is a real MCP server, so another person's
  agent attaches over the protocol rather than through a bespoke endpoint. It holds no state of
  its own: every tool call becomes a write to the room service.

## Wire contracts

All bodies are JSON. Every service exposes `GET /health` returning `{ok: true, version}`.

### Web app to room service

- `wss /sync/:roomId?token=…` — the Yjs sync protocol: binary updates both ways, plus awareness
  (presence and cursors). Unchanged from what y-websocket speaks, so the client library is the
  same one the app uses today.
- `GET /rooms/:roomId/state` — `{update: base64 Yjs update}`. One snapshot to open a room fast.
- `POST /rooms/:roomId/jobs` — `{kind: "diagram", canvasId, prompt, by, maxTokens}` returns
  `{jobId}`. The queue runs one job per room at a time.
- `GET /rooms/:roomId/jobs/:jobId` — server-sent events: `{status}`, `{delta}`, `{step}`,
  `{done, nodes, edges}` or `{error}`. The app already renders steps and deltas, so this maps
  onto the existing thread UI one to one.

### Room service to inference

- `POST /v1/chat/completions` with `stream: true`, the same request shape the app sends today.
  Swapping llama.cpp for another OpenAI-compatible server changes nothing else.

### Room service to board service

- `POST /render` — `{canvasId, mermaid, final}` returns `{nodes, edges}` with geometry applied.
  Called once per parsed statement while a stream is open, and once more with `final: true`.
- `GET /canvas/:canvasId.svg` and `.png` — a rendered preview, used by the conversation list.

### Agent gateway (MCP)

Transport: MCP over HTTP with JSON-RPC 2.0, one endpoint `POST /mcp`, authenticated by a per-person
token in `Authorization`. Tools:

| Tool | Arguments | What it does |
| --- | --- | --- |
| `claim_task` | `{taskId, agent}` | Takes a Plan task, sets the owner, returns the task |
| `log_commit` | `{taskId, sha, message, branch}` | Records a commit against a claimed task; no claim means the unattributed column |
| `attach` | `{taskId, name, url}` | Attaches a link or file reference to a task |
| `note` | `{taskId, text}` | Appends a line to the task's thread |
| `board_context` | `{}` | Returns the canvas, its tasks, open claims, and how many commits are unattributed |

Resource: `board://room/<roomId>/canvas/<canvasId>` returns the current diagram as text, so an
agent can read the board before writing to it.

The git hook is a two-line `post-commit` that reads the branch's claimed task and calls
`log_commit`. It talks to the gateway over the same MCP endpoint, not a private route.

## Compose

`docker-compose.yml` brings up `app`, `room`, `board`, `gateway` on one network, and `inference`
under an optional profile because it needs the GPU and a mounted model file:

```bash
docker compose up -d              # the four services, no model
docker compose --profile ai up -d # adds llama.cpp
```

One command, and the board is up whether or not the workstation is.

## What runs today

- `apps/app`: the shell, the Studio thread, the diagram pipeline, and the peer-to-peer board.
- `services/room`: the Yjs document over `wss /sync/:roomId`, persistence to disk with a snapshot
  and a log, `GET /rooms/:id/state`, `POST /rooms/:id/jobs`, and `GET /rooms/:id/jobs/:jobId` as
  server-sent events. One job per room at a time. Verified by its own test: two clients sync
  through it, a job draws a diagram into the room, the other client receives the nodes, and the
  room is on disk afterwards.
- `services/board`: `POST /render` parses the Mermaid and lays it out with ELK, `GET
  /canvas/:id.svg` renders the preview the conversation list shows, `GET /health` reports the
  canvases it holds and how long the last layout took.
- `services/signaling`: the relay.
- `docker-compose.yml` builds the four and can add llama.cpp under the `ai` profile. Docker itself
  was not available where this was built, so the images are written but not yet run.

The thread now goes through the job endpoint when a room service is configured: the page posts the
job, watches the stream, and the drawing survives the tab closing. With no service the page falls
back to drawing locally and says so in the step line.

Done since: the agent gateway (MCP over HTTP with per-agent tokens, claims, commits, unattributed
work and stale claims, with an end-to-end test), the provider picker with keys held server-side and
per person, and the compose deployment with the tunnel.

Left: the panel on the board that shows the gateway's claims and commits, the git hook, and the
llama.cpp scripts with the workstation probe.
