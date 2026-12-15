# Field Kit

Players use the map outdoors, often with one hand. Keep the map visible while they ask questions and record clues.

## Layout

- Keep Clues, Ask and Layers in the same order. Give each panel one primary action.
- Place the active panel above navigation on phones and beside the map on wide screens.
- Scroll long lists inside the panel. Keep the title and close control accessible.
- Reserve space for map controls, attribution and phone safe areas.

## Visual rules

Use `src/index.css` for shared values. Use CSS Modules for component layout. Match Material controls in `src/theme.ts`.

- Use charcoal surfaces, warm white text and muted secondary text on every map style.
- Reserve gold for primary actions, focus and emphasis. Pair warning and error colours with text.
- Keep geographic colours in `src/components/SeekerMap/mapColors.ts`. Use the same colour for each clue type across map styles.
- Use system type at 12px for labels, 14px for body text, 16px for inputs and 20–24px for headings.
- Use tabular numbers for measurements and monospace for coordinates.
- Use spacing of 4, 8, 12, 16, 24 or 32px. Use 6px control corners and 12px panel corners.
- Use 44px or larger touch targets and visible keyboard focus. Show selection with more than colour alone.
- Keep transitions between 150 and 200ms. Respect reduced motion preferences.

## Changes

Reuse the `SeekerPanel` shell and `panel.module.css` controls before adding variants. Share a component when multiple features need the same behaviour.

Check narrow phones and wide screens with both light and dark maps. Check keyboard focus, long labels and the map area available during point placement.
