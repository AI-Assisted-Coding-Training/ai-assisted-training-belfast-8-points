---
name: create-pull-request
description: Open a pull request for the current branch against main using the gh CLI, with a structured description (title, summary of changes grounded in the real diff, linked issue, testing notes, and an explicit callout if AGENTS.md changed). Use whenever the user wants to open, create, raise, or submit a pull request.
---

# Create Pull Request

Open a well-structured pull request for the current branch, using the `gh` CLI.

## Core Rules

1. **Repo guard.** This skill only operates on `AI-Assisted-Coding-Training/ai-assisted-training-belfast-8-points`. Verify with `gh repo view --json nameWithOwner -q .nameWithOwner` before doing anything else. If it doesn't match, stop and tell the user this skill isn't scoped for the current repository.
2. **Never invent the summary.** Ground the title, summary, and changes list in the actual `git log`/`git diff` output against `main` — never guess at what changed.
3. **Hard approval gate on every GitHub write.** Read operations (repo check, `gh auth status`, `git log`/`git diff`, branch/push checks) run automatically. Before running `gh pr create` (or any `git commit`/`git push` performed on the user's behalf per Step 2):
   - Show the full drafted PR title and body in chat.
   - Ask the user to type **`approve`** to proceed. **Stop and wait.** Do not create the commit, push, or PR until the user explicitly replies `approve`.
4. **Ask questions directly in chat, not through tools.** Do not use `ask_user` or similar question tools for this skill's clarifications (e.g. which issue this closes, or a commit message) or for the approval gate — ask in chat and wait for the reply, consistent with the other skills in this repo.
5. **Base branch is always `main`.** This repo only has one long-lived branch.
6. **Open PRs as drafts.** Always pass `--draft` to `gh pr create`. The user marks it ready for review themselves once satisfied.
7. **No duplicate check.** Don't check for an existing PR on the branch before creating one — just proceed through the steps below.

---

## Step 1 — Preflight

1. Verify `gh --version` and `gh auth status` succeed (read-only).
2. Verify the repo guard (Core Rule 1).
3. Get the current branch: `git branch --show-current`. If it's `main`, stop and tell the user they need to be on a feature branch first — don't create a PR from `main` into itself.

## Step 2 — Ensure the branch is committed and pushed

1. Check `git status --porcelain` for uncommitted changes.
   - If there are uncommitted changes: ask the user in chat whether to commit them, and if so, propose a concise commit message based on `git diff` (don't invent unrelated content). Wait for their go-ahead before running `git add`/`git commit`.
2. Check whether the branch has an upstream (`git rev-parse --abbrev-ref --symbolic-full-name @{u}` or equivalent) and whether local commits are ahead of it.
   - If the branch has no upstream, or has unpushed commits: tell the user you need to push, then run `git push -u origin <branch>` (only after the approval gate in Step 5 — push is a write, so fold it into the same approval alongside the PR creation itself).

## Step 3 — Gather the real diff

Run (read-only):

```bash
git log main..HEAD --oneline
git diff main...HEAD --stat
git diff main...HEAD
```

Use this output — not assumptions — to write the Summary and Changes sections in `references/template.md`.

## Step 4 — Determine the linked issue

1. Try to infer an issue number from the current branch name (e.g. a leading or embedded number like `42-add-voting`, `issue-42-fix-x`, `fix/validate-room-id-42`).
2. If found, propose `Closes #<N>` and show which issue that is (e.g. via `gh issue view <N> --json title` to sanity-check the title makes sense for this branch).
3. If no number can be inferred, or it looks wrong, ask the user directly in chat which issue (if any) this PR closes. If none, omit the "Related issue" section's `Closes` line and say so explicitly (e.g. "No linked issue").

## Step 5 — Check for an AGENTS.md callout

1. Check whether `AGENTS.md` appears in `git diff main...HEAD --name-only`.
2. If it does, the PR body **must** include the "AGENTS.md updated" section from `references/template.md`, summarising what changed in it and why future agents need to know (per AGENTS.md's own "Keeping this file current" rule).
3. If it doesn't, omit that section entirely.

## Step 6 — Draft and approve

1. Fill in `references/template.md` using the gathered diff, issue link, and AGENTS.md callout (if any).
2. Show the full title and body in chat.
3. Ask the user to type `approve`. **Stop and wait.**

## Step 7 — Create the PR

Once approved (and after any pending commit/push from Step 2):

```bash
gh pr create --repo AI-Assisted-Coding-Training/ai-assisted-training-belfast-8-points \
  --base main --head <branch> --draft \
  --title "<TITLE>" --body-file "<BODY_FILE>"
```

Report the returned PR URL back to the user.
