# Customizations: origin, rows and workbench — design

Status: draft for approval · 2026-12-17 · mockups (local, not tracked): `.superpowers/brainstorm/46216-1797543048/content/{storyboard-geral,desativado-v2,workbench-relacao-v2,storyboard-instrucoes-v2,storyboard-editar-ia,validacao-v2}.html`

## Intent

"Quero ver todas as skills disponíveis e saber de onde vêm." The Customizações panel answers that poorly: Global is a collapsed section inside a workspace, plugin items live in a separate group, personal detected skills are invisible in a workspace, and the list and the Workbench barely know about each other.

## Goals

- Everything that applies to the open scope is listed in one place, each item under its origin.
- One row, one line, with the same signals everywhere.
- One item has one tab, and the list shows which item is on screen.
- The list's actions and the open tab never disagree.
- The user can write how the AI should use a plugin, skill or agent without changing what came from outside.

## Non-goals

- New MCP or hook pages. Hooks keep their dialog.
- Changes to how instruction rows expand, to folder groups, and to part rows (2026-12-17 parts spec).
- AI editing of skills, agents, MCP servers or hooks (second stage of the 2026-12-16 contextual-skills spec).
- A new "draft" filter chip. The "N com erro" chip stays as is.

- Changing what a plugin skill does when it runs (an add-on loaded with the skill). Separate design, after testing whether each channel allows it.

## Anti-goals

- An item that applies to the scope is missing from the list.
- A dimmed row that means anything other than "disabled".
- Saving a page undoes something done in the list.

## Stories

1. **See what applies here** (Início, one folder, several folders).
2. **Find** by name, description or origin.
3. **Open and use** an item.
4. **Manage:** disable, delete, copy to edit, import, manage a whole plugin.
5. **Fix an error:** see which item failed on which channel and reach the reason.

Instructions have their own stories, in the Instructions section below.

## Design

### Organization

```
Skills                     38
  api                          folder alias (multi-folder only)
  web
  Workspace                    workspace-wide
  Global
  Detectadas                   read-only until imported
  De plugins
    ▸ superpowers          14
    ▸ figma                17
    ▸ AIR, do app           2
```

- Same rule for Skills, Agents, MCP and Hooks. An empty origin has no sub-header. Sub-headers are always open.
- At Início the user origins are `Global` and `Detectadas`.
- The separate Global section and the `· alias` suffix are removed: the sub-header says the origin.
- A plugin appears under each type it ships, collapsed, with that type's item count. Its items are one level below it.
- The separate "Plugins" group is removed.
- The Instruções group has no origin sub-headers: the level is the origin. See Instructions.
- **Detected:** every detected item that applies to the open scope is listed, including personal ones inside a workspace (today `buildCustomizationTree` drops them). Normal text, not dimmed.

### Search

- Matches name, description and origin (folder alias, `Global`, `Workspace`, plugin name). Hooks also keep handler and event.
- A plugin with a match opens by itself; everything without a match is hidden. The header reads `N de M`.

### Row

- One line: name, plus a signal when there is one. No inline description.
- **Open:** the row of the active tab is highlighted. Switching tabs moves the mark.
- **Hover or focus:** tooltip with full name and description; `▷` (new session; `✦` on instructions) and `⋯`. Both reachable by keyboard.
- **Error:** channel mark with a red dot (as today). Clicking it opens Diagnóstico on the item.
- **Disabled:** name in secondary text, no extra opacity, no icon or word; sorted to the end of its origin. Hover or focus shows `Ativar` and `⋯`, no `▷`. When open it is highlighted and stays dimmed. The accessible name includes "desativado".

### Menus

| Item | Menu |
|---|---|
| Own | Nova sessão · Desativar · Excluir |
| Own, disabled | **Ativar** · Excluir |
| Own, with a file in the way | **Instalar por cima** · the rest as above |
| Plugin or app skill | Copiar para editar (plugin only) · Nova sessão |
| Plugin or app, other kinds | Nova sessão where it exists today |
| Detected | **Importar** |
| Plugin row | Atualizar *or* Publicar (as today) · Desativar/Ativar plugin · Remover plugin |
| Claude-installed plugin row | only the note "Instalado pelo Claude Code. Gerencie com /plugin." |

- "Visualizar" and "Editar" leave every menu: clicking the row does both jobs. The MCP page keeps its own "Editar" button. MCP keeps "Conectar".
- "Nova sessão" reads "Nova sessão com esta skill" on skills.
- Delete keeps the undo toast.

### Workbench

| Action in the list | Result |
|---|---|
| Click own skill, agent, instruction | Its page |
| Click plugin or app skill or agent | **The same page, read-only** |
| Click MCP | Its page (as today) |
| Click hook | The current edit dialog; plugin hooks do nothing |
| Click detected skill, agent, MCP or hook | Nothing (as today); the menu imports |
| Click a level with a detected instruction file | The file, read-only, with `Importar` |
| Nova sessão | Session tab beside, with an unsent draft that **uses** the item |
| Copiar para editar | The copy appears in the list and opens editable |
| Importar | The imported item opens |
| Delete | Its tab closes; "Desfazer" brings it back with its unsaved text |
| Disable or enable | An open page's "Ativa" switch follows, keeping unsaved text |
| Remove plugin | The plugin's tabs close |

**The entity preview tab is removed**, with the "Visualizar" verb of customizations. The page's `Arquivo | Visualizar` toggle stays, and so does "Preview" in the file tree.

**Read-only page:** the `.md` with frontmatter, `Arquivo | Visualizar`, origin and path. No "Ativa" switch, no Salvar. The blue `ReadOnlyNotice` block becomes a quiet "Somente leitura" label beside the origin.

