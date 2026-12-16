# Instruction Parts and Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split an instruction into part files and point to parts with plain Markdown links, with help from the editor and the Customizações list.

**Architecture:** Every data dir gets a flat `instructions/` folder: `instructions.md` (still the synced `Instruction` entity) plus one `.md` per part. Parts are not entities and are never synced; a new `InstructionPartService` lists, saves, renames and deletes them. References are parsed by one pure shared module, used by the main process (usage counts, broken links, rename) and by the CodeMirror extensions.

**Tech Stack:** Electron, TypeScript (strict), React + MUI, react-query, CodeMirror 6 (already installed), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-instruction-parts-and-links-design.md`

## Global Constraints

- **No commits and no branch.** Work on `main`, leave everything in the working tree; the author reviews and makes one commit. This replaces the usual commit steps.
- Main file: `instructions/instructions.md`. Sidecar: `instructions/meta.json`. Any other `*.md` there is a part.
- Reference: `Read [testes](.air-ide/instructions/testes.md)`; a part in another folder uses `~/…`.
- A part can be referenced from its own level or a level below it: folder → workspace → Global. Never sideways or downward.
- Part names match `^[a-z0-9][a-z0-9-]*$`, at most 64 characters, accents stripped. `instructions` is reserved.
- One level of parts. No setting, no Config page, no new dependency.
- Services depend on ports, never on `node:fs`. Imports use `.js`. Strict TS flags stay on.
- UI copy in pt-BR, sentence case. Code, tests and identifiers in English. Light and dark themes.
- Exact copy: `sem uso`, `3 partes`, `1 parte`, `Extrair parte`, `Criar parte “x”`, `Abrir`, `Criar parte`, `Remover link`, `Renomear e atualizar links`, `Só renomear`, `Cancelar`, and the list footer `Com “When relevant, read”, o agente só lê quando precisar.`
- Done = `npm run lint`, `npm run typecheck` and `npm test` green.

## Review Focus

1. A link inside a code span or fence is an example, not a reference: no style, no count, untouched by rename. (Task 2)
2. `testes` exists both in the folder and in Global: each link resolves by path, and renaming one leaves the other's links alone. (Tasks 2, 4)
3. The app dies halfway through moving the old files: the next start finishes, with no text lost or duplicated. (Task 3)
4. A registered workspace's folder is missing or unreadable: lists still load, and rename names that folder instead of failing. (Task 4)
5. An instruction is open with unsaved edits while a part it uses is renamed: the edits survive and saving does not bring the old path back. (Task 7)

## File Structure

| File | Responsibility |
|---|---|
| Create `src/shared/instruction-parts.ts` | Types and pure functions: slug, link paths, parse, rewrite |
| Create `src/main/application/ports/instruction-part-store.ts` | Port: part files of one data dir |
| Create `src/main/infrastructure/entity/fs-instruction-part-store.ts` | The port over `node:fs` |
| Create `src/main/application/services/instruction-part-service.ts` | List, usage, broken links, save, rename, delete |
| Create `src/main/application/services/instruction-layout-migration.ts` | Old layout → flat layout, per data dir |
| Create `src/main/ipc/instruction-part-handlers.ts` | `instructionPart.*` |
| Create `src/renderer/hooks/use-instruction-parts.ts` | react-query access |
| Create `src/renderer/lib/instruction-links/` (`completion.ts`, `decoration.ts`, `hover.ts`, `extract.ts`, `index.ts`) | CodeMirror extensions |
| Create `src/renderer/components/workspace/InstructionPartRow.tsx`, `RenamePartDialog.tsx`, `InstructionPartPage.tsx` | List row, rename dialog, part tab |
| Modify `fs-entity-repository.ts`, `adapter-manager.ts:600-612`, `entity-watch-path.ts`, `entity-watch-service.ts`, `display-path.ts` | New paths |
| Modify `customization-status-service.ts`, `src/shared/customization-status.ts` | Broken references as `error` |
| Modify `customization-tree.ts`, `use-customization-tree.ts`, `CustomizationsList.tsx`, `InstructionTreeRow.tsx`, `CustomizationPage.tsx`, `WorkspaceScreen.tsx` | UI |

---

### Task 1: Verify with the real CLIs (gate)

No product code before this passes. If a check fails, stop and bring the result to the author.

**Files:** none in the repo; use a throwaway folder in the session scratchpad.

- [ ] **Step 1: Outside the project.** In a scratch project, write `CLAUDE.md` with `Read [commits](~/.air-ide/instructions/zz-probe.md)` and a probe file there holding a unique word. Creating and then deleting `zz-probe.md` touches the author's real data dir, so ask first. Run `claude` interactively in default permission mode and ask for the commit rules.
  Pass: it answers with the word. Record whether it asked for permission.
- [ ] **Step 2: Multi-folder.** Start a session the way `workspaceHome` does (helper directory as cwd, folder added), with a relative `.air-ide/instructions/testes.md` link in the folder's `CLAUDE.md`.
  Pass: the agent opens the folder's file. Fail: `linkTarget` (Task 2) uses the absolute form for multi-folder workspaces; confirm with the author.
- [ ] **Step 3: Cursor.** Repeat Step 1 with `cursor-agent` and `AGENTS.md`.
- [ ] **Step 4: Wording.** Compare `Read [x](…)` with `When relevant, read [x](…)` on one related and one unrelated question.
- [ ] **Step 5:** Write the results under a "Verified" heading in the spec, replacing "Verify first".

### Task 2: Shared reference module

**Files:**
- Create: `src/shared/instruction-parts.ts`
- Test: `tests/shared/instruction-parts.test.ts`

**Interfaces — Produces:**

```ts
export const MAIN_INSTRUCTION_FILE = 'instructions.md';
export type PartLevel =
  | { scope: 'personal' }
  | { scope: 'workspace'; folder?: string };           // no folder = the workspace's own level
