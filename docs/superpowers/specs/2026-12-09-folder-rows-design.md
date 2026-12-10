# Folder rows in Arquivos — design

Small change. Scope: top-level folder rows of the Arquivos tree, in multi-folder and single-folder workspaces.

## Intent
Two things look wrong in the Arquivos panel: a clean folder is dimmed like a disabled row, and the folder name is truncated (`core-servi…`) because branch + changes pill take the width. The name is the most important text on the row; a clean folder is not an inactive one.

## Goals / non-goals
- Goals: name always at normal color; name gets width priority; clean state = absence of marks.
- Non-goals: the empty "Editores abertos" section (separate change), the Git view, row actions, drag/drop.
- Anti-goal: hiding information that matters (a folder on a different branch must stay visible).

## Approaches considered
- A. Two-line row (name / state): name never cut, but 44px per folder instead of 30px.
- **B. One line, branch only when it diverges (chosen).** Name first, pill for changes, branch shown only if different from the others.
- C. One line, count only: leanest, but a divergent branch goes unnoticed.

## Design (B)
1. Remove `muted` from clean folder rows (`rootInfo.muted` in `ExplorerPanelContent.tsx` / `FolderTree.tsx`). A clean folder shows nothing on the right.
2. Name has priority: the name cell keeps its width and truncates last; the branch label is capped (`max-width`, ellipsis); the pill never shrinks.
3. Multi-folder: a header above the folder rows, "Pastas do workspace · ⎇ <branch>". `<branch>` is the branch shared by strictly more than half of the repos. A row shows its own branch only when it differs from that one. No majority (e.g. two folders on different branches) → no branch in the header, every row shows its own.
4. Single-folder: the root row keeps its branch (nothing to compare against) and the pill.
5. `↑a ↓b` stays as today (only when non-zero). Full branch and ahead/behind in the tooltip.
6. Folders that are not git repos: no meta, as today.

## Calls I made (change if you disagree)
- Majority rule for the shared branch, strictly more than half.
- The header exists only in multi-folder workspaces.
- Branch tooltip added on the folder row.

## Left to the builder
Exact spacing/max-width values; where the shared-branch computation lives (pure helper, unit-tested); testids for the header and the divergent-branch label.

## Verification
Unit tests for the shared-branch helper and the row (clean folder not muted, branch shown only when divergent, header text); lint + typecheck + tests. Not verified without running the app: real rendering at narrow widths, dark theme.
