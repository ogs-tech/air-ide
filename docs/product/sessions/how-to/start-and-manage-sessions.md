---
title: Start and manage sessions
description: Start Claude Code and Cursor sessions inside the app, work in the terminal, give a session a browser, and stop, resume or remove it.
---

# Start and manage sessions

A session is a real CLI process (`claude`, or `cursor-agent` when the Cursor adapter is on) running in a
terminal inside the app — the `run` capability. History and cost are read from the CLI's own transcripts in `~/.claude/projects/`; the
app stores nothing of its own about past sessions. Internals:
[Architecture → Session bounded context](../../../technical/architecture/reference/architecture.md#session-bounded-context).

**Prerequisite:** the `claude` CLI installed and signed in, available on your `PATH`.

## Start a session

Right panel → **Sessões** → **+** (**Nova sessão**), or **Nova sessão** on a workspace's Visão geral tab.
The session starts in the open **workspace's root** — or your home folder at **Início**.

When there is a choice to make, **Nova sessão** first opens a dialog; otherwise the session starts straight away.
The dialog appears if the workspace has more than one folder, or if more than one harness is enabled
and has its CLI installed:

- **Claude / Cursor** selector — the harness for this session. It always opens on Claude (the choice is not
  remembered). A harness whose CLI is not found is disabled, with a tooltip saying so. See
  [Start a Cursor session](../../channels/how-to/enable-cursor-adapter.md#start-a-cursor-session).
- **Todas as pastas** and one checkbox per folder (multi-folder workspaces only) — the folders the session
  can see. Only the folder of the item you are looking at is ticked at first. A folder you leave unticked is
  completely outside the session, not even an extra directory. One folder: the session runs in it. Two or
  more: it runs from a helper directory that links to exactly the ticked folders.
- **Iniciar** — disabled until at least one folder is ticked.

The **Sessões** list is one list for the app's sessions and the ones running in other terminals, ordered
**Pergunta → Trabalhando → Ocioso** whatever scope each belongs to, with the closed ones last under a divider
that names the scope ("Fechadas em acme-api", "Fechadas no Início"). Every session that is *running* is listed
wherever you are: one that belongs to another workspace (or to Início) carries that scope's name after its
title, and clicking it opens its tab where you are, without switching scope. Closed sessions are listed only
under their own scope: the workspace's, or at Início those that ran in your home folder. The footer at Início
A session closed before it ever had a conversation is not listed. The footer at Início
totals every conversation on the machine, which is what **Ver as N sessões** opens. Running sessions are also
summarized on the **Visão geral** tab.

Each click starts a fresh conversation; several can run side by side. Each opens in its own tab in the
center area.

To start a session focused on one item instead, right-click a file, folder, skill, agent or
instruction row → **Nova sessão**. The session starts in that item's scope with `@<path>` already
typed (not sent) as your first message.

### Start a session with a skill

**✦** (in the commit popover, or on an **Instructions** row) starts a session with one of the app's skills already running, in Claude or, when Claude is not available, Cursor. On an **Instructions** row the session opens in a tab. From the commit popover it runs without one: see [Use the Git panel](../../source-control/how-to/use-the-git-panel.md). In any session you started here you can also type `/air:commit` or `/air:instructions` (Claude), `/air-commit` or `/air-instructions` (Cursor). The same skills are listed under **Plugins → AIR** in **Customizações**.

## Work in the terminal

- Type as you would in a normal terminal; the CLI's own UI and slash-commands work unchanged.
- **Paste an image** (⌘V) to attach it: the app saves it under the workspace's `attachments/` folder and
  inserts its path for the CLI.
- A 24px status line under the terminal shows the session's state and current tool on the left, and on the right
  the channel and model, context and cost (Cursor's cost is marked `~` because it is estimated)
  (see [Read a session's state](../reference/read-session-state.md)); if the process fails to start,
  **Tentar novamente** (on that line) respawns it, and **Retomar** resumes a finished one.

A link the CLI opens on its own (`/login`, an MCP sign-in) appears as a tab in the embedded browser, not
in your default browser. It only applies to sessions started by the app; if the app's link channel is
unavailable, the link opens in the default browser as usual.

## Give the session a browser

The status line no longer has a browser button, so the app has no control to turn a session's browser on.
A session that already has it enabled keeps its browser, embedded in the app and exposed to Claude as an MCP server, so it can open pages, click and read them while you watch.

Turning the browser on or off **restarts** the `claude` process (the CLI only reads MCP config at startup).
The conversation resumes automatically, but whatever the CLI was doing at that instant is interrupted.

The top bar's **Abrir navegador** button opens a standalone browser tab, unrelated to any session. The browser also works at Início (rail › Navegador), and its pages stay open when you switch between Início and workspaces. Each tab has a profile (logins) and optional DevTools: [Use browser profiles and DevTools](../../browser/how-to/use-profiles-and-devtools.md).

## Close, stop, resume, remove

**Closing a session's tab ends the session.** ×, ⌘W, **Fechar outras**, **Fechar à direita** and **Fechar
todas** hide the tab at once and show **Sessão encerrada** (or how many) with **Desfazer** for 6 seconds. The
process is killed only when that time runs out, so undoing loses nothing — and until then it keeps running and
spending. Meanwhile its row already reads **Fechado**; clicking it is the same as **Desfazer**. Switching
workspace or going to Início, or closing the window, carries out a pending close right away.

**Fechar salvas** leaves running sessions open. The tab of a session that already ended, or of one you are only
observing, just closes.

In the **Sessões** list, hovering or focusing a row shows **⋯** (right-click opens the same menu). The menu
starts with the session's details — current tool or how long it has waited, model, cost, context — followed by
the one action a click does not already do:

- **Encerrar** (running) — kills the process. The row and its tab stay, marked as finished, and the session can
  be resumed with its conversation intact.
- **Apagar** (closed) — removes the row and its tab, with 6 seconds to undo. The transcript on disk is
  untouched; you can still resume it from history.

### Starting over with `/clear`

Typing `/clear` in a workspace or Início session ends that session and opens a fresh one in the same folder
and channel, already focused. The old row stays in the list as finished and its conversation remains
resumable. Claude reports the command itself; for Cursor (and `/new`, `/new-chat`, `/newchat`) the app
recognises the line you typed and submitted. If you edit the line with the arrow keys or paste into it, the
app cannot tell and the session carries on as before. LM Studio has no such command.

Switching scope ends nothing: workspace and Início sessions keep running when you switch to another workspace; each is shown under the
scope that owns it. They end when the app quits, when their workspace is deleted or its folder changes,
and — for sessions opened from a skill, agent or instruction — when you switch workspace. Their
conversations remain resumable from history.
