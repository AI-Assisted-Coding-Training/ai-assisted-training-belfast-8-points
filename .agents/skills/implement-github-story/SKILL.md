---
name: implement-github-story
description: Implement a backlog ticket end to end from its GitHub issue URL (e.g. "implement https://github.com/AI-Assisted-Coding-Training/ai-assisted-training-belfast-8-points/issues/7"). Fetches the ticket from the Planning Poker GitHub Project, reviews a plan, independently reviews each implementation task, then hands off to the create-pull-request skill. Use whenever the user asks to implement, build, deliver or work on a ticket/story/issue.
---

# Implement

Deliver one backlog ticket: **fetch → plan → review → implement and review each task → pull request**.

## Core Rules

1. **Repo guard.** Only operate on `AI-Assisted-Coding-Training/ai-assisted-training-belfast-8-points` (`gh repo view --json nameWithOwner -q .nameWithOwner`). Otherwise stop.
2. **Ticket is the source of truth for scope.** Don't invent requirements. If acceptance criteria are missing or ambiguous, ask in chat before planning.
3. **Follow AGENTS.md.** Three static files (`index.html`, `styles.css`, `app.js`), no frameworks, no build step, no backend. Backend behaviour comes only from `docs/api-contract.md`.
4. **Approval gates.** Stop and wait for the user to reply **`approve`** (a) after showing the reviewed plan, before touching code, and (b) inside the `create-pull-request` skill before commit/push/PR. Reading from GitHub needs no approval.
5. **Ask questions in chat, not via question tools** (consistent with other skills here).
6. **Never work on `main`.** Use a feature branch named `<issue-number>-<short-slug>` (create it after plan approval).

## Step 1 — Fetch the ticket

Project: https://github.com/orgs/AI-Assisted-Coding-Training/projects/23/views/1 (org and number come from `.backlog/config.json`).

1. Require the full issue URL from the user, in the form `https://github.com/AI-Assisted-Coding-Training/ai-assisted-training-belfast-8-points/issues/N`. Extract `N` from it. If the user gives only a number (`7`, `#7`), or a URL for a different repository, don't guess: ask them for the full issue URL and stop until they provide it.
2. Read the issue (read-only):
   ```bash
   gh issue view N --repo AI-Assisted-Coding-Training/ai-assisted-training-belfast-8-points --json number,title,body,state,labels,url,assignees
   ```
3. Confirm it is on project 23 and read its status/fields:
   ```bash
   gh project item-list 23 --owner AI-Assisted-Coding-Training --limit 200 --format json
   ```
   Match on `content.number == N`. If `gh` lacks the project scope, tell the user to run `gh auth refresh -s read:project`. If the issue isn't on the project, say so and ask whether to continue.
4. If it is an Epic (has sub-issues), tell the user and ask which Story to implement; don't implement a whole Epic at once.
5. Optionally reuse the `backlog-assistant` fetch workflow, which saves the ticket to `.backlog/tickets/`.
6. Summarise: title, URL, status, acceptance criteria. Flag blockers or gaps.

## Step 2 — Plan

1. Read `AGENTS.md`, `docs/api-contract.md` (if the ticket touches the backend) and the current `index.html`.
2. Draft a plan containing:
   - **Goal** – one sentence tied to the ticket.
   - **Acceptance criteria → implementation mapping** – each criterion and how it will be met.
   - **Changes** – sections of `index.html` (markup, CSS, JS) to add/modify; any other files (and whether the "Stage site" step of `.github/workflows/deploy-pages.yml` needs updating).
   - **Verification** – how each criterion will be checked in a browser (and any scripted checks).
   - **Risks / open questions.**

## Step 3 — Review the plan

1. Critically review the plan against: ticket acceptance criteria (nothing missing, nothing extra), AGENTS.md architecture rules, the API contract (message shapes, errors, reconnect semantics), accessibility (keyboard, focus, labels), and error/empty/loading states.
2. For non-trivial tickets, get a second opinion from the `rubber-duck` agent, passing the plan and ticket text.
3. Revise the plan with the findings and list what changed in review.
4. Show the final plan and review notes in chat and **wait for `approve`**.

