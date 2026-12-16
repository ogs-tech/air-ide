# Instruction parts and links — design

Status: approved by the author. Date: 2026-12-15.

Decisions marked **(author)** were made by the author. Those marked **(proposed)** are calls made while writing,
open to correction.

## Intent and why

An instruction is one file today: `instructions/default.md` (Global) or `instructions/project/<slug>/INSTRUCTION.md`
(workspace or folder), symlinked whole to `CLAUDE.md` / `AGENTS.md`. A long instruction is unwieldy, and text shared
between workspaces is copied by hand.

- **Parts:** an instruction can be split into smaller files that belong to it.
- **Links:** an instruction can point to a part that belongs to another instruction.

Priority **(author)**: organization and reuse. Saving tokens is a welcome side effect.

## Goals, non-goals, anti-goals

Goals
- Split any instruction into parts: Global, workspace-wide, and per folder **(author)**.
- Reuse a part from another instruction without copying it.
- The same text and behaviour in Claude and Cursor.

Non-goals
- An "always load" mode, and therefore any setting or Config page **(author: Read only)**.
- Links to skills, agents or arbitrary files.
- Parts of parts. The tree has one level; a part may still contain links **(proposed)**.
- Disabling a single part. The path is plain text, so the app cannot hide it from the agent; removing the reference
  is the way to turn it off **(proposed)**.

Anti-goals
- Any syntax invented by the app. A reference is plain Markdown, on disk and on screen.
- A broken reference that nobody is told about.
- Breaking the symlink: an edit made directly in `CLAUDE.md` must keep reaching the app's file.

## Approaches

| | How | Trade-off |
|---|---|---|
| **1. Real path in the text (chosen by the author)** | The body holds a plain sentence with a Markdown link to the part's file | Keeps the symlink, generates nothing, same text in every channel. Renaming a part must update the texts that point to it |
| 2. Marker translated at sync | `{{instruction:name}}` in the body, replaced when writing `CLAUDE.md` | Cleaner source, but any instruction with a reference becomes a generated file, so outside edits are lost. More code |
| 3. Native `@import` | `@path` in `CLAUDE.md` | Loads at launch; a forum report says the Cursor CLI does not expand it |

The marker existed to render different text per channel for the "always" mode. With Read only, it has no job left.

## Design

### Reference format **(author)**
A standard Markdown link, usually after the word Read:

```
Read [testes](.air-ide/instructions/testes.md)
```

- The sentence is the person's. "Read X" is a direct order, so the agent tends to read it every time.
  "When relevant, read X" lets the agent decide, which saves tokens and is less certain. The app says so in the
  suggestion list and in the user docs, never inside the instruction file, where the agent would read it.
- The app recognizes a reference by the **link target**: a path to a part file. Links inside code spans and fences are ignored.
- Path base **(proposed)**: relative to the folder root when the part lives in the same folder as the instruction;
  otherwise `~/…` (Global, and the shared set of a multi-folder workspace, which lives in
  `~/.air-ide/workspaces/<id>/data/`).
- What can be referenced **(proposed)**: parts of the same instruction, plus parts from levels above it:
  folder → workspace → Global. Never downward or sideways. Top-level instructions are not link targets, because the
  channel already loads them.

### Files on disk **(author)**
Every level (Global, workspace, folder) has the same flat layout in its own data dir:

```
.air-ide/instructions/
  instructions.md      the main instruction, symlinked to CLAUDE.md / AGENTS.md
  testes.md            a part
  estilo-de-codigo.md  a part
  meta.json            sidecar of the main instruction (name, description, scope, timestamps, enabled)
```

- The file name is the part's name; the list shows it without `.md`. Parts have no separate title and no sidecar
  **(proposed)**. Any other `.md` in the directory is a part, including one created by an agent.
- Names follow the existing slug rule (`a-z`, `0-9`, `-`); "Padrões de commit" typed by a person becomes
  `padroes-de-commit.md` **(proposed)**, so links need no escaping. `instructions` is reserved.
- A part is not a synced entity **(proposed)**: it has no destination in any channel, so adapters and materializers do
  not change. Its identity is level + file name, separate from the `urn:instruction:*` namespace.
- The main instruction keeps its current `name` and URN (`default`, or the workspace/folder slug), now read from
  `meta.json` instead of the directory name **(proposed)**. Sessions and sync records keep working.
- Parts are watched for outside edits like the main file, so `entity-watch-path.ts` must learn the new paths.
- Deleting an instruction deletes its parts, under the same undo toast.

### Moving existing files **(proposed)**
- Runs once per data dir, when that level is opened, after a copy to `_backups/`:
  `default.md` or `project/<slug>/INSTRUCTION.md` becomes `instructions.md`, and the sidecar moves to `meta.json`.
  The channel symlinks are then re-synced, since their target moved.
- One level has one main instruction. If a data dir holds several `project/<slug>/`, the one `CLAUDE.md` points to
  today becomes the main one and the others become parts ("sem uso"), so no text is lost.
- The move is idempotent: an interrupted run can be repeated.

### Renaming a part **(author)**
- With no reference to it, the file is renamed at once.
- With references, a dialog lists the instructions that point to it and offers three ways out:
  - **Renomear e atualizar links** renames the file and rewrites the path in every listed text.
  - **Só renomear** renames the file only; the references become broken and show as such.
  - **Cancelar** changes nothing.
