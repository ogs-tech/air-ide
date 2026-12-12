# Launch group in Terminais Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make launch configurations visible and one-click in the Terminais section, scoped by a "folder in focus" chip in multi-folder workspaces.

**Architecture:** Renderer only. A new `LaunchGroup` component at the top of `TerminalsSection`'s body reads `useAllLaunchConfigs`, `useTerminals` and the shell status, shows the focus folder's top 5 ranked rows and a `GitFooterChip`-style popover to switch folder. Two pure helpers in `lib/launch-picker.ts` decide focus and folder summaries; run/recents handling shared with the Overview card moves to one hook.

**Tech Stack:** React, MUI (`Popover`), react-query, Vitest (jsdom), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-11-launch-folder-group-design.md`

## Global Constraints

- Renderer only: no IPC, `src/main` or `src/shared` change; **no new dependency**.
- Imports use `.js` extensions; strict TS (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- Copy in pt-BR; code, comments and test names in English.
- Popover caption `Pastas · N`; group title `Launch`; overflow link `Ver todas (N)…`; running tag `● rodando`; all-folders item `Todas as pastas`; chip summary `+N pastas`; error line `<alias>: launch.json inválido`.
- Row cap: 5 (share `LAUNCH_CARD_MAX` from the Overview, moved to `lib/launch-picker.ts`).
- Group hidden when `useAllLaunchConfigs().active` is false or there are no entries (Início, no launch.json anywhere).
- Single-folder workspace: no chip, no folder tag.
- **Never `git commit`** (user rule): leave everything in the working tree. Do not refactor beyond what Task 2 names.
- Test ids use the prefix `terminals-launch-`.

## Review Focus

- Folder with an invalid `launch.json` while others are fine: the others still list, one error line names the bad one (Task 3).
- Focus folder only has unsupported configs: show `Nenhuma configuração suportada`, never an empty box (Task 3).
- Same config name in two folders, one running: only that folder's row shows `● rodando` (Task 1 `isRunning` already keys on folder; Task 3 asserts it).
- Active file outside every folder, or no file open: focus falls back to running folder, then first folder (Task 1).
- Manual dropdown choice survives re-renders but yields when the active file's folder changes (Task 3).

---

### Task 1: Pure helpers `pickLaunchFocusFolder` and `summarizeLaunchFolders`

**Files:**
- Modify: `src/renderer/lib/launch-picker.ts` (append)
- Test: `tests/renderer/lib/launch-picker.test.ts` (append)

**Interfaces:**
- Produces:
  - `export const LAUNCH_GROUP_MAX = 5;`
  - `export function pickLaunchFocusFolder(input: { folders: readonly string[]; activeFolder: string | undefined; entries: readonly LaunchEntry[]; terminals: readonly TerminalSnapshot[] }): string | undefined` — active file's folder if it is in `folders`; else the first folder having a running launch terminal; else `folders[0]`; `undefined` for no folders.
  - `export interface LaunchFolderSummary { folder: string; count: number; running: number }`
  - `export function summarizeLaunchFolders(folders: readonly string[], entries: readonly LaunchEntry[], terminals: readonly TerminalSnapshot[]): LaunchFolderSummary[]` — one per folder, `count` = supported entries of that folder, `running` = entries of that folder with a live terminal; running folders first, otherwise original order (stable).

- [ ] **Step 1: Write failing tests** in `launch-picker.test.ts` (reuse the file's existing entry/terminal builders; add them if absent):
  - `pickLaunchFocusFolder` returns the active folder when it is in `folders`.
  - ignores an active folder not in `folders` (falls to running folder).
  - with no active folder and a running launch terminal in `/b`, returns `/b` even if `/a` is first.
  - with nothing running returns `folders[0]`; with `[]` returns `undefined`.
  - `summarizeLaunchFolders` counts only supported configs, counts running per folder (a same-named config in another folder does not count), and puts the folder with `running > 0` first while keeping the others' order.
- [ ] **Step 2:** Run `npx vitest run tests/renderer/lib/launch-picker.test.ts` → FAIL (not exported).
- [ ] **Step 3:** Implement both in `launch-picker.ts` (reuse `isRunning`; no new state).
- [ ] **Step 4:** Same command → PASS.

### Task 2: Shared run hook, used by the Overview card

**Files:**
- Create: `src/renderer/hooks/use-launch-runner.ts`
- Modify: `src/renderer/components/workspace/overview/WorkspaceOverview.tsx` (the `runConfig.mutate` block at the Launch card, lines ~181-197; `LAUNCH_CARD_MAX` constant at line 37 → import `LAUNCH_GROUP_MAX`)
- Test: `tests/renderer/components/workspace/overview.test.tsx` (must stay green; no new test needed — behavior is unchanged)

**Interfaces:**
- Consumes: `useRunLaunchConfig`, `useFolderRouting`, `pushLaunchRecent`, `errorMessage` (already imported by the Overview).
- Produces: `export function useLaunchRunner(workspaceId: string, onOpenTerminal: (t: TerminalSnapshot) => void, onError: (message: string) => void): (entry: LaunchEntry) => void` — starts the config (passes `folder` only when `routing.multi`), on success pushes the recent and calls `onOpenTerminal`, on error calls `onError(errorMessage(err))`.

- [ ] **Step 1:** Run `npx vitest run tests/renderer/components/workspace/overview.test.tsx` → PASS (baseline).
- [ ] **Step 2:** Create the hook by moving the Overview's inline mutate logic into it, unchanged.
- [ ] **Step 3:** Replace the Overview's inline block with `const run = useLaunchRunner(workspace.id, onOpenTerminal, onError)` and `onClick={() => run(entry)}`; replace `LAUNCH_CARD_MAX` with `LAUNCH_GROUP_MAX`.
- [ ] **Step 4:** Re-run the overview test → PASS.

### Task 3: `LaunchGroup` component

**Files:**
- Create: `src/renderer/components/workspace/LaunchGroup.tsx`
- Test: `tests/renderer/components/workspace/LaunchGroup.test.tsx`

**Interfaces:**
- Consumes: `useAllLaunchConfigs()`, `useTerminals()`, `useFolderRouting()`, `useActiveWorkspace()` (as `LaunchPicker` does for `workspace.id`), `getShellStatus`/`subscribeShellStatus` via `useSyncExternalStore` (as `GitFooterChip.tsx:33`), `pickLaunchFocusFolder`, `summarizeLaunchFolders`, `rankLaunchEntries`, `dropStaleRecents`, `readLaunchRecents`, `isRunning`, `useLaunchRunner`.
- Produces: `export function LaunchGroup(props: { onOpenTerminal: (t: TerminalSnapshot) => void; onOpenLaunchPicker: () => void; onError: (message: string) => void }): React.ReactElement | null` — `null` when hidden (see Global Constraints).

Behavior (test ids):
- `terminals-launch-group` wrapper. Header row: title `Launch`; multi only: chip `terminals-launch-chip` showing `<alias> ▾` plus `+N pastas` (N = folders − 1); header ▶ `terminals-launch-open-picker` (aria-label `Executar configuração…`) calls `onOpenLaunchPicker`.
- Rows for the focus folder: `rankLaunchEntries(focusEntries, '', terminals, recents)` supported only, first `LAUNCH_GROUP_MAX`; row `terminals-launch-row-<name>` with `terminals-launch-run-<name>` (▶, aria-label `Executar <name>`) and `● rodando` (`terminals-launch-running-<name>`) when `isRunning`. ▶ on a running row calls `onOpenTerminal(live)` and does **not** start another; otherwise calls the runner. Overflow → `terminals-launch-see-all` `Ver todas (N)…` → `onOpenLaunchPicker`.
- Popover (`terminals-launch-popover`, anchored like `GitFooterChip`'s, caption `Pastas · N`): rows `terminals-launch-folder-<alias>` from `summarizeLaunchFolders` (alias, `<count> configs`, `● N rodando` when `running > 0`); click sets the manual folder and closes. Then `terminals-launch-all` `Todas as pastas` → flat list of every supported entry with a folder tag per row, same row behavior, no cap.
- Manual choice is stored as `{ folder, activeAt }` (`activeAt` = active file's folder when chosen); it applies only while `activeAt` equals the current active folder.
- Errors: one `terminals-launch-error` line per failing folder (`<alias>: launch.json inválido`), shown under the rows; healthy folders still list.
- Focus folder with zero supported entries: text `Nenhuma configuração suportada` (`terminals-launch-empty`).

- [ ] **Step 1: Write failing tests** (mock IPC with `mockApi`/`renderWithShell` as `TerminalsSection.test.tsx` does; two folders `/ws/brand`, `/ws/console`; seed workspace so `useFolderRouting().multi` is true — copy the setup from `LaunchPicker.test.tsx`):
  - renders chip `brand ▾` and `+1 pastas` for the first folder when nothing is open; no chip in a single-folder workspace.
  - shows at most 5 rows plus `Ver todas (7)…` for 7 supported configs, and the link calls `onOpenLaunchPicker`.
  - ▶ on a row calls `launchConfig.run` with `{ configName, folder }` and `onOpenTerminal` with the returned terminal.
  - a running config shows `● rodando` only in its own folder (same name `dev` in both, running in console) and its ▶ focuses the tab without calling `launchConfig.run`.
  - focus falls to the folder with a running launch terminal when no file is open.
  - chip → popover shows `Pastas · 2`, running folder first; choosing a folder switches rows; `Todas as pastas` shows rows from both folders with folder tags.
  - invalid `launch.json` in `console` (`launchConfig.list` returns `{ configs: [], error: 'malformed launch.json' }`): `terminals-launch-error` reads `console: launch.json inválido`, brand rows still render.
  - focus folder with only unsupported configs shows `Nenhuma configuração suportada`.
  - returns nothing when `launchConfig.list` answers `null` (Início).
- [ ] **Step 2:** Run `npx vitest run tests/renderer/components/workspace/LaunchGroup.test.tsx` → FAIL.
- [ ] **Step 3:** Implement `LaunchGroup.tsx`, following `GitFooterChip.tsx` for popover paper `data-testid`, keyboard activation (Enter/Space on role=button rows) and the inset left primary box-shadow on the focus folder row.
- [ ] **Step 4:** Same command → PASS.

### Task 4: Mount in `TerminalsSection`

**Files:**
- Modify: `src/renderer/components/workspace/TerminalsSection.tsx` (inside the `overflowY: 'auto'` Box, before the empty-state text; keep the `launchActive` menu item and "Editar launch.json" as they are)
- Test: `tests/renderer/components/workspace/TerminalsSection.test.tsx` (append)

**Interfaces:**
- Consumes: `LaunchGroup` from Task 3, with `onOpenTerminal={onOpen}`, `onOpenLaunchPicker`, `onError`.

- [ ] **Step 1: Write failing tests:** with `launchConfig.list` returning one supported config, `terminals-launch-group` is present above the terminal rows; with `null` it is absent; the existing `terminals-menu-open-launch-picker` item still exists; the empty state `terminals-empty` still shows when there are no terminals (the group does not replace it).
- [ ] **Step 2:** `npx vitest run tests/renderer/components/workspace/TerminalsSection.test.tsx` → new tests FAIL.
- [ ] **Step 3:** Render `<LaunchGroup … />` at the top of the scroll Box.
- [ ] **Step 4:** Same command → PASS.

### Task 5: E2E journey, docs, full gate

**Files:**
- Modify: `e2e/product/workspaces/launch-picker.spec.ts` (new `test` in the same file, same helpers: `launchApp`, `seedWorkspaceRegistry`, `writeFile`)
- Modify: `docs/product/terminal/how-to/run-launch-configs.md` (describe the group and the folder chip; one short section)

- [ ] **Step 1:** Add the e2e test, reading well in the UI: two folders with different `launch.json` files; assert `terminals-launch-group` visible without opening any menu; switch the chip to the second folder via `terminals-launch-chip` → `terminals-launch-folder-<alias>`; click `terminals-launch-run-<name>`; assert `terminals-launch-running-<name>` appears and a launch terminal row exists; open the popover and assert `terminals-launch-all` lists both folders' configs.
- [ ] **Step 2:** Update the how-to doc (pt-BR if the file is pt-BR, else match its language).
- [ ] **Step 3: Gate** (all must pass; report output faithfully):
  - `npm run lint`
  - `npm run typecheck`
  - `npm test`
  - `npm run build`, then `npx playwright test e2e/product/workspaces/launch-picker.spec.ts` (run `pkill -f ai-companion-e2e-userdata` first if a stale Electron blocks launch)
- [ ] **Step 4:** Leave the tree uncommitted and tell the user plainly what was **not** verified in the running app: visual look, dark theme, fonts/glyphs (`▾`, `●`), popover placement on a narrow panel.