export interface InstructionPart {
  id: string;                                          // partId(level, name)
  level: PartLevel;
  name: string;                                        // file name without .md
  content: string;
  absPath: string;
  target: string;                                      // what a link to it holds
  ownerUrn: string | null;                             // the main instruction of its level
  order: number | null;                                // position in the owner's text; null = not mentioned
  usedByOthers: number;                                // instructions and parts, owner excluded
}
export interface PartReference { label: string; target: string; from: number; to: number } // offsets of the whole link
export function partId(level: PartLevel, name: string): string;
export function partSlug(raw: string): string;         // '' when nothing usable is left
export function isValidPartName(name: string): boolean;
export function linkTarget(absPath: string, ctx: { folder: string | null; homedir: string }): string;
export function resolveTarget(target: string, ctx: { folder: string | null; homedir: string }): string | null;
export function partLink(name: string, target: string): string;
export function findReferences(markdown: string): PartReference[];
export function rewriteReferences(markdown: string, args: {
  matches: (target: string) => boolean; newTarget: string; oldName: string; newName: string;
}): string;
export function canReference(from: PartLevel, to: PartLevel): boolean;
```

- [ ] **Step 1: Write the failing tests**

```ts
expect(partSlug('Padrões de commit')).toBe('padroes-de-commit');
expect(partSlug('!!!')).toBe('');
expect(isValidPartName('instructions')).toBe(false);

const ctx = { folder: '/w/acme', homedir: '/Users/x' };
expect(linkTarget('/w/acme/.air-ide/instructions/testes.md', ctx)).toBe('.air-ide/instructions/testes.md');
expect(linkTarget('/Users/x/.air-ide/instructions/commits.md', ctx)).toBe('~/.air-ide/instructions/commits.md');
expect(resolveTarget('~/.air-ide/instructions/commits.md', ctx)).toBe('/Users/x/.air-ide/instructions/commits.md');
expect(resolveTarget('docs/readme.md', ctx)).toBeNull();
expect(resolveTarget('.air-ide/instructions/../../secret.md', ctx)).toBeNull();
expect(resolveTarget('.air-ide/instructions/instructions.md', ctx)).toBeNull();