## Step 4 — Implement

1. Create the branch `<N>-<slug>` from up-to-date `main`.
2. Break the approved plan into implementation tasks. Before each task, capture enough of its starting state to distinguish its changes from earlier or unrelated work, including uncommitted changes. Implement each task within the approved plan, keeping to `index.html`, `styles.css` and `app.js`; if another file is required, add it to the "Stage site" step of `deploy-pages.yml`.
3. After **each task**, complete the independent review and fix/re-review loop in Step 5 before starting the next task. The main agent reruns the relevant tests and checks after every review, even when there are no findings.
4. If the work changes how future agents should work (new file/folder, dependency, URL scheme, process), update `AGENTS.md` as part of the relevant task and include that change in its review.
5. After all tasks, verify the full story: serve statically (e.g. `python3 -m http.server`) and exercise each acceptance criterion; check the browser console for errors. Stop any server you start. Fix issues and re-verify.
6. Report: criteria met, how verified, and anything not verified.

## Step 5 — Independent review (cross-family reviewer)

After each implementation task, get that task's changes reviewed by a sub-agent running on a **different model family** from the one that wrote them, so it doesn't share the author's blind spots.

1. Identify your own model family (Claude, GPT or Gemini). Pick a reviewer model from a **different** family from those available to the `task` tool (e.g. implemented on Claude → review on a GPT or Gemini model). If a different family cannot be selected or verified under the runtime's rules, say so and ask the user how to proceed; don't silently fall back or claim the requirement was met.
2. Launch it with the `task` tool using `agent_type: "code-review"` and the chosen cross-family model when runtime permissions allow. Instruct the reviewer to load and follow the `code-review` skill; give it the path `.agents/skills/code-review/SKILL.md` and, if the skill cannot be loaded, instruct it to read and follow that file. Give it complete context, because it can't see this conversation:
   - the ticket number, title and acceptance criteria, and the specific task's requirements;
   - the exact changes made by this task, including staged, unstaged and untracked changes, distinguished from earlier or unrelated work;
   - the repo rules to check against: `AGENTS.md` (three static files, no frameworks/build step), `docs/api-contract.md` for backend behaviour, accessibility, and error/empty/loading states;
   - that it is **read-only**: report findings, don't edit files.
3. Ask for findings ranked by severity (blocking / should-fix / nit), each with file and line, and a verdict on the requirements addressed by this task. Do not claim that later, unimplemented acceptance criteria are met.
4. **Triage → fix → re-review loop** (cap at 2 re-review rounds):
   - Triage each finding yourself. Fix every valid blocking and should-fix item; note any you reject with a one-line reason (don't silently drop a finding).
   - Rerun the relevant tests and checks for this task, including when there are no findings. Report any checks that cannot be run.
   - If there are no findings requiring fixes, finish this task's review after the checks; otherwise re-review the fixes below.
   - Send the fixes back to the **same reviewer agent** with `write_agent` (same-task follow-up, so it keeps the original context): list what you changed for each finding it raised, and ask it to re-review specifically whether those findings are resolved and whether the fixes introduced anything new. If the agent is no longer addressable, launch a fresh `code-review` task on the same cross-family model, scoped only to the diff since the last review plus the prior findings list.
   - If the reviewer confirms all blocking and should-fix items are resolved, exit the loop.
   - If it raises further blocking/should-fix items and you're under the 2-round cap, repeat the triage → fix → re-review step.
   - If blocking items remain after 2 rounds, stop: don't open the PR. Report the outstanding items to the user in chat and ask how to proceed (accept the risk, keep iterating, or rework the approach).
5. Report in chat: reviewer model used, number of rounds, findings, what was fixed, what was declined and why, and final reviewer verdict. Carry this into the PR description's Testing section.

## Step 6 — Pull request

Invoke the `create-pull-request` skill and follow it fully (its own approval gate, draft PR, `Closes #N`). Tell it the issue number `N` so it doesn't have to infer it. Then share the PR URL.
