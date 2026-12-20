## Interface

Follow [Field Kit](DESIGN.md) for all interface changes. For the Seeker's F migration, obey the single dock and sole-exit Ask/Close contract, preserve the mobile baseline invariants, and keep changes inside the Seeker scope so Hider surfaces, shared links, saved rounds/drafts, map preferences, question rules and area calculations do not change. The [F migration spec](.scratch/design-f/spec.md) owns behavior; the [verification companion](.scratch/design-f/verification.md) owns commands and evidence.

Do not add a second shell exit, a modal overlay, or a second open/closed state flag. Collapse stays separate from Close. Treat the phone floating-Close cutoff and the wide rail threshold as provisional until verified, and keep the existing map styles as the shipping default until the basemap decision is recorded.

## Agent skills

### Issue tracker

Track specs and tickets in local Markdown under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Use the single-context layout: `CONTEXT.md` and `docs/adr/`. See `docs/agents/domain.md`.
