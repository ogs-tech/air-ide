# Workspaces Simplification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One job per surface: the Início panel lists, the footer switches, one tab per workspace manages.

**Architecture:** Main learns which folders are missing and refuses to activate such a workspace, and gains relocate and restore. The renderer adds a `workspace-manage` Workbench tab opened through a registered opener, reuses the ⌘K picker for the footer, and deletes the dropdown and the Workspaces page.

**Tech Stack:** Electron, TypeScript, React, MUI, react-query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-workspaces-simplification-design.md` (mockup: same name, `-mockup.html`, footer option A).

## Global Constraints

- **No commits.** The author makes one commit after reviewing the working tree (`CLAUDE.local.md`). Work on `main`, no worktree.
- UI copy pt-BR, sentence case. Code, comments, test names in English. Imports end in `.js`.
- No new dependencies. Services depend on ports, never on `node:fs`/`electron`.
- A folder missing from disk is never recreated. Nothing is deleted from the user's disk.
- Nothing running is ended without saying so.
- The action is always named "Abrir pasta…".
- Unchanged: the multi-folder model, folder order, what a plain switch ends, the native "Abrir recente" menu.
- Gate for every task: `npm run lint && npm run typecheck && npx vitest run` is green.

## Decisions added by this plan (check these)

1. A third IPC, `workspace.takeStartupMissing`, one-shot. The spec lists two, but the renderer needs to learn which tab to open at startup.
2. A folder edit on the open workspace that leaves it with a missing folder goes to Início.
3. Folder edits ask about unsaved files through the quit guard (`confirmQuit`), which saves or discards without closing tabs.
4. The missing-folder check runs in the renderer before the unsaved-tabs guard, because that guard empties the tabs. Main still refuses, as the backstop.

## Review Focus

- A folder of the **open** workspace vanishes, then a folder is edited: go to Início, create nothing (Task 1).
- "Abrir pasta…" on a healthy folder whose workspace has another folder missing: refuse, recreate nothing (Task 1).
- Desfazer after another workspace took the folder: an error toast, registry unchanged (Task 2, Task 4).
- Esc in the name field followed by blur: the typed draft is not saved (Task 3).
- Two removals in a row: the toast's Desfazer undoes the latest one only, and says which (Task 4).

---

### Task 1: Missing folders block activation

**Files:**
- Modify: `src/shared/workspace.ts`, `src/main/application/services/workspace-service.ts`, `src/main/ipc/workspace-handlers.ts`, `src/main/index.ts` (boot ~271, `scopeFor`, `activate`'s `restore`, `edited`)
- Create: `src/main/application/startup-workspace.ts`
- Test: `tests/main/application/services/workspace-service.test.ts`, `tests/main/application/startup-workspace.test.ts`

**Interfaces — Produces:**
- `type WorkspaceListing = Workspace & { missingFolders: string[] }` (shared)
- `WorkspaceService.missingFolders(w: Workspace): Promise<string[]>`
- `WorkspaceService.assertFolders(w: Workspace): Promise<void>`: `DomainError('validation', 'Pasta não encontrada: <paths>', { reason: 'folder-missing', workspaceId, missing })`
- `WorkspaceService.listWithMissing(): Promise<WorkspaceListing[]>`
- `resolveStartupWorkspace(service: Pick<WorkspaceService, 'getActive' | 'missingFolders' | 'goHome'>): Promise<{ active: Workspace | null; missingId: string | null }>`
- IPC `workspace.list` returns `WorkspaceListing[]`; `workspace.takeStartupMissing` returns `string | null` once, then `null`.

- [ ] **Step 1: Write the failing tests.** Make `setup()` hand back its own mutable copy of `DIRECTORIES` as `dirs`.

```ts
it('reports missing folders in the listing', async () => {
  const { service, dirs } = setup();
  const ws = await service.open('/repos/acme');
  await service.addFolder(ws.id, '/repos/bravo');
  delete dirs['/repos/bravo'];
  expect((await service.listWithMissing())[0]?.missingFolders).toEqual(['/repos/bravo']);
});

