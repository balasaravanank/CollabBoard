# Kubernetes manifests

**Incomplete: do not deploy these yet.** They predate accounts. There is no auth or signaling service here,
the services do not share a `SERVICE_TOKEN`, and the build commands below name Dockerfiles that are now one
(`services/Dockerfile`). Use compose.

Compose is the everyday path. These manifests are here for when you want the stack managed by a
cluster on the same box, and they are written to be safe on a shared machine:

- everything lives in the `collabboard` namespace;
- every object name is prefixed `collabboard-`;
- every container has CPU and memory requests and limits, so the cluster cannot let this stack
  squeeze out anything else;
- every service is `ClusterIP`, so nothing is published on the box. The way in is the tunnel
  (`60-tunnel.yaml`) or an ingress you add yourself;
- the room data is a `PersistentVolumeClaim`, so boards, threads and keys survive a restart.

Build the images locally first, from the project root:

```
docker build -f services/board/Dockerfile -t collabboard-board:2.0.0 .
docker build -f services/room/Dockerfile -t collabboard-room:2.0.0 .
docker build -f services/gateway/Dockerfile -t collabboard-gateway:2.0.0 .
docker build -f apps/app/Dockerfile -t collabboard-web:2.0.0 .
```

If you are on k3s, import them so the cluster does not try to pull from a registry:
`sudo k3s ctr images import ...`, or `k3d image import`. Then:

```
kubectl apply -f deploy/k8s/
kubectl -n collabboard get pods
```

Set the real tunnel token and agent tokens in `collabboard-secrets` before applying, or edit
`10-config.yaml` first. Nothing here publishes a port on the host, so a busy port on the box cannot
break it.
