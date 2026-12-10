# Account, Browser Profiles, Browser at Início and DevTools — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One general account with browser profiles chosen per tab (logins persist across restarts), the browser usable at Início, and DevTools docked right of the page — following the approved mockups.

**Architecture:** Account and profiles live in `Settings`; an `AccountService` manages them over the settings service and the browser port. The `EmbeddedBrowserAdapter` maps `profileId → partition` through a resolver injected by `src/main/index.ts` and never reads settings. Profile change recreates only that tab's `WebContentsView`; DevTools is a second untouched `WebContentsView` bound with `setDevToolsWebContents`.

**Tech Stack:** Electron `WebContentsView` / `session` / `cookies`, React + MUI, react-query, Vitest (node + jsdom), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-09-browser-accounts-devtools-design.md` (read it first; §4 is normative).

**Mockups (the UI must match them; they are git-ignored under `.superpowers/brainstorm/2778-1796861441/content/`):**
- `account-channels-profiles-v8.html` — Config › Contas (Conta, Canais conectados "em breve", Perfis do navegador) and the rail avatar.
- `profile-saved-sites-v9.html` — "Sites salvos" per profile, expandable rows, Remover / Remover todos. **It still shows a "última vez" column: do not build it** (Electron cookies carry no such date; spec §4.2b).
- `browser-account-per-tab-v4.html` — per-tab coloured dot, profile pill in the address bar, "Gerenciar perfis…", DevTools docked right.
Open them in a browser before each UI task. Tokens come from `src/renderer/tokens.ts`; no new colours outside a fixed palette constant.

## Global Constraints

- **Never commit.** The user makes a single commit from the working tree; this plan has no commit steps.
- UI strings pt-BR, sentence case; code, comments, test names, identifiers English.
- Imports use `.js` extensions; strict TS (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- Hexagonal: services depend on ports; `electron` only in `infrastructure/`. The adapter never reads settings.
- Padrão profile: id `default`, name "Padrão", always present, undeletable, maps to Electron's default session (no `partition`), so existing cookies keep working — no data migration. Other profiles: `partition: 'persist:profile-<uuid>'`; ids are random UUIDs, never derived from the name.
- Lists expose hosts and counts only — **never cookie names or values** across IPC.
- Prefer undo toast over confirmation dialogs; the one exception is deleting a profile, which states how many open tabs it closes.
- Release gate: `npm run lint`, `npm run typecheck`, `npm test` green. E2E: `npm run build` first; `pkill -f ai-companion-e2e-userdata` if a stale Electron blocks launch; stubs must look real; no pile of "Untitled".
- Report at the end what was not verified in the running app (visual look, dark theme, real login persistence on a real site, real `claude` session driving a page).

## Review Focus

Behaviours the spec implies but no task's happy path covers; each has a test in the owning task.
1. Deleting a profile that has open tabs: manual tabs close, a **session** tab (cannot close) is recreated on Padrão (my call), `newTabProfileId` falls back to `default`.
2. `removeSite` host normalisation: leading dot (`.github.com`), `www.`, `localhost`, IPv4, host with port; removing one site must not touch another (`github.com` vs `notgithub.com`).
3. `setTabProfile` to the same profile is a no-op; to an unknown/deleted profile fails with `validation`; the recreated tab keeps its URL and `tabId`, and a session tab keeps its MCP config.
4. Profile names: trimmed, empty rejected, duplicates (case-insensitive) rejected, very long names truncated in the UI but stored whole up to 40 chars (reject longer).
5. A settings.json from before this change (no `account`/`profiles`) loads without error and gains the defaults; DevTools width restored from storage is clamped to the window.

---

### Task 1: Shared model, settings fields, defaults and validation

**Files:**
- Create: `src/shared/account.ts`
- Modify: `src/shared/settings.ts` (`Settings`, `getDefaults`), `src/main/application/services/settings-service.ts` (`SETTINGS_FIELDS`, `assertValidSettings`, `stripLegacyFields`/load backfill, constructor option)
- Test: `tests/shared/account.test.ts`, `tests/main/application/services/settings-service.test.ts` (extend)

**Interfaces:**
- Produces (`src/shared/account.ts`):
  - `interface Account { name: string; email?: string; color: string }`
  - `interface Profile { id: string; name: string }`
  - `const DEFAULT_PROFILE_ID = 'default'`; `const DEFAULT_PROFILE: Profile`
  - `const PROFILE_COLORS: readonly string[]` (fixed palette, from tokens) and `profileColor(profiles: readonly Profile[], profileId: string): string` (palette by index, wraps)
  - `const ACCOUNT_COLORS: readonly string[]`; `accountInitials(account: Account): string` (up to 2 letters; `'?'` for blank)
  - `const PROFILE_NAME_MAX = 40`; `validateProfileName(name: string, existing: readonly Profile[], selfId?: string): string` returns the trimmed name or throws `Error('…')` with a pt-BR message (empty, too long, duplicate case-insensitive)
- `Settings` gains `account: Account`, `profiles: Profile[]`, `newTabProfileId: string`. `getDefaults()` returns `account { name: '', color: ACCOUNT_COLORS[0] }`, `profiles [DEFAULT_PROFILE]`, `newTabProfileId 'default'`.
- `SettingsService` accepts an optional `defaultAccountName?: string` (wired in Task 4 from `os.userInfo().username`) used when the stored/default account name is empty.

- [ ] **Step 1: Write failing tests** — `accountInitials({name:'Odenir Gomes'})==='OG'`, `'odenir'→'O'`, `''→'?'`; `validateProfileName('  Trabalho ',[],undefined)==='Trabalho'`; rejects `''`, 41 chars, `'trabalho'` when `Trabalho` exists, accepts renaming a profile to its own name via `selfId`; `profileColor` wraps past palette length. Settings-service: loading a file with no `account`/`profiles` yields `profiles[0].id==='default'`, `newTabProfileId==='default'`, account name = injected default; saving `profiles` without `default`, with duplicate ids, or a `newTabProfileId` not in `profiles` throws `DomainError('validation')`; unknown field still rejected.
- [ ] **Step 2: Run** `npx vitest run tests/shared/account.test.ts tests/main/application/services/settings-service.test.ts` — expect FAIL (module/fields missing).
- [ ] **Step 3: Implement** the types/helpers above; add the three keys to `SETTINGS_FIELDS`; validate shape (`account.name` string, `email` optional string, `color` string; each profile `{id,name}` strings; `default` present exactly once; ids unique; `newTabProfileId` ∈ ids); backfill missing keys on load (same place `stripLegacyFields` runs). `deepMerge` treats arrays as replace — `profiles` patches replace the whole array.
- [ ] **Step 4: Run** the two files plus `npm run typecheck` — expect PASS.

### Task 2: Browser port and adapter — profile per tab, sites, DevTools primitives

**Files:**
- Modify: `src/main/application/ports/embedded-browser-port.ts`, `src/main/infrastructure/browser/embedded-browser-adapter.ts`, `src/main/application/services/__fixtures__/fake-embedded-browser-port.ts`
- Test: `tests/main/infrastructure/browser/embedded-browser-adapter.test.ts` (extend the electron mock with `session`/`cookies`)

**Interfaces:**
- Consumes: Task 1's `DEFAULT_PROFILE_ID`.
- Produces (port): 
  - `EmbeddedBrowserTabInfo` gains `profileId: string`.
  - `create(sessionId: string, profileId?: string)`, `openTab(url?: string, profileId?: string)` — profile defaults to the adapter's `getNewTabProfileId()`.
  - `setTabProfile(tabId: string, profileId: string): Promise<void>`
  - `closeTabsOfProfile(profileId: string): Promise<{ closed: number; moved: number }>` — manual tabs closed, session tabs recreated on `default`.
  - `countTabsOfProfile(profileId: string): number`
  - `listSites(profileId: string): Promise<SavedSite[]>`; `removeSite(profileId: string, site: string): Promise<void>`; `clearSites(profileId: string): Promise<void>`; `clearProfileData(profileId: string): Promise<void>` (same effect as `clearSites`, used on delete)
  - `toggleDevTools(tabId: string, open: boolean): Promise<{ open: boolean }>`; `setDevToolsBounds(tabId: string, bounds: EmbeddedBrowserBounds): void`
  - `interface SavedSite { site: string; cookieCount: number }`
- Adapter options gain `profilePartition: (profileId: string) => string | undefined` (`undefined` = default session) and `getNewTabProfileId: () => string`.

- [ ] **Step 1: Write failing tests** (mock `electron`'s `WebContentsView` to record constructor `webPreferences`, add `session.fromPartition` returning `{cookies:{get,remove}, clearStorageData}`):
  - `openTab(undefined,'work')` builds the view with `partition: 'persist:profile-<id>'`; profile `default` builds it with **no** `partition` key.
  - `setTabProfile(tab,'work')` removes the old view, creates a new one with the new partition, loads the previous `getURL()`, keeps the `tabId`; same profile → no new view; unknown id (resolver throws) rejects; a session tab keeps `mcpConfigPath` and `sessionId` in `list()`.
  - `list()` includes `profileId`.
  - `listSites`: cookies `{domain:'.github.com'}`, `{domain:'www.github.com'}`, `{domain:'github.com'}`, `{domain:'notgithub.com'}`, `{domain:'localhost'}` → `[{site:'github.com',cookieCount:3},{site:'localhost',cookieCount:1},{site:'notgithub.com',cookieCount:1}]` (sorted by site); result objects contain only `site` and `cookieCount`; app-own origins are filtered for the default profile (adapter option `isAppHost: (host: string) => boolean`).
  - `removeSite(p,'github.com')` calls `cookies.remove` for the three github cookies only (url built from `secure`/`domain`/`path`), and `clearStorageData({origin:'https://github.com'})` and `http://github.com`; `notgithub.com` cookie untouched.
  - `clearSites` calls `clearStorageData()` with no origin.
  - `closeTabsOfProfile('work')` closes manual tabs and recreates a session tab on `default`, returning counts.
  - `toggleDevTools(tab,true)` creates a second `WebContentsView`, calls `pageView.webContents.setDevToolsWebContents(devView.webContents)` **before** `openDevTools({mode:'detach'})`; `false` closes it and removes the view; closing/recreating the tab tears the DevTools view down first; `setDevToolsBounds` before open is a no-op.
