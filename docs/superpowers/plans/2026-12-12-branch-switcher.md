# Branch Switcher Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user list, switch and create branches (and free a branch held by another worktree) from the Git tab, without a terminal.

**Architecture:** Four new `RepoGitPort` methods implemented in `SimpleGitRepoClient`, exposed through four `git.*` IPC methods on `GitService` (per-repo mutation queue, optional `folder`). The renderer gets a `BranchPicker` popover anchored to the toolbar chip (single folder) and to each `RepoRow` branch label (multi-folder).

**Tech Stack:** Electron, React, MUI, react-query, simple-git, Vitest (node + jsdom), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-12-branch-switcher-design.md` (mockups: `.superpowers/brainstorm/43824-1797083142/content/branch-switcher-*.html`)

## Global Constraints
- **Never commit.** The user makes the single commit. Leave the working tree for review; add no co-author trailers. (The `git commit` steps usual in plans are intentionally absent.)
- Never pass `--force` to `git switch` or `git worktree remove`.
- Services depend on `RepoGitPort`, never on `simple-git`/`node:fs`.
- Imports use `.js` extensions; strict TS (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- UI copy in pt-BR; code, comments, test names in English.
- Reversible switch → undo toast, not a confirm dialog. Worktree removal is the only inline confirmation.
- Done = `npm run lint`, `npm run typecheck`, relevant tests green; then `npm run build` and the e2e. State what was not seen in the running app (visual look, dark/light theme, fonts).

## Review Focus
- Branch names with slashes (`feat/a/b`) and a remote branch whose short name already exists locally (must not list twice).
- Detached HEAD: chip label, no "Voltar para" undo (previous is `null`), no branch marked current.
- Repo with no commits (unborn): picker disabled, no crash listing.
- Repo mid-merge/rebase: picker disabled with tooltip.
- `removeWorktree` on a path that is the main worktree or not a registered worktree: refused with `validation`.
- Switch refused by git (dirty conflicts, dirty worktree): popover stays usable, git's message shown, nothing forced.
- Multi-folder: click on the branch label must not expand/collapse the row; switching one repo leaves the others untouched.

---

### Task 1: Shared types, port and git client

**Files:**
- Modify: `src/shared/git.ts`, `src/main/application/ports/repo-git-port.ts`, `src/main/infrastructure/git/simple-git-repo-client.ts`
- Test: `tests/main/infrastructure/git/simple-git-repo-client.test.ts`

**Interfaces:**
- Produces (`src/shared/git.ts`):
  ```ts
  export interface GitBranch {
    name: string;                // local: "feat/x"; remote: "origin/feat/x"
    kind: 'local' | 'remote';
    current: boolean;
    committedAt: string | null;  // ISO 8601
    subject: string;             // last commit subject, '' when none
    worktree?: string;           // absolute path when checked out in ANOTHER worktree
  }
  export interface GitBranchesResult { branches: GitBranch[] }
  export interface GitSwitchParams { branch: string }
  export interface GitSwitchResult { previous: string | null } // null when HEAD was detached
  export interface GitCreateBranchParams { name: string }
  export interface GitRemoveWorktreeParams { path: string }
  ```
- Produces (`RepoGitPort`): `listBranches(root): Promise<GitBranch[]>`, `switchBranch(root, branch): Promise<void>`, `createBranch(root, name): Promise<void>`, `removeWorktree(root, path): Promise<void>`.

- [ ] **Step 1: Write failing tests** in `simple-git-repo-client.test.ts` (use `newRepo`/`commitFile`; add a helper creating a linked worktree with `simpleGit(dir).raw(['worktree','add', wtPath, '-b', 'feat/wt'])`):
  - `lists the current branch first and marks it current` (assert `{ name: 'main'|<initial>, current: true }` and a `subject` equal to the commit message `add a.txt`)
  - `lists branches with slashes and lists a remote branch only when no local branch has its short name` (create a bare remote, push `feat/a/b`, delete local, fetch; assert `origin/feat/a/b` present; recreate local `feat/a/b`; assert `origin/feat/a/b` gone; never `origin/HEAD`)
  - `flags a branch checked out in another worktree with its path`
  - `listBranches on an unborn repo returns []`
  - `switchBranch moves HEAD and carries uncommitted changes when they do not conflict`
  - `switchBranch to a remote-only branch creates a tracking local branch`
  - `switchBranch rejects a branch held by another worktree with GitCommandError and leaves HEAD alone`
  - `createBranch creates and switches; an existing name rejects`
  - `removeWorktree deletes the folder and keeps the branch`
  - `removeWorktree refuses a dirty worktree (no force) and refuses the main worktree or an unknown path with DomainError kind 'validation'`
- [ ] **Step 2: Run** `npx vitest run tests/main/infrastructure/git/simple-git-repo-client.test.ts` → FAIL (methods undefined).
- [ ] **Step 3: Add the types and the four port methods** (signatures above; one-line JSDoc each, noting "never forces").
- [ ] **Step 4: Implement in `SimpleGitRepoClient`** using the existing private `run`:
  - `listBranches`: `for-each-ref --format=%(refname)%00%(HEAD)%00%(committerdate:iso-strict)%00%(subject) refs/heads refs/remotes`; skip `*/HEAD`; drop a remote whose short name equals a local; attach `worktree` from `worktree list --porcelain` (`worktree <path>` / `branch refs/heads/<n>` blocks) for every worktree whose path is not `root` (compare with `realpath`); return `[]` when HEAD is unborn and there are no refs; current branch first, then by `committedAt` desc.
  - `switchBranch`: `switch <branch>` (no `--force`, no `--detach`); git's own DWIM covers remote-only names.
  - `createBranch`: `switch -c <name>`; validate name with `git check-ref-format --branch` first → `validation` on failure.
  - `removeWorktree`: confirm `path` is in the porcelain list and is not the main worktree (first entry) else `new DomainError('validation', …)`; then `worktree remove <path>`.
- [ ] **Step 5: Run** the same command → PASS. Run `npm run typecheck`.

### Task 2: Service and IPC

**Files:**
- Modify: `src/main/application/services/git-service.ts`, `src/main/ipc/git-handlers.ts`, `docs/technical/architecture/reference/ipc-contract.md` (`git.*` table, ~lines 296–315)
- Test: `tests/main/application/services/git-service.test.ts`, plus the existing handler test for `buildGitHandlers` (grep `tests/` for it; add there)

**Interfaces:**
- Consumes: Task 1 types and port methods.
- Produces (`GitService`): `branches(folder?): Promise<GitBranchesResult>` (read, bypasses the queue), `switchBranch(branch: string, folder?): Promise<GitSwitchResult>`, `createBranch(name: string, folder?): Promise<void>`, `removeWorktree(path: string, folder?): Promise<void>` (the last three through `mutate`).
- Produces (IPC): `git.branches`, `git.switch {branch, folder?}`, `git.createBranch {name, folder?}`, `git.removeWorktree {path, folder?}`.

- [ ] **Step 1: Write failing tests** with the fake `RepoGitPort` already used in `git-service.test.ts`:
  - `branches lists through the port for the resolved folder`
  - `switchBranch returns the previous branch name read from status before switching` and `returns previous null when HEAD is detached`
  - `switchBranch refuses while the repo is merging/rebasing` (`validation`) — same rule as sync
  - `switchBranch serializes with other mutations on the same repo`
  - handler tests: `git.switch rejects a missing or empty branch with validation`, `git.removeWorktree requires path`, `folder is forwarded`.
- [ ] **Step 2: Run** `npx vitest run tests/main/application/services/git-service.test.ts tests/main/ipc` → FAIL.
- [ ] **Step 3: Implement the four service methods** (`resolveRepo` + `mutate` like `pull`) and register the four handlers in `buildGitHandlers` with `asObject`/`asString` and `folderOf`. No change in `registry.ts` (it spreads `buildGitHandlers`).
- [ ] **Step 4: Update the `git.*` table** in `ipc-contract.md` with the four methods, params and results.
- [ ] **Step 5: Run** the tests → PASS; `npm run typecheck`.

### Task 3: Renderer data layer

**Files:**
- Modify: `src/renderer/hooks/use-git.ts`, `src/renderer/components/workspace/git/use-git-actions.ts`
- Test: `tests/renderer/hooks/use-git.test.tsx` (create if absent; mock `callIpc`)

**Interfaces:**
- Consumes: Task 2 IPC names.
- Produces (`use-git.ts`): `useGitBranches(options: { folder?: string; enabled: boolean })` (query key `[...GIT_QUERY_KEY, 'branches', folder ?? null]`, live options), `useGitSwitch = useGitMutation<{ branch: string; folder?: string }, GitSwitchResult>('git.switch')`, `useGitCreateBranch`, `useGitRemoveWorktree` (all via `useGitMutation`, so they invalidate the `['git']` prefix).
- Produces (`useGitActions`): `switchBranch(branch: string): Promise<GitSwitchResult>`, `createBranch(name: string): Promise<void>`, `removeWorktree(path: string): Promise<void>`; all go through `run` so failures land in `actions.error`; `busy` includes their `isPending`.

- [ ] **Step 1: Write failing tests**: `useGitBranches calls git.branches with the folder`; `useGitSwitch invalidates the git queries on settle`; `useGitActions.switchBranch reports a failure through actions.error with git's stderr`.
- [ ] **Step 2: Run** `npx vitest run tests/renderer/hooks/use-git.test.tsx` → FAIL.
- [ ] **Step 3: Implement** the hooks and the three actions (no new dependency).
- [ ] **Step 4: Run** → PASS.

