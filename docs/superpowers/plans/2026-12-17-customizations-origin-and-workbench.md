# Customizations: origin, rows and workbench — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Customizações panel lists everything that applies to the open scope under its origin, and the list and the Workbench always agree about each item.

**Architecture:** The pure tree model changes from two scope sections to type → origin groups. One string, the Workbench tab id, identifies an item across list, tabs, highlight and delete. Pages reconcile with the latest list data instead of owning a frozen copy. Two new main-process operations: copy a plugin skill, and save/delete a "guide" part with its instruction line.

**Tech Stack:** Electron, React, MUI, react-query, Vitest, Testing Library, Playwright. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-17-customizations-origin-and-workbench-design.md`
**Mockups (approved direction, follow them):** `.superpowers/brainstorm/46216-1797543048/content/{storyboard-geral,desativado-v2,workbench-relacao-v2,storyboard-instrucoes-v2,storyboard-editar-ia,validacao-v2}.html`

## Global Constraints

- **Never commit.** The user reviews the working tree and makes the one commit. Work on `main`, no branch or worktree.
- UI copy pt-BR, sentence case; identifiers, comments and test names in English.
- Relative imports end in `.js`. Services depend on ports only. Renderer IPC goes through `callIpc`.
- Colors and radius from `theme.ogs.*` / the MUI palette; must read in light and dark.
- A dimmed row means "disabled" and nothing else. Exception fixed by the spec: an instruction level with nothing is dimmed.
- Each task ends with `npm run typecheck && npm run lint && npx vitest run` green. Fix small bugs on the spot; list bigger ones for the user.

## Visual decisions

- Origin sub-header: quieter than the type header. New `TreeRow` `labelVariant: 'origin'`: `0.6875rem`, weight 500, `text.secondary`, no uppercase, no chevron.
- Open row: the existing `TreeRow` `selected` style. No new accent.
- Disabled row: `mutedStyle="quiet"`, no opacity, no word, no icon.
- Read-only page: plain `text.secondary` "Somente leitura" after the origin chip. No Alert.

## Decisions taken while planning (the user checks these)

1. **Same name, own and plugin.** Today `skill.list`/`agent.list` hide a plugin item behind an own one with the same name, and `save`/`delete` refuse the own one. The spec needs both to coexist, so Task 1 changes this.
2. A type's count includes what its plugins ship; detected items and plugin rows are not counted.
3. "Somente leitura" pages show the file's real content, so plugin and app entities carry `file: { path, content }`.
4. Importing a hook does not open the hook dialog; skills, agents, MCP and instructions open.
5. Copy names: `<name>`, `<name>-copia`, `<name>-copia-2`, …

## Review Focus

- Own `brainstorming`, plugin A `brainstorming`, plugin B `brainstorming`: three rows, three tabs, one highlighted; deleting the own one leaves the others. (Tasks 1, 3, 4)
- The same skill name in two folders of a multi-folder workspace: two different tab ids. (Task 3)
- The list refetches while a save is in flight or just finished: no false "O arquivo mudou no disco". (Task 7)
- Copy when both `x` and `x-copia` are taken: `x-copia-2`, nothing overwritten. (Task 8)
- Guide line: instruction without trailing newline, line already present, or line edited by the user: never duplicated, and only an untouched line is removed. (Task 12)

## File Structure

| File | Responsibility |
|---|---|
| `src/renderer/lib/customization-identity.ts` (new) | Tab id = row identity |
| `src/renderer/lib/customization-tree.ts` | Type → origin model, search, sorting |
| `src/renderer/components/workspace/CustomizationRow.tsx` (new) | The one row: highlight, tooltip, quick action, Ativar, menu |
| `src/renderer/components/workspace/OriginGroupRows.tsx` (new) | Sub-header plus rows |
| `src/renderer/lib/pending-delete-store.ts` (new) | List's undo window → Workbench |
| `src/renderer/lib/customization-file/reconcile.ts` (new) | Disk text vs open text |
| `src/renderer/components/workspace/DetectedFilePage.tsx` (new) | Read-only instruction file + Importar |
| `src/renderer/components/workspace/GuideLevelDialog.tsx` (new) | "Onde vale?" |
| `src/shared/guidance.ts` (new) | Guide part name and line |
| `src/main/application/services/guidance-service.ts` (new) | Part + instruction line together |
| `src/main/ipc/guidance-handlers.ts` (new) | `guidance.save` |
| `PluginItems.tsx` (delete) | Replaced by per-type plugin rows |

---

## Phase A — the list

### Task 1: Own and plugin items with one name coexist

**Files:**
- Modify: `src/main/application/services/skill-service.ts`, `agent-service.ts`, `entity-plugin-helpers.ts`
- Test: `tests/main/application/services/skill-service.test.ts`, `agent-service.test.ts`, `entity-plugin-helpers.test.ts`

**Interfaces:**
- Produces: `skill.list` / `agent.list` return own items plus **every** plugin item. A plugin command still yields to a skill of the same name **in the same plugin**.
- Produces: `assertEntityNotPluginSourced(deps, args & { isOwn: boolean })` — no-op when `isOwn`; `isOwn` = the repository holds an own entity of that name, or `isCreate === true`.

- [ ] **Step 1: Write the failing tests** (both services, using the file's existing fakes plus a provenance that ships `tdd` from plugins `a` and `b`)
  - `'lists an own skill beside plugin skills of the same name'`: three entries with `name === 'tdd'`, sources `workspace`, `plugin a`, `plugin b`.
  - `'saves and deletes an own skill whose name a plugin also ships'`: both resolve.
  - `'still rejects deleting a name that only a plugin has'`: `rejects.toMatchObject({ kind: 'validation' })`.
- [ ] **Step 2:** `npx vitest run tests/main/application/services` → the new tests FAIL.
- [ ] **Step 3:** Remove the own-vs-plugin urn filter in both `list`s; dedupe commands by `pluginId + name`. Add `isOwn` to the guard. Update any existing test that asserted the old shadowing.
- [ ] **Step 4:** Check the other readers of these lists: `grep -rn "skillService.list\|agentService.list\|'skill.list'\|'agent.list'" src`. Each one that keys by `urn` or `name` must keep the own entry when both exist.
- [ ] **Step 5:** Task gate.

### Task 2: Plugin and app entities carry their real file

**Files:**
- Modify: `src/shared/entity.ts`, `src/main/application/services/entity-plugin-helpers.ts`, `src/main/application/agent-plugin.ts`, `customization-page/CustomizationPage.tsx`, `customization-page/PathLine.tsx`
- Delete: `src/renderer/components/ReadOnlyNotice.tsx` (if `grep -rn ReadOnlyNotice src` shows no other user)
- Test: `entity-plugin-helpers.test.ts`, `tests/main/application/agent-plugin*.test.ts`, `tests/renderer/components/workspace/CustomizationPage.test.tsx`

**Interfaces:**
- Produces: `Entity.file?: { path: string; content: string }` — absolute path (app skills: path inside the plugin) and raw text. Set only for `source.kind === 'plugin'`; never serialized.
- Produces: `PathLine` gets `readOnly?: boolean`.
- Replaces `ext.path` on app skills.

- [ ] **Step 1: Failing tests**
  - helpers: `'keeps the plugin file path and raw content'`: `entity.file` equals `{ path: '/plugins/a/skills/tdd/SKILL.md', content: raw }`, `entity.ext` has no `path`.
  - page: for a plugin skill with `file`: shows `file.path`, chip `Plugin superpowers`, text `Somente leitura`; no `Salvar`, no `Ativa`, no `read-only-notice`; the editor holds `file.content`.
- [ ] **Step 2:** Run both → FAIL.
- [ ] **Step 3:** Implement. In the page: `path = initial.file?.path ?? displayPath(...)`, `origin = pluginSource ? (fromApp ? 'Plugin AIR' : \`Plugin ${pluginId}\`) : undefined`, starting text `initial.file?.content ?? startingText(...)`.
- [ ] **Step 4:** Task gate.

### Task 3: Items grouped by type, then origin

**Files:**
- Create: `lib/customization-identity.ts`, `components/workspace/OriginGroupRows.tsx`
- Modify: `lib/customization-tree.ts`, `hooks/use-customization-tree.ts`, `CustomizationsList.tsx`, `PluginTreeRow.tsx`, `AppPluginTreeRow.tsx`, `RowBadgeSlot.tsx` (`RowLabel` drops the `· alias` suffix), `ds/TreeRow.tsx` (`'origin'` variant)
- Delete: `PluginItems.tsx`, `ScopeSection.tsx` (if no other user)
- Test: `tests/renderer/lib/customization-identity.test.ts` (new), `customization-tree.test.ts`, `CustomizationsList.test.tsx`, `CustomizationsList.detected.test.tsx`, `PluginTreeRow.test.tsx`, `AppPluginTreeRow.test.tsx`

(all renderer paths under `src/renderer/`)

**Interfaces:**
- Produces:

```ts
// customization-identity.ts — every id below is also the Workbench tab id
entityTabId(e: Pick<Skill | Agent | Instruction, 'urn' | 'source' | 'scopes' | 'folder'>): string
//   plugin → `entity:plugin:<pluginId>:<urn>`; own → `entity:<levelKey(level)>:<urn>`
partTabId(part: Pick<Part, 'id'>): string        // `part:<id>`
mcpTabId(serverId: string): string               // `mcp:<id>`
detectedTabId(detectedId: string): string        // `detected:<id>`
itemIdentity(item: TreeItem): string             // one of the above; plugin `plugin:<id>`, hook `hook:<id>`, empty instruction slot: item.urn

// customization-tree.ts
type OriginId = `folder:${string}` | 'workspace' | 'global' | 'detected' | 'plugins';
interface OriginGroup { id: OriginId; label: string; items: TreeItem[] }
interface TreeGroup { id: 'skill' | 'agent' | 'mcp' | 'hook'; label: string; origins: OriginGroup[]; count: number; rows: number; problems: number }
interface CustomizationTree { instructions: TreeItem[]; groups: TreeGroup[]; totals: TreeTotals; shown: number; matched: number; grandTotal: number; blank: boolean }
// TreeEntity: plugin → { kind: 'plugin'; value: PluginListItemIpc; items: TreeItem[] }, one row per type it ships, items of that type only
```

Rules, in order:
- Origins: folder aliases (multi-folder, workspace folder order), `Workspace`, `Global`, `Detectadas`, `De plugins`. Empty ones are omitted. At Início only `Global`, `Detectadas`, `De plugins`.
- Every detected skill/agent/MCP/hook that applies is listed, personal ones included inside a workspace.
- Inside an origin: enabled by name, then disabled by name. Plugin rows the same.
- A plugin with none of the four types is a row under Skills with no items.
- Search haystack adds the origin label and the plugin id. Hooks keep handler and event.
- Item `key` keeps today's format (`<origin>:<alias>:<identity>`); a plugin row's identity gets `:<type>` appended.

- [ ] **Step 1: Failing tests**
  - identity: `'keeps a plugin, an own and another plugin skill of one name apart'` (3 distinct ids); `'keeps same-named skills of two folders apart'`.
  - tree: `'groups skills by origin in the fixed order'` (multi-folder fixture → labels `['api', 'web', 'Workspace', 'Global', 'Detectadas', 'De plugins']`); `'lists only Global, Detectadas and De plugins at home'`; `'lists a personal detected skill inside a workspace'`; `'sorts disabled items to the end of their origin'`; `'lists a plugin once per type it ships with that type count'`; `'lists a plugin that ships nothing under Skills'`; `'counts plugin items and not detected ones'`; `'finds items by origin name and by plugin name'`.
  - list: sub-headers `tree-origin-skill-global` render with their label; no `control-panel-section-global`; a plugin row starts collapsed and opens under a matching search; `control-panel-shown` reads `N de M`.
- [ ] **Step 2:** `npx vitest run tests/renderer/lib tests/renderer/components/workspace` → FAIL.
- [ ] **Step 3:** Implement the model, then the list. `CustomizationsList` renders `tree.instructions` first (existing `instructionRow`), then one `PersistedGroup` per `TreeGroup` (storage key `tree-group:<scope>:<id>`), then one `OriginGroupRows` per origin. Plugin rows expand straight to their items, one level in.
- [ ] **Step 4:** Rewrite the old section assertions in the list tests; task gate.

### Task 4: One row, one set of menus

**Files:**
- Create: `CustomizationRow.tsx`
- Modify: `customization-menu.ts`, `EntityTreeRow.tsx`, `DetectedTreeRow.tsx`, `HookTreeRow.tsx`, `McpTreeRow.tsx`, `InstructionTreeRow.tsx`, `PluginTreeRow.tsx`, `AppPluginTreeRow.tsx`, `PartRow.tsx` (highlight only), `RowBadgeSlot.tsx` (drop the `Desativado` word), `CustomizationsList.tsx`, `ControlPanelContent.tsx`
- Test: `customization-menu.test.ts`, `CustomizationRow.test.tsx` (new), the existing `*TreeRow.test.tsx`

**Interfaces:**
- Consumes: `itemIdentity`.
- Produces:

```ts
// customization-menu.ts — 'open' and 'edit' are gone
type MenuActionKey = 'toggle' | 'delete' | 'import' | 'installOver' | 'undo' | 'new-action' | 'copy' | 'instructions';
interface MenuContext { entity; enabled: boolean; readOnly: false | 'plugin' | 'app'; detected: boolean; canInstallOver: boolean; hasUndo: boolean; newAction: boolean; instructions?: 'add' | 'open' }

// CustomizationRow.tsx
export const ActiveRowContext: React.Context<string | null>;
interface CustomizationRowProps {
  item: TreeItem; depth: number; label?: React.ReactNode; description?: string;
  onOpen?: () => void;
  quickAction?: { kind: 'new-session' | 'ai'; label: string; testId: string; onClick: () => void };
  onActivate?: () => void;            // shown instead of quickAction when disabled
  menu: () => RowContextMenuAction[]; // empty → no ⋯
  badge?: React.ReactNode;
  chevron?: 'expanded' | 'collapsed' | 'spacer'; onChevronClick?: () => void; chevronLabel?: string;
}
// CustomizationsListProps and ControlPanelContent gain: activeRow?: string | null
```

Menus (labels exact):

| Item | Menu, in order |
|---|---|
| Own | Nova sessão · Desativar · Excluir |
| Own, disabled | **Ativar** · Excluir |
| Own, file in the way | **Instalar por cima** · then as above |
| Plugin skill | Copiar para editar · Nova sessão |
| App skill | Nova sessão |
| Plugin/app, other kinds | Nova sessão where it exists today |
| Detected | **Importar** |
| Plugin row | Atualizar *or* Publicar · Desativar plugin / Ativar plugin · Remover plugin |
| Claude-only plugin row | only `Instalado pelo Claude Code. Gerencie com /plugin.` |

On skills "Nova sessão" reads `Nova sessão com esta skill`. MCP keeps `Conectar`. The global instruction has no `Excluir`. `copy` and `instructions` get handlers in Tasks 8 and 12; until then `toRowActions` omits them.

- [ ] **Step 1: Failing tests**
  - menu: one `it` per table row asserting `menu.map(a => a.label)`.
  - row: `'marks the active item as selected'`; `'shows the description in a tooltip'`; `'offers the quick action by keyboard'` (tab to the button, Enter); `'offers Ativar and no ▷ when disabled'`; `'names a disabled row as desativado'` (accessible name `tdd, desativado`); `'opens on Enter'`.
  - hook row: click opens the dialog for an own hook, does nothing for a plugin hook. MCP row: click opens the page, menu has no `Editar`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `CustomizationRow` over `TreeGroupRow`/`TreeRow`, then move each row component onto it. The channel error mark and sessions stay in `RowSignal`.
- [ ] **Step 4:** Task gate.

---

## Phase B — the Workbench

### Task 5: One item, one tab, highlighted

**Files:**
- Modify: `screens/workspace/WorkspaceScreen.tsx`, `open-tabs.ts`, `src/shared/open-editors.ts`, `src/main/application/services/open-editors-service.ts`, `components/workspace/EditorPanel.tsx` (drop the `entity` preview source), `CustomizationsList.tsx` and rows (drop `onPreviewEntity`)
- Test: `WorkspaceScreen.test.tsx`, `open-tabs.test.ts`, `open-editors-service.test.ts`, `EditorPanel.test.tsx`

**Interfaces:**
- Consumes: the identity functions, `activeRow`.
- Produces: `PersistedTab` `entity` variant gains `identity?: string`; `RestoreContext.entitiesByUrn` becomes `entitiesByIdentity` keyed by `entityTabId`, plus the bare urn for own items (tabs saved before this change).
- Produces in `WorkspaceScreen`: `activeRow` = the active tab's id (`part:<part.id>` for a renamed part tab).

- [ ] **Step 1: Failing tests**
  - `'opens a plugin skill as its page, read-only, not as a preview'`.
  - `'opens a second tab for a plugin skill that shares a name with an own one'`.
  - `'moves the highlighted row when the tab changes'`.
  - `'drafts the skill invocation in a new session'`: `session.write` data is `/tdd ` for own, `/superpowers:tdd ` for a plugin skill (plugin id without `@marketplace`); agent: `Use o agente reviewer para `; instruction draft unchanged.
  - open-tabs: `'restores a plugin skill tab by identity'`; `'restores a tab saved with only a urn'`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Replace every `` `entity:${…urn}` `` with `entityTabId` (`openEntityTab`, `openInstructionTab`, `handleTabSaved`). `loadRestoreContext` lists `personal` and `project`. `newActionForEntity` uses `startDraftSession(anchor, 'claude', draft)`; delete `previewEntity`/`openEntityPreviewTab`.
- [ ] **Step 4:** Task gate.

### Task 6: Delete hides the tab; removing a plugin closes its tabs

**Files:**
- Create: `lib/pending-delete-store.ts`
- Modify: `hooks/use-undoable-delete.ts`, rows that call `requestDelete`, `PluginTreeRow.tsx`, `CustomizationsList.tsx` (pending keys are identities), `WorkspaceScreen.tsx`, `workbench-tab.ts`, `WorkbenchCanvas.tsx`, `WorkbenchTabStrip.tsx`, `WorkbenchTabSwitcher.tsx`
- Test: `tests/renderer/lib/pending-delete-store.test.ts`, `WorkspaceScreen.test.tsx`

**Interfaces:**
- Produces:

```ts
markDeletePending(keys: readonly string[], pending: boolean): void
announceDeleted(keys: readonly string[]): void
onDeleted(listener: (keys: readonly string[]) => void): () => void
usePendingDeletes(): ReadonlySet<string>
matchesKey(id: string, key: string): boolean   // equal, or key ends with ':' and id starts with it
// UndoableDeleteRequest gains closes?: string[]  (defaults to [key])
// WorkbenchTab gains concealed?: boolean         (left out of strip and switcher, still mounted)
```
- `closes`: own item `[entityTabId]`; instruction also `part:<levelKey>:`; plugin `['entity:plugin:<id>:', ...mcpTabId of its servers]`.

- [ ] **Step 1: Failing tests**: `'conceals the tab while the undo window is open'`; `'brings the tab back with its unsaved text on Desfazer'`; `'closes the tab without asking when the delete runs'`; `'closes a removed plugin\'s tabs'`; `'keeps the tab when the delete fails'`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** The hook calls the store on request, undo, success and failure. A concealed active tab falls back to Visão geral.
- [ ] **Step 4:** Task gate.

### Task 7: An open page follows the disk and the list

**Files:**
- Create: `lib/customization-file/reconcile.ts`
- Modify: `CustomizationPage.tsx`, `PartPage.tsx`, `EditorPanel.tsx`, `WorkspaceScreen.tsx`
- Test: `tests/renderer/lib/customization-file/reconcile.test.ts`, `CustomizationPage.test.tsx`, `PartPage.test.tsx`

**Interfaces:**
- Produces:

```ts
type Reconciled = { kind: 'unchanged' } | { kind: 'reload'; text: string } | { kind: 'conflict'; disk: string };
reconcileWithDisk(input: { mine: string; base: string; seen: string; disk: string }): Reconciled
// mine = editor text, base = last loaded or saved, seen = last disk text received from the list
```
- `CustomizationPageProps.current?: EditableEntity`, `PartPageProps.current?: Part` — the latest list entry with the tab's identity.

> Learning-mode note: `reconcileWithDisk` is the place where the "whose text wins" policy lives (about 8 lines). Offer it to the user to write once its tests exist.

- [ ] **Step 1: Failing tests**

```ts
const r = (mine: string, base: string, seen: string, disk: string) => reconcileWithDisk({ mine, base, seen, disk });
expect(r('a', 'a', 'a', 'a')).toEqual({ kind: 'unchanged' });
expect(r('a', 'a', 'a', 'b')).toEqual({ kind: 'reload', text: 'b' });
expect(r('mine', 'a', 'a', 'b')).toEqual({ kind: 'conflict', disk: 'b' });
expect(r('b', 'a', 'a', 'b')).toEqual({ kind: 'reload', text: 'b' });
// just saved 'new' while the list still holds the old text
expect(r('new', 'new', 'old', 'old')).toEqual({ kind: 'unchanged' });
```
  - page: `'reloads a clean page'`; `'asks before replacing unsaved text'` (`O arquivo mudou no disco`, buttons `Recarregar` / `Manter o meu`); after `Manter o meu`, Salvar writes mine; `'follows Ativa from the list without losing unsaved text'`, and saving afterwards sends the list's `enabled`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. `enabled` is reconciled on its own: when `current.enabled` changes, set both state and baseline. `Manter o meu` sets `base` to the disk text.
- [ ] **Step 4:** Task gate.

### Task 8: Copiar para editar

**Files:**
- Modify: `skill-service.ts`, `skill-handlers.ts`, `src/renderer/components/workspace/EntityTreeRow.tsx`, `docs/technical/architecture/reference/ipc-contract.md`
- Test: `skill-service.test.ts`, `tests/main/ipc` skill handlers, `EntityTreeRow.test.tsx`

**Interfaces:**
- Produces: `SkillService.copyFromPlugin(input: { pluginId: string; name: string }): Promise<SaveSkillResult>` and IPC `skill.copy` with the same params.

- [ ] **Step 1: Failing tests**: `'copies a plugin skill with all its files into Global'` (SKILL.md plus `references/a.md`); `'keeps the name when free'`; `'appends -copia, then -copia-2'` and the existing folders are untouched; `'copies a plugin command as an explicit-only skill'`; `'refuses a folder with a symlink'` (`validation`); `'removes the partial copy when a file fails'`. Row: `Copiar para editar` calls `skill.copy` and opens the returned skill.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Find the ref with `provenance.scan('personal')` then `'project'`; save through `base.save` with `scopes: ['personal']` and the new name; copy the other files as `DetectionService.copyFolder` does. "Taken" = own skills only.
- [ ] **Step 4:** Task gate.

### Task 9: Importar opens the item

**Files:** Modify `DetectedTreeRow.tsx`, `McpTreeRow.tsx`, `CustomizationsList.tsx`. Test: `DetectedTreeRow.test.tsx`, `McpTreeRow.test.tsx`.

**Interfaces:** `detected.import` already returns `{ entity }`. `DetectedTreeRow` gains `onImported: (entity: Skill | Agent) => void`; MCP calls `openMcpPage` with the server found in the refetched `mcp.list` by name.

- [ ] **Step 1: Failing tests**: `'opens the imported skill'`, `'opens the imported agent'`, `'opens the imported server page'`; a failed import shows the toast and opens nothing.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Task gate.

---

## Phase C — instructions

### Task 10: One row per level, global last

**Files:** Modify `lib/customization-tree.ts`, `InstructionTreeRow.tsx`, `CustomizationsList.tsx`. Test: `customization-tree.test.ts`, `InstructionTreeRow.test.tsx`, `CustomizationsList.test.tsx`.

**Interfaces:** `tree.instructions` order: workspace, folders, global. Labels: `workspace.md`; in each folder group `instructions.md`; `global.md`. Inside a workspace the global row is always present (dimmed when empty). At Início only `global.md`.

- [ ] **Step 1: Failing tests**: `'lists workspace, folders and global, global last, even when global is empty'`; `'lists only global.md at home'`; `'dims an empty level and keeps a disabled one in place'`; a level without parts has no chevron; the visible action is `✦` and `Nova sessão` is in the menu; clicking an empty row opens a blank page and calls no `instruction.save`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Task gate.

### Task 11: Open a detected instruction file

**Files:** Create `DetectedFilePage.tsx`. Modify `detection-service.ts`, `open-tabs.ts`, `WorkspaceScreen.tsx`, `InstructionTreeRow.tsx`, `CustomizationsList.tsx`. Test: `detection-service.test.ts`, `DetectedFilePage.test.tsx` (new), `InstructionTreeRow.test.tsx`.

**Interfaces:**
- Instruction `preview` becomes `{ file: string; content: string }`.
- `OpenTab` gains `{ id: string; kind: 'detected'; item: DetectedEntity }` (id `detectedTabId`, never persisted).
- `DetectedFilePage({ item, onImported }: { item: DetectedEntity; onImported: (entity: Instruction) => void })`.
- `CustomizationsListProps.onOpenDetected: (item: DetectedEntity) => void`.

- [ ] **Step 1: Failing tests**: service: preview holds the file text. Row: clicking a level with a detected file calls `onOpenDetected`; `Importar` is a `button` and imports without opening the file first. Page: shows the content, the path, `Somente leitura`, no `Salvar`; `Importar` calls `detected.import` and `onImported`; an error shows a toast.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; the imported instruction tab replaces the file tab. **Step 4:** Task gate.

### Task 12: Instructions for a plugin, skill or agent

**Files:**
- Create: `src/shared/guidance.ts`, `guidance-service.ts`, `guidance-handlers.ts`, `GuideLevelDialog.tsx`
- Modify: `part-handlers.ts`, `registry.ts`, `src/main/index.ts`, `customization-tree.ts`, `CustomizationRow.tsx`, `EntityTreeRow.tsx`, `PluginTreeRow.tsx`, `PartPage.tsx`, `open-tabs.ts`, `WorkspaceScreen.tsx`, `ipc-contract.md`
- Test: `tests/shared/guidance.test.ts`, `guidance-service.test.ts`, `PartPage.test.tsx`, `customization-tree.test.ts`, `WorkspaceScreen.test.tsx`

**Interfaces:**

```ts
// shared/guidance.ts
guidePartName(name: string): string          // partSlug; 'instructions' → 'instructions-uso'
guideLine(name: string, target: string): string   // `Ao usar <name>, leia [<name>](<target>)`
addGuideLine(content: string, name: string, target: string): string   // unchanged if a link to target exists
removeGuideLine(content: string, target: string): string             // only an untouched guideLine
hasGuide(content: string, name: string): boolean

// guidance-service.ts
save(input: { level: PartLevel; name: string; content: string; seed: Instruction }): Promise<Part>
delete(ref: PartRef): Promise<void>          // strips the line (instruction parts), then deletes the part
// IPC: guidance.save; part.delete goes through GuidanceService.delete

// TreeItem.guide?: Part  (workspace level wins over global)
// OpenTab part gains draft?: { label: string; seed: Instruction }
// PartPage gains draft?: { label: string; seed: Instruction }
```

- [ ] **Step 1: Failing tests**
  - shared: `'adds the line on its own paragraph to a text without a trailing newline'`; `'does not add a second link to the same part'`; `'removes only an untouched line'`; `'renames the reserved name instructions'`.
  - service: part is written before the instruction is saved; a level with no instruction is created from `seed`; a failed instruction save deletes the new part; `delete` removes part and line.
  - UI: `⋯` shows `Adicionar instruções` on plugin, own and plugin skill/agent rows, not on detected; the dialog offers `Neste workspace` / `Global`, and is skipped at Início; an existing part of that name opens instead; a level with a detected file asks to import first and does nothing on refusal; after saving, the row shows `instruções`, which opens the part, and the menu reads `Abrir instruções`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Task gate.

### Task 13: Editar com IA from the page

**Files:** Modify `CustomizationPage.tsx`, `PartPage.tsx`, `PageFooter.tsx`, `lib/app-skill-starter.ts`, `src/shared/session.ts`, `session-service.ts`, `WorkspaceScreen.tsx`. Test: `CustomizationPage.test.tsx`, `PartPage.test.tsx`, `app-skill-starter.test.ts`, `session-service.test.ts`, `WorkspaceScreen.test.tsx`.

**Interfaces:**
- `AppSkillRequest` `instructions` gains `file?: string` (a part's `absPath`; default = the level's main path).
- `SessionSnapshot.appSkill?: SessionSkill`, set at launch.
- `PageFooter` gains `ai?: { label: 'Editar com IA' | 'Salvar e editar com IA'; disabled: boolean; onClick: () => void }`.

- [ ] **Step 1: Failing tests**: clean page button reads `Editar com IA` and starts the skill; dirty page reads `Salvar e editar com IA`, saves first, and starts nothing if the save fails; skills and agents have no button; a part page passes its own file; `'focuses the running instructions session of that file instead of spawning'`; an exited one spawns again.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Task gate.

### Task 14: E2E, docs and the full gate

**Files:** `e2e/product/customizations/*.spec.ts`, `e2e/fixtures/`, `docs/product/customizations/how-to/{write-instructions,create-skills-and-agents,install-plugins-and-marketplaces}.md`, `docs/product/shell/reference/containers.md`, `docs/technical/architecture/reference/{architecture,ipc-contract}.md`, `CLAUDE.md` (entity `file`, coexistence, `guidance.*`, `skill.copy`).

- [ ] **Step 1:** `grep -rn "Global section\|Visualizar\|Instruções globais\|tree-group-global\|tree-group-plugin\|tree-plugin-kind\|control-panel-section" docs e2e` and update every hit that describes the old list. `write-instructions.md`: the global instruction is editable inside a workspace.
- [ ] **Step 2:** Add journeys: own + plugin skill of one name (two tabs); copy to edit; disable in the list with the page open and unsaved text; a file changed on disk; a guide added, saved and deleted. Name sessions by sending a first prompt; keep the driven session focused.
- [ ] **Step 3:** `npm run build && npx playwright test e2e/product/customizations` → all pass (`pkill -f ai-companion-e2e-userdata` if launch is blocked).
- [ ] **Step 4:** `npm run typecheck && npm run lint && npm test` → green.
- [ ] **Step 5:** Report what was not verified in the running app (look, dark theme, fonts, a real `claude` session, the `/plugin:skill` draft).
