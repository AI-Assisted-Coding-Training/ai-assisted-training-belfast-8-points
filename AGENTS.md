## Context

This repository is a training project worked on with an AI coding agent (GitHub Copilot Chat / Copilot CLI) in VS Code. It contains only the **frontend** for Planning Poker. The backend is a separate, pre-existing service — do not try to build, run, or modify a backend; there isn't one here. `docs/api-contract.md` is the complete and authoritative description of how the frontend must talk to it (WebSocket messages, HTTP health check, error vocabulary).

Feature scope, UI behaviour and acceptance criteria are **not** defined in this repo's code — they live in the project backlog (GitHub Issues / Project). Don't invent requirements; ask or check the backlog when scope is unclear.

No application code exists yet in this repo — the single HTML file described below is the primary deliverable. The frontend is deployed to GitHub Pages, so the entry file's name/location must match whatever publishing source is configured for Pages (confirm before assuming `index.html` at the root).

## Deployment

- GitHub Pages is configured for **workflow** deploys (source: `main`, `/`). The entry file is `index.html` at the repo root.
- `.github/workflows/deploy-pages.yml` deploys on every push to `main` (and manually via `workflow_dispatch`). It copies `index.html` into `_site/` and publishes it — **if you add another file the app needs (e.g. an asset), add it to the "Stage site" step.**
- `index.html` currently holds a tongue-in-cheek "Coming Soon" placeholder; replace its contents when the real app is built (keep the single-file rule).

## Architecture

- Build the entire application as a single HTML file containing all HTML, CSS, and JavaScript.
- Do not use frameworks (such as React), build systems, bundlers, or preprocessors — use plain HTML, CSS, and vanilla JavaScript only.
- There is no build step: changes are tested by opening the HTML file directly in a browser (or serving it statically).

## Skills available

| Skill | Use when |
|---|---|
| `backlog-assistant` | Creating/refining Epics and Stories, breaking an Epic into Draft Stories, or fetching/syncing tickets with GitHub Issues and Projects. Never used to implement code. |
| `grilling` | The user wants a plan, decision or idea stress-tested with rigorous questioning. |
| `process-transcripts` | Workshop/meeting transcripts have been dropped in `transcripts/in/` and need turning into structured summaries in `transcripts/out/`. |
| `create-pull-request` | Opening/creating/raising a pull request for the current branch against `main`, with a structured, diff-grounded description. |

## Tips for AI agents

- Treat `docs/api-contract.md` as the single source of truth for backend behaviour — don't guess at message shapes, error strings, or host/reveal/reset semantics; they're all specified there.
- The backend URL and protocol (`wss://.../ws?room=...&name=...&deck=...`) are fixed; the frontend only needs to decide how to surface the room ID in its own URL scheme.
- Keep everything in one HTML file per the Architecture rules above; don't introduce `npm`, bundlers, or multi-file JS modules.
- Before adding a feature, check whether it's already scoped in the backlog rather than assuming requirements.

## Keeping this file current

AGENTS.md is shared memory for every agent working here. If you make a decision that changes how future agents should work in this repo — e.g. picking a room-ID URL scheme, adding a new top-level file/folder, introducing a dependency, or changing a process described in this file — update AGENTS.md in the same change, and call it out explicitly in your summary/PR description so it isn't missed in review. Before starting work, skim recent commits/PR descriptions for any such decisions that haven't made it into this file yet.
