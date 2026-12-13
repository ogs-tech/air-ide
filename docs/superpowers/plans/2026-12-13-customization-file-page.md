# Customization File Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Skill, agent and instruction open (and are created) as one Workbench page that is the `.md` file itself — frontmatter editor with inline help and problems, scope on the path line, Ativa switch, footer with channels and one primary action — replacing the Properties modal.

**Architecture:** A pure renderer codec turns an entity into the visible text and back (app-managed keys hidden and preserved), a pure analyzer returns line-anchored problems, and CodeMirror extensions render those (lint, autocomplete, hover, inline hint, band). `EntitySubject` in `EditorPanel.tsx` becomes the page; the Properties plumbing is deleted.

**Tech Stack:** React 19 + MUI/Emotion, CodeMirror 6 (`@uiw/react-codemirror`, `@codemirror/{lint,autocomplete,view,state}`), `yaml`, Vitest (node + jsdom), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-13-customization-file-page-design.md`

## Global Constraints

- UI copy pt-BR, sentence case; identifiers, comments, tests in English.
- Imports use `.js` suffixes; strict TS (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- No new packages: `@codemirror/lint`, `@codemirror/autocomplete`, `@codemirror/view`, `@codemirror/state` are promoted to direct deps at the versions already in `package-lock.json`.
- Slug rule: `^[a-z0-9][a-z0-9-]*$`; description 1–1024 chars (skill, agent).
- App-managed keys (hidden, preserved): `type`, `scopes`, `scopeId`, `version`, `tags`, `createdAt`, `updatedAt`, `enabled`.
- Only `error` problems block save; `warning` (near-miss unknown key) never blocks.
- Never commit — the user makes one commit after reviewing the tree. Steps say "stage nothing".
- Done = `npm run lint`, `npm run typecheck`, `npm test` green; `npm run build` + the touched e2e specs green.

## Review Focus

1. A file with Claude-only keys (`argument-hint: [pr]`, `allowed-tools: Read, Grep`) opens, saves unchanged and does not show an error — lenient YAML must not turn into a parse error in the editor. → Task 2 test `round-trips ext keys including lenient-YAML values`.
2. Renaming via `name:` on an existing item still renames (previous urn preserved), not duplicates. → Task 6 test `saves a renamed skill with the original urn`.
3. A server `validation` error whose path is unknown to the text (e.g. `scopeId`) still surfaces, on line 1, in pt-BR. → Task 3 test `maps unknown server paths to line 1`.
4. A body containing a `---` line further down is not mistaken for the frontmatter end. → Task 2 test `only the first closing --- ends the frontmatter`.
5. Closing a dirty tab runs the page's save (`useRegisterSave`) and refuses when there are errors instead of writing a broken file. → Task 6 test `registered save returns false while errors exist`.

---

### Task 1: Shared frontmatter codec + direct CodeMirror deps

**Files:**
- Move: `src/main/application/markdown/frontmatter.ts` → `src/shared/frontmatter.ts`
- Modify: the 2 importers (`grep -rn "markdown/frontmatter.js" src`), `package.json`
- Move: `tests/main/application/markdown/frontmatter.test.ts` → `tests/shared/frontmatter.test.ts`

**Interfaces:**
- Produces: `parseMarkdown<T>(raw: string): { frontmatter: T; body: string }`, `serializeMarkdown(fm: Record<string, unknown>, body: string): string` from `src/shared/frontmatter.js` (unchanged signatures).

- [ ] **Step 1:** `git mv` both files; fix imports (main importers → `../../../shared/frontmatter.js`, test → `../../src/shared/frontmatter.js`).
- [ ] **Step 2:** Add `@codemirror/lint`, `@codemirror/autocomplete`, `@codemirror/view`, `@codemirror/state` to `dependencies` with the caret of the lockfile version; run `npm install` (lockfile must only gain the root dependency entries).
- [ ] **Step 3:** Run `npx vitest run tests/shared/frontmatter.test.ts tests/main/application/entity` and `npm run typecheck`. Expected: PASS. Stage nothing.

### Task 2: Visible-text codec

**Files:**
- Create: `src/renderer/lib/customization-file/frontmatter-keys.ts`
- Create: `src/renderer/lib/customization-file/customization-text.ts`
- Test: `tests/renderer/lib/customization-file/customization-text.test.ts`

**Interfaces:**
- Consumes: Task 1 `parseMarkdown`, `serializeMarkdown`; `Skill`, `Agent`, `Instruction` from `src/shared/entity.js`; `EditableEntity` (move its definition from `PropertiesForm.tsx` to this folder's `customization-text.ts` and re-export nothing from the old place).
- Produces:
  - `type ValueType = 'string' | 'boolean' | 'string-list'`
  - `interface FrontmatterKey { key: string; type: ValueType; description: string }` (description pt-BR)
  - `FRONTMATTER_KEYS: Record<'skill' | 'agent', readonly FrontmatterKey[]>` — skill: `name`, `description`, `disable-model-invocation`; agent: `name`, `description`, `model`, `tools`, `deniedTools`.
  - `MANAGED_KEYS: readonly string[]` (Global Constraints list)
  - `toEditableText(entity: EditableEntity): string`
  - `interface ParsedText { entity: EditableEntity; frontmatter: Record<string, unknown> | null; yamlError: { line: number; message: string } | null; frontmatterEndLine: number | null }`
  - `fromEditableText(base: EditableEntity, text: string): ParsedText` — managed fields always come from `base`; on YAML error returns `base` with only the body updated.
  - `lineOfKey(text: string, key: string): number | null` (1-based, frontmatter only)

Key descriptions (exact copy): `name` → `Identificador. Vira o nome da pasta e o /comando.`; `description` → `Quando usar. O modelo lê isto para decidir se chama a skill.` (agent: `Quando delegar a este agente.`); `disable-model-invocation` → `true: só roda quando você chama por /nome.`; `model` → `Modelo que o agente usa. Vazio herda o da sessão.`; `tools` → `Ferramentas permitidas. Vazio libera todas.`; `deniedTools` → `Ferramentas bloqueadas.`

- [ ] **Step 1: Write the failing tests**

```ts
it('renders a skill with only visible keys', () => {
  expect(toEditableText(skill({ name: 'review-pr', description: 'Revisa PRs', explicitOnly: true, content: 'Body\n' })))
    .toBe('---\nname: review-pr\ndescription: Revisa PRs\ndisable-model-invocation: true\n---\n\nBody\n');
});
it('omits disable-model-invocation when false and keeps ext keys after known ones', () => {
  const text = toEditableText(skill({ ext: { 'argument-hint': '[pr]' } }));
  expect(text).not.toContain('disable-model-invocation');
  expect(text.indexOf('argument-hint')).toBeGreaterThan(text.indexOf('description'));
});
it('renders an instruction as its body only', () => {
  expect(toEditableText(instruction({ content: '# Regras\n' }))).toBe('# Regras\n');
});
it('preserves managed fields from base', () => {
  const base = skill({ scopes: ['workspace'], scopeId: 'w1', metadata: { version: '1.2.0', createdAt: 'c', updatedAt: 'u' } });
  const { entity } = fromEditableText(base, '---\nname: x\ndescription: d\nscopes: [personal]\n---\n\nB\n');
  expect(entity).toMatchObject({ name: 'x', scopes: ['workspace'], scopeId: 'w1', metadata: { version: '1.2.0' } });
});
it('round-trips ext keys including lenient-YAML values', () => {
  const text = '---\nname: x\ndescription: Use when: reviewing\nargument-hint: [pr] [base]\n---\n\nB\n';
  const parsed = fromEditableText(skill(), text);
  expect(parsed.yamlError).toBeNull();
  expect(toEditableText(parsed.entity)).toContain('argument-hint');
});
it('maps disable-model-invocation to explicitOnly and agent keys to fields', () => { /* skill → explicitOnly true; agent model/tools set */ });
it('only the first closing --- ends the frontmatter', () => {
  const { entity, frontmatterEndLine } = fromEditableText(skill(), '---\nname: x\ndescription: d\n---\n\nA\n---\nB\n');
  expect(frontmatterEndLine).toBe(4);
  expect((entity as Skill).content).toBe('A\n---\nB\n');
});
it('reports an unclosed frontmatter as yamlError on line 1', () => { /* '---\nname: x\n' → yamlError.line 1 */ });
it('lineOfKey finds a key inside the frontmatter only', () => { /* body line "name: y" is ignored */ });
```

Helpers `skill(over)`, `agent(over)`, `instruction(over)` build full entities with defaults in the test file.

- [ ] **Step 2:** Run `npx vitest run tests/renderer/lib/customization-file/customization-text.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement. `toEditableText` = `serializeMarkdown(visibleFm, body)` for skill/agent (check its blank-line convention matches the first test; adjust the expectation only if `serializeMarkdown` has a fixed format the main serializer relies on). `fromEditableText` splits on the first `---` pair itself (to know `frontmatterEndLine`), then reuses `parseMarkdown`'s strict-then-lenient YAML read; a thrown YAML error's `linePos[0].line` (+1 for the opening fence) becomes `yamlError.line`.
- [ ] **Step 4:** Run the test. Expected: PASS. Stage nothing.

