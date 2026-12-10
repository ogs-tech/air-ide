# Multi-repo git: footer chip + per-repo sync

Status: awaiting approval · Size: small change (UI only, no new IPC)

## Intent

In a multi-folder workspace each folder is its own repository, but the footer reads one `git.status` with no folder
(`StatusBar.tsx`, `gitStatusOptions(undefined, …)`), so it does not represent any repo, is not clickable, and shows no
dirty/ahead/behind. The Git view's per-repo header (`RepoRow` in `git/GitViews.tsx`) shows branch and `M n` but no ↑↓ and
no push/pull; sync exists only in `ExplorerToolbar` (single-repo case).

Priorities, as ranked by the user: (1) footer, (2) act per repo (sync), (3) find the dirty repo.

## Goals

- Footer chip shows the branch of the **repo in focus**, with ↑ahead/↓behind and a dot when dirty; same look as today for a single repo.
- Clicking the chip opens a popover listing every repo: branch, ↑↓, `M n`, and a sync button.
- Clicking a popover row opens the Git view with that repo expanded.
- `RepoRow` header gains ↑↓ and the same sync button; dirty repos listed first.

## Non-goals

- No branch switching, history, or new git operations. No new IPC methods.
- No per-repo chips in the footer (rejected: overflows with 4+ repos).
- No layout change to the Arquivos tree beyond what `RepoMeta` already shows.

## Anti-goals

- The footer must not show a branch that belongs to no repo (today's multi-repo behaviour).
- No confirmation dialogs; sync keeps its existing behaviour and error surface (`GitErrorAlert`).

## Approaches considered

- **A. Global summary** (`⎇ 2 repos · 10 ●`): loses the branch name in the single-repo case.
- **B. Repo in focus + popover** — chosen.
- **C. One chip per repo**: overflows.

## Decisions (from the conversation)

- **Repo in focus** = the repo containing the active editor file (or terminal cwd); fallback: first dirty repo, else first repo. With more than one dirty repo and no focus, show `+N repos`.
- **States:** focused dirty+ahead, focused clean (no dot, no arrows), no-focus fallback, folder without git ("Sem repositório git").
- **Sync button is hover/keyboard-focus only** in popover rows and in `RepoRow` headers (chosen over always-visible). It must also appear on `:focus-within` so keyboard users reach it.
- Popover rows and `RepoRow` share one component for `RepoMeta` + ↑↓ + sync button.
- Single-repo workspaces keep working: chip shows branch/↑↓/dot; popover lists the one repo.

## Constraints

- Reuse existing queries: per-folder `gitStatusOptions(folder, …)` through `useQueries`, same keys as the Git views, so no extra requests (see `ExplorerPanelContent.tsx`).
- Existing test ids: `status-branch` is asserted with `toHaveText('main')` in `e2e/product/shell/footer.spec.ts`; the dirty dot and arrows must not add text to that node when clean/in sync, or the e2e must be updated.
- Chip must be keyboard-operable (`buttonProps` helper in `StatusBar.tsx`).
- Strict TS flags and `.js` import extensions per `CLAUDE.md`.

## Left to the builder

- How to read "active file's folder" from `shell-status-store` / workspace-area state (not verified; may need to extend the store).
- Popover component (MUI `Popover`) and the shared sync-button extraction from `GitSyncButton`.
- Tests: `StatusBar.test.tsx`, repo-row/sync unit tests, and e2e covering multi-folder footer + popover (Início ↔ workspace switch included).
- Update `docs/product/source-control/how-to/use-the-git-panel.md` (it also still describes a toolbar-only Git UI).

## Not verified

Visual rendering in the real app and dark theme; the mockup was an HTML approximation.
