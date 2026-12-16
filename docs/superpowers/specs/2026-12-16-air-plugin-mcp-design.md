# `air` plugin: the app as the agent's IDE — design

Status: awaiting the author's review. Date: 2026-12-16.

Decisions marked **(author)** were made by the author. Those marked **(proposed)** are calls made while writing,
open to correction.

## Intent and why

An agent in an AIR IDE session cannot see what the user is looking at, and its edits are reviewed in the terminal,
not in the app. AIR IDE should behave as the agent's IDE **(author)**, for every channel rather than only Claude
**(author)**. AIR's own features as tools (notes, terminals, launch configs, skills) are a later evolution
**(author)**.

## Goals, non-goals, anti-goals

Goals
- The agent can read the editor selection, list open files and open a file in a tab.
- A proposed edit is shown as a diff and applied only after the user accepts it **(author)**.
- Same behaviour in Claude and Cursor.
- The diff is drawn by the source control's existing `DiffBody` **(author)**.

Non-goals
- LM Studio. `lms chat` has no MCP option; its adaptation is to be refined in the future **(author)**.
- AIR's own tools, `getDiagnostics`, the Claude `/ide` protocol.
- Editing a proposal before accepting it.
- Sessions started outside the app.

Anti-goals
- An edit applied without review because the review failed, timed out or the app closed.
- Writing to the user's `~/.claude` or `~/.cursor` for this feature.

## Approaches

1. **MCP plus `PreToolUse` hooks, both in a per-session plugin (chosen).** One mechanism for both channels,
   on documented extension points. The agent has to ask for the selection.
2. **MCP plus the `/ide` protocol for Claude.** Claude would get the selection automatically and a native diff.
   Two servers, one on an undocumented protocol, and Cursor without an enforced diff.
3. **MCP only, with a `show_diff` tool.** Smallest, but the agent chooses whether to call it, so it approves nothing.

## What the spike proved (`cursor-agent` 2026.12.10)

Throwaway test in a temporary folder.

| Question | Result |
|---|---|
| `preToolUse` fires on an edit, in `-p` and interactive mode | yes (interactive: allow only) |
| The payload carries the proposed content | yes: `Write` with `file_path` and the whole new `content` |
| `deny` leaves the file untouched | yes; the agent reported the block and did not work around it |
| The hook may wait for an answer | yes, up to 90 s tried |
| `--plugin-dir` loads the plugin's MCP server, `${env:…}` expanded | yes, with `--approve-mcps` |
| `--plugin-dir` loads the plugin's `hooks/hooks.json` | yes |

Not proven, to be checked first in the plan:
- **Claude:** `--plugin-dir` loading `.mcp.json` and hooks, and whether `permissionDecision: "allow"` skips the
  terminal prompt. Taken from documentation only.
- **Cursor:** whether its own approval prompt still appears after `allow` when the user is not in "Run Everything";
  waits of many minutes; the payload of `Delete`.

## Design

### The plugin

The app generates one folder per channel under its data dir and passes `--plugin-dir` at spawn. Two folders
because both channels read `hooks/hooks.json` in different formats. It is internal and does not appear in the
Plugins list **(proposed)**. `CliProfile.supportsMcpConfig` stays for the browser; a new profile entry says how
to inject the plugin, and LM Studio's injects nothing.

### Talking to the app

**(proposed)** Files, not a server: it reuses the session signal file and needs no port or token. The MCP server
and the hook run on the app's own Electron binary as Node, so no `node` on `PATH` is needed (verify in a
packaged build).

- The app keeps a per-session state file: selection, open files, whether review is on.
- The MCP server and the hook append requests to the signal file.
- The app answers in one file **per request id**. Tool calls can run in parallel, so the single
  `<signal file>.decision` the permission hook uses is not enough.

### MCP tools

`get_selection`, `list_open_files`, `open_file`. Editor state belongs to the active workspace. A session of
another workspace gets an explicit "workspace not active" answer and never sees another workspace's files
**(proposed)**.

### Review

1. The hook fires on file-writing tools (Claude `Edit|MultiEdit|Write`, Cursor `Write`).
2. The app builds the proposed content (applying Claude's `old_string`/`new_string` to the file on disk) and
   turns the difference into the `GitFileDiff` that `DiffBody` draws.
3. The session shows as waiting for input. A tab opens with the diff and **Recusar** / **Aceitar**. It does not
   steal focus from a session the user is not looking at **(proposed)**.
4. The answer goes back to the hook as allow or deny.

Review is a per-session switch, **on by default (proposed)**, read by the hook at run time so turning it off
takes effect at once.

### When something goes wrong

All **(proposed)**. Every case denies, with a reason the agent can read, except where noted.

| Case | Outcome |
|---|---|
| No answer before the wait limit (about 1 h, under the CLI's own hook timeout) | deny |
| App closed, or the session ended | deny |
| Diff tab closed | still pending; reopens from the session row |
| The hook itself crashes | deny (`failClosed` in Cursor; exit code 2 in Claude) |
| File changed on disk while waiting | the diff warns and only **Recusar** is offered |
| File open with unsaved changes | the diff warns before **Aceitar** |
| Binary or too large for a diff | the tab says so and still offers both buttons |
| Review switched off | allow without a diff; the CLI's own permission rules apply |

## Known limits

- Files changed by shell commands (`sed`, scripts) and deletions are not reviewed.
- Subagent edits are reviewed too, which can queue several diffs.

## Testing

- Unit: proposal building per channel payload, decision protocol, every row of the failure table.
- E2E: the CLI stubs must call the hook as the real CLIs do; cover tab, `/clear`, Encerrar, delete and scope switch.

## Left to the builder

- How hunks are produced from two texts.
- File formats and names for state, requests and answers.

Mockups of the diff tab, the waiting state and the switch come before any UI is implemented.
