---
title: Review the agent's edits
description: See each file edit a Claude or Cursor session proposes as a diff, and apply it only when you accept.
---

# Review the agent's edits

A Claude or Cursor session started in the app asks before it changes a file. The proposal opens as a diff tab in the Workbench, and the file is written only after you press **Aceitar**.

## Answer a proposal

- The diff tab of the session in front takes the focus. A proposal from another session opens in the background.
- **Aceitar** lets the CLI write the file. **Recusar** leaves it untouched and tells the agent you rejected the edit, so it asks what you want instead.
- Closing the tab does not answer. The session stays in **Pergunta** and its row shows **Revisão: arquivo**; click it to open the diff again (the oldest one first, with `+n` when more are waiting).
- **Aceitar** is not offered when the file changed on disk after the proposal. Reject it and ask again.
- With unsaved changes to that file in an editor tab, accepting writes over the file on disk, not over your buffer. The tab warns you.

Ending the session, `/clear` or interrupting the turn cancels the proposal; nothing is written. An unanswered proposal is denied after an hour.

## When it asks

The session's permission mode decides; there is no switch in the app. In Claude, change it with Shift+Tab and it applies from the next edit.

| Claude mode | Edits |
|---|---|
| Manual (`default`) | Open as a diff for you to answer. |
| `acceptEdits`, `auto`, `bypassPermissions` | Applied by the CLI, no diff. |
| `plan`, `dontAsk` | The CLI's own rules apply, no diff. |

Cursor sessions always ask: the app is not told their mode. A diff already open keeps waiting for your answer if you change mode.

**Revisão indisponível** means the installed CLI does not accept `--plugin-dir`. Update it.

## Let the agent see your editor

The same plugin gives the session three tools:

| Tool | What it does |
|---|---|
| `get_selection` | Returns the text selected in the editor, with its file and lines. The selection is kept while you type in the terminal. |
| `list_open_files` | Lists the files open in editor tabs and whether each has unsaved changes. |
| `open_file` | Opens a file of the workspace, optionally at a line. It takes the focus only when the asking session is in front. |

They answer only for the workspace you are looking at.

## What is not covered

Review is a convenience, not a sandbox.

- Shell commands, file deletions and Claude's `NotebookEdit` are not reviewed. Edits made by subagents are.
- `disableAllHooks` in your Claude settings turns review off without the app knowing.
- LM Studio sessions, and sessions started outside the app, have no review and no editor tools.
