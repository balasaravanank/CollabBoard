# First run

This box already runs someone else's containers. Nothing below stops, restarts or removes anything
that is not ours, and nothing needs sudo. Every command here is run from the folder you unzip into.

## 1. Copy it somewhere you own

```bash
cd ~
unzip collabboard-v2.zip
cd collabboard-v2
```

Use a folder you own, not one under `/opt` or `/srv`. The stack writes data next to itself.

## 2. Fill in .env

```bash
cp .env.example .env
```

Open `.env` and fill these. Everything else can stay as it is.

| Value | What to put | Can you skip it? |
| --- | --- | --- |
| `WEB_PUBLIC_URL` | the address people will open, e.g. `https://board.yourdomain.com` | No |
| `SERVICE_TOKEN`, `GATEWAY_TOKEN` | a different `openssl rand -hex 32` for each | No, nothing starts without them |
| `CLOUDFLARE_TUNNEL_TOKEN` | the token from Cloudflare: Zero Trust, Networks, Tunnels, your tunnel, Install | Only if something else, such as Caddy, brings people to this box |

In the Cloudflare dashboard give the tunnel one public hostname, pointing at `http://web:80`.

`COLLABBOARD_BASE_PORT` stays 7400 unless the preflight tells you otherwise. `AGENT_TOKENS` only
matters when a coding agent attaches; leave it for later if you are just looking at the board.

## 3. Ask the box what it can do

```bash
node scripts/inference/probe.mjs
```

It prints the CPU and cores, memory, the GPU and its VRAM, free disk, and whether Docker has the
NVIDIA runtime. Then it prints five suggested values. If it says the model fits on the card, take
those values as they are. If it says CPU only, the model still works, slowly, and the app says so
where the model is chosen.

To accept them:

```bash
node scripts/inference/probe.mjs --write
```

To run without the model at all, skip this and start with `--no-ai` in step 5. Claude, ChatGPT and
Gemini work either way, on each person's own key.

The model file is not in the zip. Put the GGUF at `./models/` or point `MODEL_FILE` at it.

## 4. Check the ports before anything starts

```bash
node scripts/preflight.mjs
```

If it says every port is free, go on. If it names a busy port, it tells you who holds it: a container
name if Docker knows it, a process name and pid otherwise. Then either free that port yourself or let
it move the whole stack:

```bash
node scripts/preflight.mjs --apply
```

That writes the next free block into `.env`. Nothing starts until the ports are clear, so you never
get half a stack.

## 5. Start it

```bash
./scripts/up.sh --tunnel
```

Add `--no-ai` if you are not running the model yet, or `--no-gpu` if the card is busy. It builds the
images the first time, which takes a few minutes.

## 6. Check it

```bash
./scripts/doctor.sh
```

Every line is either ok, a warning or a problem, and each one ends with what to do. Run this before
you tell anyone the link works.

## 7. Open it

Open your `WEB_PUBLIC_URL`, not localhost: sign-in is refused from any other address.
Create your account straight away. The first one needs no invite; everybody after you does. From there, the room link the app copies is
that same public address, so a link you send opens for the person you send it to.

## When something is wrong

**A port is taken.** The preflight names the port and who holds it. Do not stop the other container.
Run `node scripts/preflight.mjs --apply` and then `./scripts/up.sh --tunnel` again. The whole stack
moves together, because every port comes from one number.

**No NVIDIA runtime.** `./scripts/doctor.sh` says so plainly. The stack still comes up; only Local is
unavailable. Start with `./scripts/up.sh --tunnel --no-ai`, or ask the box owner to install the NVIDIA
container toolkit, which needs their root, not yours.

**The tunnel token is wrong, or the hostname does not exist.** The symptom is a blank page or a board
that loads and never syncs. Check it directly:

```bash
./scripts/doctor.sh
```

It reports the token, whether the page, the API and the room service answer on the public address, and
whether websockets upgrade there. A hostname that resolves but does not answer means the public hostname
in the Cloudflare dashboard does not point at `http://web:80`.

**The git hook does nothing.** Check whether git is allowed to run hooks in that repo:

```bash
git -C /path/to/repo config --get core.hooksPath
```

If that prints a path, hooks live there and not in `.git/hooks`; the installer handles that. If it
prints `/dev/null`, git is set to run no hooks at all, and nothing you install will fire. Fix it with
`git -C /path/to/repo config --unset core.hooksPath`, then run
`./scripts/install-git-hook.sh /path/to/repo` again.

## Taking it down, and leaving no trace

```bash
./scripts/down.sh
```

That stops only the containers in our compose project. Their data stays, their network stays, and
nothing that was on the box before is touched.

To remove every trace, since this is not your box:

```bash
./scripts/down.sh --wipe
```

It asks you to type the project name, then removes our containers, our network and our volume. The
volume is where boards, threads and provider keys live, so this deletes them.

Then the images, filtered on our project name so nothing else can match:

```bash
docker images --format '{{.Repository}}:{{.Tag}}' | grep '^collabboard' | xargs -r docker rmi
```

Last, the folder itself: `rm -rf ~/collabboard-v2`. Nothing of ours is left anywhere else.
