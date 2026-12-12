# Launch group in Terminais, scoped by folder — design

Date: 2026-12-11 · Status: approved (user asked for the plan "seguindo os mockups")

## Intent and why

In a multi-folder workspace the only way to run a launch configuration is **＋▾ → "Executar configuração…"**
(`TerminalsSection.tsx`), an item buried among shell actions. Nothing on screen says launches exist, so the user
falls back to opening a terminal and typing the command. The picker (`LaunchPicker`) works; the problem is
**discoverability**, confirmed by the user ("não vi onde rodar os launchs").

## Goals

- Launches visible in **Terminais** without opening a menu; the common case (run a folder's `dev`) is one click.
- Reuse the app's existing multi-folder idiom (the Git footer chip): show the **folder in focus**, summarise the
  rest, open a popover with all folders.
- Show what is already running.

## Non-goals

- Changing `launch.json` parsing, supported types, or the picker's search/ranking.
- A "malformed `launch.json`" diagnosis beyond today's picker line (separate follow-up if that is the user's real
  failure; not reproduced — the multi-folder e2e passes).
- Favorites, compounds, new IPC. Renderer only.

## Anti-goals

- A second list of running things competing with the terminal rows: the group only *starts* configs; running state
  is read from terminals as today.
- Confirmation dialogs.

## Approaches considered

| | Idea | Trade-off |
|---|---|---|
| A | ▶ button beside ＋ | Smallest; still shows nothing about what exists |
| **B** | **"Launch" group in Terminais, folder-scoped with a dropdown (chosen)** | One click for the common case; shows existence + running; one new group |
| C | Always-open tree per folder | Shows all, swallows the panel at 3+ folders |

User picked B in the visual brainstorm and asked to refine it with the existing multi-folder dropdown pattern
(`GitFooterChip`). Closed state is the approved look ("o melhor", not a favourite).

## Design

**Placement.** New group at the top of `TerminalsSection`'s body, above the terminal rows. Hidden when
`useAllLaunchConfigs().active` is false or there are no entries (same rule as the Overview card). Header ▶ button
opens the existing picker; ＋▾ keeps shell items and its "Executar configuração…" / "Editar launch.json" items.

**Header.** `Launch` and, in a multi-folder workspace, a chip `<alias> ▾` for the folder in focus plus
`· +N pastas`. Single folder: no chip, no tag (as today).

**Folder in focus.** The folder of the active file (`routing.split(activePath).folder`, `activePath` from
`getShellStatus`, same source as `GitFooterChip`); else the folder with a running launch terminal; else the first
folder. *(Builder-check call, mine: running-first before first-folder when no file is open.)* A manual choice in
the dropdown sticks for the session until the active file's folder changes.

**Dropdown (MUI `Popover`, like `git-popover`).** Caption `Pastas · N`; one row per folder with its alias, config
count, and `● N rodando` when any launch terminal of that folder runs; folders with running launches first (mirrors
`sortDirtyFirst`); a separator and `Todas as pastas` (flat list with folder tag per row, today's picker order).

**Rows.** For the folder in focus: running, then recents, then file order (`rankLaunchEntries` with an empty query);
up to 5, then `Ver todas (N)…` opening the picker. Row: ▶ (runs via `useRunLaunchConfig`, pushes the recent, as the
Overview card does), name, `● rodando` when running. Unsupported entries are not listed (picker still has the toggle).
Clicking ▶ on a running config focuses its tab instead of starting a duplicate, as in the picker.

**Errors.** A folder with an invalid `launch.json` shows one line under the group (`api: launch.json inválido`), others
still list.

**Reuse.** Extract the Overview card's run/recents handling into a shared hook rather than copying it; add a pure
helper `pickLaunchFocusFolder` to `lib/launch-picker.ts` (unit-tested). No new dependency.

## Constraints

Renderer only; strict TS, `.js` import extensions, pt-BR copy; at Início the group is hidden. Lint, typecheck and tests
green; e2e `launch-picker.spec.ts` stays green and gains a journey: group visible, chip switches folder, ▶ runs and
shows `● rodando`, `Todas as pastas`. Not verifiable from tests: visual look and dark theme in the running app.

## Left to the builder

Exact popover anchoring and keyboard handling (follow `GitFooterChip`); test ids (`terminals-launch-*`); whether the
5-row cap is shared with the Overview constant.