### Task 3: Problems analyzer

**Files:**
- Create: `src/renderer/lib/customization-file/problems.ts`
- Test: `tests/renderer/lib/customization-file/problems.test.ts`

**Interfaces:**
- Consumes: Task 2 `ParsedText`, `FRONTMATTER_KEYS`, `lineOfKey`.
- Produces:
  - `interface Problem { line: number; severity: 'error' | 'warning'; message: string }`
  - `analyzeCustomizationText(kind: 'skill' | 'agent' | 'instruction', text: string, parsed: ParsedText): Problem[]` — sorted by line.
  - `serverProblems(text: string, errors: ReadonlyArray<{ path: string; message: string }>): Problem[]` — line from `lineOfKey(text, path.split('.')[0])` else 1; message pt-BR: name → slug message, description → `Falta description` / length message, otherwise `Valor inválido em <path>`.
  - `summarizeProblems(problems: Problem[]): string | null` — `1 problema · linha 3`, `2 problemas · linhas 2 e 4`, `3 problemas · linhas 2, 4 e 9` (distinct lines), `null` when empty.
  - `slugify(value: string): string` — lowercase, accents stripped, runs of non `[a-z0-9]` → `-`, trimmed of `-`.

Messages are the spec's "Problems" table verbatim. Near-miss: unknown (not known, not managed) key with Levenshtein distance ≤ 2 to a known key of the kind → warning `Quis dizer <known>?`. Instruction: no problems from the text (its name/description problems come from Task 6 fields via the same `slugify` rule).