- [ ] **Step 2: Run** `npx vitest run tests/main/infrastructure/browser` — expect FAIL.
- [ ] **Step 3: Implement.** `createView(url, profileId)` passes `partition` only when the resolver returns a string. `setTabProfile` reuses `createView` and swaps the entry in `tabs` (keep `tempDir`, `mcpConfigPath`). Site grouping: strip leading `.`, then a leading `www.`, lowercase. Use `cookies.get({})` once per call; `cookies.remove(url, name)` where `url = (secure?'https':'http') + '://' + host(with original domain, no leading dot) + path`. Store `devtools?: { view: WebContentsView; bounds }` on `Tab`. Update the fake port with call recorders for every new method.
- [ ] **Step 4: Run** the adapter tests and `npx vitest run tests/main/application` — expect PASS.

### Task 3: AccountService (account + profiles)

**Files:**
- Create: `src/main/application/services/account-service.ts`
- Test: `tests/main/application/services/account-service.test.ts`

**Interfaces:**
- Consumes: `SettingsService` (`load`, `merge`), `EmbeddedBrowserPort` (Task 2), `randomUUID` injected as `newId: () => string`.
- Produces: `class AccountService` with
  - `getAccount(): Promise<Account>`; `updateAccount(patch: { name?: string; email?: string | null; color?: string }): Promise<Account>` (`email: null` removes it; name trimmed, ≤ 60 chars)
  - `listProfiles(): Promise<{ profiles: Profile[]; newTabProfileId: string }>`
  - `createProfile(name: string): Promise<Profile>`; `renameProfile(id: string, name: string): Promise<Profile>` (not for `default`? — `default` **can** be renamed? No: keep "Padrão" fixed, reject with `validation`)
  - `deleteProfile(id: string): Promise<{ closedTabs: number }>` — rejects `default`; calls `closeTabsOfProfile`, then `clearProfileData`, then removes from settings; resets `newTabProfileId` to `default` if it pointed there
  - `setNewTabDefault(id: string): Promise<void>`
  - `countOpenTabs(id: string): number` (for the delete warning)

