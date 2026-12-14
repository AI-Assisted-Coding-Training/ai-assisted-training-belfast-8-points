# Epic Workflow (Create & Refine)

Use this workflow to create a new Epic or refine an existing Epic (`#N`).

Read `references/templates.md` for formatting rules and `references/github-cli.md` for GitHub operations.

**Absolutely NEVER implement code changes.**

---

## Step 1 — Gather Existing Context

- **If refining an existing Epic**: locate the local Markdown file in `.backlog/`, or fetch `#N` from GitHub (read-only, no `approve` needed) and save it inside `.backlog/`.
- **If creating a new Epic**: read any context the user provided (files, notes, links, or chat messages). Treat decisions already stated in that context as settled — do not re-ask them.

---

## Step 2 — Interview the User

Interview the user in **rounds** until you reach a shared understanding.

The **frontier** is every question whose prerequisites are already settled — the questions you can ask now without guessing at answers you haven't heard yet.

Each round:
1. Ask all frontier questions, numbered (`Q1`, `Q2`, ...) with concrete multiple-choice options (`A`, `B`, `C`, ...) and mark the recommended choice with `[RECOMMENDED]`.
2. Use this exact format for every question:

```markdown
**Q1 - <Clear question?>**

- A: <Option A> [RECOMMENDED]
- B: <Option B>
- C: <Option C>
```

3. Wait for the user's answers before asking the next round.

Stop when the frontier is empty — every branch visited, nothing left silently assumed.

### Areas to Probe (skip if already answered)

- Persona, goal, and business outcome
- Background context and motivation
- Scope boundaries — what is explicitly in scope and out of scope
- Dependencies with other teams, systems, or external work
- Materials / reference links (e.g. API contracts, design docs)
- **Scope check**: if the epic spans distinct independent themes that would be better delivered as separate epics, flag this and propose a split. Let the user decide.

Never go into low-level implementation details (keep Epics business-oriented). Never invent personas, thresholds, deadlines, or team names.

---

## Step 3 — Present Summary & Draft Markdown

1. Present a concise summary covering:
   - Proposed Epic title (keep it ≤ 7–8 words, but never mention the word count or limit to the user)
   - Persona, goal, and outcome
   - Key scope items, out-of-scope items, dependencies, and materials
2. Once the user confirms the summary (or if no further changes are needed), write the full Epic Markdown file inside the discovered `.backlog/` folder following `references/templates.md`.

---

## Step 4 — Approval Gate & Sync to GitHub

Show the user:
1. The **full Epic title and Markdown content** (and the local file path inside `.backlog/`).
2. A **plain-English explanation** of what will happen in GitHub:
   - *Creating*: "I will create a new Epic issue in `<owner/repo>`, add it to Shared Project `#<projectNumber>` (`<projectTitle>`), and set its IssueType to **Epic**."
   - *Updating*: "I will update Epic `#<N>` in `<owner/repo>` with the new title/body shown above."
3. **Do NOT show raw `gh` CLI commands in chat.**
4. Ask: **"If everything looks good, please type `approve` so I can proceed."**

**Hard stop.** Wait until the user explicitly types `approve`.

Once approved:
- Execute the GitHub create or update steps from `references/github-cli.md`.
- Silently update the local Markdown file name/reference with the assigned `#N` if newly created.
- Give a brief, plain-English confirmation with the Epic title, clickable GitHub URL, and `#N`, and (when newly created) suggest breaking it down into stories next. Omit internal details like local filenames, config changes, or project metadata unless something went wrong.
