# Contributing to CollabBoard

Thanks for helping. This project is small on purpose, so a good change is a small one.

## Set up

```bash
git clone https://github.com/balasaravanank/CollabBoard.git
cd CollabBoard
npm install
npm install --prefix server
cp .env.example .env
npm run signaling      # terminal 1
npm run dev            # terminal 2
```

Open the printed URL in two browser windows. Drawing in one should appear in the other.

## Before you open a pull request

- `npm run typecheck` passes.
- `npm run build` passes.
- You tried the change with two browser windows in the same room.
- You tried it offline too if it touches sync: turn the network off, edit, turn it on, and check that both sides merge.

## Guidelines

- One change per pull request. Keep the diff small enough to read in five minutes.
- Open an issue first for anything big (new tool, new view, new dependency).
- Shared state goes through Yjs. Do not add a second source of truth.
- Store plain JSON in shared maps. Change a shape or task by writing a new object, not by mutating a nested one.
- Keep the app account-free and serverless. The only server is the signaling relay, and it must never store board data.
- Comment the why, not the what.

## Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `build:`, `ci:`. Use the imperative: "add eraser", not "added eraser".

## Reporting bugs

Say what you did, what you expected, what happened, your browser, and whether you were on a strict network (campus wifi, VPN). Sync bugs often come down to the network, so that last part matters.

By contributing you agree your work is released under the MIT license.
