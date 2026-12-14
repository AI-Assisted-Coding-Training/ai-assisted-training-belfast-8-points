# Ticket Templates & Content Rules

Use standard GitHub Markdown for all Tickets. Replace `{{PROJECT_NAME}}` with `projectName` from `.backlog/config.json`.

---

## Shared Rules

### Title

- Clear, concise, professional, **7–8 words maximum** (if longer, suggest a shorter title before writing). Never state the word count or limit in messages to the user.
- Starts with a capital letter and has at least two words.
- **Stories** start with an action verb (e.g. `Add`, `Create`, `Update`, `Display`, `Enable`, `Investigate`, `Research`).
- **Spikes** start with `[Spike] ` — exact casing (capital `S` only), followed by a single space (e.g. `[Spike] Investigate real-time voting options`).

### Writing Style

- Every section **except** `Technical Notes` and `Testing Notes` must be written for a **non-technical audience** (business analysts, product owners, stakeholders).
- No code formatting, file paths, field names, variable names, or library/class names outside `Technical Notes` and `Testing Notes`.

### Value Statement (Introduction)

Used at the top of both Epics and Stories (no section heading above it):

```markdown
**As the** {{PROJECT_NAME}} {PERSONA}

**I want** {GOAL}

**So that** {OUTCOME}
```

- Put each of the three lines in its own paragraph (blank line between them) so Markdown renders them on separate lines, never as one run-on line.
- Always use `**As the** {{PROJECT_NAME}} {PERSONA}` — never `As a`.
- **PERSONA**: who interacts with the system (e.g. Facilitator, Participant, Product Owner).
- **GOAL**: what they want to do.
- **OUTCOME**: the business or user value they get.
- Never put technical implementation details in the value statement.

---

## Epic Template

Include only the sections below (omit empty optional sections if genuinely not applicable, or note `None` where helpful). Keep the entire Epic business-oriented — never mention code files or low-level technical details.

```markdown
**As the** {{PROJECT_NAME}} {PERSONA}

**I want** {GOAL}

**So that** {OUTCOME}

## Background
3–4 sentences explaining what this epic is about, what we are trying to achieve, and why. Optionally followed by concise bullet points.

## Materials
- Short summary of reference document or link: <https://example.com>

## Scope
- Clear bulleted list of what is in scope and required to deliver this epic

## Out of Scope
- Clear bulleted list of what is explicitly excluded from this epic

## Dependencies
- Dependencies on other teams, external systems, or prerequisite work
```

---

## Draft Story Template (Created During Epic Breakdown)

When Epic Breakdown creates Stories in GitHub for the first time, include **only** the value statement — plus a `## Dependencies` section **only** if the Story is blocked by another Story.

```markdown
**As the** {{PROJECT_NAME}} {PERSONA}

**I want** {GOAL}

**So that** {OUTCOME}

## Dependencies
- Blocked by #<issue-number>
```

*(Omit `## Dependencies` completely if the Story has no blockers.)*

---

## Refined Story Template

```markdown
**As the** {{PROJECT_NAME}} {PERSONA}

**I want** {GOAL}

**So that** {OUTCOME}

## Acceptance Criteria
- AC01: Observable, user-facing outcome written in past tense without a trailing full stop
- AC02: Second testable outcome written for a non-technical reader without a trailing full stop

## Out of Scope
- Related items explicitly excluded from this story (optional — omit section if none)

## Technical Notes
- Actionable imperative bullet describing module/workflow-level approach, constraints, or dependencies
- Do not include low-level class or function names that go stale quickly

## Testing Notes
- Actionable imperative bullet describing unit, integration, E2E, or manual verification steps
- Edge cases to verify
```

### Acceptance Criteria Rules

- Format: `- AC01: <description>`, `- AC02: <description>`, sequential two-digit IDs, no gaps, max 15 items.
- **Past-tense** phrasing describing completed observable behaviour.
- **No trailing full stop** at the end of AC items.
- **Business-friendly** — no file paths, env vars, API fields, or internal code jargon.
  - Bad: `Session state is stored in localStorage under key pp_session`
  - Good: `Participant remains in the voting session after refreshing the browser`
