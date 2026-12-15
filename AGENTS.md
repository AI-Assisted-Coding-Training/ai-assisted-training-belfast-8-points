## Context

This repository is a training project worked on with an AI coding agent (GitHub Copilot Chat / Copilot CLI) in VS Code. It contains only the **frontend** for Planning Poker. The backend is a separate, pre-existing service — do not try to build, run, or modify a backend; there isn't one here. `docs/api-contract.md` is the complete and authoritative description of how the frontend must talk to it (WebSocket messages, HTTP health check, error vocabulary).

Feature scope, UI behaviour and acceptance criteria are **not** defined in this repo's code — they live in the project backlog (GitHub Issues / Project). Don't invent requirements; ask or check the backlog when scope is unclear.

No application code existed originally; `index.html` (with `styles.css` and `app.js`) is the app and the primary deliverable. The frontend is deployed to GitHub Pages, so the entry file's name/location must match whatever publishing source is configured for Pages (confirm before assuming `index.html` at the root).

## Deployment

- GitHub Pages is configured for **workflow** deploys (source: `main`, `/`). The entry file is `index.html` at the repo root.
- `.github/workflows/deploy-pages.yml` deploys on every push to `main` (and manually via `workflow_dispatch`). It copies `index.html`, `styles.css`, `app.js`, and the two reaction sound assets into `_site/` and publishes them — **if you add another file the app needs (e.g. an asset), add it to the "Stage site" step.**
- `index.html` is the real app entry (the "Coming Soon" placeholder has been replaced), with styles in `styles.css` and logic in `app.js`.

## Architecture

- Build the app from exactly three static files at the repo root: `index.html` (markup), `styles.css` and `app.js`. Keep them as plain files linked with relative paths; the "Stage site" step in `deploy-pages.yml` copies all three, so add any new file the app needs there.
- Do not use frameworks (such as React), build systems, bundlers, or preprocessors — use plain HTML, CSS, and vanilla JavaScript only.
- There is no build step: changes are tested by opening the HTML file directly in a browser (or serving it statically).
- **Room URL scheme:** the room ID lives in the query string, `?room=<id>` (works on GitHub Pages without rewrites). The share link never contains the participant's name. Room IDs are generated client-side as two 4-char lowercase alphanumeric segments (e.g. `xk29-4plm`).
- **QR invites:** the show/hide control generates a QR code locally from the same absolute share link, using the MIT-licensed qrcode-generator bundled in `app.js`; keep its license and the link/code fallbacks intact. No invite data is sent to a QR service.
- **Theme:** "The Blind Pour" dark speakeasy lobby, matching `images/lobby.png` — dark top bar with logo/brand, two-column lobby (green hero card with a brass-railed felt table badge + cream/peach "Create or join a room" card), peach primary buttons, Playfair Display / Inter / JetBrains Mono (loaded from Google Fonts with system fallbacks). The logo is an inline SVG (tilted playing card with a martini glass) in `index.html`, reused as a data-URI favicon. Animations are limited to the unanimous-estimate celebration, disagreement reaction and next-round wobbly voting effect; all respect reduced motion. Colours are defined by CSS variables at the top of `styles.css`. The room view reuses the same palette with a felt panel and wooden rail. The vampire/space "Coming Soon" look is explicitly out of scope per Epic #3 — don't reintroduce it.
- **Wobbly voting:** Following an explicitly requested exception to the backlog's participant-specific-effects exclusion, a revealed numeric vote at least two deck positions away from every other numeric vote enables wobbly cards for that participant in the next round until they vote. At least one other numeric vote is required. Controls remain keyboard accessible, and reduced motion disables the animation.
- **Drink outcomes:** The vote progress card shows the revealed drink outcome, calculated from the current vote snapshot using the numeric card order. Its name stays stable while the outcome type is unchanged in the round; reset or disconnect clears it.
- **Reveal reactions:** A chaotic drink triggers a separate brief, shared disagreement reaction on reveal. Optional local sound effects for disagreement and unanimous celebration default to off; sound credits are in `README.md`.
- **App structure (`app.js`):** three toggled views — landing (name + create/join), connecting, and room, themed after `images/room.png`: a stadium-shaped felt table with boxed seat plates (`<li>` of the roster `<ul>`: numbered avatar — green for everyone, gold for the host, with a screen-reader-only "(host)" — the name (your own seat reads "You", others see the name they entered), and a Voted/Thinking status that becomes `Estimate N` after the reveal) along its top and bottom edges via `--x`/`--m` set in `renderRoster`; cream playing-card vote buttons (suit/label are CSS pseudo-elements); there is no separate results panel and no face-down table cards; a Vote progress card (segmented bar + host Reveal/Reset). Seats fall back to a stacked grid (`.dense`) when there are more than 6 participants or any name over 14 characters, always below 640px, and always at 901–1100px; below 900px the room is a single column. A per-connection `session` object is guarded by a token so events from superseded sockets are ignored. No automatic reconnect; a dropped connection shows a "previous vote not retained" notice with a manual Rejoin button (each reconnect is a new user per the API contract).

## Skills available

| Skill | Use when |
|---|---|
| `backlog-assistant` | Creating/refining Epics and Stories, breaking an Epic into Draft Stories, or fetching/syncing tickets with GitHub Issues and Projects. Never used to implement code. |
| `grilling` | The user wants a plan, decision or idea stress-tested with rigorous questioning. |
| `process-transcripts` | Workshop/meeting transcripts have been dropped in `transcripts/in/` and need turning into structured summaries in `transcripts/out/`. |
| `code-review` | Read-only review of code changes for actionable bugs, regressions and unmet requirements, including individual implementation tasks. |
| `implement-github-story` | Implementing a backlog ticket: fetches it from Project 23, reviews the plan, then has a different-model-family subagent use `code-review` after each implementation task; the main agent addresses findings and reruns tests before calling `create-pull-request`. |
| `create-pull-request` | Opening/creating/raising a pull request for the current branch against `main`, with a structured, diff-grounded description. |

## Tips for AI agents

- Treat `docs/api-contract.md` as the single source of truth for backend behaviour — don't guess at message shapes, error strings, or host/reveal/reset semantics; they're all specified there.
- The backend URL and protocol (`wss://.../ws?room=...&name=...&deck=...`) are fixed; the frontend only needs to decide how to surface the room ID in its own URL scheme.
- Keep everything in one HTML file per the Architecture rules above; don't introduce `npm`, bundlers, or multi-file JS modules.
- Before adding a feature, check whether it's already scoped in the backlog rather than assuming requirements.

## Keeping this file current

AGENTS.md is shared memory for every agent working here. If you make a decision that changes how future agents should work in this repo — e.g. picking a room-ID URL scheme, adding a new top-level file/folder, introducing a dependency, or changing a process described in this file — update AGENTS.md in the same change, and call it out explicitly in your summary/PR description so it isn't missed in review. Before starting work, skim recent commits/PR descriptions for any such decisions that haven't made it into this file yet.
