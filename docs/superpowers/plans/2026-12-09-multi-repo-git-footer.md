# Multi-repo git footer + per-repo sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The footer shows the git state of the repo in focus (with a popover listing every repo and a per-repo sync button), and the Git view's repo headers gain ↑↓ and the same sync button, dirty repos first.

**Architecture:** UI only, no new IPC. A pure `pickFocusRepo` decides the repo in focus from per-folder `git.status` queries (same query keys as the Git view, via `gitStatusOptions`) plus the active file's folder, published by `WorkspaceScreen` through `shell-status-store`. One shared control (`RepoSyncControl`, hover/focus-only) is used by the popover rows and by `RepoRow` headers. A tiny `git-focus-store` lets the popover ask the Git view to expand one repo.

**Tech Stack:** React, MUI (`Popover`, `IconButton`, `Tooltip`), react-query (`useQueries`), lucide-react, Vitest + Testing Library (jsdom), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-09-multi-repo-git-footer-design.md`
**Mockup (the implementation MUST match it):** `docs/superpowers/specs/2026-12-09-multi-repo-git-footer-mockup.html` — open it in a browser; sections 1 (popover), 2 (chip states), 3 (RepoRow header). Decision "2" applies: the ⟳ is hover/focus-only, not always visible.

## Global Constraints

- No new IPC methods; reuse `gitStatusOptions(folder, polling)` (`src/renderer/hooks/use-git.ts:20`) so react-query dedups with the Git view.
- `status-branch` keeps `toHaveText('main')` when clean/in sync: arrows and dot live OUTSIDE that node (e2e `footer.spec.ts:20,49`, `StatusBar.test.tsx`).
- Chip is keyboard-operable (`buttonProps` in `StatusBar.tsx`); sync button also visible on `:focus-within`.
- Imports use `.js` extensions; strict TS (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- UI copy in pt-BR; code, comments, test names in English.
- **Never `git commit`** (CLAUDE.local.md: the user makes the single commit). Each task ends with lint + typecheck + its tests green instead.
- Final gate: `npm run lint && npm run typecheck && npm test`; e2e after `npm run build`.

## Mockup values to reproduce

- Popover: width 330, heading `Repositórios · N` (10px, uppercase, letter-spacing .08em, `text.secondary`), rows 6px/12px padding, hover `action.hover`, focused repo has a 2px inset left accent (`primary.main`), clean rows at opacity .55 with the text `limpo`, a separator and the hint `Clique numa linha para abrir na aba Git · ⟳ faz push/pull/publicar`. Row layout: `⎇` + alias (bold) … right side: branch, `↑a ↓b` (info colour) or `—`, `M n` pill or `limpo`, then ⟳.
- Chip states: dirty+ahead → `⎇ develop ↑2 ●`; clean+in sync → `⎇ develop` only; no focus and several dirty → `⎇ develop ● +1 repo` (`+N repos` plural); no git → `Sem repositório git` at opacity .6. Dot colour `warning.main`, hover/open background `action.hover`.
- `RepoRow` header: chevron, folder, alias, … `⎇ branch  ↑a ↓b  M n  ⟳`; clean repos keep opacity .6 and `· limpo`.

## Review Focus

1. Active file's path matches no repo (e.g. file at workspace root or in a folder without git) → falls back to first dirty repo, never to a branch that belongs to no repo.
2. Mixed folders: one without git and one repo → chip shows the repo; popover lists the non-repo muted (`sem git`), no ⟳; all folders without git → `Sem repositório git`.
3. Detached HEAD / unborn branch (`head.name === null`) → chip shows `HEAD`, no ⟳ (`GitSyncButton` already hides it); never renders `null`.
4. One folder's `git.status` errors or is pending → the other repos still render; the failing one is skipped by the chip and shown with a warning icon in the popover.
5. Rebase/merge in progress (`status.state !== 'clean'`) → ⟳ disabled with the existing "Operação em andamento" tooltip; a failed sync from the popover surfaces its message (no silent failure).

---

### Task 1: Focus-repo logic and active-file path in the shell store

**Files:**
- Create: `src/renderer/lib/repo-focus.ts`
- Modify: `src/renderer/lib/shell-status-store.ts` (add `activePath`), `src/renderer/screens/workspace/WorkspaceScreen.tsx:1533-1545` (publish it)
- Test: `tests/renderer/lib/repo-focus.test.ts`, extend `tests/renderer/components/shell/StatusBar.test.tsx` only if the store shape is asserted there

**Interfaces:**
- Produces:
  - `ShellStatus.activePath: string | null` — workspace-relative path of the active `file` tab (`relPath`) or `git-diff` tab (`path`); `null` for every other tab kind. `EMPTY` and the unmount reset in `WorkspaceScreen` set it to `null`.
  - `interface RepoFocus { focus: string | null; extraDirty: number }`
  - `function pickFocusRepo(input: { folders: string[]; statuses: Array<GitStatus | undefined>; activeFolder: string | undefined }): RepoFocus` — `statuses[i]` belongs to `folders[i]`; only `isRepo` statuses count. Returns `focus` = `activeFolder` when it is a repo; else the first dirty repo; else the first repo; else `null`. `extraDirty` = number of dirty repos beyond the chosen one, but only when `activeFolder` did not decide (otherwise 0).
  - `function sortDirtyFirst(folders: string[], statuses: Array<GitStatus | undefined>): string[]` — stable; dirty repos first, original order otherwise.

- [ ] **Step 1: Write failing tests** in `tests/renderer/lib/repo-focus.test.ts`: (a) active folder B (clean) with A dirty → `{focus:B, extraDirty:0}`; (b) no active, A clean, B dirty, C dirty → `{focus:B, extraDirty:1}`; (c) all clean → first repo, 0; (d) activeFolder not in `folders` → falls to first dirty; (e) first folder `isRepo:false`, second a repo → second; (f) all non-repo or `undefined` statuses → `{focus:null, extraDirty:0}`; (g) `sortDirtyFirst` keeps relative order and puts non-repo/pending last-but-stable with the clean ones.
- [ ] **Step 2: Run** `npx vitest run tests/renderer/lib/repo-focus.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `repo-focus.ts` per the signatures (pure, no React).
- [ ] **Step 4: Add `activePath`** to `ShellStatus`/`EMPTY`; in `WorkspaceScreen` publish `activePath: activeTab?.kind === 'file' ? activeTab.relPath : activeTab?.kind === 'git-diff' ? activeTab.path : null` inside the existing `publishShellStatus` effect and reset it in the unmount effect. Terminal cwd is **not** used (a terminal tab carries only `terminalId`; no verified cwd source) — the fallback chain covers it.
- [ ] **Step 5: Run** `npx vitest run tests/renderer/lib tests/renderer/components/shell/StatusBar.test.tsx` → PASS; `npm run typecheck`.

