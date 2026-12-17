---
title: Write instructions
description: Edit the Global instruction and create workspace and folder instructions that every harness loads automatically.
---

# Write instructions

An **instruction** is the always-loaded context file a harness reads at the start of every conversation
(`CLAUDE.md` / `AGENTS.md` in Claude Code, a rule or `AGENTS.md` in Cursor). There are three levels:
the **Global** (personal) instruction, the **workspace** instruction, and, in a multi-folder workspace, one
**folder** instruction per folder. Instructions are stored without frontmatter: the file is the body.
Targets: [Adapter targets](../../../technical/channels/reference/adapter-targets.md).

Each level has an **Instructions** row at the top of its group in the **Customizações** panel. A row shows
a chip per enabled harness (**Claude**, **Cursor**), green once that harness's file is in sync, and a status
dot: synced, pending, not created, or detected. Hover the dot for its meaning.

## Write them with AI

**✦** on any **Instructions** row starts a session with the app's `instructions` skill for that level: it reads the file, proposes the change and edits it, and each edit opens as a diff for you to **Aceitar** or **Recusar**. The **Global** row edits your home file even from inside a workspace. To run it by hand, type `/air:instructions` in Claude or `/air-instructions` in Cursor.

## Edit the personal instruction

1. Go to **Início** (the logo button at the left of the header).
2. In the panel, click the **Instructions** row. The first click on an empty one opens a new instruction tab.
3. Write, then press **⌘S**.

It is linked to `~/.claude/CLAUDE.md` **and** `~/AGENTS.md` (plus a Cursor rule, if Cursor is enabled).
A pre-existing hand-written `~/.claude/CLAUDE.md` is moved to `~/.air-ide/_backups/<timestamp>/`
on the first sync, and the Sync report tells you where. Copy anything you want to keep into the new body.

## Add an instruction for a workspace

1. Switch to the workspace.
2. In the **Workspace** group, click the **Instructions** row (or **+** → **Instruction**), write, **⌘S**.

Targets resolve to the workspace's primary folder: `<root>/.claude/CLAUDE.md` and `<root>/AGENTS.md`.

## Add an instruction for one folder

Only in a multi-folder workspace (see [Work with multi-folder workspaces](../../workspaces/how-to/work-with-multi-folder-workspaces.md)).
Click the folder's **Instructions · <folder>** row at the top of the **Workspace** section, write, **⌘S**. Targets are
`<folder>/.claude/CLAUDE.md` and `<folder>/AGENTS.md` (plus `<folder>/.cursor/rules/<name>.mdc` with Cursor
enabled). Inside a folder, the harness reads that folder's file and those of its parent directories.

## Split a long instruction into parts

A **part** is a file beside the instruction that the agent reads only because a link points to it.

1. In the instruction, select the section to move (at least one whole line).
2. Adjust the suggested name and click **Extrair parte**. The text becomes `Read [name](path)`.
3. Press **⌘S**. The part is written and listed under **Instruções**; ⌘Z before saving undoes it all.

## Link to a part, skill or agent

Type `Read` and a space, or `[` anywhere, and choose from the list; typing filters it. The list holds parts and your
skills and agents, at this level or above it. After `[`, **Criar
parte** starts a new, empty one. A folder can use the workspace's and Global's parts; a workspace can use
Global's. **⌘ click** a link to open the part in its own tab; hover it for a preview.

The list's row menu renames a part or deletes it. When other texts point to it, renaming asks whether to
update their links. A link to a part that no longer exists turns red: hover it to recreate the file or
remove the link. A part that nothing mentions reads **sem uso** — the agent does not know it exists.

## `Read` or `When relevant, read`

- `Read [testes](…)` asks the agent to read the part in every conversation. Safer, and it costs more tokens.
- `When relevant, read [testes](…)` leaves the choice to the agent. Cheaper, and it may not read it.

Neither is guaranteed: a part is a file the agent has to open. Rules that must always apply belong in the
instruction's own text. Claude may also ask for permission to read a part outside the folder it runs in
(Global's parts).

## Existing files are never overwritten

If a level's target already holds a file the app does not own, the **Instructions** row shows the file name,
a blue **Importar** and a dashed *detected* dot. **Importar** imports its content as the level's instruction;
the original is backed up under `~/.air-ide/_backups/` before being replaced.

> **Avoid enabling Cursor if you rely on workspace instructions.** Both adapters claim
> `<folder>/AGENTS.md`; with both enabled they overwrite each other on every sync. See
> [Adapter targets → Known issues](../../../technical/channels/reference/adapter-targets.md#known-issues).

## Remove a workspace instruction

Right-click its **Instructions** row → **Excluir**. The row hides at once; when the toast's **Desfazer** window
ends, the instruction file, its parts and its links are deleted. The Global instruction cannot be deleted, only emptied or
turned off (**Desativar**, stored in `~/.air-ide/instructions/meta.json`). Inside a workspace the Global
row is read-only (edit it from Início).

## Set the reply language for every session

**Configurações** (⌘, or the left rail) → **Language**. Any value other than **Off** writes a `<language>…</language>`
block into the **personal** instruction (and re-syncs it); **Off** removes the block. **Mirror** tells the
model to reply in whatever language you write in. Code, comments and identifiers are always requested in
English. The block is plain text in the instruction — you can see and edit it there.

## Draft an instruction with an agent

Right-click an **Instructions** row → **Nova sessão**. A `claude` session opens with `@<instruction file>`
drafted as the first message; ask it to write or refine the instruction. Its edits land in the canonical
file and re-sync automatically.