// a file an agent created with a space in its name round-trips
expect(partLink('meus testes', linkTarget('/w/acme/.air-ide/instructions/meus testes.md', ctx)))
  .toBe('[meus testes](.air-ide/instructions/meus%20testes.md)');

expect(findReferences('Read [testes](.air-ide/instructions/testes.md)')).toEqual([
  { label: 'testes', target: '.air-ide/instructions/testes.md', from: 5, to: 46 },
]);
expect(findReferences('`[a](.air-ide/instructions/a.md)`')).toEqual([]);
expect(findReferences('```\n[a](.air-ide/instructions/a.md)\n```')).toEqual([]);
expect(findReferences('[docs](https://example.com)')).toEqual([]);

// rename: path always, label only when it was the old name, fences untouched, same name in Global untouched
const md = 'Read [a](.air-ide/instructions/a.md) and [my rules](.air-ide/instructions/a.md)\n`[a](.air-ide/instructions/a.md)`\n[a](~/.air-ide/instructions/a.md)';
expect(rewriteReferences(md, { matches: (t) => t === '.air-ide/instructions/a.md', newTarget: '.air-ide/instructions/b.md', oldName: 'a', newName: 'b' }))
  .toBe('Read [b](.air-ide/instructions/b.md) and [my rules](.air-ide/instructions/b.md)\n`[a](.air-ide/instructions/a.md)`\n[a](~/.air-ide/instructions/a.md)');

expect(canReference({ scope: 'workspace', folder: '/w/api' }, { scope: 'workspace' })).toBe(true);
expect(canReference({ scope: 'workspace', folder: '/w/api' }, { scope: 'workspace', folder: '/w/web' })).toBe(false);
expect(canReference({ scope: 'personal' }, { scope: 'workspace' })).toBe(false);
```

- [ ] **Step 2:** `npx vitest run tests/shared/instruction-parts.test.ts` — FAIL, module not found.
- [ ] **Step 3: Implement.** String and regex only, no Node imports: the renderer uses this file. `findReferences` first collects the ranges of fences (``` and ~~~, an unclosed fence runs to the end) and inline code, then skips links starting inside one. `resolveTarget` accepts only a target that, decoded and free of `..`, ends in `.air-ide/instructions/<file>.md` or in `~/.air-ide/workspaces/<id>/data/instructions/<file>.md` (the shared set, see `scopeFor` in `src/main/index.ts`), and is not the main file.
- [ ] **Step 4:** Run again — PASS.

### Task 3: Flat layout and migration

**Files:**
- Modify: `src/main/infrastructure/entity/fs-entity-repository.ts`, `src/main/application/services/adapter-manager.ts:600-612`, `src/main/application/entity/entity-watch-path.ts`, `src/renderer/lib/customization-file/display-path.ts`, `src/main/index.ts`
- Create: `src/main/application/services/instruction-layout-migration.ts`
- Test: the existing tests of the files above, plus `tests/main/application/services/instruction-layout-migration.test.ts`

**Interfaces — Produces:**

```ts
export interface LayoutMigrationResult { migrated: boolean; demoted: string[] } // names of instructions that became parts
export class InstructionLayoutMigration {
  constructor(fs: WritableFileSystemPort, clock: ClockPort, backupRoot: string);
  /** `root` is the folder the level materializes into; null for Global. */
  run(args: { dataDir: string; root: string | null }): Promise<LayoutMigrationResult>;
}
```

`InstructionSidecar` gains `name?: string`. `mapFilePathToEntity` returns `{ kind: 'instruction-part', name }` for a part file and `{ kind: 'instruction', name: '' }` for the main file, whose real name comes from the sidecar.

- [ ] **Step 1: Repository tests.** In `fs-entity-repository.test.ts`, change the expected paths and add:
  - `stores the personal instruction at instructions/instructions.md`
  - `stores a workspace instruction at instructions/instructions.md with its name in meta.json`
  - `reads the URN from meta.json, not from the directory` → `urn:instruction:acme-api`
  - `refuses a second instruction in the same data dir` → `DomainError('validation')`
  - `deleting an instruction removes its parts and meta.json`
  - `an instructions.md without meta.json is listed with the fallback name` (a hand-made or half-written level must not vanish)
