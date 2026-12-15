---
name: code-review
description: Review code changes for actionable bugs, regressions, and unmet requirements. Use for a requested code review or when reviewing an implementation task in the implement-github-story workflow.
---

# Code Review

Review the requested changes independently and report actionable findings. This is a read-only review: do not modify files, create commits, or make GitHub writes.

## Review

1. Establish the review scope and requirements. For an implementation task, use the task description, acceptance criteria, and task-specific changes provided by the caller, including uncommitted changes. For a standalone review, use the user's specified scope; otherwise inspect staged and unstaged changes, or the branch diff against `main` if there are no uncommitted changes.
2. Read the actual changes and enough surrounding code and tests to understand their behavior. Consult `AGENTS.md` and, when relevant, `docs/api-contract.md` and the ticket's acceptance criteria. Do not treat the author's summary as evidence that the implementation is correct.
3. Check for concrete correctness issues, regressions, missing requirements, error handling, privacy, accessibility, and gaps in relevant tests. Consider reconnection and server-state behavior when the changes touch room collaboration. Focus on issues introduced by the reviewed changes; avoid speculative concerns and style-only feedback.
4. Run focused, safe checks when useful and permitted. State what was and was not verified; do not claim a check passed without running it.

## Report

List actionable findings first, ordered by severity. For each, include a concise title, file and line, the scenario that triggers the problem, and its impact. Provide enough evidence for the main agent or user to reproduce and fix it. State explicitly if there are no findings, and note any verification limitations or remaining risks.

When called from the implementation workflow, return findings to the main agent; do not fix them yourself. The main agent decides how to address them and reruns the relevant tests.
