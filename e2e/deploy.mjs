// Is a running deployment actually usable? Plain Node, no browser, so it runs on the server itself:
//
//   node e2e/deploy.mjs https://board.example.com [invite link]
//
// The invite link is needed once the server has its first account. Make it in a throwaway workspace: the
// first test person stays a member of whatever workspace it opens.
//
// It signs up three throwaway people, walks the paths that depend on the services agreeing with each
// other, and deletes the workspaces it made. The three accounts stay; there is no endpoint to remove one.
import { randomBytes } from "node:crypto";
import * as Y from "yjs";
import WebSocket from "ws";
import { WebsocketProvider } from "y-websocket";

const SITE = (process.argv[2] ?? "http://localhost:7400").replace(/\/+$/, "");
const WS = SITE.replace(/^http/, "ws");
const run = randomBytes(4).toString("hex");
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
};
const until = async (test, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) if (test()) return true;
  return false;
};

function person(name) {
  let cookie = "";
  const call = async (method, path, body, headers = {}) => {
    const response = await fetch(SITE + path, {
      method,
      headers: { origin: SITE, cookie, ...(body ? { "content-type": "application/json" } : {}), ...headers },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text.startsWith("{") ? JSON.parse(text) : text };
  };
  class Socket extends WebSocket {
    constructor(url, protocols) {
      super(url, protocols, { headers: { cookie, origin: SITE } });
    }
  }
  return {
    call,
    Socket,
    signup: (invite) => call("POST", "/api/auth/signup", { name, email: `${name}-${run}@example.com`, password: `smoke test ${run} 1`, ...(invite ? { invite } : {}) }),
    join: (canvas) => new WebsocketProvider(`${WS}/room`, `sync/${canvas}`, new Y.Doc(), { WebSocketPolyfill: Socket, disableBc: true }),
    relay: (topic) =>
      new Promise((resolve) => {
        const socket = new Socket(`${WS}/signal`);
        socket.on("open", () => {
          socket.send(JSON.stringify({ type: "subscribe", topics: [topic] }));
          setTimeout(() => socket.close(1000), 1500);
        });
        socket.on("close", (code) => resolve(code !== 4003));
        socket.on("error", () => resolve(false));
      }),
  };
}

const [ana, ben, eve] = ["ana", "ben", "eve"].map(person);
const config = await ana.call("GET", "/config.js");
check("the page config is served and never cached for long", config.status === 200 && /no-cache/.test(config.headers.get("cache-control") ?? ""));

const signup = await ana.signup(process.argv[3]?.split("/").pop());
check("sign up works from the public address", signup.status === 201, signup.body.error);
if (signup.status !== 201) process.exit(1);
const [workspace, elsewhere] = await Promise.all(["Smoke", "Elsewhere"].map(async (name) => (await ana.call("POST", "/api/workspaces", { name })).body.workspace.id));
const invite = await ana.call("POST", `/api/workspaces/${workspace}/invites`, {});
check("invite links point at the public address", String(invite.body.url).startsWith(`${SITE}/invite/`), invite.body.url);
check("a second person joins by invite", (await ben.signup(invite.body.token)).body.workspaces?.[0]?.id === workspace);
check("a stranger without an invite cannot sign up", (await eve.signup()).body.code === "invite-required");
await eve.signup((await ana.call("POST", `/api/workspaces/${elsewhere}/invites`, {})).body.token);
const canvas = (await ana.call("POST", `/api/workspaces/${workspace}/canvases`, { name: "Smoke" })).body.canvas.id;

const first = ana.join(canvas);
check("a member's board connects to the server", await until(() => first.synced));
first.doc.getMap("shapes").set("one", { id: "one" });
first.awareness.setLocalStateField("user", { name: "ana" });
const second = ben.join(canvas);
check("a second person sees the board", await until(() => second.doc.getMap("shapes").has("one")));
check("and sees who is there", await until(() => [...second.awareness.getStates().values()].some((state) => state.user?.name === "ana"), 3000));
first.awareness.setLocalStateField("cursor", { x: 7 });
check("cursors move live through the server", await until(() => [...second.awareness.getStates().values()].some((state) => state.cursor?.x === 7), 2000));
first.destroy();
second.destroy();

const later = ben.join(canvas);
check("the board is still there after everyone left", await until(() => later.doc.getMap("shapes").has("one")));
later.destroy();

const stranger = eve.join(canvas);
check("someone outside the workspace is refused", !(await until(() => stranger.synced, 1500)) && (await eve.call("GET", `/room/rooms/${canvas}/state`)).status === 403);
stranger.destroy();
const [memberRelay, strangerRelay] = await Promise.all([ana.relay(`collabboard-${canvas}`), eve.relay(`collabboard-${canvas}`)]);
check("the relay lets a member in and a stranger not", memberRelay && !strangerRelay, `member ${memberRelay}, stranger ${strangerRelay}`);

await ana.call("PUT", "/room/providers/openai", { key: `sk-smoke-${run}` });
const connected = async (who, headers) => (await who.call("GET", "/room/providers", undefined, headers)).body.providers?.find((provider) => provider.id === "openai")?.connected;
check("a provider key belongs to the signed-in person only", (await connected(ana)) === true && (await connected(ben, { "x-collabboard-owner": signup.body.user?.id })) === false);
await ana.call("DELETE", "/room/providers/openai");

const agents = await ana.call("GET", `/room/rooms/${canvas}/agents`);
check("the agent panel reaches this canvas", agents.body.ok === true, agents.body.reason);

await ana.call("DELETE", `/api/workspaces/${workspace}`, { confirm: "Smoke" });
await ana.call("DELETE", `/api/workspaces/${elsewhere}`, { confirm: "Elsewhere" });
console.log(failed ? `\n${failed} failed` : "\nThis deployment works.");
process.exit(failed ? 1 : 0);