### Task 4: BranchPicker popover

**Files:**
- Create: `src/renderer/components/workspace/git/BranchPicker.tsx`, `src/renderer/components/workspace/git/branch-picker-model.ts` (pure: filter, group, relative time, "create from search" rule)
- Test: `tests/renderer/components/workspace/BranchPicker.test.tsx`, `tests/renderer/components/workspace/branch-picker-model.test.ts`

**Interfaces:**
- Consumes: `useGitBranches`, `GitActions` (Task 3), `Toast` (`src/renderer/components/Toast.tsx`), `GitBranch`.
- Produces: `BranchPicker({ anchorEl, open, onClose, head, folder, folderLabel?, actions }: …)` rendering a MUI `Popover` with `data-testid="branch-picker"`; rows `branch-row-<name>`; search `branch-search`; create row `branch-create`; worktree notice `branch-worktree-notice` with buttons "Remover worktree e trocar" / "Cancelar".
- Produces (`branch-picker-model.ts`): `filterBranches(branches: GitBranch[], query: string): { local: GitBranch[]; remote: GitBranch[] }`, `canCreateFrom(query: string, branches: GitBranch[]): boolean` (non-empty, no exact local match).

Behavior (copy from the approved mockups): sections "Locais" / "Remotas"; current branch marked (✓, accent bar); remote rows with cloud icon; worktree rows with amber "worktree" pill and path; search with no match offers "Criar `<query>` a partir de `<current>`"; Enter picks the first row; Esc closes. Picking a normal branch → `actions.switchBranch`, close, then undo toast `Trocou para <b>` with action `Voltar para <previous>` (omitted when `previous === null`; undo is a plain switch back). Picking a worktree row shows the inline notice instead; confirm runs `actions.removeWorktree(path)` then `actions.switchBranch(name)`; on failure the popover stays open and shows `GitErrorAlert`-style text with git's message and "Tentar de novo" (no force button). While a call is pending the list is disabled.

