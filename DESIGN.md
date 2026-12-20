# Field Kit

Players use the map outdoors, often with one hand. Keep the map open and usable while they ask questions and record clues.

The Seeker is migrating to design F: F combines Atlas's warm paper and ink with Signal's single floating Ask/Close control. The mobile baseline frozen on `1e171c4` is required behavior, not a draft style to replace. See the [F migration spec](.scratch/design-f/spec.md) for behavior and the [verification companion](.scratch/design-f/verification.md) for commands, measurements, screenshots and evidence.

## Scope and Hider boundary

- F applies to Seeker surfaces only. Scope the Seeker's paper/ink tokens and shell styles so Hider questions and answers, shared links, saved rounds, drafts, map preferences, question rules and area calculations stay unchanged.
- Stored map style is an independent display preference; paper/ink UI must not change or override it. Geographic and clue colours stay in `src/components/SeekerMap/mapColors.ts`.
- Keep the Hider panel variant's existing behavior, including its placement and drag behavior. Do not leak Seeker-only shell changes into Hider routes.

## Layout and the single Ask/Close contract

- Group Clues, Layers, remaining/Fit, hint and pending status in one compact dock surface. On the phone idle map, the floating Ask button is separate from that dock and lives at the lower right. Do not add a second floating circle, a backdrop, a toast over the sheet, or duplicated pending/Fit status.
- Use one logical Ask/Close control with at most one placement at a time and never render a duplicate shell exit:
  - **Idle map:** the floating Ask control sits outside the dock and opens the question picker. Clues and Layers remain grouped in the dock to its left.
  - **Clues or Layers open:** the floating control still says Ask and opens the picker; the sheet header Close is the sole exit and Collapse stays separate.
  - **Ask, guided question or editor:** hide the idle dock's remaining/Fit, hint, pending row, nav and chassis while asking. The same anchored control may become `× Close` only when closing is state-safe and geometry-safe; suppress the sheet header's duplicate Close in that floating mode. Otherwise render no floating key and use the sheet header Close alone.
  - **Placement, pending detail, awaiting-answer steps, share fallback or answer review:** never render the floating key, even on wide screens. The header Close is the sole shell exit; Confirm/Cancel placement actions and the review-specific Dismiss action remain available. Long-share fallback keeps the sheet body fixed and scrolls only the selectable message field.
  - **Collapsed/minimized:** keep the same sole Close placement. Collapse/Reopen is a separate toggle, available only when placement is not active, and must never be reused as Close or vice versa.
- Close never saves, shares, removes or confirms anything. It cancels active placement, clears temporary editor/preview state and exits the workspace while preserving the independent draft slot, live walk and original records. Only collapse/reopen restores the mounted panel in one tap without a Resume banner.
- Keep the visible label and accessible name in agreement (`Ask` or a Close label containing “Close”), expose `aria-expanded` while the Ask surface is open, and reference the mounted panel with `aria-controls` while acting as Close. Derive the mode from existing panel/pending/placement/geometry state rather than adding a second open/closed boolean. Return focus to the invoking control after dismissal; collapse/reopen keeps focus on the same toggle.
- On wide screens keep Back as one step up to Ask; on phones the question arrow collapses rather than navigating. Add explicit test hooks such as `data-control="ask|close"` when implementing F shell behavior.

## Mobile baseline invariants

These locks from the decluttered mobile Seeker must remain true through the F migration:

1. One compact group holds the secondary controls and status; conflict switches the dock to one column. Phone idle has one dock surface plus the separate floating Ask key.
2. While asking, hide remaining/Fit, hint, pending row, Clues/Layers and dock chrome. Only the active sheet and, where safe, the sole Close key remain.
3. Every Ask, Radar, Matching, Thermometer and live-walk step fits without vertical scrolling, clipping or horizontal page scroll at 320×568, 375×667 and 390×844 (and short landscape as verified). Support copy may be visually hidden only when still available to assistive tech.
4. Collapse hides the body without unmounting it. Reopen returns to the exact step with typed values intact and never shows the draft banner or a Resume tap. Collapse is unavailable during placement.
5. Collapse and Close are distinct actions; Close calls the shell exit and preserves the independent draft slot, live walk and original records. Back remains a separate one-step-up action on wide screens.
6. Placement keeps Confirm and Cancel visible and 44px+, keeps the reticle clear of the sheet and controls, disables collapse, and cancels without confirming on Close.
7. Clues Details stays a compact one-row disclosure with `aria-expanded`/`aria-controls`, map inspection highlight, no repeated title/kind inside details, quick answer reversal and Enabled/Disabled state on the collapsed phone row; secondary actions live inside Details on phones and stay direct on wide.
8. Map controls stay reachable. Zoom/reset moves beside geolocate while Clues or Layers is expanded, then returns to the normal stack on collapse. No sheet, dock or Ask/Close key covers geolocate, Settings, zoom or reset.
9. Long share fallback removes duplicate card/hint/phone Map exit, keeps the pending body fixed and non-scrolling, preserves the full selectable message and keeps Share/Copy and pending actions on screen.
10. Radar edits start at Origin (`initialRadarStep({ editing })` returns `origin`); saving preserves clue id, answer, timestamp/order and radius; cancel or Close restores the original clue without auto-entering placement.