---

### Task 2: Shared repo summary pieces (↑↓ and hover-only sync)

**Files:**
- Modify: `src/renderer/components/workspace/git/RepoMeta.tsx`, `src/renderer/components/workspace/git/GitSyncButton.tsx`
- Create: `src/renderer/components/workspace/git/RepoSyncControl.tsx`
- Test: `tests/renderer/components/workspace/git/RepoMeta.test.tsx`, `tests/renderer/components/workspace/git/RepoSyncControl.test.tsx`

**Interfaces:**
- Produces:
  - `AheadBehind({ head }: { head: GitBranchHead }): ReactElement | null` exported from `RepoMeta.tsx` — renders `↑{ahead} ↓{behind}` (info colour, mono) only when `ahead > 0 || behind > 0`; testid `repo-ahead-behind`.
  - `RepoMeta` now renders `AheadBehind` between the branch and the pill. Existing `testId` behaviour unchanged.
  - From `GitSyncButton.tsx`, export `syncLabelFor(action, head)` (the existing `labelFor`) and `SYNC_GLYPHS` (existing `GLYPHS`) so the compact control reuses them; `GitSyncButton` behaviour unchanged.
  - `RepoSyncControl({ folder, status }: { folder: string | undefined; status: GitStatus | undefined }): ReactElement | null` — calls `useGitActions(folder)`; renders nothing unless `status?.isRepo` and `head.name`/`head.oid` non-null and `syncActionFor(status) !== 'none'`. Renders a small `IconButton` (`data-testid="repo-sync"`, `aria-label` = `syncLabelFor(...)`, `Tooltip` = same label) calling `actions.sync`; disabled while `actions.busy` or `status.state !== 'clean'` (tooltip then explains, as in `GitSyncButton`); spinner/`RefreshCw` while `actions.syncing`. Click and keydown stop propagation (it sits inside clickable rows). Hidden until hover/focus: the control's wrapper uses `className="repo-sync"` with `opacity: 0`; the **parent** reveals it with `'&:hover .repo-sync, &:focus-within .repo-sync': { opacity: 1 }` (export a `revealOnHover` sx fragment from this file for both users). When `actions.error` is set, also render a `CircleAlert` (`warning.main`) with a `Tooltip` showing `actions.error.message`, always visible, `data-testid="repo-sync-error"`.

