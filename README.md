# Planning Poker

A web application for agile estimation. Team members join a shared room, vote privately on a work item, reveal the votes together and agree on an estimate.

## Overview

- **Frontend** — this repository. A static web application, deployed to GitHub Pages.
- **Backend** — an existing service, maintained separately. The frontend talks to it over WebSocket as described in the [API contract](docs/api-contract.md).
- **Scope** — features, UI and behaviour are defined in the project backlog. Epics, stories and acceptance criteria are the source of truth for what the application does.

## Prerequisites

- Latest [VS Code](https://code.visualstudio.com/)
- GitHub Copilot licence and the GitHub Copilot Chat extension installed in VS Code
- Any modern web browser

Preflight check: Copilot Chat must reply to `Hello`.

## Getting started

1. Clone the repository.
2. Open it in VS Code.
3. Open Copilot Chat and start working with the agent.

## Project structure

| Path | Contents |
|---|---|
| `docs/` | Project documentation, including the [API contract](docs/api-contract.md) |
| `.agents/skills/` | Agent skills |
| `AGENTS.md` | Instructions for AI agents working in this repository |

## Deployment

The application is built as a static site and deployed to GitHub Pages.

## Sound credits

Sounds are optional and off by default. Each participant can enable them in the room.

- `celebration.mp3`: [Female Warrior Cheer](https://opengameart.org/content/female-warrior-cheer) by SkyRae, CC0 1.0; unmodified, retrieved 2026-12-15. SHA-256: `f8ff06ee7becd03296f346948717dc4b14280704f32cf3a5b28d4d1834ca7ee0`.
- `disagreement.wav`: [Undead Moans](https://opengameart.org/content/undead-moans) by AntumDeluge, CC0 1.0; `undead-1.ogg` converted to PCM WAV, retrieved 2026-12-15. SHA-256: `5c2c32ce288cba63957d6323642cbaf895953c73b9fe0db27f64f42566800410`.

## How we work

- Build the app from three static files: `index.html`, `styles.css` and `app.js`.
- Do not use frameworks (such as React), build systems, bundlers, or preprocessors — use plain HTML, CSS, and vanilla JavaScript only.
