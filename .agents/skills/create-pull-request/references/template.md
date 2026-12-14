# Pull Request Body Template

Fill every section from the real `git log`/`git diff` output gathered in Step 3 of `SKILL.md` — never invent content. Omit the "Related issue" `Closes` line or the "AGENTS.md updated" section as noted below if they don't apply.

```markdown
## Summary

2-4 sentences (or a short bullet list) describing what this PR does and why, in plain English.

## Changes

- One bullet per meaningful change, grounded in `git diff main...HEAD`
- Group related file changes into a single bullet where sensible

## Related issue

Closes #<N>
<!-- If no issue was identified or confirmed with the user, write "No linked issue" instead of the Closes line. -->

## AGENTS.md updated

⚠️ This PR updates AGENTS.md — <one-line summary of what changed and why future agents need to know>
<!-- Omit this entire section if AGENTS.md is not part of the diff. -->

## Testing

How this was verified — e.g. opened the HTML file directly in a browser and exercised <specific flow>, or "Documentation-only change, no testing required".
```