- [ ] **Step 2:** Run the file — FAIL. Implement: one private `instructionPaths()` returning `{ body, meta }` for both roles; drop the project-slug helpers and the `global-instructions` fallback (the migration now covers it). The fallback name for a workspace is `instructionSlug` of the folder above the data dir. Run — PASS.
- [ ] **Step 3: Migration tests**, on real temp dirs like `workspace-model-migration.test.ts`:
  - `moves default.md and default.meta.json`
  - `moves global-instructions/default.md when there is no default.md`
  - `moves project/<slug>/INSTRUCTION.md and keeps the slug as name in meta.json`
  - `with several instructions, the one .claude/CLAUDE.md points to becomes main and the others become parts` → `demoted: ['old-rules']`, text intact in `old-rules.md`
  - `with several and no symlink, the first by name becomes main`
  - `a demoted instruction named "instructions" becomes instructions-2.md`
  - `backs up instructions/ before touching it`
  - `running twice changes nothing the second time` → `migrated: false`
  - `finishes a run interrupted after any single step`: make the nth `rename`/`writeFile` throw for every n, run again, expect the same final tree
- [ ] **Step 4:** Implement. Order: back up, write `meta.json`, move demoted bodies, move the main body last, remove the emptied `project/`. A run is needed while any old file exists; on resuming, a destination that already holds the same text counts as done.
- [ ] **Step 5: Wiring tests.** Update `entity-watch-path.test.ts`, `display-path.test.ts` and the adapter-manager tests for the new paths. `displayPath('instruction', …)` is now `<root>/instructions/instructions.md`.
- [ ] **Step 6: Wire in `src/main/index.ts`.** Run for Global at startup, after `WorkspaceModelMigration`. Run for every data dir of a workspace inside `scopeFor`, before its graph is built. When anything migrated, call `adapterManager.syncAll({})` on that graph, so `CLAUDE.md` and `AGENTS.md` point at the new file. Remove `<root>/.cursor/rules/<name>.mdc` of each demoted name when it carries the app's marker. A failure is logged and leaves the old files in place, as `syncAfterMigration` does.
- [ ] **Step 7:** `npx vitest --project node run` — PASS, including an e2e-style test: old layout on disk, start, `CLAUDE.md` resolves to `instructions.md`.

### Task 4: Part service and IPC

**Files:**
- Create: the port, `fs-instruction-part-store.ts`, `instruction-part-service.ts`, `instruction-part-handlers.ts`
- Modify: `src/main/application/workspace-scoped-services.ts`, `src/main/ipc/registry.ts`, `src/main/application/services/entity-watch-service.ts`, `src/shared/entity.ts`
- Test: `tests/main/application/services/instruction-part-service.test.ts`, `tests/main/infrastructure/entity/fs-instruction-part-store.test.ts`, `tests/main/ipc/instruction-part-handlers.test.ts`

**Interfaces — Consumes:** Task 2's functions; `ScopedEntityRepository.storeFor`; `WorkspaceRegistry.load`.

**Produces:**

```ts
export interface InstructionPartStore {                 // every method takes the data dir
  list(dataDir: string): Promise<Array<{ name: string; content: string; absPath: string }>>;
  readMain(dataDir: string): Promise<string | null>;
  write(dataDir: string, file: string, content: string): Promise<void>;       // atomic
  rename(dataDir: string, from: string, to: string): Promise<void>;
  remove(dataDir: string, name: string): Promise<void>;
}
export interface PartUser { label: string; place: string }                    // 'Instruções' / 'acme-api'
export interface PartUsage { users: PartUser[]; unreachable: string[] }       // folders that could not be read
export class InstructionPartService {
  list(): Promise<InstructionPart[]>;
  save(input: { level: PartLevel; name: string; content: string; isCreate: boolean }): Promise<InstructionPart>;
  usage(input: { level: PartLevel; name: string }): Promise<PartUsage>;
  rename(input: { level: PartLevel; name: string; newName: string; updateLinks: boolean }):
    Promise<{ part: InstructionPart; updated: number; unreachable: string[] }>;
  delete(input: { level: PartLevel; name: string }): Promise<void>;
  brokenReferences(): Promise<Record<string, string[]>>;                      // owner urn → missing part names
}
```

