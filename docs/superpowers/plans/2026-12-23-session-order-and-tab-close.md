# Session order, card and tab close: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One ordered session list for app and external sessions, a one-line card with a ⋯ menu, and closing a session's tab ends the session with a lossless undo.

**Architecture:** Renderer only; no IPC or main-process change. The row model moves out of `SessionsTreeGroup.tsx` into a pure module that merges live, external and history sources and sorts them once. Closing a tab marks `session:<id>` in the existing `pending-delete-store` (which already conceals tabs while keeping them mounted) and calls `session.kill` only when the 6 s window ends.

**Tech Stack:** Electron, React, MUI 9, react-query, Vitest, Testing Library, Playwright. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-23-session-order-and-tab-close-design.md`
**Mockups:** `2026-12-23-session-card-mockup.html` (option A), `2026-12-23-session-card-menu-mockup.html`, `2026-12-23-session-order-and-tab-close-mockup.html` (option B), all in `docs/superpowers/specs/`.

## Global Constraints

- **Never commit.** The user reviews the working tree and makes the one commit. Work on `main`, no branch or worktree.
- The tree already holds unrelated file-watcher work (`src/main/**/file-watcher*`, `entity-watch-service`, `architecture.md`, `ipc-contract.md`). Leave those changes as they are.
- UI copy pt-BR, sentence case; identifiers, comments and test names in English. Relative imports end in `.js`.
- Colors and radius from `theme.ogs.*` or the MUI palette; must read in light and dark.
- Undo window: 6 s. The close label is always "Fechar".
- Order inside each state does not change: longest waiting first in Pergunta, newest first elsewhere.
- Histórico, terminals, and answering or ending external processes are out of scope.
- Each task ends with `npm run typecheck && npm run lint && npx vitest run` green.

## Decisions taken while planning (the user checks these)

1. **Início breaks rule 2 today.** The spec says app sessions already follow it, but `WorkspaceScreen.tsx:1171` gives the list `{ kind: 'all' }` at Início, so it shows closed sessions of every workspace. The list moves to `{ kind: 'personal' }`. The footer (total and "Ver as N sessões") keeps `all`, because that is what its link opens.
2. During the undo window a row reads Fechado and its menu has details only, starting with "Encerrando…". Offering Apagar there would let a later Desfazer revive a session that is about to be deleted.
3. Clicking one row after a bulk close brings back that session only; Desfazer brings back all that are still pending.
4. The pills are short ("Permissão", "Pergunta", "Revisão", "Revisão +1"). The tool name of a permission stays in the tab's tooltip.
5. A cost with no published price is left out of the menu instead of showing "—".
6. Undo restores sessions only. Files closed by the same "Fechar outras" stay closed; ⇧⌘T reopens them.

## Review Focus

- Close a session, then ⌘W on an empty Workbench within 6 s: production macOS keeps the app alive without a window, so the pending kill must run before the window goes. (Task 4)
- Close a session just spawned, before `session.list` knows it: it must be ended, not left running with no tab. (Task 4)
- Close session A, then close file B within 6 s: focus goes to a visible tab, never to hidden A; "Fechar outras" in that window does not close A twice. (Task 4)
- Close a session and switch workspace, then come back: the closed session's tab must not be restored. (Task 4)
- `/clear` followed at once by closing the tab: the fresh session replaces the old one inside the pending close and is ended too. (Tasks 3, 4)

## File Structure

| File | Responsibility |
|---|---|
| `src/renderer/lib/session-rows.ts` (new) | Row model: merge, scope, order, counts, divider |
| `src/renderer/lib/session-row-text.ts` (new) | The card's time and the menu's detail lines |
| `src/renderer/hooks/use-undoable-session-close.ts` (new) | Undo window, kill, toast |
| `src/renderer/components/workspace/SessionRow.tsx` | One-line card with ⋯ and its menu |
| `src/renderer/components/workspace/SessionsTreeGroup.tsx` | Queries, chips, divider, actions; loses the row model |
| `src/renderer/components/workspace/ExternalSessionsBlock.tsx` | Keeps the banner and the two helpers; loses `ExternalSessionRows` |
| `src/renderer/components/workspace/{RowContextMenu,RowMenuButton}.tsx` | Menu gains details, disabled items and keyboard anchoring |
| `src/renderer/components/Toast.tsx` | Gains `sticky` |
| `src/renderer/screens/workspace/WorkspaceScreen.tsx` | Routes every tab close through one function |

---

### Task 1: One list, one order

**Files:**
- Create: `src/renderer/lib/session-rows.ts`, `tests/renderer/lib/session-rows.test.ts`
- Modify: `SessionsTreeGroup.tsx`, `ExternalSessionsBlock.tsx`, `ControlPanelContent.tsx`, `WorkspaceScreen.tsx:1169-1173`
- Test: `tests/renderer/components/workspace/SessionsTreeGroup.test.tsx`, `tests/renderer/components/session-status-ui.test.tsx`, `tests/renderer/screens/workspace/WorkspaceScreen.test.tsx:980`

**Interfaces (produces):**

```ts
export interface SessionListRow {
  key: string;            // sessionId, conversationId, or `external:<id>`
  testId: string;         // `tree-session-<key>` or `tree-external-session-<id>`
  label: string;
  harness: ChannelId;
  state: SessionRowState;
  live: SessionSnapshot | null;
  external: ExternalSession | null;
  history: SessionHistoryEntry | null;
  sortAt: number;
  waitingSince: number | null;
  idleSince: number | null;
  workingSince: number | null;
}
export function buildSessionRows(input: {
  live: readonly SessionSnapshot[];        // already scoped by liveInScope
  external: readonly ExternalSession[];    // closed ones are dropped here
  history: readonly SessionHistoryEntry[];
}): SessionListRow[];
export function countRows(input: { rows: readonly SessionListRow[]; history: readonly SessionHistoryEntry[]; liveCount: number; historyTotal: number }): Record<SessionFilter, number>;
/** Index of the first closed row when live rows precede it; null when either kind is missing. */
export function closedDividerIndex(rows: readonly SessionListRow[]): number | null;
export function closedDividerLabel(scope: HistoryScope, workspaces: readonly Workspace[] | undefined): string;
// moved unchanged from SessionsTreeGroup.tsx: liveInScope, currentScopeId, scopeNameOf
```

`SessionsTreeGroup` and `ControlPanelContent` gain `footerScope?: HistoryScope` (default: the list's scope).

- [ ] **Step 1: Write the failing unit tests** in `session-rows.test.ts`. Move the `liveInScope` tests there too.

```ts
it('sorts external and app sessions together by state', () => {
  // app: idle 'a', working 'b'; external: needs-input 'x', idle 'y' (older than 'a'); history: 'old'
  expect(rows.map((r) => r.key)).toEqual(['external:x', 'b', 'a', 'external:y', 'old']);
});
it('drops a closed external session and lists its transcript once, as history', () => {
  // external { id: 'c1', closed: true } and a history entry 'c1'
  expect(rows.map((r) => [r.key, r.state])).toEqual([['c1', 'exited']]);
});
it('drops a closed external session that has no transcript', () => expect(rows).toEqual([]));
it('lists a running external session once when its transcript is in the history', () => {
  expect(rows.map((r) => r.key)).toEqual(['external:c1']);
});
it('does not count a running external session as closed', () => {
  // live external 'c1' with a transcript, one past entry 'old', historyTotal: 2
  expect(counts).toMatchObject({ idle: 1, exited: 1 });
});
it('places the divider before the first closed row, only when both kinds are present', () => {
  expect(closedDividerIndex([idle, closed])).toBe(1);
  expect(closedDividerIndex([closed])).toBeNull();
  expect(closedDividerIndex([idle])).toBeNull();
});
it('names the scope in the divider', () => {
  expect(closedDividerLabel({ kind: 'workspace', workspaceId: 'acme' }, workspaces)).toBe('Fechadas em acme-api');
  expect(closedDividerLabel({ kind: 'personal' }, workspaces)).toBe('Fechadas no Início');
  expect(closedDividerLabel({ kind: 'workspace', workspaceId: 'acme' }, undefined)).toBe('Fechadas');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/renderer/lib/session-rows.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `session-rows.ts`.** Start from today's `mergeRows` and sort once with `compareRows`. External: `sortAt = lastEventAt`, label `title ?? history title ?? UNTITLED_LABEL`. `countRows` keeps today's gap formula and also subtracts the transcripts claimed by running external rows.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Write the failing component tests** in `SessionsTreeGroup.test.tsx`.

```ts
it('draws the divider between live and closed rows, and none under the Fechado chip');
// getByTestId('sessions-closed-divider') has text 'Fechadas em acme-api'; after the chip click, queryByTestId is null
it('reloads the history when an external session closes, so its transcript takes its place');
// externalSession.state goes from closed: false to closed: true; expect a second 'sessionHistory.list' call and row 'tree-session-conv-ext'
it('resumes a closed external session through its transcript');
// click 'tree-session-conv-ext' → call 'sessionHistory.resume' { conversationId: 'conv-ext' }
it('reads the footer from footerScope');
// scope personal, footerScope all → 'sessionHistory.stats' called with scope { kind: 'all' }
```

In `WorkspaceScreen.test.tsx:980`, rename the Início test to "lists every running session but only its own closed ones" and expect `sessionHistory.list` with `scope: { kind: 'personal' }`.

- [ ] **Step 6: Wire the list.** Render `buildSessionRows` in one map; external rows keep today's subtitle and "Assumir aqui" button until Task 2. The divider is 11px `text.secondary` with a top border. Delete `ExternalSessionRows` and port its tests to `SessionsTreeGroup.test.tsx`, except "motivo desconhecido", which goes. When an external id leaves the running set, invalidate `['session-history']` and `['session-history-stats']`. At Início pass `sessionsScope={{ kind: 'personal' }}` and `footerScope={{ kind: 'all' }}`.
- [ ] **Step 7: Run** `npm run typecheck && npm run lint && npx vitest run`. Expected: green.

### Task 2: One-line card with the ⋯ menu

**Files:**
- Create: `src/renderer/lib/session-row-text.ts`, `tests/renderer/lib/session-row-text.test.ts`
- Modify: `SessionRow.tsx`, `SessionsTreeGroup.tsx`, `RowContextMenu.tsx`, `review/ReviewRowEntry.tsx` (label only), `src/renderer/lib/session-attention.ts`
- Test: `SessionRow.test.tsx`, `SessionsTreeGroup.test.tsx`, `WorkspaceScreen.test.tsx`, new `tests/renderer/components/workspace/RowContextMenu.test.tsx`

**Interfaces:**
- Consumes: `SessionListRow` from Task 1.
- Produces:

```ts
// session-attention.ts
export function attentionKindLabel(attention: SessionAttention | undefined): 'Permissão' | 'Pergunta' | 'Revisão';
// session-row-text.ts (rateLimitText moves here from SessionRow.tsx)
export function rowTime(row: SessionListRow, now: number): string;
export function rowDetails(row: SessionListRow, now: number): string[];
// RowContextMenu.tsx
interface RowContextMenuProps { details?: readonly string[] }   // plus the existing props
interface RowContextMenuAction { disabled?: boolean }           // plus the existing fields
// SessionRow.tsx
export interface SessionRowProps {
  testId: string; label: string; harness: ChannelId; state: SessionRowState;
  note?: string;                    // workspace name, or 'externa'
  estimated?: boolean; startingUp?: boolean; selected?: boolean;
  attention?: SessionAttention; pendingReviews?: number; onOpenReview?: () => void;
  time: string;
  details: readonly string[];
  actions: readonly RowContextMenuAction[];
  onOpen: () => void;
}
```

- [ ] **Step 1: Write the failing text tests.** `rowTime` returns today's strings: elapsed for working, "há 5min" for idle, `formatWhen` for closed, `''` for needs-input. `rowDetails`:

```ts
expect(rowDetails(working)).toEqual(['Edit CartService.ts', 'opus-5-6 · $1.20 · contexto 45%']);
expect(rowDetails(workingNoTranscript)).toEqual(['Iniciando…']);
expect(rowDetails(needsInput)).toEqual(['Espera por você há 4min', 'opus-5-6 · $0.84 · contexto 62%']);
expect(rowDetails(idleRateLimited)).toEqual(['Parada há 5min', 'Limite de uso · volta em 14 min', 'opus-5-6 · $0.31']);
expect(rowDetails(closed)).toEqual(['10:05 · durou 12min', 'opus-5-6 · $0.47']);
expect(rowDetails(externalIdle)).toEqual(['iTerm2 · infra', 'Parada há 5min']);
expect(rowDetails(unpriced)).toEqual(['10:05 · durou 12min', 'gpt-5']);
// a running session of another workspace has no history entry here: model and cost come from live.metrics
expect(rowDetails(foreignIdle)).toEqual(['Parada há 5min', 'opus-5-6 · $0.31 · contexto 45%']);
```

- [ ] **Step 2: Run** `npx vitest run tests/renderer/lib/session-row-text.test.ts`. Expected: FAIL. **Implement** both functions, preferring `history` over `live.metrics` for model and cost. Run again. Expected: PASS.
- [ ] **Step 3: Write the failing menu tests** in `RowContextMenu.test.tsx`.

```ts
it('shows the details above the actions and never focuses them');
// first focused element is the first menuitem; 'row-context-menu-details' has no role menuitem
it('opens with details only when there are no actions, and Escape closes it');
it('does not run a disabled action');            // aria-disabled="true"
it('anchors to the button when opened from the keyboard');
// a click with detail 0 → anchorPosition is the button's getBoundingClientRect left/bottom, not 0,0
```

- [ ] **Step 4: Implement the menu changes.** Details are one `ListSubheader` (`disableSticky`, 11px, one line each) followed by a `Divider` when there are actions. Keyboard anchoring lives in `useRowContextMenu`, so Customizações gains it too.
- [ ] **Step 5: Rewrite `SessionRow.test.tsx`.**

```ts
it.each([
  ['permission', 'Permissão'], ['question', 'Pergunta'], ['review', 'Revisão'],
])('shows only the %s pill on the right in Pergunta', ...);      // 'row-reason' text; no 'row-time'
it.each(['working', 'idle', 'exited'])('shows the time on the right when %s', ...); // 'row-time'; no 'row-reason'
it('shows the note after the title', ...);                       // 'row-note' text 'site'
it('draws no model, cost or context', ...);                      // no 'row-cost', no 'row-context'
it('opens the same menu from the ⋯ and from a right-click', ...); // 'row-actions-row-btn'
it('keeps the Revisão pill clickable beside the ⋯', ...);         // click 'row-review' → onOpenReview once, onOpen not called
it('does not nest a button inside the row button', ...);         // the ⋯ is not contained by getByTestId('row')
```

- [ ] **Step 6: Implement the card.** A wrapper holds the hover state and `onContextMenu`; inside it, the `<button data-testid={testId}>` spans the full width and the ⋯ is an absolutely positioned sibling over its right end. On wrapper hover, focus-within or open menu, the ⋯ gets `opacity: 1` and the time or reason pill `visibility: hidden`, so nothing moves. The right slot is at least 22px wide; the Revisão pill keeps 26px free beside it. Fixed height 34px, and the same for the skeletons. Keep the left bar, tint, dimming, `aria-current` and `ChannelStateMark`.
- [ ] **Step 7: Build the actions in `SessionsTreeGroup`.** Keys `stop` ("Encerrar", `Square`), `remove` ("Apagar", `Trash2`, `danger`), `assume` ("Assumir aqui", `disabled: !canAssumeExternal(external)`); history-only rows pass `[]`. `note` is `'externa'` for external rows, else `scopeNameOf`. Tests: one case per row of the spec's action table, plus "Assumir aqui" disabled while working and while asking. Replace every `tree-session-stop-*`, `tree-session-remove-*` and `external-assume-*` click in the unit tests with the ⋯ and its menu item, and move the row's cost, model and "Iniciando…" assertions to the menu.
- [ ] **Step 8: Run** `npm run typecheck && npm run lint && npx vitest run`. Expected: green.

### Task 3: The undoable close

**Files:**
- Create: `src/renderer/hooks/use-undoable-session-close.ts`, `tests/renderer/hooks/use-undoable-session-close.test.ts`
- Modify: `src/renderer/components/Toast.tsx`

**Interfaces (produces):**

```ts
export const sessionTabId = (sessionId: string): string => `session:${sessionId}`;
export interface UndoableSessionClose {
  request(req: { sessionIds: readonly string[]; message: string; onUndo?: () => void }): void;
  /** Brings one session back. False when it was not pending. */
  undo(sessionId: string): boolean;
  /** `/clear` swapped the session: the pending close follows it. False when `oldId` was not pending. */
  replace(oldId: string, newId: string): boolean;
  /** Carries out everything pending now; resolves when the kills have been answered. */
  flush(): Promise<void>;
  toast: ToastMessage | null;
  dismissToast(): void;
}
export function useUndoableSessionClose(): UndoableSessionClose;
// ToastMessage gains: sticky?: boolean — no auto-hide and no click-away; its owner clears it.
```

- [ ] **Step 1: Write the failing tests** (fake timers, following `use-undoable-delete.test.ts`).

```ts
it('conceals the tab at once and kills only after 6 s');
// isDeletePending('session:s1') true; no 'session.kill' at 5900 ms; one call { sessionId: 's1' } at 6000 ms
it('undo before the window ends never kills');
it('undo of one session in a batch still ends the others');
it('refetches the sessions before the row stops reading closed');
// order: 'session.kill' → sessions query refetched → onDeleted(['session:s1']) → isDeletePending false
it('keeps the toast for the whole window, even after clicking elsewhere, and clears it at the end');
it('a second close gets its own full window and toast');
it('brings the tab back with an error toast when the kill fails');
// 'Não foi possível encerrar a sessão: boom'; onDeleted not called; isDeletePending false
it('replace moves the pending close to the new id');
// after 6 s: kill { sessionId: 'new' }, and never 'old'
it('flush and unmount kill what is pending, once');
```

- [ ] **Step 2: Run** `npx vitest run tests/renderer/hooks/use-undoable-session-close.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** One timer per request over a mutable set of ids. Use `markDeletePending` and `announceDeleted` from `pending-delete-store.ts` and `UNDO_DELETE_WINDOW_MS` from `use-undoable-delete.ts`. After the kill, await the `sessionsQueryKey` invalidation, then announce, then unmark; also invalidate the two history keys.
- [ ] **Step 4: Run it again.** Expected: PASS. Then `npm run typecheck && npm run lint && npx vitest run`, green.

### Task 4: Closing a tab ends the session

**Files:**
- Modify: `WorkspaceScreen.tsx` (openSessionTab 433, onSessionReplaced 494, save effect 743, removeTab 808, closeMany 820, closeAllTabs 891, closeTab 901, resetTabs 917, quit guard 948, removeSessionTab 1160, session tab 1608, tabMenu 1813), `SessionsTreeGroup.tsx`, `src/renderer/lib/session-rows.ts`, `src/renderer/components/workspace/workbench-tab.ts:20` (comment)
- Test: `WorkspaceScreen.test.tsx`, `SessionsTreeGroup.test.tsx`, `session-rows.test.ts`

**Interfaces:**
- Consumes: `useUndoableSessionClose` and `sessionTabId` (Task 3), `usePendingDeletes` (existing).
- Produces, in `session-rows.ts`:

```ts
/** Sessions in their undo window read as closed just now. Apply before `liveInScope`. */
export function applyClosing(live: readonly SessionSnapshot[], pending: ReadonlySet<string>): SessionSnapshot[];
// SessionListRow gains `closing: boolean`; buildSessionRows gains `pending: ReadonlySet<string>`
```

- [ ] **Step 1: Write the failing list tests.**

```ts
it('reads a closing session as Fechado, first among the closed rows');
it('hides a closing session of another scope');
it('clicking a closing row calls onOpen and does not resume');   // no 'session.resume'
it('offers no action on a closing row');                         // details start with 'Encerrando…'
```

- [ ] **Step 2: Implement the list side.** `applyClosing` sets `status: 'exited'` and `endedAt: Number.MAX_SAFE_INTEGER`, which is used for sorting only. Run the tests. Expected: PASS.
- [ ] **Step 3: Write the failing Workbench tests** in `WorkspaceScreen.test.tsx`. Replace the "Minimizar" test (line 1181).

```ts
it('labels the close action "Fechar" for a running session');
it.each(['×', '⌘W', 'Fechar in the tab menu'])('%s ends a running session after the undo window', ...);
it('Desfazer brings the tab back, in front, with no kill');
it('opening the session from its row is the same as Desfazer');
it('names the scope of a session from elsewhere');   // 'Sessão encerrada em site'; 'Sessão encerrada no Início'
it('Fechar outras ends several with one toast');     // '3 sessões encerradas'
it('Fechar salvas leaves running sessions open');
it('ends a session session.list does not know yet');
it('only closes the tab of an ended or external session');           // no 'session.kill', no toast
it('Apagar from the list closes the tab without a second close');    // no 'session.kill'
it('closing another tab meanwhile never focuses the hidden one');
it('Fechar outras during the window kills the pending session once');
it('going to Início ends the pending session and no other');
it('does not save a closing session among the open editors');        // last 'openEditors.save' lacks it
it('confirmQuit ends the pending session before resolving');
it('/clear during the window ends the fresh session, with no tab for it');
```

- [ ] **Step 4: Implement one close path.** `closeTab`, `closeMany` and `closeAllTabs` settle unsaved work as today, then call:

```ts
/** Running sessions go through the undo window; every other tab leaves now. Concealed tabs are ignored. */
const dropTabs = (targets: readonly OpenTab[]): void
```

  - A session counts as ended only when `session.list` says `exited`; an unknown one is running.
  - `onDeletePending` moves focus to the overview, so set the next active tab after calling `request`. The next tab is what each path picks today, skipping concealed tabs. `removeTab` needs the same skip.
  - `onUndo` puts the tab that was in front back in front, if it was one of the closed sessions.
  - `removeSessionTab` calls `removeTab` directly, not `closeTab`.
  - `openSessionTab` calls `undo(session.sessionId)` first. That covers rows, palette, overview and notifications.
  - `onSessionReplaced` calls `replace(old, new)` before it swaps the tab.
  - The save effect leaves out concealed tabs and depends on the pending set.
  - `resetTabs` awaits `flush()` after its last question; the quit guard awaits it once `settleDirtyTabs` returns true.
  - Extract the scope name in `withOrigin` into `sessionOrigin(tab): string | null` and reuse it for the toast.
  - Render `<Toast toast={sessionClose.toast} onDismiss={sessionClose.dismissToast} />` beside the existing one. Remove `closeLabel` from session tabs ("Fechar" is the default) and the comments that describe minimizing.

- [ ] **Step 5: Run** `npm run typecheck && npm run lint && npx vitest run`. Expected: green, and `grep -rn "Minimizar" src/renderer tests` finds nothing.

### Task 5: E2E, docs and the running app

**Files:**
- Create: `e2e/product/sessions/order-and-close.spec.ts`, `e2e/fixtures/external-hooks.ts`, `e2e/fixtures/session-row.ts`
- Modify: `e2e/product/sessions/{list,workbench,review-edits}.spec.ts`, `e2e/technical/sessions/external-sessions.spec.ts`, `docs/product/sessions/how-to/{start-and-manage-sessions,watch-external-sessions}.md`, `docs/product/sessions/reference/read-session-state.md`

**Interfaces (produces):**

```ts
// external-hooks.ts, extracted from external-sessions.spec.ts
export function installedHooks(home: string): Record<string, string>;
export function fireHook(home: string, hooks: Record<string, string>, event: string, sessionId: string, extra?: Record<string, unknown>): void;
// session-row.ts
export function rowAction(page: Page, sessionId: string, action: 'stop' | 'remove'): Promise<void>; // hover, ⋯, item
```

- [ ] **Step 1: Move the existing specs to `rowAction`** and rewrite the two that assert minimizing: `list.spec.ts:133` becomes "Closing a running session's tab ends it, and Desfazer keeps the same process", `workbench.spec.ts:97` becomes "Encerrar keeps the tab open on the ended session".
- [ ] **Step 2: Write `order-and-close.spec.ts`** with `useSessionsApp()` (acme-api and beta-web). Every session gets a first prompt as its title, and the one being driven is the selected one.

```ts
test('Lists Pergunta, Trabalhando and Ocioso in that order across two workspaces and an outside terminal');
test("A closed session of another workspace is absent, and listed after switching to its own");
test('Início lists its own closed sessions, not those of the workspaces');
test('An outside conversation that ends becomes a closed row, and clicking it resumes it here');
test('Desfazer brings the tab back on the same process');  // terminal output from before the close is still there
test('Fechar outras ends several sessions with one toast');
test('Fechar salvas leaves running sessions open');
test('Going to Início keeps sessions running, and carries out a close still in its window');
test('Hovering a row shows the ⋯ with its one action, and the row keeps its height in every state');
// boundingBox().height is equal for working, needs-input, idle and closed, hovered and not
```

- [ ] **Step 3: Run** `npm run build && npx playwright test e2e/product/sessions e2e/technical/sessions e2e/technical/workspaces`. Expected: all pass. If Electron does not launch, `pkill -f ai-companion-e2e-userdata` first.
- [ ] **Step 4: Update the three docs.**
  - `start-and-manage-sessions.md`: closing a tab ends the session, the 6 s undo, that it keeps spending until then, what each bulk close does, the ⋯ menu, the divider.
  - `watch-external-sessions.md`: "externa" note, click to observe, Assumir aqui in the ⋯, closed ones listed only through their transcript. Drop "motivo desconhecido".
  - `read-session-state.md`: the one-line card, and what moved to the menu.
- [ ] **Step 5: Check in the running app** (`npm run dev`), light and dark: card in the four states, hover, menu, divider, toast, keyboard focus on the ⋯. Report anything not checked.
- [ ] **Step 6: Final gate.** `npm run lint && npm run typecheck && npm test`. Expected: green, coverage thresholds met. Leave the working tree uncommitted for review.
