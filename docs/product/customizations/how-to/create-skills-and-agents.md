---
title: Create skills, slash-commands and agents
description: Create, edit, scope, rename and delete skills and agent profiles, and turn a skill into a slash-command.
---

# Create skills, slash-commands and agents

Skills and agents are edited the same way. A **slash-command** is a skill the model may not invoke on its
own — there is no separate kind for it. Field rules (name format, length limits) are in
[Entity schema](../../../technical/customizations/reference/customization-schema.md); where each one lands on disk is in
[Adapter targets](../../../technical/channels/reference/adapter-targets.md).

## Create one

1. In the right panel (the **PanelRight** toggle in the TopNav shows it if hidden), click **+**
   (**Novo**) in the **Customizações** header and choose **Skill** or **Agent**.

   ![The Novo button in the Customizações header](../../../assets/screenshots/create-skills-and-agents/01-new-button.png)

   ![The Novo menu: Skill, Agent, Instruction](../../../assets/screenshots/create-skills-and-agents/02-new-menu.png)

2. A new tab opens: the page **is** the file. Its frontmatter is already there, with the cursor on `name:`.
   - **name** — lowercase letters, digits and hyphens (`^[a-z0-9][a-z0-9-]*$`). It becomes the folder/file
     name in every harness.
   - **description** — up to 1024 characters. For a skill, this is what the model reads to decide when to use
     it, so describe the trigger, not the content.

   Hover a key to read what it does; a problem is underlined on its line, with the fix.

3. Pick where it lives, beside the path: **Este workspace** (the default while a workspace is open) or
   **Global**. At Início there is only **Global**. The choice is made here; afterwards it is shown, not changed.
   In a multi-folder workspace, **Novo** creates the item in the workspace's shared set
   (see [Work with multi-folder workspaces](../../workspaces/how-to/work-with-multi-folder-workspaces.md)).

4. Write the body below the closing `---`: the skill's instructions, or the agent's system prompt.
   **Visualizar** shows the body rendered.

5. Click **Criar skill** (or **Criar agente**), or press **⌘S** (Ctrl+S). Later edits are saved with
   **Salvar**; the tab shows a dirty marker until then.

   ![The skill saved and listed in Customizações](../../../assets/screenshots/create-skills-and-agents/05-saved.png)

On save the canonical file is written to the data dir of its scope and linked into every enabled harness.
If any target needed overwriting, a **Sync report** dialog lists it with the path of the backup.

## Read the Customizações tree

At Início the panel lists Global's items. Inside a workspace it lists the open workspace's own items (and what was
detected in its folders) first, then a **Global** section — *Global — vale para todos os workspaces* — with Início's
items, collapsed. Global's items are edited right here like the workspace's own; a change reaches every workspace.

Each scope starts with its **Instruções** row, then one group per type: **Skills**, **Agents**, **MCP**,
**Hooks**, then **Plugins**. A group with nothing in it is not shown — **+** is where a new one starts; a scope with
nothing at all says *Nenhuma customização ainda*. Hooks have no workspace scope, so inside a workspace they all
sit under **Global**. The group already names the type, so item rows carry no icon. A plugin is one row (name,
version, its error tag and **Atualizar** when they apply) that expands to one collapsible sub-header per type it
provides, read-only; those items are not repeated in the type groups. Turning the plugin off keeps them listed and
marks them *Desativado*.

In a multi-folder workspace the folder is a tag on the row (`commit-msg · api`), not a level of the tree, and
each folder has its own **Instruções · <folder>** row.

Every item is in one of three states. A row shows at most one signal, the most urgent; silence means installed.
A signal that happens in a channel is that channel's mark (Claude, Cursor) with a badge in its corner; one that
belongs to the app is a quiet word. The words are in the tooltip. Signals only inform; the row's menu acts, and its
first item is the one that resolves the signal.

| Row shows | Meaning | Menu leads with |
|---|---|---|
| nothing | Installed: it reached every channel that is on. | — |
| channel mark + red dot | Something is wrong in that channel (missing, out of date, sign-in pending). Click the mark to open Diagnósticos on the item. | **Conectar** when sign-in is pending |
| channel mark + `!` | A session in that channel is asking you something about the item. | — |
| channel mark + ◇ | A file the app doesn't manage sits where the item goes. | **Instalar por cima** (the file is backed up; the toast offers **Desfazer**) |
| channel mark + session state | Sessions in that channel used it in the last ten minutes; hover for how many. | — |
| *Desativado* | You turned it off. It goes to no channel; the row reads quieter. | **Ativar** |
| the reason (e.g. *conector do claude.ai*) | Found in a channel's files but can't be imported. | — |