IPC: `instructionPart.list | save | usage | rename | delete`, same params and results. `ENTITY_CHANGED_CHANNEL` events may carry `kind: 'instruction-part'`.

- [ ] **Step 1: Write the failing service tests**
  - `lists parts of every open level, in the order the owner mentions them, unmentioned last`
  - `usedByOthers counts closed workspaces and excludes the owner`
  - `a part that links to another part counts as a user`
  - `list still resolves when a registered workspace folder is gone`
  - `save refuses an invalid name, a reserved name, and an existing name when isCreate`
  - `rename with updateLinks rewrites the owner, other parts, and closed workspaces`
  - `rename without updateLinks moves only the file`
  - `renaming the folder's testes leaves links to Global's testes alone`
  - `rename to a taken name fails with reason "name-taken" and changes nothing`
  - `rename restores every text already written when one write fails`
  - `rename reports unreachable folders and still succeeds`
  - `brokenReferences attributes a part's broken link to its owner instruction`
- [ ] **Step 2:** Run — FAIL. Implement. All registered data dirs come from the registry (each folder, plus the shared dir of multi-folder workspaces), read in parallel, each failure turned into an `unreachable` entry. Rename order: compute every new text in memory, move the file, write the texts, undo in reverse on error.
- [ ] **Step 3:** Run — PASS.
- [ ] **Step 4: Watcher.** Test: `a change to a part emits instruction-part and does not sync adapters`; `a change to instructions.md syncs the entity named in meta.json`. Implement in `EntityWatchService.handleChange`.
- [ ] **Step 5: IPC.** Handler tests for param validation (`_validators.ts`) and one happy path per method. Register in `registry.ts`. `npx vitest --project node run` — PASS.

### Task 5: Broken references in the status report

**Files:**
- Modify: `src/shared/customization-status.ts`, `src/main/application/services/customization-status-service.ts`, its construction site
- Test: the service's existing test file

**Interfaces — Produces:** `ItemStatus.brokenParts?: string[]`. Dependency `brokenReferences: () => Promise<Record<string, string[]>>`.

- [ ] **Step 1: Failing tests:** `an instruction with a broken link is an error and names the missing parts`; `a disabled instruction stays disabled`; `per-channel verdicts are kept beside brokenParts`.
- [ ] **Step 2:** Implement after the health fold and before the disabled override: `status: 'error'`, `channels` unchanged. Run — PASS.

### Task 6: Parts in the Customizações list

**Files:**
- Create: `src/renderer/hooks/use-instruction-parts.ts`, `src/renderer/components/workspace/InstructionPartRow.tsx`
- Modify: `src/renderer/lib/customization-tree.ts`, `src/renderer/hooks/use-customization-tree.ts`, `CustomizationsList.tsx`, `InstructionTreeRow.tsx`
- Test: `tests/renderer/lib/customization-tree.test.ts`, `tests/renderer/components/workspace/CustomizationsList.test.tsx`

**Interfaces — Produces:** `TreeInput.parts: readonly InstructionPart[]`; the `instruction` `TreeEntity` gains `parts: InstructionPart[]` (already search-filtered); `CustomizationsListProps.onOpenPart(part: InstructionPart)`; hook `useInstructionParts(): UseQueryResult<InstructionPart[]>` with key `['instruction-parts']`, invalidated by entity-changed events and by instruction saves.

- [ ] **Step 1: Failing tree tests**
  - `nests parts under the instruction of their own level` (Global, workspace, folder)
  - `parts count in grandTotal and shown`
  - `search matches a part and keeps its instruction as context`: the instruction is listed, only the part counts
  - `parts keep the owner's order, not the alphabet`