- "Every listed text" includes closed workspaces. A folder that cannot be reached is named in the dialog as one that
  will not be updated **(proposed)**. Only the link target changes; the label changes too when it equals the old name.
- If a write fails midway, the files already changed are restored and the old name stays **(proposed)**.
- An instruction open with unsaved edits has the link updated in the editor's text as well, keeping those edits
  **(proposed)**.
- A rename made outside the app cannot be told apart from a deletion, so its references show as broken.

Mockup: `rename-v1.html`, next to the others, approved by the author.

### UI (storyboard 1A, 2A and 4A chosen by the author; 3A replaced by the prototype below)

Mockups: `.superpowers/brainstorm/12532-1797380535/content/storyboard-v2.html` and `instruction-list-v2.html`
(local, not committed).

**List**
- Parts sit indented under their instruction at every level, including "Instruções do workspace" **(author)**.
- An instruction without parts looks exactly as it does today, with no chevron.
- The chevron collapses, the name opens. Collapsed, the row reads "3 partes". State persists like the other groups.
- Parts follow the order in which the instruction mentions them; unmentioned ones go last.
- A link adds no row. The linked part shows a link icon and the number of **other** instructions that point to it.
- A part no text mentions shows the quiet word "sem uso".
- Search shows a matching part together with its parent. Parts count in the panel's total.

**Create a part**
- Selecting text in an instruction offers a small popover: a name, prefilled from the selected heading, and
  "Extrair parte". The text moves to the part and `Read [name](path)` takes its place.
- The part is written when the instruction is saved **(proposed)**. Before that, ⌘Z undoes the whole extraction.
  After it, ⌘Z restores the text and the part becomes "sem uso".

**Insert a link** (prototype `link-prototype-v4.html`, approved by the author)
- Typing `Read` and a space (any case, anywhere in a sentence) lists the parts that can be referenced, each with its
  level and a preview of its text. Typing filters, ignoring accents; Enter inserts the link.
- Typing `[` opens the same list without `Read`, as in any Markdown editor.
- The list closes as soon as nothing matches, so prose such as "Read the diff" is not disturbed.
- "Criar parte “x”" is offered only after `[`, for the same reason.
- The list's footer reads: Com “When relevant, read”, o agente só lê quando precisar.
- The editor shows the Markdown as it is in the file: the name styled as a link, the path receding. ⌘ click opens
  the part; hovering shows a preview and "Abrir".
- Opening a part always uses its own tab, next to the current one, which stays open with any unsaved edits. A part
  that is already open is focused, not opened twice **(author)**.

**Broken reference**
- The name turns red where it stands. Hovering says the part no longer exists and that the agent cannot read it, with
  "Criar parte" (recreates the file at that path) and "Remover link" (removes the link, and the whole line when it
  holds only `Read` and the link; undoable with ⌘Z).
- The instruction's row shows an error signal and is included in the existing "com erro" filter. This replaces the
  Sync report warning of the first draft: nothing is generated at sync, so the customization status is where it
  belongs **(proposed)**.

### Finding who uses a part
Only the open workspace's instructions are loaded, but a Global part may be linked from any workspace. The count and
the rename dialog read the instruction files of every registered workspace, read-only, skipping folders that cannot be reached
**(proposed)**. Otherwise "sem uso" could be false at Início and invite someone to delete a part in use. Writing to
those files happens only after "Renomear e atualizar links".

## Constraints
- Hexagonal rule: parsing references and building paths are pure functions in `application/entity/`; file access
  stays behind ports.
- Strict TS flags, `.js` import extensions; new IPC goes through `src/shared/` and `registry.ts`.
- `@codemirror/autocomplete`, `lint` and `view` are already dependencies; nothing new is needed.
- UI copy in pt-BR, light and dark themes.
- Update `customization-schema.md`, `ipc-contract.md`, `architecture.md`, `on-disk-layout.md`,
  `adapter-targets.md`, and the user how-to `write-instructions.md`.

## Verified
Run on 2026-12-16 with `claude` 2.1.348 (`-p`, default permission mode, where a denied read stands for the prompt an
interactive session would show; Sonnet) and `cursor-agent` 2026.12.10. Claude Code never loads a `CLAUDE.md` inside a
session scratchpad, so the throwaway folders lived elsewhere.

1. **Reading outside the project.** Claude follows the `~/.air-ide/…` link and **asks for permission** (3 of 3 runs);
   the content after approval was not exercised. `cursor-agent --trust` read it and answered, with no prompt headless.
2. **Relative paths in multi-folder workspaces.** A folder's `.claude/CLAUDE.md` is **never loaded** there, today and
   without this feature: nested loading does not cross the helper directory's folder symlink. Told to read the file,
   the agent opens the right part (3 of 3), after one miss resolving from `.claude/`. The author chose to fix the
   loading before building the feature. **Fixed** with `--add-dir` per folder plus
   `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`: instructions load at start, the relative link resolves with no
   miss (3 of 3) and nothing prompts for files inside the folders.
3. **Does the agent follow the line?** Yes. `Read x` and `When relevant, read x` behaved the same: read on the related
   question (3 of 3 each), not read on the unrelated one (0 of 3 each). "Read X is read every time" was not observed.

## Left to the builder
- Shape of the IPC methods for parts, and whether they extend `instruction.*`.
- Name collisions when extracting (suffix `-2`, as folder aliases do). A rename to a taken name is refused in place.