Order when several apply: error (sign-in included), a session asking, a file in the way, in use, disabled.

Items found in Claude's or Cursor's own files and not yet managed by the app stay in their group, lighter until you
point at them; their menu leads with **Importar**. They are not counted. A plugin's menu leads with **Atualizar**
when it can be pulled again — an update belongs to the plugin, not to a channel.

The menu keeps one order everywhere: the action that resolves the signal, **Visualizar**, **Editar**,
**Ativar/Desativar**, **Nova sessão**, and **Excluir** last. An action an item can't do is left out.

A group header counts its errors (● N) before its total. Under the search box, **N com erro** appears while
something is in error. Click it to keep only those rows, click it again to see everything; while it is on, a second
row (**Todos os canais** · **Claude N** · **Cursor N**) narrows it to one channel. It combines with the search, and
its count is what selecting it shows. The header shows the app's own items; while a search or the chip is active it
reads `n de N`. When nothing matches, the empty state names the query and offers **Limpar filtros**, which clears
both. The states are checked when the app opens or reloads, when you switch between Início and a workspace, and
after you change something — not on a timer. Switching between Início and a workspace resets the search and the
chip.

Every row's menu opens with a right-click or from the **⋯** the row shows on hover or keyboard focus.

- Open a skill, agent or instruction's **Editar** (or the MCP or hook editor) to see **Sincronização**: for
  each channel, where the item lands and how (`Ligado por link simbólico`, `Arquivo gerado`,
  `Entrada em mcp.json`, or *lê o mesmo arquivo do Claude* for a channel that reads Claude's copy), or what is
  wrong there with **Abrir diagnóstico**. A channel that is off reads *Desativado*; LM Studio reads *Só roda
  sessões*. An item you turned off shows one line: *Desativado — não vai para nenhum canal*.

## Edit, preview, rename

- **Edit:** click the row. The tab reopens on the current file.
- **Visualizar:** right-click the row → **Visualizar** renders the body as Markdown, read-only.
- **Editar:** right-click → **Editar** opens the same page.
- **Desativar / Ativar:** right-click → **Desativar** takes it out of every channel and keeps the file
  (frontmatter `enabled: false`); **Ativar** puts it back. The page's **Ativa** switch does the same on
  **Salvar**.
- **Rename:** change `name:` and save. The old file and its links are removed and the new ones created.

## Make a skill a slash-command

Add this line to the skill's frontmatter and save:

```yaml
disable-model-invocation: true
```

The editor confirms it on the line: *só via /<name>*. In Claude Code, invoke it as `/<name>`.

## Delete one

Right-click the row → **Excluir**. The row disappears at once and a toast offers **Desfazer** for 6 seconds;
when it ends, the canonical file and every link the app created for it are removed (also if you close the panel
or switch scope first). Plugin-provided entries are read-only and have no delete action — manage them from
[their plugin](install-plugins-and-marketplaces.md).

## Use it in a session right away

Right-click the row (or **⋯**) → **Nova sessão**. A fresh `claude` session opens in the entity's scope with
`@<path-to-the-entity>` drafted (not sent) as the first message, so you can ask the agent to work on it.
See [Start and manage sessions](../../sessions/how-to/start-and-manage-sessions.md).

## Split a skill or agent into parts

Select at least one whole line of the file, name it and click **Extrair parte**, then **⌘S**. A skill's part is
created in its `references/` folder, which reaches the channel with the skill. An agent's part stays in the app's
folder, and the agent reads it by path (for a Global agent, Claude asks for permission first).

Parts are listed under the skill or agent. Other `.md` files already in a skill's folder appear there too; scripts
and templates stay on disk, unlisted. A skill or agent can link only to its own parts.

## Point to a skill or agent

In any instruction, skill, agent or part, type `Read` and a space, or `[`, and pick it from the list. When you rename
a skill or agent that other texts point to, the app asks whether to update their links.

A skill that links to another customization no longer works on its own: published in a plugin, that link breaks.
