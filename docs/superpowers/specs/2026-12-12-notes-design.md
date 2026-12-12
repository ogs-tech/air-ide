# Notas — design

## Intent
Developers keep loose Markdown notes (backlogs with `[ ]`/`[x]`, daily notes, snippets). AIR IDE gets a **Notas** area with two scopes: **general** notes (Início) and **per-workspace** notes. Reference: the VS Code "Notes" extension (plain `.md` files in folders).

## Decisions (user)
- Workspace notes are **private**: never inside the repo, never in git.
- Each scope shows only its own notes: Início → general; a workspace → its own. No "Gerais" root inside a workspace; the standard Início ↔ workspace navigation applies.
- UI: a dedicated **Notas** item in the Explorer rail (Lucide `NotebookText`); its panel shows only the current scope's tree. Mockup option A (`notes-layout-v2.html`).
- Delete uses an undo toast, not a confirmation dialog.
- Notes are plain files, **not** `Entity` objects (no urn, no channel sync).

## Approaches
1. **Reuse the file machinery (picked)** — second `FileBrowserService`/`FileOperationsService` rooted at the notes dir, exposed by a thin `notes.*` IPC; note tabs reuse the existing *external file* tab (absolute path, granted by main).
   - Sub-choice, my call: the renderer tree is a small dedicated `NotesTree`, not `FolderTree`. `FolderTree` is coupled to `workspace.*` IPC, git decorations and drag/drop; parameterizing it by root is a refactor larger than the feature.
2. **Dedicated `NoteService` with its own storage logic** — more code, duplicates path-safety and trash that `FileBrowserService`/`FileOperationsService` already have.
3. **Section inside Arquivos** (mockup B) — rejected: mixes private notes with repo files.

## Storage (my call)
- General: `<home>/.air-ide/notes/`
- Workspace: `<workspaceHomePath(home, workspace.id)>/notes/` (private, also right for multi-folder workspaces). Created lazily.

## Scope v1
Notas rail item; tree of folders/notes; create note/folder, rename, delete (undo toast); open in a Workbench tab with the existing Markdown editor (CodeMirror + preview).

## Non-goals
Configurable external folder (e.g. `~/Documents/notes`), channel sync, notes as Entity, pasted images, clickable preview checkboxes (needs new dependency `remark-gfm` — flag first), one-click daily note.

## Left to the builder
Exact tab icon/namespace so a note tab never collides with a project file of the same path; binary-file handling in the tree (hide non-`.md`? default: show only folders and `.md`/`.txt`).
