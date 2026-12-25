# CollabBoard v2

CollabBoard with Doan's interface: projects on the left, a Studio conversation in the middle, past
conversations on the right, and a board underneath it all. Ask for a diagram in a sentence and it
appears on a shared canvas, for everyone in the room, while the model is still writing it.

The base is the CollabBoard repo: React, Vite, TypeScript, Yjs, y-webrtc, y-indexeddb, MIT.

## What works today

- **The shell.** A floating app card on the lavender-to-peach backdrop: project tree with groups
  and counts, a Studio thread with breadcrumbs and a composer, and a Conversations column that
  reopens any past thread.
- **A thread that shows its work.** The person's message is a bubble. Under it the agent's steps
  appear as they happen ("Read the idea · Asked the local model · Parsed the Mermaid · Laid it
  out"), each expandable to the detail. The artifact card follows, with a live status and Open.
- **A real diagram, not a picture.** The model streams Mermaid; each statement is parsed as it
  lands, laid out with ELK, and written into the shared document as node and edge records beside
  the freehand shapes. A second browser in the room sees the same six nodes and five edges.
- **Dragging is an edit, not a screenshot.** A dragged node keeps its place through the next
  layout, so an agent rewriting a label never moves someone's work.
- **Normal rooms stay local.** A room that never asks for a diagram never talks to a server; the
  peer-to-peer board is unchanged. Studio is a choice, made by sending the first message.
- **The freehand board is one kind of canvas**, opened from the tree, with the same pen, shapes,
  text, eraser, undo and export. PNG and PDF export includes the diagrams.

## The services

```
apps/app/            the web app
packages/diagram/    streaming Mermaid to board records: parse, layout, merge
services/signaling/  the relay browsers use to find each other
services/room/       the Yjs document, persistence, and diagram jobs behind a queue
services/board/      server-side parse and layout, SVG previews
services/gateway/    the MCP server other coding agents attach to
services/inference/  llama.cpp, run as a compose service behind the ai profile
```

The room, board and gateway services are real today. The room service holds each room's document over a
websocket, writes it to disk, serves a snapshot, and runs diagram jobs one at a time per room,
streaming steps and deltas back. The board service does the parsing and layout and renders the
preview thumbnails. A Studio room connects to them; a normal room never does. The MCP gateway is real and its end-to-end test passes: a second agent attaches with its own token,
claims a task, logs commits, and the room records which commits belong to the claim and which do not.
The panel that shows this on the board is the piece still to come; `docs/ARCHITECTURE.md` has the wire
contracts.

## Run it on a shared workstation, through Cloudflare Tunnel

If you are about to run this for the first time on a machine that is not yours, read `FIRST-RUN.md`
first. It is the short version: what to fill in, what to check, and what to do when something is
wrong.

This is the path for the HP Z1: Ubuntu, 24 cores, 32 GB, an RTX 5060 Ti treated as 8 GB, Docker
already running someone else's containers, and no sudo. Nothing here needs root, and nothing here
touches a container that is not ours.

### The short version

```bash
cp .env.example .env
# fill in: WEB_PUBLIC_URL, SERVICE_TOKEN and GATEWAY_TOKEN (openssl rand -hex 32 for each),
# and CLOUDFLARE_TUNNEL_TOKEN if you use the tunnel
node scripts/preflight.mjs        # does anything we need already taken?
./scripts/up.sh --tunnel          # start; the preflight runs again first and refuses if a port is busy
./scripts/doctor.sh               # is it actually reachable, and is the tunnel doing its job?
npm ci && npm run e2e:deploy -- https://board.example.com INVITE_LINK   # does sign-up, sharing and saving work on it?
```

Then open your web hostname, not localhost.

### What each service is, and where it listens

Every port is derived from one number in `.env`, `COLLABBOARD_BASE_PORT`, which defaults to 7400:

| Service | Host port | Container port | What it does |
| --- | --- | --- | --- |
| web | base + 0 (7400) | 80 | the app, and the `/config.js` the browser reads at load |
| room | base + 1 (7401) | 8091 | Yjs document over wss, jobs, provider keys, health |
| board | base + 2 (7402) | 8092 | parse, layout, SVG previews |
| signaling | base + 3 (7403) | 4444 | the relay browsers use to find each other |
| gateway | base + 4 (7404) | 8093 | the MCP server other agents attach to |
| inference | base + 5 (7405) | 8080 | llama.cpp, only with the `ai` profile |
| auth | base + 6 (7406) | 8094 | accounts, sessions, workspaces, invites |
| speech | base + 7 (7407) | 8000 | speech to text, only with the `ai` profile |

7400 is the default because it is above the range Linux hands out to outgoing connections and above
the ports people grab first (3000, 5000, 8000, 8080, 8888, 9000), so it is unlikely to be one your
friend's containers already hold. Every one of these binds to `127.0.0.1` only. Nothing is published
on the box's network interface, so a port on this stack can never be reached from the LAN, and it
cannot take a port that another container publishes on the same interface.

### Moving the whole stack to different ports

One line, one command:

```bash
node scripts/preflight.mjs --apply   # finds the next free block and writes it into .env
./scripts/up.sh
```

Or edit `COLLABBOARD_BASE_PORT` yourself and run up again. Nothing else in the repo holds a port
number.

### The preflight is the important part

`node scripts/preflight.mjs` works out every port the stack would bind and checks each against what is
actually listening, using `/proc`, so it needs no root and no extra tools. If one is taken it names
the port and who holds it, container name if Docker knows it, process name and pid otherwise. It
either moves the whole block (`--auto-move`, `--apply`) or stops. `up.sh` runs it first and refuses
to start anything if it fails, so the stack never comes up half on one block and half on another.

### Health and start order

`room` waits for `board` to report healthy; `gateway` waits for `room`; `web` waits for everything it proxies. Each
service has its own health check, so "ready" means it answered a request, not that the container
process started.

### Caps, so the friend's containers keep their share

Memory caps per service in `.env` (`ROOM_MEMORY`, `BOARD_MEMORY`, `INFERENCE_MEMORY`, and so on) and
CPU caps in the compose file. The model is the only thing that can take the GPU, and it is capped by
`INFERENCE_CPUS` and `INFERENCE_MEMORY`. If the card is busy or there is no NVIDIA runtime, start
without it:

```bash
./scripts/up.sh --no-ai
```

The stack still comes up; only Local is unavailable, and the app says so where the model is chosen.

### Logs

Every service writes JSON lines, one per event, and rotates at 10 MB with three files kept. Read them
with `./scripts/logs.sh room` (or `board`, `web`, `gateway`, `inference`, `cloudflared`).

### Is it running?

```bash
./scripts/status.sh     # containers, and what each health endpoint actually says
./scripts/doctor.sh     # what is wrong, in sentences, with the next step
```

The doctor checks Docker, our containers, every port and who holds it, the NVIDIA runtime, the model
file, disk space, permissions, the required settings, and that the page, the API, the room service and
websockets all answer on the public address. A
tunnel that is wrong shows up as a blank page or a board that never syncs; the doctor names which one
it is.

### Taking it down, and removing every trace

```bash
./scripts/down.sh          # stop our containers; data stays
./scripts/down.sh --wipe   # stop, and delete our volumes: accounts, boards, threads and stored keys
```

Both only touch the `${COLLABBOARD_PROJECT}` project. They never prune, never remove a network we did
not create, and never touch a container that is not ours. To remove the images as well:

```bash
docker images --format '{{.Repository}}:{{.Tag}}' | grep '^collabboard' | xargs -r docker rmi
```

That last line filters on the project name first, so it cannot remove anything else.

### Cloudflare Tunnel

`cloudflared` is a service in our compose project. It is the only thing here that talks to the
outside, and it connects out; no port is opened on the router. The token comes from the Cloudflare
dashboard: Zero Trust, Networks, Tunnels, your tunnel, Install.

One hostname, pointing at `http://web:80`. The web container passes `/api`, `/room` and `/signal` to the
services behind it, websockets included. They must share the hostname: the session cookie is only sent
to the origin that set it, so a room service on its own name would refuse everybody.

If you prefer a local ingress file over the dashboard, `deploy/cloudflared/config.yml` is a sample.

Not using Cloudflare? Any reverse proxy with https works: send your hostname to `127.0.0.1:7400` and let
it set `X-Forwarded-For`. With Caddy that is the whole config:

```
board.example.com {
  reverse_proxy 127.0.0.1:7400
}
```

`WEB_PUBLIC_URL` in `.env` must be exactly what people type. Requests from any other origin are refused,
invite links use it, and an https address turns on Secure cookies. Changing it is a restart, not a rebuild.

**This is on the public internet now.** Create your own account as soon as it is up: the first account needs
no invite, and every one after it does. Any signed-in person can make a workspace and invite people to it.
Nobody can open a canvas in a workspace they do not belong to. Provider keys belong to the
signed-in person. What is capped: request bodies, diagram jobs (6 per minute per person,
`JOB_RATE_PER_MINUTE`), and sign-in attempts per account and per address.

### Backups

Everything worth keeping is in two volumes. Stop the two services that write to them, copy, start again:

```bash
docker compose stop auth room
docker run --rm -v collabboard_auth-data:/auth:ro -v collabboard_room-data:/room:ro -v "$PWD":/out alpine \
  tar czf /out/collabboard-backup.tgz /auth /room
docker compose start auth room
```

The archive holds password hashes and provider keys together with the secret that decrypts them, so store
it like a password.

### Kubernetes, if you want it

`deploy/k8s/` is incomplete: it predates accounts and has no auth or signaling service, so the web pod
cannot serve a working app from it. Use compose.

### What has not been run

The compose stack has been built and run, and `npm run e2e:deploy` passes against it. Not run yet: a real
Cloudflare tunnel, the `ai` profile (llama.cpp and speech) and a GPU.

## The MCP gateway

Other people's coding agents report into the board through this service, over MCP (JSON-RPC over
HTTP at `POST /mcp`). Each agent gets its own bearer token, listed in `AGENT_TOKENS` in `.env` as
`name:token,name:token`. An agent names its canvas with `?room=<canvas id>`. A token reaches every canvas
in every workspace, so treat it as an administrator's.