- [ ] **Step 1: Write failing model tests**: `filterBranches matches case-insensitively on any substring and keeps section split`; `canCreateFrom is false for empty and for an exact local match, true otherwise`.
- [ ] **Step 2: Write failing component tests** (mock `callIpc`): `renders local, remote and worktree rows`; `picking a branch calls git.switch and shows the undo toast`; `undo calls git.switch with the previous branch`; `no undo action when previous is null`; `picking a worktree row asks before removing and never calls git.switch first`; `confirming removes the worktree then switches`; `a refused removal shows git's message and offers retry, with no force option`; `searching an unknown name offers create and calls git.createBranch`.
- [ ] **Step 3: Run** both files → FAIL.
- [ ] **Step 4: Implement** `branch-picker-model.ts` then `BranchPicker.tsx` using theme tokens (`theme.ogs.*`, no hard-coded colors); the toast is hosted by `BranchPicker`'s parent-independent local state so it outlives the closed popover.
- [ ] **Step 5: Run** → PASS.

### Task 5: Wire into the Git tab

**Files:**
- Modify: `src/renderer/components/workspace/git/GitBranchChip.tsx`, `src/renderer/components/workspace/ExplorerToolbar.tsx`, `src/renderer/components/workspace/git/RepoMeta.tsx`, `src/renderer/components/workspace/git/GitViews.tsx`
- Test: `tests/renderer/components/workspace/` (extend the existing Git view tests; grep for `git-head` and `repo-` test ids)

