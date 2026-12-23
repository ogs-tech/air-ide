# Session order, card and tab close: design

Date: 2026-12-23 · Size: small change · Status: awaiting approval
Mockups: `2026-12-23-session-order-and-tab-close-mockup.html` (list: option B approved; its rows predate the new card) and
`2026-12-23-session-card-mockup.html` (card: option A approved; its hover icon is replaced by the ⋯) and
`2026-12-23-session-card-menu-mockup.html` (⋯ menu: option B approved, without duplicate actions)

## Intent

The author reviewed the sessions and Workbench journeys and set four rules:

1. Pergunta → Trabalhando → Ocioso are listed in that order, whatever workspace they belong to.
2. Fechado depends on the workspace: a closed session of another workspace never appears.
3. Closing a session's tab closes the session.
4. The session card is simpler, with its action behind a ⋯ on hover.

App sessions already follow 1 and 2. External sessions break both: `ExternalSessionRows` is sorted on its own and
drawn above every app row, with no scope filter. Rule 3 reverses today's "Minimizar".

## Goals

- One list, one order, for app and external sessions.
- Closed rows sit under a divider that names the scope: "Fechadas em acme-api", "Fechadas no Início".
- Closing a tab ends the session, with undo and no dialog.
- A one-line card whose height never changes with the state.

## Non-goals

- Order inside each state: longest waiting first in Pergunta, newest first elsewhere, as today.
- Histórico, terminals, and answering or ending external processes.

## Behaviour

### List

- Live external rows are merged with app rows and sorted by the same `compareRows`.
- The divider shows only when there are both live and closed rows on screen. With the Fechado chip on, there is no divider.
- The Fechado chip counts only the open scope.
- A closed external session is listed only through its transcript, like any past conversation. Clicking it resumes it
  in the app. With no transcript, or no known folder, it is not listed.

### Card

- One line: channel mark with its state badge, title, and one item on the right. That item is the reason pill in
  Pergunta ("Permissão", "Pergunta", "Revisão") and the time in every other state.
- A session of another workspace shows that workspace's name, muted, after the title.
- An external session is marked "externa" in the same place. An estimated state keeps its dashed indicator.
- On hover or keyboard focus, a ⋯ takes the place of the item on the right, on every row, with no layout shift. It opens
  a menu; right-click opens the same one. Reuse `RowMenuButton` and `RowContextMenu`, as Customizações does.
- The "Revisão" pill stays visible beside the ⋯, because clicking it opens the diff.
- The top of the menu shows what left the card: current tool or waiting time, model, cost, context, terminal and the
  rate-limit note, whichever apply. There is no tooltip for them.
- Below it, only actions a click does not already do. Clicking the row opens, resumes or observes the session.

| Row | Action in the menu |
|---|---|
| Running app session | Encerrar |
| Closed app session still in memory | Apagar |
| Closed, history only | none, details only |
| External | Assumir aqui, disabled while it is working or asking |

- The inline permission answer (opt-in) still expands below the row.

### Closing a session tab

- ×, ⌘W, Fechar outras, Fechar à direita and Fechar todas end the running sessions among the closed tabs. The label is
  always "Fechar".
- The tab disappears at once and a toast offers Desfazer for 6 s. The process is killed only when that window ends, so
  undo interrupts nothing. Until then the session keeps running and spending.
- During the window the row already reads Fechado, or is gone if it belongs to another scope. Clicking it is the same as
  Desfazer.
- Toast: "Sessão encerrada"; "Sessão encerrada em site" for another scope; "3 sessões encerradas" for a bulk close.
- Fechar salvas skips running sessions.
- Already ended sessions and external (Observar) tabs only close the tab.
- Switching workspace or going to Início ends nothing, even though tabs go away. A close still in its undo window is
  carried out at the switch. Quitting ends everything, as today.
- Encerrar and Apagar in the list, and `/clear`, are unchanged.

## Approaches

**Closed external sessions**

1. **Use the history row (picked by the author of this doc).** Drop closed externals from the external rows. History is
   already scoped by workspace in `SessionHistoryService.scopeMatcher`, so there is one scope rule. Cost: a closed
   external loses Observar and the "motivo desconhecido" note.
2. Add a `scopeId` to `ExternalSession` in main. Keeps Observar, but adds a second scope rule and an IPC change.
3. Match folders in the renderer. No IPC change, but duplicates the matcher where it can drift.

**Closing the tab**

1. **Delay the kill (picked by the author of this doc).** Undo is lossless and works for LM Studio, which cannot resume.
2. Kill at once and resume on undo. Stops spending immediately, but interrupts the turn and loses an LM Studio chat.

**Look:** B, chosen by the user, over A (one flat list), because the divider explains why only that part changes with
the workspace.

**Card:** A, chosen by the user, over B (a second line only in Pergunta and Trabalhando). B shows the current tool, but
its rows change height on every turn. Cost: session costs can no longer be compared at a glance in the list.

**Card action:** a ⋯ menu with details, chosen by the user, over a direct icon. Cost: Encerrar from the list takes two
clicks; closing the tab still takes one.

## Verification

- Unit: merged order with externals; closed externals excluded; chip counts; divider conditions; the card's right item, and
  the menu's details and action per state.
- E2E, with titled sessions and realistic transcripts:
  - order across two workspaces, including an external session;
  - a closed session of another workspace is absent, and present after switching to its own;
  - closing a tab ends the session; Desfazer brings the tab back on the same running process;
  - Fechar outras ends several with one toast; Fechar salvas leaves running sessions open;
  - going to Início keeps sessions running;
  - hovering a row shows the ⋯, its menu holds the one action, and the row keeps its height across states.
- Update the tests that read the model, cost or context off the row, or click its stop and trash icons.
- Rewrite the tests that assert "Minimizar": `list.spec.ts`, `workbench.spec.ts`, `WorkspaceScreen.test.tsx`.
- Update `start-and-manage-sessions.md`, `watch-external-sessions.md` and `read-session-state.md`.
- Check the card, the divider and the toast in the running app, in light and dark themes.

## Left to the builder

- Where the pending close lives. The existing `concealed` tab flag already hides a tab while keeping its content
  mounted, which is what undo needs.
- `onSessionRemoved` also goes through `closeTab`; it must not start a second close.