- [ ] **Step 1: Failing tests.** `RepoMeta.test.tsx`: `↑2 ↓0` shown for `ahead:2`; nothing for `0/0`; `M n` pill still shown. `RepoSyncControl.test.tsx` (mock `callIpc` like other git tests): renders with accessible name `Push 2` for ahead 2 with upstream; click calls `git.sync` with `{folder}` params and does not bubble to a parent `onClick`; absent when clean+in-sync+upstream is `fetch`? — **no**: `fetch` is a valid action, control is present; absent for detached head and for non-repo; disabled with state `rebase`; on rejected `git.sync` shows `repo-sync-error` with the message; control is focusable by keyboard (Tab) and activates on Enter.
- [ ] **Step 2: Run** both files → FAIL.
- [ ] **Step 3: Implement** per Interfaces (reuse `syncActionFor`, `useGitActions`; no new IPC).
- [ ] **Step 4: Run** the two test files + `npm run typecheck && npm run lint` → PASS. (Hover reveal is CSS; jsdom cannot assert it — note as not verified until the visual check.)

---

### Task 3: Git view — header with ↑↓ + sync, dirty first, expand-on-request

**Files:**
- Create: `src/renderer/lib/git-focus-store.ts`
- Modify: `src/renderer/components/workspace/git/GitViews.tsx` (`RepoRow` header at ~140-159, `RepositoriesView` at ~190-221)
- Test: `tests/renderer/components/workspace/git/RepositoriesView.test.tsx`

**Interfaces:**
- Consumes: `RepoSyncControl`, `revealOnHover`, `AheadBehind` (Task 2); `sortDirtyFirst` (Task 1).
- Produces (`git-focus-store.ts`, same module-scoped `useSyncExternalStore` pattern as `shell-status-store.ts`):
  - `requestGitRepoFocus(folder: string): void` — publishes `{ folder, nonce }` (nonce increments every call so repeating the same folder re-triggers).
  - `getGitFocusRequest(): { folder: string; nonce: number } | null`, `subscribeGitFocusRequest(l: () => void): () => void`, `resetGitFocusRequest(): void` (tests).

