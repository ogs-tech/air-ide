# Branch switcher — design

Small change. Mockups approved by the user: `.superpowers/brainstorm/43824-1797083142/content/branch-switcher-popover.html` (popover states) and `branch-switcher-integration.html` (how it fits the Git tab).

## Intent
Today a branch is display-only (`GitBranchChip`, `RepoMeta`). To change branch the user opens a terminal. They want the VS Code branch quick-pick inside the Git tab, including branches occupied by another worktree.

## Goals
- Pick a local or remote branch and switch to it.
- Create a branch (from the current HEAD) via the search box.
- A branch checked out in another worktree is flagged; the user can remove that worktree and switch to the branch as a normal local branch.

## Non-goals
Delete/rename/merge branches, detached checkout, tags, "create from…" another ref, "switch all repos", changing the footer popover or the Overview (both stay informational).

## Anti-goals
- Never `--force`: not on `switch`, not on `worktree remove`. A dirty tree or dirty worktree surfaces git's own error.
- No popover inside the footer popover.

## Constraints
- Hexagonal split: the service depends on `RepoGitPort`; all `git` calls live in `SimpleGitRepoClient`.
- Every `git.*` method takes optional `folder`; fails `validation` at Início. Mutations use the per-repo queue in `GitService`.
- Strict TS, `.js` import extensions, pt-BR UI copy, English code.

## Approaches
- **A. Popover anchored to the branch chip (picked).** Matches the existing chip, keeps context, works per repo row in multi-folder workspaces.
- B. Centered modal like VS Code. More room, but detaches from the repo it acts on.
- C. Fixed branch list in the Git tab. Permanent noise for a rare action.

## Decisions
- Dirty tree: plain `git switch`; changes travel if no conflict, otherwise git's error shows in `GitErrorAlert`.
- Remote branch: `git switch <name>` lets git create the tracking branch (`--track origin/<name>` when ambiguous across remotes).
- Success: undo toast "Trocou para X" with action "Voltar para <previous>" (a plain switch back; a branch created by the switch is not deleted).
- Worktree row: amber "worktree" pill + path. Selecting it shows an inline notice "Remover worktree e trocar" / "Cancelar" (irreversible, so confirmed inline, not by dialog). Failure keeps the popover open with git's message and "Tentar de novo"; no force.
- Chip disabled (with tooltip) while `state !== 'clean'` or on an unborn branch; detached HEAD shows `HEAD destacado (abc1234)` and stays clickable.
- Picker lives only in the Git tab: toolbar chip (single folder) and the branch label of each `RepoRow` (multi-folder; click must not toggle the row).

## Left to the builder
Exact MUI composition of the popover, keyboard handling (↑/↓/Enter/Esc), list virtualization (not needed below a few hundred branches), whether open file/diff tabs refresh after a switch (check how tabs react to a changed worktree; if they go stale, list it as a follow-up rather than fixing here).