**Interfaces:**
- Consumes: `BranchPicker` (Task 4).
- Produces: `GitBranchChip` gains `onClick`, `disabledReason?: string` props, a trailing ▾, `aria-haspopup="dialog"`; states: normal, open, "Trocando…" with spinner while `actions.busy`, detached (`HEAD destacado (abc1234)`), disabled with tooltip when `state !== 'clean'` ("Operação em andamento…") or `head.oid === null` ("Faça o primeiro commit para criar branches"). `RepoMeta` gains optional `onBranchClick?: (el: HTMLElement) => void`; the branch label becomes a button when provided and calls `stopPropagation` so the row does not toggle.

- [ ] **Step 1: Write failing tests**: `clicking the chip opens the picker`; `chip is disabled with a tooltip while rebasing`; `chip is disabled on an unborn branch`; `detached HEAD shows the short sha and stays clickable`; `clicking a repo's branch label opens its picker and does not collapse the row`; `the picker targets the clicked repo's folder` (assert `git.branches` params).
- [ ] **Step 2: Run** `npx vitest run --project jsdom tests/renderer/components/workspace` → FAIL.
- [ ] **Step 3: Implement** the chip changes and mount `BranchPicker` in `ExplorerToolbar` (single folder) and in `RepoRow` (multi-folder, with `folderLabel={alias}` shown in the popover title). Leave `GitFooterChip` and `WorkspaceOverview` untouched. Keep `sharedBranch` hiding logic as is.
- [ ] **Step 4: Run** → PASS; then `npm run lint` and `npm run typecheck`.

### Task 6: End-to-end journey

**Files:**
- Create: `e2e/product/source-control/branches.spec.ts`

- [ ] **Step 1: Write the spec** with `launchApp` + `seedGitWorkspace` (as in `git.spec.ts`; create extra branches and a linked worktree with `execFileSync('git', …)` in `seed`). Journey, with steps that read well in the UI (focused Git tab, visible popover):
  - `switching to another branch updates the chip and the undo toast brings the previous one back`
  - `a branch held by another worktree offers removal, then becomes the current branch` (assert the worktree folder no longer exists via `existsSync`, branch still in `git branch`)
  - `a dirty worktree refuses removal and shows git's message`
  - `creating a branch from the search box switches to it`
  - `scope switch Início ↔ workspace keeps the picker working` (Início has no Git tab; returning shows the chip again)
- [ ] **Step 2:** `pkill -f ai-companion-e2e-userdata` if needed; `npm run build`; run the spec per `package.json` e2e script. Expected: PASS.
- [ ] **Step 3: Final gate:** `npm run lint && npm run typecheck && npm test`. Report results plainly, plus what was not verified in the running app (visual look, dark theme, fonts), and that open file/diff tabs after a switch were not changed (follow-up if they go stale).