## Visual rules from F

Use `src/index.css` for shared values and CSS Modules for component layout. Match Material dialogs and controls in `src/theme.ts` and `src/AppWrapper.tsx` for the Seeker scope only.

- **Paper and ink surfaces:** Paper `#F7F3E8`, raised `#FFFCF4`, inset `#ECE4D2`, rule `#D4CCBA`; strong control boundaries use Atlas `#6E7A7A`, never a decorative rule alone. Ink `#17242C`, secondary `#3F4E56`, action `#0E6A5F`, pressed `#0A5249`, signal/focus `#B83F27`. Pair warning and error colours with text.
- **Type stacks:** Iowan Old Style/Georgia serif for panel titles and preview headings; Helvetica Neue/system sans for controls and copy; tabular mono for counts, percentages and coordinates; 16px inputs where iOS zoom matters. Ship the declared stacks with fallbacks; no network font dependency.
- **Rhythm and shape:** spacing uses 4, 8, 12, 16, 24 or 32px. Starting radii are 4px for controls, 6px for cards/rows and 12px for phone sheets. Use 1px rules, 1.5–2px ink edges, raised offset shadows, not glass or blur. Touch targets stay 44px or larger.
- **Ask key:** circular, 2px ink edge, raised ink/soft shadow. Closed: green fill `#0E6A5F` with paper `+ Ask`. Open: paper fill with ink `× Close`; the `+` rotates 45° over 160ms with pressed translation/shadow, a focus ring of at least 3:1 contrast, and near-zero motion under reduced-motion preferences.
- **Geometry:** phone key target 78px (72px allowed on 320px only if verified), 12px edge inset plus safe areas; single dock at the bottom with the sheet above it, and above the reserved key footprint when floating Close is active. Wide target is a 336px paper rail beside the map where verified, Clues/Layers at the rail foot when open or as a lower-left pair when closed, remaining/Fit readable at map top-left, and a 92px Ask/Close key at map lower-right with 24px right / 22px bottom inset.
- **Map visibility and focus:** the sheet keeps at least 25% of the viewport above it for the map and must not force a compact step to scroll. Reserve safe areas, attribution, map controls and placement controls. Use shared CSS variables for dock/key/sheet offsets so `SeekerPanel`, `App.module.css`, `MapControls.module.css` and safe-area insets agree. Respect reduced motion; keep transitions between 150 and 200ms.

## Provisional rules and open decisions

- **Map style/basemap:** keep the existing light and dark Mapbox styles as the shipping default. F hybrid's muted candidate (`#edf0ef` land, `#aed6ea` water, `#c1dec6` park, white minor streets, `#c8d2da` major roads) is a candidate only: compare it with real streets, clues, remaining-area edges, overlays and outdoor legibility on both light and dark preferences before deciding in ticket 06. Do not ship illustrative transit lines; prototype transit lines, counts and geometry are illustrative only.
- **Floating Close cutoff:** determine the phone cutoff by verification at 320×568, 375×667, 390×844 and 844×390. It is a named capability constant, not a list of device names. Where floating Close is not geometry-safe, the sheet-header fallback is intentional.
- **Wide rail threshold:** compare the live 720px breakpoint with F's 760px/1024px mock split and record the adopted threshold in this file after verifying live map and placement geometry; keep a sheet arrangement if a 336px rail is cramped between 720 and 1023px.
- **Wide pending detail:** the baseline still renders the desktop pending footer Map exit beside the header Close; F must consolidate that to the header Close while preserving review-specific Dismiss.
- **Elevation and placement offsets:** shadow/edge values and the shared dock/key/sheet offset variables are starting points; verify them against the live map, safe areas, map controls and placement controls in tickets 02–05 before treating them as final. Record measurements and outcomes in the [verification companion](.scratch/design-f/verification.md).

## Changes

Reuse the `SeekerPanel` shell and `panel.module.css` controls before adding variants. Share a component when multiple features need the same behaviour. Check narrow phones (320×568, 375×667, 390×844), short landscape, the 719/720 boundary and wide screens (1024×768, 1440×900) on both light and dark maps. Check keyboard focus, enlarged text, long labels, reduced motion and the map area available during point placement. Run the verification companion commands and record evidence in `.scratch/design-f/verification.md`; record the pre-existing ESLint `env` configuration failure separately instead of masking it.
