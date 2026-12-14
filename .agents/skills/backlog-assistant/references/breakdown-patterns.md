# Breakdown Patterns

The goal of Epic Breakdown is to produce thin **vertical slices** of value that cut through all required layers end-to-end — never horizontal slices of a single layer. Each slice should individually satisfy INVEST.

## INVEST

| Letter | Means | What it asks of a Story |
|---|---|---|
| **I** | Independent | Can be prioritised on something other than technical dependency |
| **N** | Negotiable | Leaves room for collaboration on the details of what and how |
| **V** | Valuable | Adds a visible increment of value for a user — not a component, layer, or task |
| **E** | Estimable | Defined enough that the team can size it relative to other stories |
| **S** | Small | When it reaches the top of the backlog, 6–10 fit in a sprint |
| **T** | Testable | A concrete change in system behaviour with a way to know it is done |

A Story must be a **vertical slice** through the architecture — touching whatever layers are needed (UI, logic, API, persistence, tests) to deliver an observable, demoable change in behaviour.

## The 3-Step Flow

1. **Check the Epic**: If persona or outcome is unclear, ask before slicing. Never invent.
2. **Apply a pattern**: Walk the patterns below. The first that fits is usually the right one.
3. **Evaluate the split**: Confirm each slice is vertical, satisfies INVEST, and together they cover the Epic's value without gaps.

## The 9 Patterns

1. **Workflow Steps** — Slice the simplest end-to-end path first (beginning → end), then add middle steps and special cases as separate slices. *(Avoid slicing strictly step-by-step when middle steps deliver no standalone value.)*
2. **Operations (CRUD)** — Verbs like *manage*, *handle*, or *support* hide distinct operations (e.g. create, edit, delete). Ask which operations are in scope.
3. **Business Rule Variations** — Split distinct business-rule interpretations into separate stories.
4. **Variations in Data** — Start with the simplest data shape or single language/region; add richer data variants later.
5. **Data Entry Methods** — Deliver a simple input first, then a richer UI (e.g. basic text input → interactive picker).
6. **Major Effort** — When the first variant carries most of the effort and additional variants are cheap, make Story 1 "support one variant" and Story 2 "support the remaining variants".
7. **Simple / Complex** — Capture the core simplest version as one Story and split each edge case or option into its own slice.
8. **Defer Non-functional** — Make it work first, then add performance/scale/accessibility hardening as a follow-up slice (use sparingly).
9. **Break out a Spike** — When the unknown is technical/implementation rather than user-facing scope, create a time-boxed `[Spike] ` Story to produce knowledge first, followed by the implementation Story. A Spike is the only acceptable non-vertical slice.

## Picking a Pattern Fast

1. **Workflow Steps** — when you see stages or steps
2. **Operations** — when you see *manage / handle / support*
3. **Business Rule Variations** — when behaviour depends on multiple rule sets
4. **Simple / Complex** — fallback: pull out the core, split off variants
5. **Break out a Spike** — when implementation is the main unknown

## What NOT to Do

- Do not split by architectural layer (UI / backend / database).
- Do not create separate "design", "implement", or "test" stories — testing is part of done.
- Do not invent speculative slices the user did not ask for.
- Prefer three solid vertical slices over ten task-shaped items.
