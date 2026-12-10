# Account, Profiles, Browser at Início and DevTools — Design

- **Date:** 2026-12-09
- **Status:** Design decisions approved by the author in brainstorming (with mockups); this document pending author review.
- **Author:** Odenir Gomes (with Claude)
- **Scope:** (1) a single general **account** with several **profiles** inside it, managed in **Config › Contas**;
  (2) the embedded browser using a profile **per tab**, so site logins stay open across restarts;
  (3) the browser available at **Início** (Global scope); (4) **DevTools** docked to the right of the page.
  Extends `2026-09-19-embedded-session-browser-design.md`.

> Written in English to match the other specs; the brainstorming was in pt-BR. UI strings are pt-BR.

## 1. Intent

Keep the user's logins open across restarts and let several identities be logged into the same site at once
("Trabalho" and "Pessoal" side by side, one per tab). Make the browser usable from Início, and let the user inspect
a page (console, network, elements) without leaving the app.

The model is omnichannel on purpose: **one account** (the user themself: name, e-mail, avatar colour) owns the
**channel logins** (Claude, Cursor — a later iteration; shown now as "Canais conectados · em breve") and **many
browser profiles**. A profile is only a set of site logins/data for the embedded browser (a cookie jar); channel
logins belong to the account, **not** to a profile (author correction after the first mockups).

## 2. Goals, non-goals, anti-goals

**Goals**
- A login done once stays valid after quitting and reopening the app.
- One account, edited in **Config › Contas** (name, optional e-mail, avatar colour); an avatar with initials in the
  left rail opens that page.
- Create, rename and delete browser profiles in the same page; each browser tab uses one profile, chosen per tab;
  two profiles can be logged in side by side.
- See, per profile, the **sites saved** in it (address and cookie count; no "last used" — Electron exposes no such date) and remove one site or
  all of them without deleting the profile.
- Browser tabs (manual and session) are usable at Início.
- DevTools docked to the right of the page inside the browser tab, toggled per tab.

**Non-goals**
- Channel logins (Claude, Cursor) on the account — next iteration; multiple accounts; a backend, sign-in or sync.
- Telling real logins from tracking cookies, or showing which user is logged in on a site (not available from Electron).
- A global "active profile" that re-homes every tab; per-workspace profiles.
- A custom DevTools UI over CDP; importing cookies from the user's real browser; a password manager.

**Anti-goals**
- Changing a tab's profile silently losing its place: the tab reopens at its previous URL; no other tab changes.
- DevTools that breaks the agent's Playwright MCP connection to the same page.
- Existing logins vanishing on upgrade.

## 3. Approaches considered

*Cookie-jar scope* — A. one global active profile (first choice, **reversed by the author after seeing the
mockups**: a global switch recreates every tab and blocks side-by-side logins); **B. profile per tab (chosen)**;
C. per workspace (rejected: Início and workspaces would never share a login).

*Account vs profile* — a list of accounts (rejected by the author: the account is the person); profiles browser-only
and unrelated to the account (rejected: the channel iteration would need a new link); **one account owning profiles,
managed on one page (chosen)** over splitting management between Contas and Navegador › Perfis.

*DevTools* — detached window (rejected: not integrated); **docked, right (chosen)**; docked, bottom (offered, not
chosen); custom UI over CDP (rejected: far larger, worse than native).

## 4. Design

### 4.1 Account and profiles (data)
- `Account { name: string; email?: string; color: string }` and `Profile { id: string; name: string }` in
  `src/shared/` (new `account.ts`), persisted in `Settings` as `account`, `profiles: Profile[]`, `newTabProfileId`
  (the profile a new tab starts with). Settings validators and defaults updated; defaults seed the account name
  from the OS user name (editable) and the single "Padrão" profile.
- **"Padrão"** always exists and cannot be deleted. It maps to Electron's **default session** (no `partition`), so
  cookies already stored by the current app keep working — no migration. Other profiles map to
  `partition: 'persist:profile-<id>'` (Electron persists only `persist:`-prefixed partitions on disk; verified
  against Electron docs). Deleting a profile clears that partition (`session.fromPartition(...).clearStorageData()`)
  and closes its tabs; the page says so before deleting. Reassigns `newTabProfileId` to Padrão if it pointed there.
- New IPC (+ `ipc-contract.md`): `account.get`, `account.update`; `profile.list`, `.create`, `.rename`, `.delete`,
  `.setNewTabDefault`, `.listSites`, `.removeSite`, `.clearSites`; `browser.setTabProfile { tabId, profileId }`. Handlers validate with `_validators.ts`.
  Hexagonal rule: settings via the existing settings service; the adapter gets a `profilePartition(profileId)`
  resolver from `src/main/index.ts` and never reads settings.

### 4.2 Browser: profile per tab
- Each tab carries a `profileId` (`EmbeddedBrowserTabInfo` gains it; `openTab`/`create` accept it, default
  `newTabProfileId`). The partition is fixed at `WebContentsView` creation, so **changing one tab's profile
  recreates only that tab's view** in the new partition, navigated to its last URL, same `tabId` and Workbench
  tab. Feedback is an undo toast ("Aba reaberta como Pessoal · Desfazer"); no confirmation dialog (author
  preference). A session tab keeps `tabId = sessionId` and its MCP config, so the agent keeps working against the
  recreated view; page state (scroll, form input) of the old view is lost — stated in the how-to.
- A tab's profile is not persisted across app restarts (tabs themselves are not); the login is.

