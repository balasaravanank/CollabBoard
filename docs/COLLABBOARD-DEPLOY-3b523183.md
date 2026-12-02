COLLABBOARD DEPLOY GUIDE
========================
Frontend -> Vercel (static, free)
Backend  -> signaling relay in Docker on your instabox VPS
Time     -> ~30 minutes if Docker is already on the VPS

What the "backend" is here: CollabBoard uses y-webrtc, so the only server
piece is the small signaling relay (server/signaling.mjs). It just helps
peers find each other; all the board data stays peer-to-peer. That's the
piece we're putting in Docker. I assumed your VPS is Ubuntu with a public
IP and that you control DNS for baladev.me (you already did
collabboard.baladev.me, so same place).

You'll end up with:
  app:      https://<your-project>.vercel.app  (or your own subdomain)
  relay:    wss://signal.baladev.me


STEP 0 - Push the latest code to GitHub
----------------------------------------
On your laptop, in the CollabBoard repo folder:

  git add -A
  git commit -m "chore: prep deploy" || echo "nothing to commit"
  git push

(Vercel deploys straight from the GitHub repo, so this has to be current.)


STEP 1 - DNS record for the relay
---------------------------------
In your DNS dashboard for baladev.me (wherever you added the collabboard
record), add:

  Type: A
  Name: signal
  Value: <your VPS public IP>
  TTL:  default / auto

Wait a couple of minutes, then check from your laptop:

  ping signal.baladev.me

It should resolve to your VPS IP before you continue.


STEP 2 - Log into the VPS
--------------------------
  ssh <your-user>@<your-vps-ip>

Check Docker is there:

  docker --version
  docker compose version

If Docker is missing, install it (Ubuntu):

  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER
  exit

Then ssh back in so the group change applies.


STEP 3 - Get the repo onto the VPS
-----------------------------------
On the VPS:

  git clone https://github.com/balasaravanank/CollabBoard.git
  cd CollabBoard

If the repo is still private, make it public first (you were going to do
that anyway for the launch) or use a token for the clone.


STEP 4 - Run the signaling relay in Docker
-------------------------------------------
Still on the VPS, inside CollabBoard:

  docker build -t collabboard-relay ./server
  docker run -d --name collabboard-relay --restart unless-stopped \
    -p 127.0.0.1:4444:4444 collabboard-relay

Check it's up:

  docker ps
  curl http://localhost:4444/health

You should see "ok". The relay listens on port 4444 (that's the default in
your code), and we only bind it to localhost because Caddy in the next
step will be the public door with HTTPS.

(If you'd rather use the compose file in the repo, that's fine too, but it
also builds the web app which you don't need on the VPS, since Vercel
hosts it. The two commands above run just the relay.)


STEP 5 - HTTPS for the relay (Caddy)
-------------------------------------
Browsers block ws:// from an https page, so the relay needs wss://.
Caddy gets you a free cert automatically.

On the VPS, still in the CollabBoard folder, create a file called
Caddyfile with exactly this inside:

  signal.baladev.me {
    reverse_proxy localhost:4444
  }

Then run Caddy:

  docker run -d --name caddy --restart unless-stopped \
    -p 80:80 -p 443:443 \
    -v $PWD/Caddyfile:/etc/caddy/Caddyfile \
    -v caddy_data:/data -v caddy_config:/config \
    caddy:latest

Check it (from your laptop is fine):

  curl https://signal.baladev.me/health

Should print "ok". First request can take ~30 seconds while Caddy fetches
the certificate. If it fails, look at: docker logs caddy

Ports 80 and 443 must be open on the VPS firewall / cloud security group.


STEP 6 - Deploy the frontend on Vercel
---------------------------------------
1. vercel.com -> Add New -> Project -> Import your CollabBoard repo.
2. Framework preset: Vite (Vercel detects it).
3. Build command: npm run build. Output directory: dist.
4. Add ONE environment variable before deploying:

     Name:  VITE_SIGNALING_URL
     Value: wss://signal.baladev.me

5. Deploy. Vercel gives you a URL like collabboard-xxxx.vercel.app.

If you already deployed without the variable, add it under
Project -> Settings -> Environment Variables, then Redeploy
(env vars only bake in at build time, so a redeploy is required).


STEP 7 - Smoke test (the fun part)
-----------------------------------
1. Open your Vercel URL.
2. Copy the invite link from inside the app.
3. Open it in a second browser window (or your phone).
4. Draw in one window -> it appears in the other. Cursors move.
5. Turn off wifi on one device, draw, reconnect -> changes merge.


OPTIONAL - nicer URL for the app
--------------------------------
Landing page is at collabboard.baladev.me, so put the app on something
like app.baladev.me or board.baladev.me:

1. Vercel project -> Settings -> Domains -> add app.baladev.me.
2. Vercel shows you a CNAME record to add in your DNS (cname.vercel-dns.com).
3. Add it, wait a minute, done. HTTPS is automatic.


UPDATING LATER
--------------
New code pushed to GitHub = Vercel redeploys automatically.
Relay changes, on the VPS:

  cd CollabBoard
  git pull
  docker build -t collabboard-relay ./server
  docker stop collabboard-relay && docker rm collabboard-relay
  docker run -d --name collabboard-relay --restart unless-stopped \
    -p 127.0.0.1:4444:4444 collabboard-relay


IF SOMETHING'S WRONG
--------------------
- Page loads but "offline" badge / no sync:
  almost always VITE_SIGNALING_URL missing or not redeployed after adding.
- curl https://signal.baladev.me/health fails:
  docker logs collabboard-relay  and  docker logs caddy
- Works on home wifi but not college wifi:
  some strict networks block WebRTC; that's the TURN-server case from the
  README, tell me and we'll add one.
- Nothing in this guide changes your code. It's all hosting.
