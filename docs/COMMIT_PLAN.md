# Commit plan: publishing a clean history

Goal: the public repo reads like a deliberate build, one idea per commit.

## Strategy (recommended): fresh history on a new branch

Use this only while the repo is still private or nobody else has cloned it. It replaces your messy work-in-progress history with a clean one. Your old history stays safe on a backup branch.

```bash
cd CollabBoard
git checkout main
git branch backup/pre-release          # keep the old history
git checkout --orphan release          # new branch with no history
git rm -rf --cached . > /dev/null      # unstage everything, keep files on disk
```

Put the final project files in place first (extract the bundles, run `npm install` and `npm install --prefix server` so both `package-lock.json` files exist). Then replay the commits below in order.

Every commit message below is exact. Run the `git add` line, then the `git commit` line.

### 1. Project tooling
```bash
git add package.json package-lock.json tsconfig.json vite.config.ts index.html public/favicon.svg src/vite-env.d.ts .gitignore .env.example
git commit -m "chore: set up Vite, React and TypeScript"
```

### 2. License
```bash
git add LICENSE
git commit -m "docs: add MIT license"
```

### 3. Data model and drawing
```bash
git add src/lib/types.ts src/lib/draw.ts
git commit -m "feat: add shared data model with tasks, sprints, milestones and drawing primitives"
```

### 4. Sync layer
```bash
git add src/lib/room.ts src/lib/identity.ts src/lib/usePeers.ts
git commit -m "feat: sync rooms with Yjs over WebRTC with offline persistence"
```

### 5. Planning helpers
```bash
git add src/lib/plan.ts src/lib/starter.ts
git commit -m "feat: add planning helpers for priorities, sprints, milestones, filters and a starter plan"
```

### 6. Whiteboard
```bash
git add src/components/Board.tsx
git commit -m "feat: add whiteboard with pen, shapes, text, eraser, zoom and live cursors"
```

### 7. Notes
```bash
git add src/components/Notes.tsx
git commit -m "feat: add shared notes with make-task action"
```

### 8. Planning workspace
```bash
git add src/components/Plan.tsx src/components/plan
git commit -m "feat: add planning workspace with board, list, sprints, timeline, filters and task details"
```

### 9. Export
```bash
git add src/lib/export.ts
git commit -m "feat: export the board as PNG or PDF"
```

### 10. App shell and styling
```bash
git add src/components/Header.tsx src/App.tsx src/main.tsx src/styles.css
git commit -m "feat: add app shell, header, presence avatars and styling"
```

### 11. Signaling relay
```bash
git add server/signaling.mjs server/package.json server/package-lock.json
git commit -m "feat: add self-hostable signaling relay"
```

### 12. Docker
```bash
git add Dockerfile nginx.conf docker-compose.yml .dockerignore server/Dockerfile
git commit -m "build: add Docker setup for the app and the relay"
```

### 13. CI
```bash
git add .github/workflows/ci.yml
git commit -m "ci: type-check and build on every push and pull request"
```

### 14. Docs
```bash
git add README.md CONTRIBUTING.md docs/ARCHITECTURE.md docs/COMMIT_PLAN.md docs/screenshots/board.png docs/screenshots/plan.png docs/screenshots/plan-board.png docs/screenshots/plan-sprints.png docs/screenshots/plan-timeline.png
git commit -m "docs: add README, architecture notes, contributing guide and screenshots"
```

## Note on build status

Commits 3 to 9 are not runnable on their own, because the app shell arrives in commit 10. Only commit 10 onward builds. If you want every commit to build, use the squash strategy below.

## Check, then publish

```bash
git status                       # should say: nothing to commit, working tree clean
git log --oneline                # 14 commits, in the order above
npm ci && npm run build          # final sanity check

git branch -M main               # make this branch the new main
git push --force-with-lease origin main
```

If GitHub refuses the force push, open the repo settings, Branches, and allow it for this one push. Switch it back after.

## Alternative: single squash commit

Simplest option. One commit, no history.

```bash
git checkout --orphan release
git add -A
git commit -m "feat: CollabBoard, a peer to peer collaborative whiteboard"
git branch -M main
git push --force-with-lease origin main
```

## After the first release

Tag it, then work in small pull requests:

```bash
git tag -a v1.0.0 -m "v1.0.0: first public release"
git push origin v1.0.0
```

Next commits: `feat:` for new things, `fix:` for bugs, `docs:` for text. One idea per commit.

## Before you flip the repo to public

- [ ] Search the code and history for secrets: `git log -p | grep -iE "key|token|secret|password"`
- [ ] No `.env` file is tracked: `git ls-files | grep -E "^\.env$"` prints nothing
- [ ] Add a short repo description and topics: `yjs`, `crdt`, `webrtc`, `whiteboard`, `react`, `typescript`
- [ ] Set the website link to https://collabboard.baladev.me/
- [ ] Turn on Issues