it.each(['switchTo', 'open'] as const)('%s refuses a workspace with a missing folder and touches nothing', async (how) => {
  const { service, dirs, bootstrap, registry } = setup();
  const ws = await service.open('/repos/acme');
  await service.addFolder(ws.id, '/repos/bravo');
  await service.goHome();
  delete dirs['/repos/bravo'];
  bootstrap.create.mockClear();
  const before = await registry.load();
  const attempt = how === 'switchTo' ? service.switchTo(ws.id) : service.open('/repos/acme');
  await expect(attempt).rejects.toMatchObject({ kind: 'validation', details: { reason: 'folder-missing', workspaceId: ws.id, missing: ['/repos/bravo'] } });
  expect(bootstrap.create).not.toHaveBeenCalled();
  expect(await registry.load()).toEqual(before);
});
```

In `startup-workspace.test.ts`: a healthy active workspace returns `{ active: ws, missingId: null }`; a missing folder returns `{ active: null, missingId: ws.id }`, persists `activeWorkspaceId: null` and calls `bootstrap.create` zero times; Início returns both `null`.

- [ ] **Step 2:** `npx vitest run tests/main/application/services/workspace-service.test.ts tests/main/application/startup-workspace.test.ts` → FAIL (`listWithMissing` not a function, module not found).
- [ ] **Step 3: Implement.** A folder is missing when `directories.realDirectory(folder)` is `null`. Call `assertFolders` in `switchTo`, and in `open` on the existing owner **before** its `bootstrap.create`.
- [ ] **Step 4: Wire `index.ts`.** Use `resolveStartupWorkspace` instead of `getActive()` and keep `missingId` for the one-shot handler. Call `assertFolders` first in `scopeFor`. In `restore`, fall back to `goHome()` when `switchTo(previous.id)` rejects. In `edited`, when `wasActive` and `missingFolders(updated)` is not empty, run `goHome()` and return `updated`.
- [ ] **Step 5:** Run the gate → PASS.

### Task 2: Relocate and restore

**Files:**
- Modify: `workspace-service.ts`, `workspace-handlers.ts` (+ `WorkspaceActivation`), `src/main/index.ts` (`baseActivation`, `refreshing`, `syncAfterMigration`), `src/renderer/hooks/use-workspaces.ts`, `docs/technical/architecture/reference/ipc-contract.md`
- Test: `workspace-service.test.ts`, the workspace handlers test

**Interfaces — Produces:**
- `WorkspaceService.relocateFolder(id: string, from: string, to: string): Promise<Workspace>`
- `WorkspaceService.restore(workspace: Workspace): Promise<Workspace>`
- IPC `workspace.relocateFolder({ id, from, to })`, `workspace.restore({ workspace })`
- Hooks `useRelocateWorkspaceFolder()`, `useRestoreWorkspace()`, both refreshing everything; `useWorkspaces()` now returns `WorkspaceListing[]`

- [ ] **Step 1: Write the failing tests.**

```ts
it('relocates a folder in place, keeping id, name and order', async () => {
  const { service, dirs } = setup();
  const ws = await service.open('/repos/acme');
  await service.addFolder(ws.id, '/repos/bravo');
  delete dirs['/repos/acme'];
  const next = await service.relocateFolder(ws.id, '/repos/acme', '/repos/charlie');
  expect(next).toMatchObject({ id: ws.id, name: ws.name, rootPath: '/repos/charlie', extraFolders: ['/repos/bravo'] });
});