- [ ] **Step 1: Failing tests** (`RepositoriesView.test.tsx`, mocked `git.status` per `params.folder`): (a) dirty repo renders before a clean one regardless of workspace order; (b) each repo header shows `↑2 ↓0`-style text and a `repo-sync` button inside `folder-git-<alias>-header`; (c) clicking `repo-sync` calls `git.sync` with that folder and does NOT toggle the row's `aria-expanded`; (d) calling `requestGitRepoFocus(folderB)` expands the clean, collapsed repo B (`aria-expanded` becomes `true`); (e) a folder with no git keeps the existing "sem git · iniciar" line and has no `repo-sync`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** In `RepositoriesView`, read all folders' statuses with `useQueries({ queries: routing.folders.map((f) => gitStatusOptions(f, gitPolling)) })` (same keys as `RepoRow`'s `useGitStatus`, so no extra requests) and map `sortDirtyFirst(...)`. In `RepoRow`'s header, after `RepoMeta` and the `· limpo` text, render `<RepoSyncControl folder={folder} status={data} />` and add `revealOnHover` to the header `sx`; `RepoMeta` already shows ↑↓ via Task 2. Add an effect in `RepoRow`: when `getGitFocusRequest()?.folder === folder` (via `useSyncExternalStore`) call `setOverride(true)` and scroll the row into view (`scrollIntoView?.({ block: 'nearest' })` — guard for jsdom).
- [ ] **Step 4: Run** the new test + existing `tests/renderer/components/workspace/ExplorerPanelContent.test.tsx` + typecheck/lint → PASS.

---

### Task 4: Footer chip and popover

**Files:**
- Create: `src/renderer/components/shell/GitFooterChip.tsx`
- Modify: `src/renderer/components/shell/StatusBar.tsx` (replace the branch `Box` at lines 55-56 and 81-86; drop the folderless `useQuery`)
- Test: `tests/renderer/components/shell/GitFooterChip.test.tsx`; update `tests/renderer/components/shell/StatusBar.test.tsx` if its branch assertions change

**Interfaces:**
- Consumes: `pickFocusRepo`, `ShellStatus.activePath` (Task 1); `RepoMeta`, `AheadBehind`, `RepoSyncControl`, `revealOnHover` (Task 2); `requestGitRepoFocus` (Task 3); `folderRoutingFor`/`useFolderRouting`; `dispatchMenuCommand('view-git')`.
- Produces: `GitFooterChip(): ReactElement | null` — renders nothing at Início (queries `enabled: inWorkspace`). Data: `useQueries` over `routing.folders` using `gitStatusOptions(folder, false)`; for a **single-folder** workspace use `folder === undefined` in the options so the key matches the Git view's single-repo query. `activeFolder` = `routing.split(activePath).folder` (single-folder: the sole folder).
  - Test ids: `status-git` (the clickable chip, `role="button"`, `aria-haspopup`, `aria-expanded`), `status-branch` (inner span, ONLY icon + branch name), `status-git-ahead`, `status-git-dirty` (dot), `status-git-more` (`+N repo(s)`), `git-popover`, `git-popover-row-<alias>` (row), and the row's `repo-sync` from Task 2.
  - Chip content per mockup section 2 (states above); branch text `head.name ?? 'HEAD'`; all-non-repo → text `Sem repositório git` (opacity .6) with `status-branch` absent.
  - Popover (MUI `Popover`, `anchorOrigin {bottom? top-left}` opening upward from the chip, paper width 330) per the mockup: rows for **all** folders in `sortDirtyFirst` order; the focused repo has the inset accent; each row = alias + `RepoMeta`-style right side + `RepoSyncControl` revealed via `revealOnHover`; non-repo rows muted `sem git`; errored rows show the warning icon. Clicking a row (not the ⟳) calls `requestGitRepoFocus(folder)`, `dispatchMenuCommand('view-git')`, and closes the popover. Enter/Space on a row does the same. Esc closes.

- [ ] **Step 1: Failing tests** (`GitFooterChip.test.tsx`, mocked `workspace.getActive` with two folders + per-folder `git.status`): (a) active file in repo B → chip shows B's branch, `status-git-ahead` text `↑2`, dirty dot; (b) clean+in-sync focused repo → `status-branch` has exact text, no arrows, no dot; (c) no active file, two dirty repos → first dirty branch + `+1 repo` (`status-git-more`); (d) active file outside any repo → first dirty fallback; (e) folder without git + one repo → repo shown; all non-repo → `Sem repositório git`; (f) a rejected status for one folder does not remove the other repo from chip/popover; (g) detached head → `HEAD`; (h) clicking the chip opens `git-popover` with all repos dirty-first and the `Repositórios · 2` heading; (i) clicking a row calls `dispatchMenuCommand('view-git')` (spy via `onMenuCommand`) and sets the focus request to that folder; (j) Enter on the focused chip opens the popover; (k) at Início (`workspace.getActive` → null) renders nothing and calls no `git.status`; (l) single-folder workspace behaves as before (chip + one-row popover).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `GitFooterChip`; in `StatusBar` render `<GitFooterChip />` where the old branch span was and remove the folderless git query/`branch` variable and now-unused imports.
- [ ] **Step 4: Run** `npx vitest run tests/renderer/components/shell` + `npm run typecheck && npm run lint` → PASS.

---

### Task 5: e2e and docs

**Files:**
- Modify: `e2e/product/shell/footer.spec.ts`, `e2e/product/source-control/git.spec.ts`, `docs/product/source-control/how-to/use-the-git-panel.md`
- Possibly: the e2e workspace fixture (find how existing specs create a multi-folder workspace; if none exists, add a fixture with two throwaway git repos, one dirty and one clean)

- [ ] **Step 1: e2e** (multi-folder workspace, two repos, one dirty/ahead): footer chip shows the repo of the active file and switches when another repo's file is opened; click `status-git` → `git-popover` lists both, dirty first; click a clean repo's row → Git view opens with that repo expanded; hover a row → `repo-sync` becomes visible; **Início ↔ workspace**: go to Início (`context-switcher-home`), footer chip gone, pick the workspace again, chip back. Existing single-repo assertions `toHaveText('main')` must stay green unchanged.
- [ ] **Step 2: Docs.** Rewrite the stale parts of `use-the-git-panel.md`: footer chip states and popover, per-repo ↑↓ and ⟳ (hover/focus), dirty-first order, "Publicar branch" sync states as they exist today.
- [ ] **Step 3: Gate.** `npm run lint && npm run typecheck && npm test`, then `npm run build` and `npx playwright test e2e/product/shell/footer.spec.ts e2e/product/source-control/git.spec.ts` (run `pkill -f ai-companion-e2e-userdata` first if a stale Electron blocks launch) → all green.
- [ ] **Step 4: Report what was NOT verified:** visual match with the mockup in the running app, dark theme, hover reveal of ⟳ (CSS-only; jsdom cannot assert it), popover placement near the window edge.