- [ ] **Step 1: Write the failing tests** — one per spec table row, plus:

```ts
it('flags a bad name with a slug suggestion', () => {
  expect(run('---\nname: Review PR\ndescription: d\n---\n')).toEqual([
    { line: 2, severity: 'error', message: 'Use minúsculas, números e hífen, como review-pr' },
  ]);
});
it('warns on a near-miss key without an error', () => {
  expect(run('---\nname: x\ndescription: d\ndisable-model-invocaton: true\n---\n')).toEqual([
    { line: 4, severity: 'warning', message: 'Quis dizer disable-model-invocation?' },
  ]);
});
it('accepts unrelated unknown keys', () => { expect(run('---\nname: x\ndescription: d\nargument-hint: x\n---\n')).toEqual([]); });
it('maps unknown server paths to line 1', () => {
  expect(serverProblems('---\nname: x\n---\n', [{ path: 'scopeId', message: 'm' }])).toEqual([
    { line: 1, severity: 'error', message: 'Valor inválido em scopeId' },
  ]);
});
it('summarizes distinct lines', () => { expect(summarizeProblems([p(2), p(4), p(4)])).toBe('3 problemas · linhas 2 e 4'); });
```

(`run(text)` = `analyzeCustomizationText('skill', text, fromEditableText(skill(), text))`.)

