# CollabBoard v2 — end-to-end audit

Run on 23 December 2026 against a production build (`npm run build -w @collabboard/app`), with every
service started as a plain node process: auth, room, board, signaling relay, a static server standing in
for nginx (it proxies `/api` and `/signal` exactly as the container does), and a stub model.

Anything that could not be tested in this environment is marked **untested** with the reason. A row is
**fail** when the thing is not built or does not work, not when it is out of scope.

## The path a stranger walks — 12 / 12 pass

Harness: `npm run e2e:flow` (`e2e/flow.mjs`). It ships in this archive, starts every service itself, and
writes its screenshots to `e2e/`.

| Check | Result | Evidence |
| --- | --- | --- |
| Every service answers | pass | auth 8093, room 8091, board 8092, relay 4444, static 5199 |
| The landing page is at `/` | pass | wordmark "CollabBoard", hero, characters, sections |
| The hero button goes to sign up | pass | `/signup` |
| Sign up lands in the workspace | pass | account + workspace created, dashboard rendered |
| Creating a canvas opens it at its own URL | pass | `POST /api/workspaces/:id/canvases` 201 → `/app/c/:id` |
| An owner can mint an invite link | pass | `POST /api/workspaces/:id/invites` 201, link points at `/invite/:token` |
| The invite link names the workspace | pass | "Join Studio" |
| Signing up through the invite lands in the same workspace | pass | member, not a second empty workspace |
| The first person sees the second join | pass | 2 avatars in the room |
| A canvas URL opened cold loads the canvas | pass | `/app/c/:id` from a fresh browser context renders the shell |
| A signed-out visit to `/app` goes to sign in | pass | redirected to `/login` |
| No page errors | pass | — |

## Accounts and sessions — 9 / 9 pass

Harness: `npm run test -w @collabboard/auth-service` (`services/auth/test/auth.test.ts`).

| Check | Result |
| --- | --- |
| Sign up creates a person, a workspace and a session cookie (HttpOnly, SameSite=Lax) | pass |
| The session cookie is the only thing that identifies the user | pass |
| A wrong password is refused, and repeated failures are rate limited per account | pass |
| An invite joins the workspace instead of making an empty one, and cannot be reused | pass |
| A member cannot do an owner's work | pass |
| A canvas belongs to a workspace, and the room check agrees with membership (service token required, outsider refused) | pass |
| A password change ends the other sessions | pass |
| Logout revokes the session | pass |
| An owner can reset a member's password (no mail server) | pass |

## Tokens and the component layer

| Check | Result | Evidence |
| --- | --- | --- |
| One file owns every role name | pass | `scripts/validate-tokens.mjs`: 8 stylesheets checked |
| The live page resolves the palette | pass | `npm run e2e:tokens` (`e2e/token-proof.mjs`): 13/13 values read from `/design`, body `rgb(251,251,250)`, Switzer |
| The night theme resolves the same roles | pass | landing screenshot: white nav on near-black, light ink |
| Primitives exist with typed props and no className passthrough | pass | 31 files in `apps/app/src/components/ui` |
| The gallery shows every primitive and its states | pass | `/design` → Components |
| No screen styles a control itself | pass | `node scripts/validate-controls.mjs`: 0 controls drawn outside `components/ui`. The shell (TopBar, ProjectTree, Conversations, ThreadView, SettingsOverlay, SettingsPanel, ModelPicker, ProjectSettingsOverlay, AgentPanel) is converted, and three unused legacy screens were deleted |

## Performance (production build, CPU throttled 4x for paint, cold cache)

| Number | Before | After |
| --- | --- | --- |
| First-load JS (landing) | 815.65 KB raw / 245.26 KB gzip, one chunk including the shell and canvas engine | 397.13 KB raw / 124.10 KB gzip |
| Shell / canvas engine | in the first chunk | 414.04 KB / 122.36 KB gzip, loaded on demand |
| Design page | in the first chunk | 23.90 KB / 6.86 KB gzip, loaded on demand |
| First contentful paint | not measured before | 512 ms |
| Largest contentful paint | not measured before | 512 ms |
| DOM content loaded | not measured before | 297 ms |
| Main-thread blocking (long tasks over 50 ms, summed) | not measured before | 95 ms |
| Canvas frame time, drag with 1000 nodes, 1 client | not measured before | first pass median 22.6 ms, p95 32.9 ms, worst 48 ms; after culling and batched drawing median 16.8 ms, p95 31.2 ms, worst 33.4 ms |

The first-load number is the landing page with the shell and canvas engine loaded on demand. Run
`npm run e2e:perf` to reproduce all of it; it starts its own services and signs itself in.

