---
title: Manage workspaces
description: Open a folder as a workspace, switch between workspaces and Início, and rename, fix or remove one.
---

# Manage workspaces

A **workspace** is one or more folders you opened in the app. Each folder has its own data dir,
`<folder>/.air-ide/`, holding the skills, agents and instructions scoped to it; to group several
repositories see [Work with multi-folder workspaces](work-with-multi-folder-workspaces.md). **Início** is not a workspace: it is the
Global context (`~/.air-ide/`), where `personal` entities live and where nothing folder-specific —
Git, launch configurations, the file tree — is available. Background:
[Architecture → Global / Workspace](../../../technical/architecture/reference/architecture.md) and
[On-disk layout](../../../technical/architecture/reference/on-disk-layout.md).

## Open a folder as a workspace

The action is always named **Abrir pasta…**, and opens the native folder picker:

- **⌘O**, anywhere.
- The workspace button in the status bar (`📁 name`, **Abrir workspace** at Início) → **Abrir pasta…**.
- The command palette (**⌘K**), or the ＋ beside **Workspaces** on Início.

![The Abrir pasta… button on Início](../../../assets/screenshots/getting-started/02-open-folder.png)

The workspace is named after the folder, `<folder>/.air-ide/` is created, and the app switches to
it. A folder that already belongs to a workspace opens that workspace. You cannot open your home
folder as a workspace — that is what Início is for.

![A workspace just opened: file tree with Git status, workspace overview, customizations](../../../assets/screenshots/getting-started/03-workspace-opened.png)

## Switch between workspaces and Início

To go back to Início (the Global context), click the logo button at the left of the header.

To change workspace, click the workspace button in the status bar. It lists the other workspaces, most
recently opened first; type to filter. **Ir para workspace…** in **⌘K** shows the same list.

On **Início**, the left panel lists every workspace, with search. Click a row to open it, or use its **⋯**
(also on right-click): **Abrir**, **Gerenciar**, **Revelar no Finder**.

Sessions of the outgoing workspace keep running in the background; terminals, launched processes and
embedded browser tabs of the outgoing workspace are closed. If a tab has unsaved changes you are asked
before they are discarded. Symlinks already written to `~/.claude/` and `~/.cursor/` are **not**
re-pointed — see [Adapter targets → Known issues](../../../technical/channels/reference/adapter-targets.md#known-issues).

## Manage a workspace

Each workspace has a management tab, holding its name, its folders and its removal. Open it with
**Gerenciar “name”** under the workspace list in the status bar, or with **Gerenciar** on a row of Início.
The tab is not restored after a restart.

### Rename it at any time

Edit **Nome** and press Enter, or leave the field. Esc puts the old name back, and an empty name is not saved.
Only the name shown in the app changes; the folder on disk keeps its own.

### Manage a closed workspace

**Gerenciar** on Início does not open the workspace: you can rename it, change its folders or remove it from
where you are.

### Remove and undo

**Remover** drops the workspace from the app's list. Its folders, their `.air-ide/` dirs, the entities in them
and any symlinks stay on disk.

Removing a workspace or a folder, and adding or locating a folder, end that workspace's sessions (and its
terminals, when it is open). If something is running, the row asks first and says how much would end; that
cannot be undone. If nothing is running, a removal happens at once and the toast offers **Desfazer** for a few
seconds, which puts back the same workspace — name, folders and their order. The offer goes away if a session
or terminal starts there.

### Locate a moved folder

A workspace with a folder that is no longer on disk does not open: its management tab does, with that folder
marked **não encontrada**, and nothing is recreated. **Localizar…** points that position at the folder's new
place, keeping the workspace's name and order. With several folders you can also remove the missing one.
If the workspace open last has a missing folder, the app starts at Início with its tab open.

## See what a workspace inherits

Inside a workspace, **Customizações** lists the workspace's own entities under **Workspace** and, below a
divider, the personal ones inherited from Início under **Global** (collapsed, read-only). Plugin-provided
entities are grouped under their plugin and are read-only too. How the tree is organised:
[Create skills, slash-commands and agents → Read the Customizações tree](../../customizations/how-to/create-skills-and-agents.md#read-the-customizações-tree).

## See also

- [On-disk layout](../../../technical/architecture/reference/on-disk-layout.md) — what each workspace stores and where.
- [Work with multi-folder workspaces](work-with-multi-folder-workspaces.md) — several folders in one workspace.
- [Write instructions](../../customizations/how-to/write-instructions.md) — Global, workspace and folder instructions.