Tools an agent gets: `claim_task`, `log_commit`, `attach`, `note`, `board_context`. The resource
`board://room/<room>` serves the same context a human sees.

One rule worth knowing: a commit is attributed to a task only when it names a task the agent actually
holds. A commit that names nothing, or names a task that agent never claimed, goes into the
unattributed column rather than being guessed into someone's task. A claim with no commits for long
enough is reported as stale, so work that was picked up and dropped is visible instead of quietly
sitting there.

## The git hook

A coding agent can report commits without calling a tool at all. Install the hook into the repository
you work in:

```bash
./scripts/install-git-hook.sh /path/to/repo
```

Then, inside that repo:

```bash
git config collabboard.url   "http://127.0.0.1:7404/mcp?room=THE_CANVAS_ID"   # the end of the canvas address
git config collabboard.token the-agent-token
git config collabboard.task  the-task-you-claimed
```

Every commit then posts itself: sha, message, branch, added and removed lines, and the claimed task.
If the task is set but that agent does not hold it, the commit lands in the unattributed column. If
the board is down, the commit still happens and the hook says so on stderr; a hook on someone else's
workstation must never block a commit. The installer respects `core.hooksPath`, and refuses with an
explanation if git is configured to run no hooks at all.

## The model on this box

The workstation is not a clean benchmark machine, so the settings come from measuring it rather than
from a guess:

