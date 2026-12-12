# Brand Identity: Logo and Home Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the new AIR IDE mark in the header as a one-click way back to Início, and leave the status bar switcher handling workspaces only.

**Architecture:** A presentational `BrandMark` SVG follows the MUI theme. `TopNav` stays pure for this feature: `AppShell` passes it `isHome` and `onGoHome`, so failures reach the toast that already exists. `ContextSwitcher` loses its home item.

**Tech Stack:** Electron, React 18, MUI 9, Vitest + Testing Library (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-brand-identity-design.md`
**Approved mockups:** header **A1** (bare mark, selected background at Início) and footer **F2**, in `.superpowers/brainstorm/50998-1797108298/content/{header-logo,footer}.html`.

## Global Constraints

- **Never commit.** The user makes one commit after reviewing the working tree. Every task ends with its tests green and the changes left uncommitted.
- UI copy in pt-BR, exactly: home button `aria-label` and tooltip `Início`; switcher label at Início `Abrir workspace` (tooltip and `aria-label` the same, no `Global` and no `Contexto: Início`).
- Code, comments, test names and identifiers in English. Local imports end in `.js`.
- Mark: inline SVG, no plate, `viewBox="2 2 12 12"`, 18px; three quadrants `text.primary`, the fourth `#E39C19` from `tokens.ts`.
- No new dependencies.
- The existing uncommitted files (`resources/`, `src/main/app-icon.ts`, `src/main/index.ts`, `tsconfig.node.json`, `scripts/install-dev-shortcut.sh`, `tests/main/app-icon.test.ts`) are part of this change. Do not revert or rewrite them.
- Out of scope: wordmark, splash screen, theme colour changes, moving the switcher.

## Review Focus

1. Home clicked with unsaved tabs, then the discard is declined: stay in the workspace, no `workspace.goHome` call (Task 2).
2. `workspace.goHome` fails: an error toast, not a silent click (Task 2).
3. Início with no workspaces yet: the switcher menu must not open with a stray divider on top (Task 3).
4. Active workspace still loading: the button is not marked as current and the switcher does not offer `Abrir workspace` (Tasks 2 and 3).
5. Theme switched while running: the mark follows the app setting, not the OS. Covered by `currentColor`; checked by eye in Task 4.

---

### Task 1: Brand mark and logo source

**Files:**
- Create: `src/renderer/components/BrandMark.tsx`
- Create: `resources/logo.svg` (byte copy of `~/Downloads/ogs-icone-air-ide.svg`)
- Modify: `src/renderer/tokens.ts` (the `ogs` object)
- Test: `tests/renderer/tokens.test.ts`

**Interfaces:**
- Produces: `ogs.orange: '#E39C19'`; `BrandMark({ size = 18 }: { size?: number }): React.ReactElement`.

- [ ] **Step 1: Write the failing test** — add to `it('pins the core ink/cream values', …)`:

```ts
expect(ogs.orange).toBe('#E39C19');
```

- [ ] **Step 2:** `npx vitest run tests/renderer/tokens.test.ts` → FAIL (`undefined`).
- [ ] **Step 3: Add the token and the component.** `orange` gets the doc comment `/** Logo accent. Brand mark only: not a UI colour role. */`. `BrandMark` is an `<svg aria-hidden viewBox="2 2 12 12" width={size} height={size}>` with two paths: the first `fill="currentColor"`, the second `fill={ogs.orange}`. Copy both `d` attributes verbatim from the two `<path>` elements of the source SVG; drop its `<rect>` plate.
- [ ] **Step 4:** `npx vitest run tests/renderer/tokens.test.ts` → PASS.
- [ ] **Step 5:** `cp ~/Downloads/ogs-icone-air-ide.svg resources/logo.svg`, then `cmp` the two → no output.

---

### Task 2: Home button in the header

**Files:**
- Modify: `src/renderer/components/shell/TopNav.tsx`
- Modify: `src/renderer/components/shell/AppShell.tsx` (the `go-home` menu command and `<TopNav>`)
- Test: `tests/renderer/components/shell/TopNav.test.tsx`, `tests/renderer/components/shell/AppShell.test.tsx`

**Interfaces:**
- Consumes: `BrandMark` (Task 1); `useContextNavigation().goHome` and `.activeWorkspace`.
- Produces: `TopNavProps { onOpenCommandPalette: () => void; isHome: boolean; onGoHome: () => void }`; button `data-testid="nav-home"`.

- [ ] **Step 1: Write the failing tests.** In `TopNav.test.tsx` add `const base = { onOpenCommandPalette: noop, isHome: false, onGoHome: noop };`, spread it into every existing `<TopNav>` render, and add:

```tsx
describe('home button', () => {
  it('goes home from a workspace and is not marked as the current page', async () => {
    const onGoHome = vi.fn();
    renderWithShell(<TopNav {...base} onGoHome={onGoHome} />);
    const home = screen.getByRole('button', { name: 'Início' });
    expect(home).not.toHaveAttribute('aria-current');
    await userEvent.click(home);
    expect(onGoHome).toHaveBeenCalledOnce();
  });

  it('marks the current page at Início and does nothing on click', async () => {
    const onGoHome = vi.fn();
    renderWithShell(<TopNav {...base} isHome onGoHome={onGoHome} />);
    const home = screen.getByTestId('nav-home');
    expect(home).toHaveAttribute('aria-current', 'page');
    await userEvent.click(home);
    expect(onGoHome).not.toHaveBeenCalled();
  });
});
```

In `AppShell.test.tsx` add a `describe('home button')` whose `workspace.getActive` mock returns a workspace `{ id: 'w1', name: 'Acme', rootPath: '/repos/acme', createdAt: '' }`, with three tests (use `registerUnsavedTabsGuard` from `lib/workspace-tabs-guard.js`, reset to `null` in `afterEach`):
  - `'goes home through the header button'`: click `nav-home` after the workspace name shows in `context-switcher` → `call` toHaveBeenCalledWith `'workspace.goHome'`.
  - `'stays in the workspace when discarding unsaved tabs is declined'`: guard is `async () => false` → no `workspace.goHome` call.
  - `'shows a toast when going home fails'`: mock returns `fail('io', 'disk gone')` for `workspace.goHome` → `findByText('disk gone')`.

And to the first `AppShell` test (where `getActive` is still loading): `expect(screen.getByTestId('nav-home')).not.toHaveAttribute('aria-current');`

- [ ] **Step 2:** `npx vitest run tests/renderer/components/shell/TopNav.test.tsx tests/renderer/components/shell/AppShell.test.tsx` → FAIL (no `nav-home`).
- [ ] **Step 3: Implement.** In `TopNav`, inside the first `Stack` and before "Voltar": `Tooltip title="Início"` around an `IconButton size="small"` with `aria-label="Início"`, `aria-current={isHome ? 'page' : undefined}`, `onClick` calling `onGoHome` only when `!isHome`, `sx={{ color: 'text.primary', bgcolor: isHome ? 'action.selected' : 'transparent', mr: 0.5 }}`, child `<BrandMark />`. In `AppShell`, extract the body of the `go-home` command into `const handleGoHome = (): void => {…}` and use it for both the command and `<TopNav onGoHome={handleGoHome} isHome={activeWorkspace === null} />`.
- [ ] **Step 4:** same command as Step 2 → PASS.

---

### Task 3: Status bar switcher handles workspaces only

**Files:**
- Modify: `src/renderer/components/shell/ContextSwitcher.tsx`
- Modify: `src/renderer/components/shell/StatusBar.tsx` (doc comment only)
- Test: `tests/renderer/components/shell/ContextSwitcher.test.tsx`, `StatusBar.test.tsx`
- Modify e2e: `e2e/product/{workspaces/first-use, workspaces/launch-picker, customizations/home-scope, customizations/integrations, sessions/workbench, shell/footer, shell/footer-multi-repo, editor/notes, browser/browser-at-home, source-control/branches}.spec.ts`
- Modify docs: `docs/product/customizations/how-to/write-instructions.md:20`, `docs/product/shell/reference/containers.md:20`, `docs/product/workspaces/how-to/manage-workspaces.md:31-37`, `docs/technical/architecture/reference/architecture.md:354,369`

**Interfaces:**
- Consumes: `data-testid="nav-home"` (Task 2).
- Produces: nothing new. `context-switcher-home` no longer exists.

- [ ] **Step 1: Update the unit tests first.**
  - Every `/Contexto: Início/` becomes `/^Abrir workspace$/`.
  - Replace `'shows "Início" at Início'` with `'offers to open a workspace at Início'`: the button named `Abrir workspace` exists.
  - Delete `'clicking the context already open focuses its Visão geral instead of switching'` (the path it used is gone; if `registerWorkspaceShellCommands` becomes unused, remove its import and `afterEach` line).
  - Add:

```tsx
it('has no Início entry: the header button is the way home', async () => {
  const user = userEvent.setup();
  setup(ACME);
  const menu = await openMenu(user, /Contexto: Acme/);
  expect(within(menu).queryByRole('menuitem', { name: 'Início' })).not.toBeInTheDocument();
});

it('opens without a leading divider at Início with no workspaces', async () => {
  const user = userEvent.setup();
  setup(null, { 'workspace.list': [] });
  const menu = await openMenu(user, /^Abrir workspace$/);
  expect(within(menu).queryByRole('separator')).not.toBeInTheDocument();
});

it('does not offer to open a workspace while the active one is loading', () => {
  call.mockImplementation(() => new Promise(() => {}));
  renderWithShell(<ContextSwitcher onOpenAllWorkspaces={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Abrir workspace' })).not.toBeInTheDocument();
});
```

  - In `StatusBar.test.tsx`, rename the case to `'always shows the context switcher — "Abrir workspace" at Início, with no branch'` and expect that text.
- [ ] **Step 2:** `npx vitest run tests/renderer/components/shell` → FAIL on the new expectations.
- [ ] **Step 3: Implement** in `ContextSwitcher.tsx`:
  - `label = isHome ? 'Abrir workspace' : (activeWorkspace?.name ?? '…')`; `aria-label={isHome ? label : `Contexto: ${label}`}`; tooltip title `label` at Início, folder paths otherwise.
  - Icon is always `Folder`.
  - Remove the home `MenuItem`, its `Divider`, the `House` import and `goHome` from the destructuring.
  - Render the divider above "Criar workspace…" only when something precedes it: `recents.length > 0 || activeWorkspace`.
  - Rewrite the component doc comment (and the one line in `StatusBar.tsx`): the switcher is for workspaces; the header button goes to Início.
- [ ] **Step 4:** `npx vitest run tests/renderer/components/shell` → PASS.
- [ ] **Step 5: Migrate e2e.**
  - Every `click context-switcher` + `click context-switcher-home` pair becomes one `await page.getByTestId('nav-home').click();`.
  - `notes.spec.ts` and `browser-at-home.spec.ts`: `await switchTo('context-switcher-home')` becomes the same `nav-home` click; `switchTo` stays for recents.
  - `footer.spec.ts`: rename the second test to `'The workspace switcher offers opening another folder, and Início lives in the header'`; expect `context-switcher-home` to have count 0 and `nav-home` to be visible. In the last test, after going home also expect `nav-home` to have `aria-current="page"` and `context-switcher` to contain `Abrir workspace`.
  - `grep -rn "context-switcher-home" e2e tests src` → only the count-0 assertion in `footer.spec.ts`.
- [ ] **Step 6: Update the docs** to say: Início is the logo button in the header; the switcher (in the status bar, not the TopNav, in the lines touched) switches workspaces and reads "Abrir workspace" at Início. In `architecture.md:369` replace "the status-bar switcher is the way back" with "the header's logo button is the way back".

---

### Task 4: Verification

- [ ] `npm run lint && npm run typecheck && npm test` → all green (includes `tests/main/app-icon.test.ts`).
- [ ] `npm run build && npx playwright test e2e/product/shell e2e/product/workspaces e2e/product/editor/notes.spec.ts e2e/product/browser/browser-at-home.spec.ts e2e/product/customizations/home-scope.spec.ts e2e/product/customizations/integrations.spec.ts e2e/product/sessions/workbench.spec.ts e2e/product/source-control/branches.spec.ts` → PASS. If launch blocks on a stale Electron: `pkill -f ai-companion-e2e-userdata`.
- [ ] `git status --short` → changes present, nothing committed.
- [ ] Report to the user what only the eye can check: mark in light and dark, selected state at Início, Dock icon.