- [ ] **Step 2:** Run `npx vitest run tests/renderer/lib/customization-file/problems.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS. Stage nothing.

### Task 4: CodeMirror frontmatter extensions

**Files:**
- Create: `src/renderer/lib/customization-file/codemirror-frontmatter.ts`
- Modify: `src/renderer/components/ds/CodeEditorView.tsx` (add `extensions?: Extension[] | undefined`, appended after the built-ins), `src/renderer/components/ds/MarkdownBodyView.tsx` (pass-through `extensions`)
- Test: `tests/renderer/lib/customization-file/codemirror-frontmatter.test.ts`

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces: `frontmatterExtensions(opts: { kind: 'skill' | 'agent'; getProblems: () => Problem[] }): Extension[]`, and for tests the pure pieces:
  - `problemsToDiagnostics(doc: Text, problems: Problem[]): Diagnostic[]` — whole-line range; `error`/`warning` severities.
  - `frontmatterCompletions(kind): CompletionSource` — only inside the frontmatter, only at a line start before `:`, offers known keys not yet present, `info` = description.
  - `keyHoverInfo(kind, lineText): string | null` — description of the key on that line.
  - `slashHint(lineText: string, name: string): string | null` — `só via /<name>` for `disable-model-invocation: true`.

The bundle: `linter` fed by `getProblems` (re-run on every doc change, delay 0), `autocompletion({ override: [frontmatterCompletions(kind)] })`, `hoverTooltip` from `keyHoverInfo`, a `ViewPlugin` decorating the hint widget and a line class `cm-frontmatter` for every line from the opening to the closing fence (styled with `theme.ogs` rail surface in the page).

- [ ] **Step 1: Write the failing tests** — build `EditorState.create({ doc })` and a `CompletionContext(state, pos, true)`:

```ts
it('completes only missing keys of the kind', async () => {
  const r = await complete('agent', '---\nname: x\nmo|\n---\n');
  expect(r?.options.map((o) => o.label)).toEqual(['model']);
});
it('offers nothing in the body', async () => { expect(await complete('skill', '---\nname: x\n---\n\nna|')).toBeNull(); });
it('turns problems into whole-line diagnostics', () => { /* line 2 → from/to of line 2, severity error */ });
it('explains a key on hover', () => { expect(keyHoverInfo('skill', 'disable-model-invocation: true')).toBe('true: só roda quando você chama por /nome.'); });
it('hints the slash command', () => { expect(slashHint('disable-model-invocation: true', 'review-pr')).toBe('só via /review-pr'); });
```

- [ ] **Step 2:** Run `npx vitest run tests/renderer/lib/customization-file/codemirror-frontmatter.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement (APIs per `@codemirror/lint` `linter`/`Diagnostic`, `@codemirror/autocomplete` `CompletionSource`, `@codemirror/view` `hoverTooltip`/`Decoration.widget`/`Decoration.line` — check via Context7 for the installed versions).
- [ ] **Step 4:** Run the test + `tests/renderer/components/ds` (CodeEditorView/MarkdownBodyView unchanged behaviour). Expected: PASS. Stage nothing.

### Task 5: Channel dots for the footer

**Files:**
- Modify: `src/renderer/components/ds/ChannelSyncSection.tsx` — extract its row derivation into `useChannelSyncRows(urn: string, entityEnabled: boolean): ChannelSyncRow[] | null` (null while loading/failed) in the same file; `ChannelSyncSection` renders from it unchanged.
- Create: `src/renderer/components/ds/ChannelSyncDots.tsx` — `ChannelSyncDots({ urn, entityEnabled }): ReactElement | null`; one `StateDot` + channel label per row, `aria-label` = the row's existing state text; renders nothing while `null`.
- Export from `src/renderer/components/ds/index.ts`.
- Test: `tests/renderer/components/ds/ChannelSyncDots.test.tsx` (+ existing ChannelSyncSection tests stay green)

**Interfaces:**
- Produces: `ChannelSyncDots`, `useChannelSyncRows`, `ChannelSyncRow` (whatever row shape `ChannelSyncSection` already computes — keep its fields).

