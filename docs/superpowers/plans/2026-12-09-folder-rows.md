# Folder rows in Arquivos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Folder rows in the Arquivos tree stop looking disabled when clean, stop truncating the name, and show a branch only when it differs from the workspace's shared branch (mockup option B).

**Architecture:** A pure helper picks the shared branch (strict majority of repos). `RepoMeta` learns to hide the branch and to cap its width. `ExplorerPanelContent` computes the shared branch once, feeds each row `showBranch`, drops `muted`, and renders a small header above the tree in multi-folder workspaces. `FolderTree` loses `muted` and gains a row tooltip.

**Tech Stack:** React 19, MUI + Emotion, react-query (`useQueries`), Vitest (jsdom project), Testing Library. Strict TS (`exactOptionalPropertyTypes`, `.js` import extensions).

**Spec:** `docs/superpowers/specs/2026-12-09-folder-rows-design.md`

## Global Constraints

- Code, comments, test names, identifiers in English; user-visible copy in pt-BR.
- Header copy is exactly `Pastas do workspace` followed, when a shared branch exists, by ` · ⎇ <branch>`.
- Shared branch = branch of **strictly more than half** of the git repos; non-repo folders do not count. No majority → no branch in the header and every repo row shows its own.
- A clean folder row is never muted and shows nothing on the right (unless its branch diverges or it is ahead/behind).
- `↑a ↓b` only when non-zero (unchanged). The changes pill never shrinks.
- Header exists only in multi-folder workspaces. Single-folder root row keeps branch + pill.
- Do not touch: the "Editores abertos" section, the Git view, row actions, drag/drop.
- **Do not commit.** Leave everything in the working tree for review. `ExplorerPanelContent.tsx` and `RepoMeta.tsx` already carry uncommitted user changes: edit on top of them, never revert.
- Done = `npm run lint`, `npm run typecheck`, `npm test` all green.

## Review Focus

- Tie (2 repos on 2 different branches, or 2 vs 2): no shared branch; every row shows its own — pinned in Task 1 and Task 3.
- Statuses still loading for some folders: rows must not flash their branch and then lose it — shared branch is computed only once no status is pending; until then rows show no branch (Task 3).
- Detached HEAD (`head.name` undefined): label is `HEAD`, as `RepoMeta` does today (Task 1, Task 2).
- Very long branch name (`feature/very-long-…`): ellipsis, name and pill stay visible; full name in the tooltip (Task 2, Task 4).
- Mixed workspace with a non-git folder: it neither counts toward the majority nor shows meta (Task 1, Task 3).

---

### Task 1: `sharedBranch` helper

**Files:**
- Create: `src/renderer/components/workspace/git/shared-branch.ts`
- Test: `tests/renderer/components/workspace/git/shared-branch.test.ts`

**Interfaces:**
- Produces: `export function sharedBranch(branches: ReadonlyArray<string | undefined>): string | undefined` — input is one entry per **git repo** (callers drop non-repos; detached HEAD is passed as `'HEAD'`). Returns the branch held by strictly more than half of the entries, else `undefined`. Empty input → `undefined`.

- [ ] **Step 1: Write the failing tests** (`describe('sharedBranch')`):
  - `['main','main','feat/x']` → `'main'`
  - `['main','feat/x']` → `undefined` (tie, no majority)
  - `['main','main','feat/x','feat/x']` → `undefined`
  - `['main']` → `'main'`
  - `[]` → `undefined`
  - `['HEAD','HEAD','main']` → `'HEAD'`