**Tab and row identity** must include the origin. A plugin skill, the user's own skill and another plugin's skill can share a name, and today's `entity:<urn>` would merge them.

### Instructions

| # | Story | Behavior |
|---|---|---|
| I1 | See which instructions apply here | One row per level: workspace, then each folder, then global, always last (it no longer has a Global section to sit in). At Início, only the global one. A level with nothing is dimmed |
| I2 | Create at a level | Clicking the empty row opens a blank page; nothing is written before saving. `✦` asks the AI |
| I3 | Reuse a file I already wrote | Clicking the row opens that file **read-only**. `Importar` is a real button, on the row and on the page; the original is backed up. Today it is only a label and the click opens a blank instruction |
| I4 | Edit and split into parts | Page and parts as today. The global instruction stays editable inside a workspace (as the code does; `write-instructions.md` says otherwise and is corrected) |
| I5 | Disable or delete | Every level can be disabled; only workspace and folder ones deleted, with their parts, with undo. A disabled one stays in place, dimmed: its position is its level |
| I6 | Fix a problem | Broken references are counted on the row and marked on the page; a channel error shows the channel mark and opens Diagnóstico |
| I7 | Edit with AI | Below |

**Row names** (replace the 2026-12-10 labels; expanding and folder groups stay as today):

```
▾ Instruções
   ▾ workspace.md
       <name>.md          a part
   ▾ api
       ▾ instructions.md  that folder's instruction
           <name>.md
   ▾ global.md
       <name>.md
```

Every level with parts expands, as today; one without parts has no chevron.

At Início, only `global.md`. The names are labels: on disk every level is `instructions/instructions.md`.

The row's visible action is `✦` (Editar com IA) instead of `▷`: an instruction already loads in every session. `Nova sessão` stays in the menu.

**Edit with AI**

- `✦` sits on the row and on the instruction page.
- With unsaved text the page button reads `Salvar e editar com IA` and saves first: the AI reads the file on disk.
- The session opens and asks what should change. No request field before it.
- A session already open for that level is focused instead of opening another.
- `Aceitar` / `Recusar` appear only while edit review is on; with it off, edits are written directly.
- When the file changes on disk, an open page with no unsaved text reloads. With unsaved text it says `O arquivo mudou no disco` and offers `Recarregar` or `Manter o meu`.

### Instructions for a customization

"Adicionar instruções" in the `⋯` of a plugin, skill or agent row (not detected ones) writes how the AI should use it.

1. Choose where it applies: `Neste workspace` or `Global`. At Início there is no choice.
2. A page opens for a new part `<name>.md` of that level's instruction. `✦` works on it.
3. Saving writes the part and adds one line to the instruction: `Ao usar <name>, leia [<name>](<path>)`.
4. The part is listed under its instruction. The plugin, skill or agent row shows an `instruções` signal that opens it, and the menu item reads "Abrir instruções".

- It is an ordinary part: same page, same list rows, same sync. Nothing new on disk.
- The AI reads it only when it decides to. A rule that must never fail belongs in the instruction itself.

### Copy to edit

Creates an editable Global skill from a plugin skill, with all its files. It needs a main-process operation and an IPC method.

## Constraints

- UI copy pt-BR, sentence case; identifiers and tests in English. Tokens from `tokens.ts`, light and dark.
- Services depend on ports only; no new packages expected.
- Lint, typecheck and tests green. E2E under `e2e/product/customizations/` updated; docs under `docs/product` and `docs/technical` updated where they describe the old list.

## Approaches

**Organization**
- A. Origin written on each row. Flat list, but repeats the origin and truncates long names.
- **B. Grouped by type, then origin as sub-headers, plugins collapsed (chosen).** One place per origin, short rows.
- C. A separate tab for plugins. Splits the answer to "what can I use?".

**Disabled state:** icon (rejected: looked odd), word on the row (rejected: noise), **dimmed name (chosen)**.

**Read-only items:** keep a separate preview tab, or **reuse the file page without editing (chosen)**. One page to maintain and the real file is shown.

## Calls made while writing (please check)

- The reload on disk change applies to every customization page, not only instructions.
- The global instruction has no `Excluir`.
- If the level holds a file not yet imported, "Adicionar instruções" asks to import it first: creating the instruction would replace that file.
- Deleting such a part also removes the line the app added. Removing or disabling the plugin keeps the text: it is the user's.
- A part with that name that already exists is opened, not overwritten.
- "Detectadas" as its own sub-header.
- Disabled plugin rows are dimmed and sorted last, like items. A plugin that ships none of the four types is listed under Skills with 0, so it stays manageable.
- Copy goes to Global; the name is kept unless taken, then `<name>-copia`.
- New-session draft: the channel's skill invocation (`/name `) for skills; `Use o agente <name> para ` for agents; instructions unchanged.
- Delete hides the tab while the undo window is open and closes it when the delete runs.
- Enter on a row does what click does.

## Left to the builder

Spacing and colors within the tokens; component split; where the tab-to-row identity lives.

To verify before relying on it:
- Skill invocation syntax per channel, including plugin namespaces.
- Whether the renderer can read a detected instruction file, including one outside the workspace (I3).
- How to tell that a session of a given level is already open.
- The real path of a plugin file: `displayPath` today would print an `~/.air-ide` path, which is wrong for plugin items.
- Three problems read in the code but not reproduced: saving an open page after disabling from the list may re-enable the item; deleting an item leaves its tab open; an open page does not reload after the file changes on disk, so saving would overwrite an AI edit.