- [ ] **Step 1: Write failing tests** with a fake settings repo and `FakeEmbeddedBrowserPort`: create trims/validates (empty, duplicate, 41 chars → `validation`); rename rejects `default`; delete rejects `default`, calls close → clear → persist in that order, resets `newTabProfileId`; deleting an unknown id → `not_found`; `setNewTabDefault` unknown id → `not_found`; `updateAccount({email:null})` removes the key (exactOptionalPropertyTypes).
- [ ] **Step 2: Run** `npx vitest run tests/main/application/services/account-service.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** using `validateProfileName` from Task 1 and `DomainError(kind,…)`.
- [ ] **Step 4: Run** the file — expect PASS.

### Task 4: IPC handlers, composition root, manual tabs survive scope switches

**Files:**
- Create: `src/main/ipc/account-handlers.ts`
- Modify: `src/main/ipc/browser-handlers.ts`, `src/main/ipc/registry.ts` (deps + spread), `src/main/index.ts` (adapter options, `AccountService`, drop `closeManualTabs()` at line ~809), `src/main/application/ports/embedded-browser-port.ts` (remove nothing: `closeManualTabs` stays for app quit paths if used elsewhere — otherwise delete it and its fake)
- Test: `tests/main/ipc/account-handlers.test.ts`, `tests/main/ipc/browser-handlers.test.ts` (extend)

**Interfaces:**
- Produces IPC (documented in `ipc-contract.md`, Task 9): `account.get`, `account.update {name?,email?,color?}`; `profile.list`, `profile.create {name}`, `profile.rename {id,name}`, `profile.delete {id}` → `{closedTabs}`, `profile.setNewTabDefault {id}`, `profile.listSites {profileId}` → `SavedSite[]`, `profile.removeSite {profileId,site}`, `profile.clearSites {profileId}`, `profile.countTabs {id}` → `number`; `browser.openTab {url?, profileId?}`, `browser.setTabProfile {tabId, profileId}`, `browser.toggleDevTools {tabId, open}` → `{open}`, `browser.setDevToolsBounds {tabId, bounds}`.
- `browser.list` result items carry `profileId`.

- [ ] **Step 1: Write failing tests**: each method validates raw params with `_validators.ts` helpers (missing `profileId` → `validation`; `email` must be string or null); `browser.openTab` forwards `profileId`; `browser.setBounds` unchanged.
- [ ] **Step 2: Run** `npx vitest run tests/main/ipc` — expect FAIL.
- [ ] **Step 3: Implement** handlers (`buildAccountHandlers(accountService, embeddedBrowser)`); in `index.ts` pass `profilePartition: id => id === DEFAULT_PROFILE_ID ? undefined : \`persist:profile-${id}\`` (reject ids not present in settings by reading the cached `profiles` list that `AccountService` exposes — resolver must throw for unknown ids), `getNewTabProfileId`, `isAppHost`, and `defaultAccountName: os.userInfo().username` to `SettingsService`; remove the `closeManualTabs()` call in `activate`.
- [ ] **Step 4: Run** `npx vitest run tests/main` and `npm run typecheck` — expect PASS.

