# A local ingress file instead of the dashboard

The everyday path is the token in `.env`, which lets Cloudflare's dashboard hold the routing. If you
would rather keep it here:

```bash
cloudflared tunnel login
cloudflared tunnel create collabboard
cloudflared tunnel route dns collabboard board.example.com
```

Put the tunnel id and the credentials path into `config.yml`, then run it instead of the compose
service:

```bash
cloudflared tunnel --config deploy/cloudflared/config.yml run
```

One hostname is enough, and it has to be one: see "Cloudflare Tunnel" in the main README.