- [ ] **Step 2:** `npx vitest run tests/renderer/components/workspace/git/shared-branch.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implement the function (count occurrences; compare `count * 2 > branches.length`). Skip `undefined` entries when counting but keep them in the length.
- [ ] **Step 4:** Same command → PASS.

### Task 2: `RepoMeta` hides the branch on request and caps its width

**Files:**
- Modify: `src/renderer/components/workspace/git/RepoMeta.tsx`
- Test: `tests/renderer/components/workspace/git/RepoMeta.test.tsx` (extend)

**Interfaces:**
- Produces: `RepoMeta` props become `{ status: GitStatus | undefined; testId?: string; showBranch?: boolean }`; `showBranch` defaults to `true`. Returns `null` when not a repo **or** when it would render nothing (branch hidden, no ahead/behind, no changes).

- [ ] **Step 1: Write the failing tests** in the existing `describe('RepoMeta')`:
  - `showBranch={false}` with 3 changes: `queryByText('main')` absent, `M 3` present.
  - `showBranch={false}`, clean, in sync: container is empty (`container` has no children).
  - `showBranch={false}` with `ahead: 2`: `repo-ahead-behind` still `↑2 ↓0`.
  - default (`showBranch` omitted): branch `main` shown; detached (`head.name: undefined`… use the type's actual shape) shows `HEAD`.
- [ ] **Step 2:** `npx vitest run tests/renderer/components/workspace/git/RepoMeta.test.tsx` → new tests FAIL.
- [ ] **Step 3:** Implement. Branch label gets `maxWidth` (about 110px — builder's call) with `noWrap` ellipsis and `flexShrink: 0` on the pill/ahead-behind (already so). The wrapper stays `ml: 'auto'`. Rationale to keep in a one-line comment: capping the meta's width is what gives the folder name priority, since the row's name cell shrinks only after the capped meta has taken its share.
- [ ] **Step 4:** Same command → PASS.

### Task 3: Explorer computes the shared branch, drops `muted`, renders the header

**Files:**
- Create: `src/renderer/components/workspace/FolderGroupHeader.tsx` — `export function FolderGroupHeader({ branch }: { branch?: string | undefined }): React.ReactElement`; testid `folder-group-header`; renders `Pastas do workspace` and, when `branch` is set, ` · ⎇ <branch>` (use the `GitBranch` icon via `Icon`, not the `⎇` glyph, if the existing header style uses icons; text content must still read `Pastas do workspace · main` for assertions — builder may use the icon, tests assert on `toHaveTextContent('Pastas do workspace')` and `'main'`).
- Modify: `src/renderer/components/workspace/ExplorerPanelContent.tsx` (`rootInfo` useMemo at ~line 194; the `FolderTree` render at ~line 250)
- Modify: `src/renderer/components/workspace/FolderTree.tsx` (`RootInfo` ~line 83, row `muted` ~line 345)
- Test: `tests/renderer/components/workspace/ExplorerPanelContent.test.tsx` (`describe('Multi-folder workspace')`, ~line 566)

**Interfaces:**
- Consumes: `sharedBranch` (Task 1), `RepoMeta` `showBranch` (Task 2).
- Produces: `RootInfo` becomes `{ meta: React.ReactNode; tooltip?: string }` (no `muted`). Task 4 consumes `tooltip`.

- [ ] **Step 1: Update/add tests** in the multi-folder describe (`renderMulti` needs an optional workspace argument so a two-folder workspace can be rendered; fixtures: `web` main + 2 changes, `api` `feat/x` + 1 staged, `infra` clean on main, `notes` not a repo):
  - Replace `'tree folder rows carry branch and changes pill — no colour dot — and dim the clean ones'` with: header `folder-group-header` has text `Pastas do workspace` and `main`; `folder-meta-web` has `M 2` and **not** `main`; `folder-meta-api` has `feat/x` and `M 1`; `folder-meta-infra` and `folder-meta-notes` are **absent** (`queryByTestId` → null); no `folder-dot-web`; Git count `3` kept.
  - New `'a clean folder row is not dimmed'`: the `infra` tree row has no `opacity: 0.45` (find the row's testid by grepping `TreeNode` in `FolderTree.tsx`; assert `not.toHaveStyle({ opacity: '0.45' })`).
  - New `'with no majority branch the header has no branch and every row shows its own'`: workspace with folders `web` (main) and `api` (feat/x) → header text lacks `main` and `feat/x`; `folder-meta-web` has `main`; `folder-meta-api` has `feat/x`.
  - New `'rows show no branch until every status has loaded'`: hold one `git.status` promise unresolved; before it resolves no `folder-meta-*` contains a branch name; after it resolves the divergent row shows its branch.
  - Single-folder: existing test for `folder-meta-root` must still pass unchanged (branch + pill on the root row); add `queryByTestId('folder-group-header')` is null for a single folder.
- [ ] **Step 2:** `npx vitest run tests/renderer/components/workspace/ExplorerPanelContent.test.tsx` → new/changed tests FAIL.
- [ ] **Step 3: Implement.**
  - In `ExplorerPanelContent`: derive `loaded = statuses.every((q) => !q.isPending)`; `shared = loaded ? sharedBranch(repo statuses.map(branch name or 'HEAD')) : undefined`. In `rootInfo`, per folder: `showBranch = loaded && branch !== shared` for repos; `meta = <RepoMeta status={data} showBranch={showBranch} testId=... />`; `tooltip` = full branch plus ` · ↑a ↓b` when non-zero (repos only). Remove `clean`/`muted`. Add `loaded`/`shared` to the memo's dependency signature (extend `statusSignature` usage as the existing eslint-disable comment explains).
  - Render `<FolderGroupHeader branch={shared} />` directly above `FolderTree`, only when `multi`.
  - In `FolderTree`: delete `muted` from `RootInfo` and the `{...(rootInfo?.muted ? …)}` spread; update the prop's doc comment.
  - Single-folder `root.meta` stays `<RepoMeta status={statuses[0]?.data} testId="folder-meta-root" />` (branch shown).
- [ ] **Step 4:** Same command → PASS.

### Task 4: Row tooltip with full branch and ahead/behind

**Files:**
- Modify: `src/renderer/components/workspace/FolderTree.tsx` (row `primary`, ~line 335)
- Test: `tests/renderer/components/workspace/ExplorerPanelContent.test.tsx`

**Interfaces:**
- Consumes: `RootInfo.tooltip` (Task 3).

- [ ] **Step 1: Failing test** `'folder row tooltip carries the full branch and ahead/behind'`: with `api` on `feat/x` ahead 2, hover/`getByLabelText('feat/x · ↑2 ↓0')` finds the name element (MUI `Tooltip` with a string title sets `aria-label` on its child). A clean in-sync folder on the shared branch has a tooltip equal to its branch name only.
- [ ] **Step 2:** `npx vitest run tests/renderer/components/workspace/ExplorerPanelContent.test.tsx -t tooltip` → FAIL.
- [ ] **Step 3:** In `TreeNode`, when `rootInfo?.tooltip` is defined wrap the folder name span in `<Tooltip title={rootInfo.tooltip}>`; otherwise render the name as today.
- [ ] **Step 4:** Same command → PASS.

### Task 5: Release gate

- [ ] **Step 1:** `npm run lint` → 0 errors/warnings.
- [ ] **Step 2:** `npm run typecheck` → clean.
- [ ] **Step 3:** `npm test` → all green (check nothing else referenced `RootInfo.muted`: `grep -rn "muted" src/renderer/components/workspace/FolderTree.tsx src/renderer/components/workspace/ExplorerPanelContent.tsx`).
- [ ] **Step 4:** Report to the user what was **not** verified: real rendering at narrow panel widths, ellipsis behaviour of the capped branch in the live app, dark theme. Do not commit.