### Task 5: DevTools × Playwright MCP verification (gate for Task 8's DevTools UI)

**Files:**
- Create: `e2e/technical/browser/devtools-playwright.spec.ts` (the permanent regression test if it passes)
- Modify: `docs/superpowers/specs/2026-12-09-browser-accounts-devtools-design.md` §4.4 (record the outcome)

- [ ] **Step 1: Write the e2e** — launch the built app, enable the browser on a stub session so a session tab exists, call `toggleDevTools(tabId,true)` through the test bridge, connect `chromium.connectOverCDP('http://127.0.0.1:<EMBEDDED_BROWSER_CDP_PORT>')`, find the page target, `page.evaluate(() => document.title)` and `page.goto('data:text/html,<title>ok</title>')`, assert both succeed while DevTools is open and that closing DevTools leaves the page controllable.
- [ ] **Step 2: Run** `npm run build && npx playwright test e2e/technical/browser/devtools-playwright.spec.ts` (use the project's e2e command if different).
- [ ] **Step 3: Decide.** PASS → keep as is. FAIL → make the adapter's `toggleDevTools` return `{ open: false }` with reason `'session-tab'` for session tabs, hide the `</>` button for session tabs in Task 8, note it in the spec and the how-to. Record which in the spec.

### Task 6: Renderer data layer for account and profiles

**Files:**
- Create: `src/renderer/hooks/use-account.ts`, `src/renderer/hooks/use-profiles.ts`, `src/renderer/lib/devtools-width-store.ts`
- Modify: `src/renderer/lib/browser-tabs-store.ts` (`BrowserTab` gains `profileId`; `openManualTab(url?, profileId?)`; `setTabProfileId(tabId, profileId)` calling `browser.setTabProfile`; `reconcileBrowserTabs` carries `profileId`)
- Test: `tests/renderer/hooks/use-profiles.test.tsx`, `tests/renderer/lib/devtools-width-store.test.ts`, `tests/renderer/lib/browser-tabs-store.test.ts` (extend)

**Interfaces:**
- Produces: `useAccount()` → `{ account, update(patch) }`; `useProfiles()` → `{ profiles, newTabProfileId, create, rename, remove, setNewTabDefault }`, query keys `['account']`, `['profiles']`; `useSavedSites(profileId, enabled)` → `{ sites, remove(site), clearAll }`; `devtoolsWidth` store: `getDevToolsWidth(): number`, `setDevToolsWidth(px: number): void`, `clampDevToolsWidth(px: number, containerWidth: number): number` (min 280, max 70% of container), persisted in `localStorage` key `air.devtools.width`, default 420.

- [ ] **Step 1: Write failing tests**: `clampDevToolsWidth(100,1000)===280`, `(900,1000)===700`; a corrupt/NaN stored value falls back to 420; mutations invalidate the right query keys; `setTabProfileId` calls `browser.setTabProfile` and updates the tab's `profileId`.
- [ ] **Step 2: Run** `npx vitest run --project jsdom tests/renderer/hooks tests/renderer/lib` — expect FAIL.
- [ ] **Step 3: Implement** with `callIpc<T>` and the project's react-query client.
- [ ] **Step 4: Run** — expect PASS.

### Task 7: Config › Contas page and the rail avatar

**Files:**
- Create: `src/renderer/screens/config/AccountPage.tsx`, `src/renderer/screens/config/account/AccountBlock.tsx`, `ChannelsBlock.tsx`, `ProfilesBlock.tsx`, `SavedSitesList.tsx`, `src/renderer/components/shell/AccountAvatar.tsx`
- Modify: `src/renderer/screens/config/config-pages.ts` (new group or page `account`, label "Contas"), `ConfigPage.tsx` (`case 'account'`), the rail host (`src/renderer/components/workspace/ExplorerPanelContent.tsx` / `ExplorerRail.tsx`: avatar at the bottom of the rail calling `openConfig('account')`)
- Test: `tests/renderer/screens/config/AccountPage.test.tsx`, `tests/renderer/components/shell/AccountAvatar.test.tsx`

**Interfaces:** Consumes Task 6 hooks. Test ids: `config-page-account`, `account-name-input`, `account-email-input`, `account-color-<n>`, `profile-row-<id>`, `profile-new`, `profile-rename-<id>`, `profile-delete-<id>`, `profile-use-for-new-<id>`, `profile-sites-toggle-<id>`, `saved-site-<site>`, `saved-site-remove-<site>`, `saved-sites-clear-<id>`, `rail-account-avatar`.

- [ ] **Step 1: Write failing tests** following mockups v8/v9: Conta block shows avatar with initials + name + e-mail and an Editar mode saving via `account.update`; Canais block lists Claude and Cursor with "em breve" and the line "O login de cada ferramenta de IA vale para a conta inteira."; profiles table has a "novas abas" tag on the default-for-new-tabs profile, Padrão has no Renomear/Excluir; "Sites salvos" count expands to rows with address + cookie count (**no "última vez"**) and "Remover" / "Remover todos"; Remover shows an undo toast and calls `profile.removeSite` only when the toast expires or immediately with the removal hidden optimistically (follow the repo's existing undo-toast pattern, `Toast.tsx`); deleting a profile with N>0 open tabs shows "Fecha N abas abertas" before confirming; the one-sentence note says a site may store data without a login; avatar click opens Contas.
- [ ] **Step 2: Run** `npx vitest run --project jsdom tests/renderer/screens/config tests/renderer/components/shell` — expect FAIL.
- [ ] **Step 3: Implement** the blocks matching the mockup layout; one block per file to stay under ~150 lines each.
- [ ] **Step 4: Run** the same command and `npm run typecheck` — expect PASS.

### Task 8: BrowserPane — profile pill, tab dot, undo toast, DevTools dock

**Files:**
- Create: `src/renderer/components/browser/ProfilePill.tsx`, `src/renderer/components/browser/DevToolsDock.tsx`
- Modify: `src/renderer/components/BrowserPane.tsx` (split `browser-view-region` into page + DevTools region with `ResizeHandle orientation="vertical"`; `</>` button; ⌘⌥I and F12 when the pane is active; report `browser.setDevToolsBounds`), `src/renderer/screens/workspace/WorkspaceScreen.tsx` (~line 1242: coloured dot on the browser Workbench tab via `profileColor`)
- Test: `tests/renderer/components/BrowserPane.test.tsx` (extend), `tests/renderer/components/browser/ProfilePill.test.tsx`

**Interfaces:** Consumes Task 6 (`useProfiles`, `setTabProfileId`, `devtools-width-store`) and Task 2/4 IPC. Test ids: `browser-profile-pill`, `browser-profile-option-<id>`, `browser-manage-profiles`, `browser-devtools-toggle`, `browser-devtools-region`, `browser-devtools-divider`.

- [ ] **Step 1: Write failing tests**: pill shows the tab's profile name; choosing another profile calls `browser.setTabProfile` and shows the toast "Aba reaberta como <nome> · Desfazer" whose action switches back; "Gerenciar perfis…" calls `openConfig('account')`; toggle calls `browser.toggleDevTools` and shows the DevTools region; `setBounds` is reported for both regions (page width = container − devtools width − divider) and DevTools bounds are zeroed when closed; width drag is clamped and persisted; (if Task 5 failed) toggle hidden for a session tab.
- [ ] **Step 2: Run** `npx vitest run --project jsdom tests/renderer/components` — expect FAIL.
- [ ] **Step 3: Implement.** The DevTools region is an empty `Box` whose rect is reported to main (same `ResizeObserver` approach as the page region). After a profile change the pane re-reports bounds (the view is new, starts hidden).
- [ ] **Step 4: Run** — expect PASS.

### Task 9: Browser at Início, e2e, docs

**Files:**
- Modify: `src/renderer/components/workspace/ExplorerPanelContent.tsx` (at Início, add a "Navegador" rail item rendering `BrowserSection`), `src/renderer/screens/workspace/WorkspaceScreen.tsx` (`openBrowserWorkbenchTab` and tab restore must not assume an open workspace), `e2e/fixtures/shell-app.ts` (helpers if needed)
- Create: `e2e/product/browser/accounts-and-profiles.spec.ts`, `e2e/product/browser/browser-at-home.spec.ts`
- Docs: `docs/technical/architecture/reference/ipc-contract.md` (every new method + `browser.list` shape), `docs/technical/architecture/reference/architecture.md` (browser section: profiles, partitions, DevTools), a how-to `docs/product/browser/how-to/use-profiles-and-devtools.md` (profiles, side-by-side logins, Sites salvos, DevTools, page-state loss on profile change, the Task 5 outcome), the PRD note in `docs/product/about/explanation/prd.md`, and `docs/product/sessions/how-to/start-and-manage-sessions.md` if it describes the browser.
- Test: the two e2e specs above plus `tests/renderer/components/workspace/ExplorerPanelContent.test.tsx` (extend if present)

- [ ] **Step 1: Write the e2e specs** (read well to a human watching; stubs realistic): (a) at Início the "Navegador" rail item opens a tab and a page loads; (b) open a manual tab, switch to a workspace and back — the tab is still there; (c) in Config › Contas create profile "Pessoal", open two tabs on Padrão and Pessoal, set a cookie in each through a local test server, assert each sees only its own; relaunch the app (same user-data dir) and assert the cookie persists; (d) change a tab's profile — URL and Workbench tab kept, toast "Desfazer" restores; (e) Sites salvos lists the test server host, "Remover" removes it, the other profile keeps its site; (f) account edit shows initials in the rail avatar; (g) delete profile with an open tab warns "Fecha 1 aba aberta"; (h) DevTools toggle shows/hides the dock and the divider resizes it.
- [ ] **Step 2: Run** `npm run build && npx playwright test e2e/product/browser` — expect FAIL before the Início wiring, then implement the rail item and renderer fixes.
- [ ] **Step 3: Implement** the Início rail item and workspace-free tab opening; write the docs.
- [ ] **Step 4: Final gate:** `npm run lint && npm run typecheck && npm test && npm run build && npx playwright test e2e/product/browser e2e/technical/browser` — all green. Then write the "not verified in the running app" list for the user.

---

## Self-review

- **Spec coverage:** §4.1 → Tasks 1, 3, 4; §4.2 → Tasks 2, 6, 8; §4.2b → Tasks 2, 4, 7; §4.3 → Tasks 4, 9; §4.4 → Tasks 2, 5, 8; §4.5 → Tasks 7, 8 (mockups); §5 e2e and docs → Task 9. The Playwright-MCP verification gate is Task 5.
- **My calls to confirm while reviewing:** a session tab on a deleted profile is recreated on Padrão (manual tabs close); Padrão cannot be renamed; profile names ≤ 40 chars; account name seeded from `os.userInfo().username`; DevTools width default 420 px, min 280, max 70%.
- **Types:** `SavedSite`, `Profile`, `DEFAULT_PROFILE_ID`, `profileColor`, `setTabProfile`, `toggleDevTools`, `setDevToolsBounds` are named identically in Tasks 1–9.