- [ ] **Step 2: Failing component tests**
  - `an instruction without parts renders no chevron`
  - `the chevron collapses without opening; the name opens`
  - `collapsed, the row reads "3 partes"` and `"1 parte"`
  - `an unmentioned, unlinked part reads "sem uso"`
  - `a linked part shows the count of other users` with an accessible name `Usada em 2 outras instruções`
  - `a broken reference shows "1 referência" on the instruction row`
- [ ] **Step 3:** Implement. Reuse `TreeRow`, `treeIndent` and the persisted open state of `PersistedGroup` (key `tree-group:<scope>:instruction-parts:<urn>`, open by default, forced open while filtering). Part glyph: lucide `TextAlignStart` if the installed version has it, otherwise `AlignLeft`.
- [ ] **Step 4:** `npx vitest --project jsdom run` — PASS.

### Task 7: Part tab, rename and delete

**Files:**
- Create: `InstructionPartPage.tsx`, `RenamePartDialog.tsx`
- Modify: `WorkspaceScreen.tsx`, `EditorPanel.tsx` (new `subject: 'part'`), `InstructionPartRow.tsx`, `CustomizationPage.tsx`
- Test: `tests/renderer/components/workspace/InstructionPartPage.test.tsx`, `RenamePartDialog.test.tsx`, additions to `WorkspaceScreen.test.tsx`

**Interfaces — Produces:** tab id `part:<partId>`; breadcrumb `acme-api › Instruções › testes.md`; renderer event `emitPartRenamed({ oldTarget, newTarget, oldName, newName, level })` in `src/renderer/lib/instruction-links/index.ts`.

