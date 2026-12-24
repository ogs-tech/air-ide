# Workspaces simplification: design

Date: 2026-12-23 · Size: medium change · Status: awaiting approval
Mockup: `2026-12-23-workspaces-simplification-mockup.html` (footer: option A chosen; the other three blocks are
confirmed by approving this document)

## Intent

The author tried to rename a workspace and could not: the rename dialog only shows up when a workspace grows from one
folder to two. They asked for one place to manage a workspace and a simpler footer, and pointed out that the workspace
list is repeated: the Início panel, the Workspaces page and the footer menu (⌘K holds a fourth).

After this change each surface has one job: **the Início panel lists, the footer switches, a tab manages.**

## Goals

- Rename any workspace at any time.
- One management place, reachable for open and closed workspaces.
- Two lists instead of four: the Início panel and the ⌘K workspace picker, which the footer also opens.
- One name for the action: "Abrir pasta…".
- Nothing running is ended without saying so. A folder missing from disk is never recreated.

## Non-goals

- The multi-folder model: shared set, which folders a session sees, hooks/MCP/plugins following the first folder.
- Reordering folders or choosing the first one.
- What a plain switch does. It still ends terminals, with today's dialog, and keeps sessions.
- The native "Abrir recente" menu keeps its list.

## Anti-goals

- A management tab that grows its own list of workspaces.
- Deleting anything from the user's disk.

## Behaviour

### Footer

- `📁 loja` opens the ⌘K palette directly on its workspace picker. The dropdown menu is gone, and so is its chevron. The
  tooltip still shows the folder paths.
- The picker lists every workspace except the open one, most recent first, with when it was last opened. Typing filters.
- Two fixed actions sit below, whatever was typed: "Abrir pasta…" (⌘O) and "Gerenciar “loja”". At Início the button
  reads "Abrir workspace" and there is no "Gerenciar".
- "Ir para workspace…" inside ⌘K shows this same picker.

### Início

- The panel lists every workspace, most recent first, with search. "Ver todos" and the limit of 8 are gone.
- On hover or keyboard focus a ⋯ replaces the time: Abrir, Gerenciar, Revelar no Finder. Right-click opens the same menu.
- A workspace with a missing folder shows a warning icon and "não encontrada" instead of the time.
- The Workspaces page is removed, along with its ⌘K command. The rail's Workspaces item stays and shows the panel list,
  without opening a tab. A saved tab pointing to the old page is dropped on restore.

### Management tab

One tab per workspace, titled with its name. Opening it again focuses the existing tab. It is not restored after a restart.

- **Nome:** saves on Enter or when the field loses focus. Esc puts the old name back. An empty name is not saved and the
  previous one returns. The footer, tab title and lists follow at once.
- **Pastas:** name and path, × to remove, "Adicionar pasta…" at the end. With a single folder there is no ×. With two or
  more, a hint says hooks, MCP and plugins apply only to the first.
- **Remover workspace:** says that folders and files stay on disk.
- The tab stays open when folders change. It closes when its workspace is removed.
- The automatic rename dialog after adding the second folder is gone, since the name is on the same screen.

### Before something is lost

Adding a folder, removing a folder, relocating a folder and removing the workspace all end that workspace's sessions,
and its terminals when it is open.

- **Something is running:** the row asks in place and gives the counts: "Encerra 1 sessão e 2 terminais em execução."
  Cancelar has focus. For "Adicionar pasta…", the question comes after picking the folder. There is no undo afterwards.
- **Nothing is running:** it happens at once. Removing a folder or the workspace offers Desfazer in the toast.
- **Undo restores the exact record:** same id, name and folder order. Order matters because the first folder is special,
  and the id because the shared set lives under it. Undoing the removal of the open workspace opens it again.
- The toast goes away if a session or terminal starts in that workspace, so undo never ends new work.
- Unsaved edits go through the existing Salvar / Não salvar / Cancelar question first.

### Missing folder

- A workspace with any folder missing does not open. Trying to, from anywhere, opens its management tab instead, with the
  missing row highlighted. The current workspace stays as it was.
- The row offers "Localizar…", which points that position at another folder and keeps id, name and order. × removes it when
  there are other folders; otherwise use "Remover workspace".
- "Localizar…" follows the rules of adding: an existing directory, not the home folder, not used by another workspace.
- If the workspace that was open last has a missing folder at startup, the app starts at Início with that tab open.

## Approaches

| Approach | Trade-off |
|---|---|
| Manage in the Workspaces page | Reuses a screen, but keeps three lists. Dropped after the author's remark |
| Manage in the workspace's Visão geral | Always at hand, but only for the open workspace |
| Manage in Config | Reachable by ⌘, but mixes app preferences with projects |
| **One tab per workspace (picked)** | One more tab kind, but no list and it works for closed workspaces |

For the footer, **A, the central picker (picked)**, reuses ⌘K and removes a component, at the cost of dimming the screen.
B, a leaner menu, stays by the button but remains a list limited to 5.

## How it is built

- **Renderer:** delete `ContextSwitcher`, `WorkspacesScreen`, `RenameWorkspaceDialog`, `WorkspaceFolderRow` and
  `WorkspaceRemoveConfirmDialog`. The footer keeps a plain button. Add an `OpenTab` kind for management, opened through a
  registered opener in `workspace-area-store.ts`, as the MCP page is. Drop `'workspaces'` from `Area`, `NAV_AREAS` and the
  persisted areas.
- **Missing folders:** `workspace.list` also reports which folders are missing, checked through `DirectoryResolver`.
  Activation checks before anything is persisted, bootstrapped or torn down and fails with `validation`, reason
  `folder-missing`. Startup needs the same check before its first `scopeFor`, which today recreates the folder.
- **New IPC:** `workspace.relocateFolder({ id, from, to })` and `workspace.restore({ workspace })`. Restore re-validates
  that no folder was taken by another workspace meanwhile.
- **After relocating:** entities follow through `scopeId`, but links in the folder's `.claude/` may still point to the old
  path, so a sync must run.
- Session counts come from `scopeId`, which covers closed workspaces. Terminals only exist in the open one.

## Checks

- Unit: relocate, restore (including order and first folder), activation and startup with a missing folder, which must
  leave the disk untouched; picker order and fixed actions; the management tab's states.
- E2E: rename from the footer and see the name everywhere; manage a closed workspace from Início; remove a folder with a
  session running and with nothing running, then undo; open a workspace whose folder was moved, then locate it.
- Update the e2e specs that use `context-switcher`, and check `first-use` and `launch-picker`, which use the Início list.
- Docs: `manage-workspaces.md`, `work-with-multi-folder-workspaces.md`, `ipc-contract.md`, `architecture.md`.
  `manage-workspaces.md` gains the user stories, since none are written today.

## Calls made for the author to check

1. A single missing folder blocks opening the whole workspace, even if the others exist. Simple and predictable, but it
   also applies to a folder on a disconnected disk.
2. "Localizar…" is new functionality, not only a fix. It is the first thing to cut if the scope should shrink. Without
   it, a moved single-folder workspace has to be removed and opened again, losing its id and name.
3. The management tab is not restored after a restart.
