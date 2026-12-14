# Issue tracker: Local Markdown

- Publish new specs at `.scratch/<feature-slug>/spec.md`.
- For `001-seeker-flow`, use the existing `.scratch/001-seeker-flow.md` as the spec.
- Create one ticket per file at `.scratch/<feature-slug>/issues/NN-<slug>.md`, starting at 01.
- Fetch a ticket by path or by number within its feature.
- Near the top, record `Status:` using `triage-labels.md` and `Blocked by:` with ticket numbers or `none`.
- Append discussion under `## Comments`.

## Implementation

Start only `ready-for-agent` tickets whose blockers are all `resolved`.
Set `Status: claimed` before starting. After merging into the integration branch,
record the commit under `## Comments` and set `Status: resolved`.

## Wayfinding

Use `.scratch/<effort>/map.md` for Notes, Decisions-so-far and Fog.
Give each child ticket a `Type:` of research, prototype, grilling or task.
Claim the first open, unblocked, unclaimed ticket in number order.
Append the result under `## Answer`, mark it resolved and add a summary
and link to Decisions-so-far in the map.
