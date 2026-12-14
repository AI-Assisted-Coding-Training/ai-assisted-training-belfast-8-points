# Epic Breakdown Workflow

Slice an Epic into vertical, INVEST-compliant **Draft Stories** and create them in GitHub linked as native sub-issues of the Epic.

Read `references/breakdown-patterns.md`, `references/templates.md`, and `references/github-cli.md`.

**Absolutely NEVER implement code changes.**

---

## Step 1 — Load the Epic and Existing Stories

1. Ensure you have the Epic's GitHub issue number (`#N`). If not provided, ask the user.
2. Fetch the Epic and all of its existing linked sub-issue Stories from GitHub (read-only, no `approve` needed) and save them inside `.backlog/`.
3. Treat any already-existing Stories as read-only context so you do not duplicate them.

---

## Step 2 — Check INVEST & Interview the User

1. Check whether the Epic satisfies INVEST (minus Small). If the Epic lacks a clear persona or user value (e.g. a technical task pretending to be an Epic), surface the gap and resolve it with the user before slicing.
2. Identify the splitting pattern(s) from `references/breakdown-patterns.md` that fit best.
3. Interview the user **one question at a time** using this exact format (marking the recommended choice with `[RECOMMENDED]`). Skip anything already answered in the Epic or user context:

```markdown
**Q1 - <Clear question?>**

- A: <Option A> [RECOMMENDED]
- B: <Option B>
- C: <Option C>
```
4. Probe:
   - Dominant splitting pattern (propose the best fit with a one-line rationale)
   - Unknowns surfaced by the pattern (workflow middle steps, CRUD operations behind "manage/support", rule variations, non-functional thresholds)
   - Whether a `[Spike]` Story is needed up front for an implementation unknown

Never invent personas, thresholds, third-party choices, or deadlines.

---

## Step 3 — Propose the Story Breakdown

Present the proposed **Draft Stories** as a plain **numbered list** in recommended creation/delivery order (most independent / prerequisite slices first). Each item has only:

- **Title** (keep it ≤ 7–8 words, never mention the word count or limit to the user; starts with an action verb, or `[Spike] ` for spikes)
- **Blocked by**: only if blocked — appended to the title in brackets as `(Blocked by: 1, 3)`, listing the other Stories (existing `#N` or earlier list numbers) that must complete first. Numbers only, no explanation. Omit entirely if not blocked.

Do **not** show value statements (As the / I want / So that) or any other detail here; the user reviews them in the saved files in Step 4.

Example:
1. Display team members on Europe map
2. View team member picture from map pin (Blocked by: 1)

Ask the user:
- Does the granularity feel right (too coarse or too fine)?
- Are the dependencies accurate?
- Should any Stories be merged, split, or removed?

Iterate until the user agrees with the list.

---

## Step 4 — Save Local Files, Approval Gate & Batch Create in GitHub

1. Save each proposed Draft Story as a Markdown file inside the discovered `.backlog/` folder using the **Draft Story Template** in `references/templates.md` (draft the value statement + `## Dependencies` if blocked — do **not** fill in Acceptance Criteria, Technical Notes, or Testing Notes yet; those happen during Story Refinement).
2. Tell the user briefly that the draft Stories have been saved, ask them to review (and edit) the files, and ask whether you can proceed with creating them in GitHub. Do **not** list the stories, titles, value statements, file paths, or GitHub details in chat — the user sees the changed files in the VS Code UI.
3. **Do NOT show raw `gh` CLI commands in chat.**

Example message: *"The draft Stories have been saved. Please review them and let me know if I can proceed with creating them in GitHub."*

**Hard stop.** Wait until the user explicitly confirms they want to proceed (one confirmation covers all Draft Stories in the breakdown). Re-read the files first so the user's edits are used.

Once approved:
- Create the Stories sequentially in dependency order using `references/github-cli.md`, substituting real `#N` numbers into any `Blocked by #<N>` lines as prerequisites are created.
- Add each Story to the Shared Project with `IssueType = Story` and link it as a native sub-issue of the Epic.
- Update the local Markdown filenames with their assigned `#N`.
- Report the created Stories **always** as a two-column Markdown table in delivery order, exactly in this format, with no extra columns, no raw URLs and no extra commentary around it. The `#N` is a link to the issue's GitHub URL, and the title has no dependency info:

  | # | Title |
  |---|-------|
  | [#19](<issue URL>) | [Spike] Investigate joke of the day sources |
  | [#20](<issue URL>) | Display joke of the day on board |

  Then suggest refining them one by one next.