- [ ] **Step 1: Failing tests**
  - `opening a part from a link adds a tab right after the current one and focuses it`; `the origin tab stays open with its unsaved edits`
  - `opening a part twice focuses the same tab`; `editing marks it dirty and saving calls instructionPart.save`
  - `the row menu offers Editar, Renomear and Excluir` (no Desativar)
  - `renaming an unused part renames without a dialog`
  - `renaming a used part lists its users and changes nothing until confirmed`
  - `each button does its job`: `Renomear e atualizar links` → `updateLinks: true`; `Só renomear` → `false`; `Cancelar` and Escape → no call
  - `the dialog names unreachable folders`
  - `an open tab follows the rename`
  - `an instruction with unsaved edits keeps them and gets the new path` (draft and baseline both rewritten, so it stays dirty only for the person's own edits)
  - `with "Só renomear", open drafts are not rewritten`
  - `Excluir hides the row at once and Desfazer restores it`; `deleting an instruction closes its parts' tabs`
- [ ] **Step 2:** Implement. The name is edited in the row; typed text goes through `partSlug`, and a taken or empty name shows the error under the field. Delete uses `useUndoableDelete`. The dialog follows the approved mockup `rename-v1.html`: title `Atualizar os links para commits.md?`, body `2 instruções apontam para padroes-de-commit.md.`, the user list, then the three buttons. Toast: `Parte renomeada, 2 links atualizados`.
- [ ] **Step 3:** Run the jsdom project — PASS.

### Task 8: Writing and reading links in the editor

**Files:**
- Create: `src/renderer/lib/instruction-links/{completion,decoration,hover,index}.ts`
- Modify: `CustomizationPage.tsx` (`kind === 'instruction'` only), `InstructionPartPage.tsx`
- Test: `tests/renderer/lib/instruction-links/*.test.ts`

Behaviour reference, throwaway code: `.superpowers/brainstorm/12532-1797380535/proto/entry3.js`.

**Interfaces — Produces:**

```ts
export interface LinkContext {                          // read through a ref, so the extension array stays stable
  parts(): readonly InstructionPart[];                  // referenceable from this level, pending ones included
  exists(target: string): boolean;
  open(target: string): void;
  create(name: string): InstructionPart;                // registers a pending part on this level
  recreate(target: string): void;                       // broken link → new empty part at that path
}
export function instructionLinks(ctx: LinkContext): Extension[];
```

- [ ] **Step 1: Failing completion tests**, calling the source with a `CompletionContext`
  - `"Read " offers every referenceable part`, also for `read ` and `When relevant, read `
  - `"Read com" filters by name and ignores accents`
  - `"Read the diff" offers nothing`; `"Thread " offers nothing`
  - `"[" offers the list anywhere`; `"Read [deploy" offers Criar parte “deploy”`; `"Read deploy" does not`
  - `accepting inserts [name](target)` and swallows the `]` added by bracket closing
  - `no suggestions inside a code fence`
- [ ] **Step 2: Failing decoration and hover tests**
  - `the name is styled as a link and the path recedes`; `a missing part's name gets the broken style`
  - `the document text is never changed by decorations`
  - `⌘ click opens the part; a plain click only moves the cursor`
  - `hover on a good link shows a preview and Abrir`; `on a broken one, Criar parte and Remover link`
  - `Remover link drops the whole line only when it holds just Read and the link`
- [ ] **Step 3:** Implement with `autocompletion({ override, icons: false, tooltipClass })`, a `ViewPlugin` of mark decorations, and `hoverTooltip`. Colours come from `theme.ogs` / the MUI palette. The footer sentence is shown in the list through the tooltip's theme.
- [ ] **Step 4:** Run — PASS. Add one test mounting `CodeEditorView` with the extension: its `basicSetup` also enables autocompletion, and the two must not conflict.

### Task 9: Extract a part, and pending parts

**Files:**
- Create: `src/renderer/lib/instruction-links/extract.ts`
- Modify: `CustomizationPage.tsx`, `InstructionPartPage.tsx`
- Test: `tests/renderer/lib/instruction-links/extract.test.ts`, the `CustomizationPage` test file

**Interfaces — Consumes:** `LinkContext` (Task 8), `instructionPart.save` (Task 4).
**Produces:** `LinkContext.extract(name: string, content: string): InstructionPart`; `extractPart(ctx: LinkContext): Extension`, included for main instructions only, since parts have no parts.

- [ ] **Step 1: Failing tests**
  - `selecting at least one whole line offers Extrair parte; a word does not`
  - `the name is prefilled from the first heading, else from the first three words`
  - `a taken name gets the -2 suffix`
  - `extracting replaces the selection with "Read [testes](…)" in one undo step`
  - `nothing is written to disk before saving`
  - `saving writes the pending parts still linked in the text, then the instruction`
  - `undo before saving drops the pending part`
  - `when a part fails to save, the instruction is not saved and the draft stays`
- [ ] **Step 2:** Implement with `showTooltip` from a `StateField`. Pending parts live in the page's state; on save, keep only those `findReferences` still finds.
- [ ] **Step 3:** Run — PASS.

### Task 10: Docs, e2e and release gate

**Files:**
- Modify: `docs/technical/customizations/reference/customization-schema.md`, `docs/technical/architecture/reference/{ipc-contract,architecture,on-disk-layout}.md`, `docs/technical/channels/reference/adapter-targets.md`, `docs/product/customizations/how-to/write-instructions.md`, `CLAUDE.md` (instruction storage paths), `e2e/fixtures/customizations-app.ts`
- Create: `e2e/product/customizations/instruction-parts.spec.ts`

- [ ] **Step 1: Docs.** `write-instructions.md` explains splitting, linking and renaming, and has a short section on the two wordings: `Read X` (read every time, safer, more tokens) and `When relevant, read X` (the agent decides, fewer tokens). It says that rules that must always apply belong in the main text.
- [ ] **Step 2: E2E**, realistic content, one story per test:
  - `split a long instruction`: select "## Testes", extract, save; the list shows `testes`, the disk has `testes.md`, `CLAUDE.md` contains the link
  - `reuse a Global part in a workspace`: type `Read com`, Enter, save; go to Início and see the count
  - `rename a used part and update its links`
  - `delete a used part, see the red link, recreate it`
  - `open a workspace with the old layout`: the instruction is there and `CLAUDE.md` resolves
- [ ] **Step 3:** `npm run build`, then the customizations e2e specs — PASS.
- [ ] **Step 4:** `npm run lint && npm run typecheck && npm test` — all green.
- [ ] **Step 5:** Look at the running app in light and dark: list, suggestion list, hover, rename dialog. Report what was not checked. Leave the tree uncommitted for the author.
