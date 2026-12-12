# Repo rows: no false "disabled" or "selected" signals

Status: approved · Size: small change (renderer only, no new IPC)

## Intent

In a multi-folder workspace the repo rows mislead: clean repos are dimmed and read as disabled; the footer popover
draws a side bar on the repo in focus that reads as a selection the Git view does not share.

## Goals

- Repo names are always at full contrast, in the Git view and in the footer popover.
- No "limpo" text and no `—` placeholder: a row without the `M n` pill is clean; `↑↓` appears only on divergence.
- No side bar in the popover.
- In the Git view, an expanded repo's header has a selected-surface background, and its content (including
  "Nenhuma alteração") is indented under it. Several dirty repos open by default, so several may be highlighted.
- A long branch truncates before the repo name does.

## Non-goals

- Repo ordering, default expansion, which repo the footer chip shows, sync/commit behaviour.
- The Arquivos tree and the single-folder Git view.

## Approaches

- **A. No extra signals** — picked.
- **B. "em foco" label in both places:** explains the highlight, but adds an element.
- **C. Groups "Com mudanças" / "Limpos":** no dimming needed, but a repo moves when edited.

## Changes

- `git/GitViews.tsx` (`RepoRow`): drop the dirty-based opacity and "· limpo"; expanded background; content indent;
  alias keeps priority over the branch. The "sem git · iniciar" and loading/error rows lose the dimming too.
- `shell/GitFooterChip.tsx`: drop the row opacity, the focus `boxShadow`, "limpo" and `—`.
- Tests: update the "limpo" assertion in `ExplorerPanelContent.test.tsx`; cover that a clean row has no pill and no
  "limpo".
- Docs: fix the popover sentence in `use-the-git-panel.md`.

## Follow-ups (out of scope)

- With one folder, the footer chip opens a one-row popover before reaching the Git view.
- The footer stops refreshing on an interval while the Explorer panel is collapsed.
- The footer focus ignores the active terminal/session.
- `use-the-git-panel.md` still says there is no Git view and no branch switching.

## Not verified

Real app rendering and dark/light themes; the mockup was an HTML approximation.
