# Third-party notices

CollabBoard v2 is MIT (see `LICENSE`). It uses the following third-party work.

## Doan design system (Apache-2.0)

- Source: https://github.com/SinhyeokKang/doan-design
- What was taken: `web/assets/tokens.css` and `web/assets/ds.css`, copied unmodified into
  `apps/app/src/styles/doan/`, plus `web/assets/fonts/Geist.woff2` (Geist typeface) in
  `apps/app/public/fonts/`.
- Why: the interface uses Doan's design tokens and component classes so the app matches Doan's
  look. Their application markup (`app-ui.css`) was not copied; the app's own layout classes are
  ours, written against those tokens.
- Licence text and NOTICE: `third_party/doan/LICENSE` and `third_party/doan/NOTICE`.

## @open-pencil/mermaid (MIT)

- Source: https://github.com/open-pencil/open-pencil (`packages/mermaid`)
- Used as a dependency (`@open-pencil/mermaid@0.18.0`) for reading Mermaid flowcharts. Its
  parser is derived from Mermaid itself (MIT, Copyright (c) 2014-2022 Knut Sveidqvist), and its
  own package carries that licence.

## elkjs / Eclipse Layout Kernel (EPL-2.0)

- Source: https://github.com/kieler/elkjs
- Used as a dependency for layered graph layout. Not modified. Loaded on demand, only when a
  diagram is laid out.

## Mermaid (MIT)

- The Mermaid language and grammar, which the model's output is written in. Not bundled; the
  grammar comes through `@open-pencil/mermaid`.

## Base application

- CollabBoard (MIT): https://github.com/balasaravanank/CollabBoard. The whiteboard, notes, plan
  views, room handling, export and signaling relay in this folder come from that repository.

## Test-only

- `puppeteer-core` drives the browser for the end-to-end check. It is not part of the app and is
  not installed by `npm install` in this folder.