### 4.2b Saved sites per profile
- `profile.listSites { profileId }` → `{ site: string; cookieCount: number }[]`, built in the
  adapter from `session.cookies.get({})` of the profile's session, grouped by registrable host (leading dot and
  `www.` normalised). Only hosts and counts leave the main process — **never cookie names or values**. Electron's
  `Cookie` object has no creation/last-access date (only `expirationDate` for persistent cookies), so the mockup's
  "última vez" column is **dropped**.
- `profile.removeSite { profileId, site }` removes that host's cookies (`cookies.remove(url, name)` per cookie)
  and clears its storage (`clearStorageData({ origin })`, which takes `scheme://host:port` — the adapter clears
  the https and http origins of the host); `profile.clearSites` clears the whole partition without deleting the profile.
  Tabs on that profile are not reloaded automatically (the toast says "Recarregue a aba").
- Naming is deliberate: **"Sites salvos"**, not "logins" or "acessos". A site may store cookies without a login,
  and Electron cannot tell which. The page says so in one sentence. For Padrão (Electron's default session) the
  list may include entries from the app itself; the builder filters the app's own origins.

### 4.3 Browser at Início
- Today manual tabs are opened from the workspace rail's browser section and `closeManualTabs()` runs on every
  scope switch (`src/main/index.ts:809`). At Início the rail shows app destinations; a browser entry must be added
  so tabs can be opened and listed.
- **Author to confirm (Claude's call): manual tabs survive Início ↔ workspace switches** (drop `closeManualTabs()`
  from `activate`), because login state now belongs to the profile, not the scope. Session tabs already survive.
- The renderer must not assume an open workspace when opening a browser tab (`WorkspaceScreen`'s
  `openBrowserWorkbenchTab` path).

### 4.4 DevTools docked to the right
- `BrowserPane` splits its `browser-view-region` into page + DevTools (**right dock**, vertical draggable divider,
  width remembered app-wide, not per tab). Toggle: toolbar button `</>` + ⌘⌥I (F12).
- Main side: per tab, a second `WebContentsView` created **untouched** and handed to
  `pageView.webContents.setDevToolsWebContents(devtoolsView.webContents)`, then `openDevTools({ mode: 'detach' })`
  (Electron requires the target un-navigated and does not destroy it when DevTools closes — the adapter does).
  `browser.setBounds` gains optional `devtoolsBounds` (or a sibling `browser.setDevToolsBounds`); new
  `browser.toggleDevTools { tabId, open }`.
- Closing a tab, or recreating it for a profile change, tears the devtools view down first; DevTools state is not
  carried across that change.
- **Must verify before building the UI:** DevTools open on a *session* tab while the spawned `@playwright/mcp` is
  attached through `--remote-debugging-port`. Chromium allows several CDP clients, but the 2026-09-19 spec avoided
  `webContents.debugger.attach()` for this reason; this feature uses DevTools only (no `attach`). If it conflicts,
  DevTools stays on manual tabs only and the how-to says so.
- **Verified 2026-12-09 (Task 5):** `e2e/technical/browser/devtools-playwright.spec.ts` connects `chromium.connectOverCDP` to
  the app's CDP port while DevTools are open on a *session* tab, evaluates and navigates the page, closes DevTools and
  navigates again — all pass. DevTools therefore stay available on session tabs. Not covered: the real
  `@playwright/mcp` process driving a real `claude` session.

### 4.5 UI (mockups `account-channels-profiles-v8` and `profile-saved-sites-v9`, approved; final look unverified until run in the app)
- **Config › Contas** (one leaf in `screens/config/config-pages.ts`), three blocks:
  1. **Conta**: avatar with initials, name, e-mail, Editar.
  2. **Canais conectados**: Claude and Cursor, "em breve", with the line "O login de cada ferramenta de IA vale para a
     conta inteira."
  3. **Perfis do navegador**: table Perfil / **Sites salvos** (count, expandable) / actions. "novas abas" tag on the
     default profile; actions Usar em novas abas, Renomear, Excluir (not for Padrão); "+ Novo perfil". Expanding a
     row lists sites (address, cookie count) with "Remover" each and "Remover todos". A one-line
     note explains the list is what sites stored, which may or may not be a login. Deleting a profile warns how many
     open tabs it will close.
  There is **no** Navegador › Perfis page and **no** Claude/Cursor column on profiles.
- **Rail**: an avatar with the account's initials, bottom of the left rail, opens Config › Contas.
- **Per tab**: coloured dot on the Workbench tab and a profile pill in the address bar opening the profile list
  (+ "Gerenciar perfis…", which opens Config › Contas). No global switcher.
- **Session tab**: same pill, starting at `newTabProfileId` (**author to confirm**).
- Profile colours are not a field in this iteration; each profile gets a dot colour from a fixed palette by index
  (**Claude's call**). Visuals follow `src/renderer/tokens.ts`.

## 5. Constraints
- Hexagonal split: new `EmbeddedBrowserPort` methods, I/O in the adapter, IPC under `browser.*`, `account.*`, `profile.*`.
- Strict TS flags; `.js` import extensions; pt-BR UI strings, English identifiers.
- Lint, typecheck and tests green; e2e (Playwright) for: login persists across relaunch, two tabs on two profiles,
  profile change keeps the tab's URL, browser open at Início, DevTools toggle, scope switch keeps manual tabs,
  account edit, profile create/rename/delete and saved-site removal in Config › Contas.
- Docs updated: `ipc-contract.md`, `architecture.md` (browser section), the sessions/browser how-to, PRD note, a
  how-to for the account page.

## 6. Left to the builder
- Exact IPC shapes beyond §4, settings migration for the new keys, divider UX details, partition naming
  collisions, the DevTools-vs-Playwright verification and its fallback.
- Not verifiable by tests alone, to be reported after implementation: real login persistence on a site, DevTools
  visual layout/theme, behaviour with an active `claude` session driving the page.