- [ ] **Step 1: Write the failing test** `renders one labelled dot per channel and nothing while loading` (mock the health report hook as the existing ChannelSyncSection test does).
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run tests/renderer/components/ds`. Expected: PASS. Stage nothing.

### Task 6: The page (`EntitySubject` rewrite)

**Files:**
- Modify: `src/renderer/components/workspace/EditorPanel.tsx:151-334` (`EntitySubject`, its props in `EditorPanelProps`)
- Create: `src/renderer/components/workspace/customization-page/PageHeader.tsx`, `PathLine.tsx`, `PageFooter.tsx`
- Create: `src/renderer/lib/customization-file/display-path.ts` — `displayPath(kind, name: string, scope: Scope): string` per spec ("Page layout"), `nome` for empty name.
- Test: `tests/renderer/components/workspace/EditorPanel.test.tsx` (replace the Properties-modal cases), `tests/renderer/lib/customization-file/display-path.test.ts`

**Interfaces:**
- Consumes: Tasks 2–5; existing `SAVE_BY_KIND`, `useRegisterSave`, `ReadOnlyNotice`, `SyncReportModal`, `Toast`, `entityUrn`.
- Produces: `EditorPanelProps` entity variant becomes `{ subject: 'entity'; initial: EditableEntity; isCreate: boolean; workspaceId: string | null; onSaved; onDirtyChange; registerSave }` — `hiddenFields`, `openPropertiesRequest`, `onPropertiesRequestHandled`, `fromGlobal` removed. Kind labels: `skill`, `agente`, `instrução`. Draft titles: `Nova skill`, `Novo agente`, `Nova instrução`. Buttons: `Salvar`, `Criar skill`, `Criar agente`, `Criar instrução`.

Behaviour (from the spec): state = `text` (+ instruction `name`/`description` fields) + `enabled` + draft scope; `parsed = fromEditableText(entity, text)`, `problems = [...analyze, ...serverProblems]` (server problems cleared on the next edit); dirty = text/enabled/fields differ from baseline. Draft template per spec with cursor at end of line 2. Save builds the entity from `parsed.entity` with `enabled`, the chosen scope (`['personal']` without scopeId, or `['workspace']` + `workspaceId`), urn kept from `initial` on edit. Success toast `<name> salvo`; validation errors → `serverProblems`; other failures keep today's `describeFailure` toast with `Tentar de novo`.

- [ ] **Step 1: Write the failing tests** (Testing Library; mock `callIpc` as the current file does):

```ts
it('opens an existing skill as its file with the scope pill and path', ...);       // 'Este workspace', '.air-ide/skills/review-pr/SKILL.md'
it('shows no Properties dialog on create and starts from the template', ...);      // no 'properties-modal'; editor text starts '---\nname: \n'
it('keeps Criar skill disabled until name and description are valid', ...);         // footer 'Preencha name e description para criar'
it('lets a draft choose Global or Este workspace when a workspace is open', ...);  // saved payload scopes/scopeId
it('offers only Global at Início', ...);                                           // workspaceId null → pill, no segmented control
it('saves a renamed skill with the original urn', ...);                            // payload.urn === initial urn, name === new
it('writes enabled false when Ativa is switched off and saved', ...);
it('shows server validation errors on their line in pt-BR', ...);                  // footer '1 problema · linha 2'
it('registered save returns false while errors exist', ...);                       // no callIpc
it('renders a plugin skill read-only without switch or button', ...);
it('edits a workspace instruction name and description outside the file', ...);    // payload.description
it('shows the body only in Visualizar', ...);
```

- [ ] **Step 2:** Run `npx vitest run tests/renderer/components/workspace/EditorPanel.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement the page and the three small components (tokens from `theme.ogs`; frontmatter band via an Emotion rule on `.cm-frontmatter`).
- [ ] **Step 4:** Run the file + `display-path.test.ts`. Expected: PASS. Stage nothing.

### Task 7: Remove the Properties plumbing

**Files:**
- Modify: `src/renderer/screens/workspace/WorkspaceScreen.tsx` (`propertiesRequestTabId` state + setters at ~232/792/796/1389-1390, `hiddenFields`/`PERSONAL_HIDDEN`/`SCOPED_HIDDEN`, `fromGlobal`; pass `workspaceId={activeWorkspace?.id ?? null}`)
- Modify: `src/renderer/components/workspace/CustomizationsList.tsx` + `customization-menu.ts` (drop the verb/callback that requested Properties, wherever the setters at 792/796 are reached from)
- Delete: `src/renderer/components/workspace/PropertiesForm.tsx`, `tests/renderer/components/workspace/PropertiesForm.test.tsx`
- Modify: `CLAUDE.md` — UI-copy bullet: drop `PropertiesForm` from the legacy list.
- Test: `tests/renderer/screens/workspace/WorkspaceScreen.test.tsx`, `tests/renderer/components/workspace/CustomizationsList*.test.tsx`

- [ ] **Step 1:** Update the tests that reference Properties / `global-notice` to the new page (`Global` pill, no Propriedades menu item); add `it('has no Propriedades item in the row menu')`.
- [ ] **Step 2:** Run them. Expected: FAIL on the old plumbing.
- [ ] **Step 3:** Remove the code; `grep -rn "PropertiesForm\|openPropertiesRequest\|propertiesRequest\|hiddenFields" src tests` returns nothing.
- [ ] **Step 4:** Run `npm run lint && npm run typecheck && npm test`. Expected: all green. Stage nothing.

### Task 8: E2E

**Files:**
- Modify: `e2e/product/customizations/{create-and-edit,save-errors,home-scope,channel-warnings,browse-and-search}.spec.ts` (every reference to the Properties modal or the global notice)

Each spec drives the page as a person would: create a skill from the Control Panel `+`, type `name`/`description` in the editor, pick the scope, `Criar skill`, see the row appear selected and the tab title change; break `name:` and see the underline + footer count; rename and see one row, not two; at Início see the `Global` pill.

- [ ] **Step 1:** Update the specs.
- [ ] **Step 2:** Run `npm run build && npx playwright test e2e/product/customizations` (`pkill -f ai-companion-e2e-userdata` first if Electron is stale). Expected: PASS.
- [ ] **Step 3:** Report to the user what was not verified by eye: dark theme of the band/underline, tooltip placement, fonts. Stage nothing.
