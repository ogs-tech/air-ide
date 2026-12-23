---
title: Read a session's state
description: The four session states (Pergunta, Trabalhando, Ocioso, Fechado), the context and cost on each row, and what a running session is using.
---

## Read a session's state

The list, the tabs, the status bar, the session's status line and the badge on workspace, skill, agent and instruction rows use the same four states. A row with several sessions shows the most urgent one (Pergunta, then Trabalhando, Ocioso, Fechado). The shape carries the
meaning; colour only reinforces it.

In session tabs and in the Sessões list the state is a badge on the corner of the channel's own mark (Claude, Cursor, LM Studio), so each session carries one icon: the channel says who runs it, the badge says how it is. A row is one line: that mark, the title, the other scope's name or **externa** when it applies, and one item on the right — the reason pill in Pergunta (**Permissão**, **Pergunta**, **Revisão**, clickable to open the diff) or the time otherwise. The row's height does not change with its state.

| State | Mark | Meaning |
|---|---|---|
| **Pergunta** | `!` yellow, pulses (a soft ring on its tab when that tab is not the active one) | Blocked on you: a permission prompt, a question, or a [proposed edit](../how-to/review-agent-edits.md) awaiting review (**Revisão: arquivo**). Never shown for a session that merely finished its turn. |
| **Trabalhando** | `✻` green, spins | A turn is running. The detail shows the current tool and elapsed time. |
| **Ocioso** | dashed ring, grey | Alive and waiting at the prompt, or no signal yet. |
| **Fechado** | ring with a slash, grey | The process is gone. Its tab is dimmed. |

The four chips above the list filter by state and show their counts. The rest is at the top of the row's **⋯**
menu: the current tool or how long it has waited, the model, the cost, how much of the context window is used,
where an external session runs, and the rate-limit note. "Iniciando…" appears there only while a turn is
running and nothing about it is on disk yet; no cost is shown until there is one, or when the model has no
published price.

If the app cannot tell for sure it degrades to **Ocioso** (or an estimated **Trabalhando**), never to
**Pergunta**. Cursor has no hook for its approval prompt, so there the app reads the terminal output; a
miss shows as Ocioso.


## See what a running session is using

While a session runs, the app marks what it touches:

- **Skills, agents and MCP servers** — the session's channel mark, with its state as a badge, beside the item in
  the customization tree when a running session invoked it in the current turn or in the last 10 minutes (or was
  started from it). Several sessions show the most urgent one; hover for how many.
- **Files** — a dot beside the file in the Explorer: green while a session is editing it, grey if a session
  changed it this turn, amber if a session is editing a file where you have unsaved changes.
- **Editor banner** — above an open file, a banner says which session is editing it or changed it this turn,
  with **Ver diff**. If you have unsaved edits in that tab it turns into a warning with **Ver o que mudou**:
  saving would overwrite what the session wrote. Nothing is ever locked.

For Claude sessions this comes from the hooks the app injects into the process, so it covers sessions the
app started.