```bash
node scripts/inference/probe.mjs           # what this box has, and what to give the model
node scripts/inference/probe.mjs --write   # put those five values into .env
```

It reports the CPU and its core count, total and free memory, the GPU and its VRAM, free disk, whether
Docker answers and whether it has the NVIDIA runtime, and then says what Qwen3 4B at 4-bit can do
here: whole on the card, partly on the card, or CPU only with the honest expectation of a few tokens a
second. It writes only the five inference values, never anything else.

The model itself is a compose service behind the `ai` profile, capped by `INFERENCE_CPUS` and
`INFERENCE_MEMORY`, with `INFERENCE_GPU_LAYERS` deciding how much goes on the card. To run llama.cpp
on its own while tuning, `./scripts/inference/serve.sh` starts it in a container on 127.0.0.1, and
`--native` uses a local `llama-server` binary instead.

Without a model the stack still runs: Local is unavailable and the app says so, while Claude, ChatGPT
and Gemini work on each person's own key.

### Use a model server that is already on this box

Set `SHARED_MODEL`, `SHARED_MODEL_NETWORK` and `LOCAL_MODEL` in `.env` (the example is in `.env.example`)
and run `./scripts/up.sh`. One small forwarder joins that server's network and nothing else of ours does.

## Point it at the model

Composer row, the model chip ("Local"), Inference box address. Default
`http://localhost:8080`, which is llama.cpp's server. The address is saved in the room, so
everyone in it uses the same box. The box must send CORS headers for the app's origin.

The prompt pins a short Mermaid flowchart: three to ten nodes, one statement per line. A request
that takes longer than 60 seconds is dropped and the thread says so.

## Model providers

Local (llama.cpp) needs no key: it is a machine on the network. Claude, ChatGPT and Gemini each
take the person's own key.

The key is typed once in the app, sent once to the room service, and encrypted with AES-256-GCM.
It is stored in two files, both outside the repository (the `room-data` volume in Docker, or
`./data` locally, which `.gitignore` covers):

- `provider-keys.json` — the encrypted value per provider, plus the last four characters as a hint
- `provider-keys.secret` — the 32-byte key used to encrypt them, created on the first save, mode 0600

Model names are the room service's, not the page's: `LOCAL_MODEL`, `ANTHROPIC_MODEL`, `OPENAI_MODEL`
and `GEMINI_MODEL` change the default each provider is asked for, and a job may name its own. A
retired model comes back as the provider's own sentence ("The model `x` does not exist or you do not
have access to it"), not as a network error.

Override the key locations with `KEYS_PATH` and `KEYS_SECRET_PATH`. The browser never receives a key
again: it only ever sees whether a provider is connected and the hint. No key enters the room
document, the invite link, or a log line, and every model request is proxied through the room
service so a key never lives in a page.

To wipe: `DELETE /providers/<id>` removes one key, or delete both files and restart the room
service to remove all of them. The keys are useless without the secret file, and the secret file
is useless without the data directory.

## Licences

- Base app: MIT (see LICENSE).
- Doan design system CSS: Apache-2.0, copied unmodified into `apps/app/src/styles/doan/`, licence
  and NOTICE in `third_party/doan/`.
- `@open-pencil/mermaid`: MIT. ELK (`elkjs`): EPL-2.0. Both used as dependencies.

See `docs/LICENSES.md`.