it('restores a removed workspace exactly', async () => {
  const { service } = setup();
  const ws = await service.open('/repos/acme');
  const before = await service.addFolder(ws.id, '/repos/bravo');
  await service.delete(ws.id);
  await service.restore(before);
  expect(await service.list()).toEqual([before]);
  expect(await service.getActive()).toBeNull();
});
```

Also assert:
- relocate rejects with `reason` `not-a-directory`, `home-dir`, `folder-in-other-workspace`, and `already-in-workspace` (another position of the same one);
- relocate with an unknown `from` rejects `not_found`;
- restore over an existing id puts back the folder order (remove the first folder, restore, `rootPath` is the old first);
- restore rejects `folder-in-other-workspace` and leaves the registry unchanged;
- restore rejects the home folder, and succeeds when a folder is missing (no `bootstrap.create`);
- handlers reject a `workspace` with a non-string `id`, `name`, `rootPath`, `createdAt` or `extraFolders` entry.

- [ ] **Step 2:** Run both test files → FAIL.
- [ ] **Step 3: Implement.** `relocateFolder` compares `from` as a raw string (it may not resolve), resolves `to` with `resolveRoot`, bootstraps the new folder. `restore` upserts by id, keeps the record as given, never changes `activeWorkspaceId`; the handler drops unknown keys such as `missingFolders`.
- [ ] **Step 4: Wire activation.** Both go through `edited(id, …, true)` and `refreshing`. After a relocate, sync that workspace's adapters: generalize `syncAfterMigration` into `syncAdapters(workspaceIds: string[])` (already best-effort). `SymlinkManager` repoints the old links.
- [ ] **Step 5:** Document both IPC methods, `takeStartupMissing` and the new `list` shape. Run the gate → PASS.

### Task 3: Management tab, name, and missing-folder routing

**Files:**
- Create: `src/renderer/screens/workspaces/WorkspaceManageTab.tsx`
- Modify: `lib/workspace-area-store.ts`, `screens/workspace/open-tabs.ts`, `screens/workspace/WorkspaceScreen.tsx`, `lib/tab-tone.ts`, `hooks/use-context-navigation.ts`, `hooks/use-workspaces.ts` (all under `src/renderer/`)
- Test: `tests/renderer/screens/workspaces/WorkspaceManageTab.test.tsx`, `tests/renderer/hooks/use-context-navigation.test.tsx`, `WorkspaceScreen.test.tsx`

**Interfaces — Produces:**
- `registerWorkspaceManageOpener(next: ((id: string) => void) | null)`, `openWorkspaceManage(id: string)`
- `OpenTab` member `{ id: \`workspace:${string}\`; kind: 'workspace-manage'; workspaceId: string }`; `toPersisted` returns `[]` for it
- `<WorkspaceManageTab workspaceId={string} />`, root `data-testid="workspace-manage"`, name input `workspace-manage-name`

- [ ] **Step 1: Write the failing tests** for: Enter saves; blur saves; Esc restores the old name and a following blur calls no IPC; an empty or unchanged name calls no `workspace.rename`, and empty shows "O workspace precisa de um nome. O anterior será mantido."; `switchTo` on a listing with `missingFolders` calls `openWorkspaceManage(id)`, not the unsaved guard and not `workspace.switchTo`; the tab opens once, is titled with the name and follows a rename; it closes when its id leaves the list; `toPersisted` omits it; `takeStartupMissing` returning an id opens that tab.

```ts
fireEvent.change(input, { target: { value: 'draft' } });
fireEvent.keyDown(input, { key: 'Escape' });
fireEvent.blur(input);
expect(input).toHaveValue('loja');
expect(call).not.toHaveBeenCalledWith('workspace.rename', expect.anything());
```

- [ ] **Step 2:** `npx vitest run tests/renderer` → new tests FAIL.
- [ ] **Step 3: Implement.** Register the opener like `openMcpTab`. Under the field: "Só muda como ele aparece no app. A pasta no disco mantém o nome." The tab is global: it opens in whatever scope is current. `switchTo` checks `useWorkspaces()` first; `openFolder` does the same for the workspace that lists the picked path. In `useSwitchWorkspace`/`useOpenWorkspace`, `onError` opens the tab when `IpcCallError.details.reason === 'folder-missing'`.
- [ ] **Step 4:** Run the gate → PASS.

### Task 4: Folders, removal, the in-row question and undo

**Files:**
- Modify: `WorkspaceManageTab.tsx`, `lib/workspace-tabs-guard.ts`, `WorkspaceScreen.tsx` (`resetTabs`), `components/shell/AppShell.tsx`
- Create: `lib/workspace-ending.ts`, `lib/workspace-undo-store.ts`, `components/shell/WorkspaceUndoToast.tsx`
- Test: the tab test, `tests/renderer/lib/workspace-ending.test.ts`, `tests/renderer/components/shell/WorkspaceUndoToast.test.tsx`

**Interfaces — Produces:**
- `endingSummary(sessions: number, terminals: number): string | null`
- `offerWorkspaceUndo(offer: { message: string; before: Workspace; reopen: boolean })`, `clearWorkspaceUndo()`, `useWorkspaceUndoOffer()`
- `confirmDiscardUnsavedTabs(options?: { terminalsConfirmed?: boolean })`

- [ ] **Step 1: Write the failing tests.**

```ts
expect(endingSummary(0, 0)).toBeNull();
expect(endingSummary(1, 2)).toBe('Encerra 1 sessão e 2 terminais em execução.');
expect(endingSummary(2, 0)).toBe('Encerra 2 sessões em execução.');
expect(endingSummary(0, 1)).toBe('Encerra 1 terminal em execução.');
```

Tab: one folder has no ×; two or more show × and "Hooks, MCP e plugins valem só para a primeira pasta."; a missing row is highlighted, says "não encontrada" and offers "Localizar…"; with something running, × shows "Remover api do workspace?" plus the summary, Cancelar is focused and no IPC ran; with nothing running it removes at once and offers undo; add and relocate ask **after** the folder is picked; a closed workspace counts sessions by `scopeId` and ignores terminals.

Toast: Desfazer calls `workspace.restore` with `before`, then `workspace.switchTo` only when `reopen`; a second offer replaces the first; it disappears when a running session with that `scopeId` appears, or a running terminal while that workspace is open; a rejected restore shows the error.

- [ ] **Step 2:** Run those files → FAIL.
- [ ] **Step 3: Implement the tab.** Copy and buttons:
  - remove folder: "Remover <pasta> do workspace?" / "Encerrar e remover"; toast "Pasta <pasta> removida do workspace"
  - add: "Adicionar <pasta>?" / "Encerrar e adicionar"; relocate: "Localizar <pasta>?" / "Encerrar e localizar"
  - remove workspace: section "Remover workspace", "Sai da lista do app. As pastas e os arquivos continuam no disco.", button "Remover"; question "Remover <nome>?"; toast "<nome> removido"
  - Guards: folder edits of the open workspace call `confirmQuit()`; removing the open workspace calls `confirmDiscardUnsavedTabs({ terminalsConfirmed: true })`, so terminals are not asked about twice.
- [ ] **Step 4: Implement store and toast.** The toast lives in `AppShell` so it survives the tab closing; it lasts `UNDO_DELETE_WINDOW_MS`. No undo after anything that ended processes, nor after add or relocate.
- [ ] **Step 5:** Run the gate → PASS.

### Task 5: Footer button and picker

**Files:**
- Modify: `components/shell/StatusBar.tsx`, `components/shell/CommandPalette.tsx`
- Delete: `ContextSwitcher.tsx`, `RenameWorkspaceDialog.tsx`, `WorkspaceFolderRow.tsx`, `tests/renderer/components/shell/ContextSwitcher.test.tsx`
- Test: `StatusBar.test.tsx`, `CommandPalette.test.tsx`, `AppShell.test.tsx`

**Interfaces — Consumes:** `openWorkspaceManage(id)`, `recentWorkspaces`, `relativeTime`. **Produces:** rows `command-workspace-<id>`, `command-open-folder`, `command-manage-workspace`; the footer button keeps `data-testid="context-switcher"`.

- [ ] **Step 1: Write the failing tests:** the footer button calls `onOpenWorkspacePicker` once, renders no `context-switcher-menu` and no chevron, and reads "Abrir workspace" at Início; the picker omits the open workspace, orders most recent first with `relativeTime` as secondary text, keeps "Abrir pasta…" (⌘O) and "Gerenciar “loja”" under a query that matches nothing, has no "Gerenciar" at Início, and is identical when reached through "Ir para workspace…".
- [ ] **Step 2:** Run the three files → FAIL.
- [ ] **Step 3: Implement.** In `workspaces` mode the two fixed actions are appended after filtering. Tooltip keeps the folder paths.
- [ ] **Step 4:** Delete the files; run the gate → PASS.

### Task 6: Início list; remove the Workspaces page

**Files:**
- Modify: `components/workspace/WorkspacesList.tsx`, `ExplorerPanelContent.tsx`, `components/shell/nav.ts`, `WorkspaceScreen.tsx`, `open-tabs.ts`, `src/shared/open-editors.ts`, `src/main/application/services/open-editors-service.ts`
- Delete: `screens/workspaces/WorkspacesScreen.tsx`, `components/shell/WorkspaceRemoveConfirmDialog.tsx`, `WorkspacesScreen.test.tsx`
- Test: `WorkspacesList.test.tsx`, `nav.test.ts`, `open-editors` service test, `ExplorerPanelContent.test.tsx`

**Interfaces — Consumes:** `openWorkspaceManage`, `WorkspaceListing.missingFolders`, `openWith.revealWorkspace`.

- [ ] **Step 1: Write the failing tests:** ten workspaces render ten rows and no `workspaces-see-all`; `workspace-row-menu-<id>` (⋯) and right-click both offer "Abrir", "Gerenciar", "Revelar no Finder"; a missing one shows a warning icon and "não encontrada" instead of the time; `NAV_AREAS` has no `workspaces`; a saved `{ kind: 'area', area: 'workspaces' }` tab is dropped by the parser; the rail's `explorer-area-workspaces` shows `workspaces-list` and opens no tab.
- [ ] **Step 2:** Run those files → FAIL.
- [ ] **Step 3: Implement.** The ⋯ replaces the time on hover and `:focus-within` (`RowMenuButton` + `RowContextMenu`). Add the rail item by hand in `homeRailItems`, since it no longer comes from `NAV_AREAS`. Drop `'workspaces'` from `Area`, the persisted union and `AREAS`. Remove the `limit` and `onOpenWorkspaces` props.
- [ ] **Step 4:** `grep -rnE "Criar workspace|Abrir pasta como workspace|Adicionar pasta ao workspace" src` → rename what remains to "Abrir pasta…" until it prints nothing. `FolderTree`'s "Abrir como workspace" is a different action and stays.
- [ ] **Step 5:** Run the gate → PASS.

### Task 7: E2E

**Files:**
- Create: `e2e/product/workspaces/manage.spec.ts`
- Modify: `shell/footer.spec.ts`, and the specs using `context-switcher-recent-*`: `browser-at-home`, `review-edits`, `order-and-close`, `contextual-skills`, `notes`, `notes-images`, `notes-drawings`

- [ ] **Step 1:** Replace `context-switcher-recent-<id>` with `command-workspace-<id>`. In `footer.spec.ts`, assert the click opens `command-palette` with `command-open-folder` and `command-manage-workspace`.
- [ ] **Step 2: Write four journeys:** rename from the footer and see the name in footer, tab, picker and Início; manage a closed workspace from Início's ⋯; remove a folder with a session running (question, then Cancelar) and with nothing running, then Desfazer; move a folder on disk, open the workspace (tab with highlighted row, nothing recreated), then "Localizar…". Stub the folder dialog the way existing specs do. Give each session a first prompt and keep the driven one selected.
- [ ] **Step 3:** `npm run build && npx playwright test` (run `pkill -f ai-companion-e2e-userdata` first if a stale app blocks launch) → PASS, including `first-use` and `launch-picker`.

### Task 8: Docs and final gate

**Files:** `docs/product/workspaces/how-to/manage-workspaces.md`, `work-with-multi-folder-workspaces.md`, `docs/technical/architecture/reference/architecture.md`, `CLAUDE.md` (rail and Início wording)

- [ ] **Step 1:** Rewrite the how-tos around the tab and the picker; add to `manage-workspaces.md` the user stories: rename any time, manage a closed workspace, remove and undo, locate a moved folder.
- [ ] **Step 2:** In `architecture.md`, describe the missing-folder check (activation and startup) and restore.
- [ ] **Step 3:** `npm run lint && npm run typecheck && npm test` → PASS with coverage thresholds.
- [ ] **Step 4:** Leave the tree uncommitted. Report what was not checked in the running app: visual look, dark theme, fonts.