Honest reading of the canvas numbers. Lazy loading fixed the first load. The board now draws only the
shapes inside the viewport and strokes rectangles and ellipses as one path per colour and width, which
took the median frame from 22.6 ms (about 44 fps) to 16.8 ms (60 fps). The p95 is still 31.2 ms, so one
frame in twenty drops while dragging a thousand shapes, and the worst frame is 33.4 ms, down from 48.
Render counts, taken across forty remote cursor moves: the board painted 0 times (344 → 344), so another
person's cursor never repaints the canvas; the tree and the conversation list each re-rendered once in the
same window, which is the presence tick rather than a per-move render.

Five peers are **untested**, not passed and not failed. The harness opens four more signed-in browsers on
the same canvas and every page ends up seeing exactly one other person. That is either this environment
(five tabs of one headless Chrome on one host with no TURN server, where most WebRTC pairs never form) or
the app's discovery, and it has not been diagnosed. With two clients the drag is median 22.6 ms, p95 46.6
ms, worst 69.1 ms. List virtualization is not built.

A new canvas opens fitted to its content with a 56px margin, so nothing starts hidden under the header.
The fit counts only this canvas's shapes, lets a diagram group win over loose shapes, clamps the
automatic scale to 0.5–1 so a view can never open unreadable, and logs what it saw:
`[board] fitted the opening view: 6 shapes on c-board, box 870x70 at 0,0, wanted 0.91, scale 0.91`.
The zoom badge sits at the top right of the canvas and no longer overlaps the drawing in the fitted view;
it is still inside the canvas area rather than in the header.

The drawing palette is the ink followed by the eight presence colours in order, so the toolbar shows the
product's palette rather than two near-identical blacks. The benchmark canvas that the screenshot and the
perf run open is labelled ("Node 1"…), so a fixture can never be mistaken for a broken placeholder.

## Services

| Check | Result | Evidence |
| --- | --- | --- |
| Auth service starts as a plain node process with migrations on boot | pass | `node services/auth/src/server.ts` |
| Migrations are idempotent | pass | opening the database twice applies nothing the second time |
| Deployment manifests and tunnel config | pass | `scripts/validate-deploy.mjs`, 199/199 |
| Diagram package | pass | 15 tests |
| Room service unit test | pass | `npm test -w @collabboard/room-service`: 1/1. The test itself always passed; the runner hung on open handles, which `--test-force-exit` ends |
| Docker compose stack | untested | no docker in this environment; the compose file is validated structurally only. It now carries the auth service (SQLite in its own volume, migrated on boot), the speech service behind the `ai` profile, the `/api` and `/transcribe` proxies in nginx, and the shared service token: `validate-deploy` checks 227 of 227 |
| Model answers from a real GPU | untested | no GPU here; the stub model returns a fixed diagram |
| Cloudflare tunnel | untested | no tunnel here; `doctor` covers it on the box |

## Harnesses in this archive

| Command | What it proves |
| --- | --- |
| `npm run e2e:flow` | the stranger's path, 12 checks, with screenshots |
| `npm run e2e:tokens` | the 13 token values, read from the live `/design` page |
| `npm run e2e:perf` | first load, paint, blocking time and canvas frame times on a production build |
| `npm run e2e:design` | design tools (select, handles, restyle, align, order, delete) and dictation through a stub speech model |
| `node scripts/validate-tokens.mjs` | no stylesheet other than `styles/tokens.css` defines a token |
| `node scripts/validate-controls.mjs` | no screen draws a control itself |
| `node scripts/validate-deploy.mjs` | 199 deployment and tunnel checks |
| `npm run test -w @collabboard/auth-service` | accounts, sessions, invites, roles, membership |

They need a Chrome binary; set `CHROME_PATH` if it is not at `/usr/bin/google-chrome`.

## Not built (known, deliberate)

| Item | Result |
| --- | --- |
| Canvas design tools: select, move, resize, restyle, align, z-order, delete | pass — `npm run e2e:design`: clicking selects and opens the inspector, four resize handles, a swatch restyles, six align actions, bring to front, dragging keeps the selection, delete removes the shapes (6 → 5) |
| Canvas design tools: comments, layers panel | fail — not built |
| Dictation in both composers | pass — the browser records, the room service forwards the audio to a Whisper-compatible model and returns its sentence; `npm run e2e:design` proves 200 with the model's text and 401 without a session. The "no model configured" 501 path is not covered by a test |
| Tree drag, rename and delete | pass — a canvas drags onto a project or a group, a row renames from its menu or by double-click, and a canvas or project deletes behind a confirmation |
| `/api/v1` and its OpenAPI document | pass — `/api/v1` is an index of every endpoint, `/api/v1/openapi.json` is a real spec, and the version is an alias for the same handlers rather than a second implementation (covered by the auth tests) |
| Export download in headless Chrome | untested — the download may be blocked in this environment |
