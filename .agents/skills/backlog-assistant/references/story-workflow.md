# Story Workflow (Create & Refine)

Use this workflow to refine an existing Draft Story (`#N`) or create a new Story from scratch.

Read `references/templates.md` for formatting rules and `references/github-cli.md` for GitHub operations.

**Absolutely NEVER implement code changes.**

---

## Step 1 — Load Context

- **If refining an existing Story**: locate the local Markdown file in `.backlog/`, or fetch `#N` from GitHub (read-only, no `approve` needed) and save it inside `.backlog/`. If you also have its parent Epic locally or know its `#N`, keep that context in mind so scope stays aligned.
- **If creating a new Story**: determine if it belongs under an existing Epic (`#N`). Read any context the user provided and treat settled decisions as answered.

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

- Persona, goal, and outcome (verify or sharpen the existing value statement)
- Observable, testable Acceptance Criteria (happy path + key edge cases)
- Explicit Out of Scope boundaries
- Dependencies or prerequisites
- Mid-level technical approach (modules, workflows, APIs — **not** low-level class/function names or a full implementation plan)
- Testing approach (unit, integration, E2E, manual checks)
- **Scope split check**: if the Story covers multiple independent deliverables, flag it and propose splitting. Let the user decide.

Never invent personas, thresholds, third-party choices, deadlines, or team names.

---

## Step 3 — Present Summary & Draft Markdown

1. Present a concise summary covering:
   - Story title (keep it ≤ 7–8 words, never mention the word count or limit to the user; starts with an action verb, or `[Spike] ` for spikes)
   - Persona, goal, and outcome
   - Key Acceptance Criteria
   - Technical approach (module/workflow level) and Testing strategy
2. Once the user confirms the summary, write the full Refined Story Markdown file inside the discovered `.backlog/` folder following the **Refined Story Template** in `references/templates.md`:
   - Keep `Introduction`, `Acceptance Criteria`, and `Out of Scope` completely free of technical jargon or code identifiers.
   - Use sequential `AC01:`, `AC02:`, ... in past tense with no trailing full stops.
   - Write `Technical Notes` and `Testing Notes` as actionable imperative bullets.

---

## Step 4 — Approval Gate & Sync to GitHub

Show the user:
1. The **full Story title and Markdown content** (and the local file path inside `.backlog/`).
2. A **plain-English explanation** of what will happen in GitHub:
   - *Updating*: "I will update Story `#<N>` in `<owner/repo>` with the refined content shown above."
   - *Creating*: "I will create a new Story issue in `<owner/repo>`, add it to Shared Project `#<projectNumber>` (`<projectTitle>`) with IssueType **Story**" (and "link it as a sub-issue under Epic `#<EPIC_N>`" if linked to an Epic).
3. **Do NOT show raw `gh` CLI commands in chat.**
4. Ask: **"If everything looks good, please type `approve` so I can proceed."**

**Hard stop.** Wait until the user explicitly types `approve`.

Once approved:
- Execute the GitHub update or create steps from `references/github-cli.md`.
- Silently update the local Markdown file name/reference if newly created.
- Give a brief, plain-English confirmation with the Story title, clickable GitHub URL, and `#N`. Omit internal details like local filenames or project metadata unless something went wrong.
