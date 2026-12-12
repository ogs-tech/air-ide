# Brand identity: new logo and home button

## Intent
Give AIR IDE its new mark, legible in light and dark, and make going back to Início a
one-click action that does not depend on the 11px switcher in the status bar.

## Design
- **`BrandMark`** (`src/renderer/components/BrandMark.tsx`): inline SVG, no plate,
  `viewBox="2 2 12 12"` at 18px (crisp on Retina). Three quadrants use `text.primary`
  (ink in light, cream in dark); the fourth keeps the logo orange `#E39C19`, added to
  `tokens.ts`.
- **Home button** in `TopNav`, left of the history arrows, holding the mark.
  - Label and tooltip: "Início".
  - At Início it shows the selected background and `aria-current="page"`; clicking it
    there does nothing.
  - In a workspace it runs the existing `goHome` (unsaved-tabs guard included).
    `AppShell` passes it down, so failures use the toast it already has.
- **Status bar switcher** now handles workspaces only:
  - The "Início" item and its divider leave the menu. Keyboard and palette paths to Início stay.
  - At Início the trigger reads "Abrir workspace" with the folder icon; tooltip and
    `aria-label` say the same (no more "Global" / "Contexto: Início").
  - In a workspace it is unchanged: name, tooltip with the paths, git branch next to it.
  - Tests that go home through `context-switcher-home` use the header button instead.
- **Dock and window icon:** the uncommitted work (`resources/`, `src/main/app-icon.ts`,
  dev shortcut script) ships as part of this change and keeps the navy plate. The source
  SVG is added as `resources/logo.svg`.

## Non-goals
Wordmark, splash screen, changes to theme colours, moving the
switcher out of the status bar.

## Approaches
- **Where home lives:** header logo (chosen: always visible, one click); top of the
  explorer rail (disappears with the panel); status bar only (does not fix the problem).
- **Theming the SVG:** inline React component (chosen: follows the app's theme setting);
  two SVG files (duplicated art); one SVG with `prefers-color-scheme` (follows the OS,
  not the app setting).
- **Status bar:** workspaces only (chosen: one mouse path to Início); unchanged (two
  paths); switcher moved to the header (splits it from the branch, more code and tests).
- **Button look:** bare mark (chosen); plated icon (fades on the dark canvas); mark plus
  "AIR IDE" (takes width, repeats the window title).

## Verification
- jsdom: the button calls `goHome` in a workspace, not at Início, and marks the current page.
- jsdom: the switcher has no home item and reads "Abrir workspace" at Início.
- e2e: from a workspace, the header button lands on Início.
- Manual: both themes, and the Dock icon.
