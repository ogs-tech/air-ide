# Instruction rows in Customizações — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the "Instruções" rows of the Customizações tree distinguishable in Global, single-folder and multi-folder workspaces (approach A of the spec, matching the validated mockup).

**Architecture:** Labels are decided in the tree builder (`instructionCandidates`), so they are testable without React. `InstructionTreeRow` only changes how a `folder` row renders (alias as the whole label, `Folder` glyph, no `· alias` tag) and how the detected file shows in the trailing slot. No storage, IPC or entity change.

**Tech Stack:** TypeScript (strict), React, MUI, lucide-react, Vitest (jsdom project), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-10-instruction-rows-design.md`

## Global Constraints

- Copy (pt-BR, exact): `Instruções globais` (personal row, at Início and inside a workspace), `Instruções` (workspace with one folder), `Instruções do workspace` (workspace-wide row when `options.multi`), folder row label = folder alias, chip `Importar`.
- Extra workspace instructions keep their own `name` as label.
- Test ids unchanged: `personal-instruction-row`, `workspace-instruction-row[-<name>]`, `folder-instruction-row-<alias>`, `detected-file`.
- Code, comments, test names in English; imports use `.js` extensions; strict TS (`exactOptionalPropertyTypes`).
- Never commit; the user reviews the working tree and commits once.
- Lint + typecheck + relevant tests green before done.

## Review Focus

- Multi-folder workspace where the workspace-wide row has no saved instruction (placeholder): still labeled "Instruções do workspace".
- A folder alias that is long (e.g. `core-services-folder`): label keeps its width, only the detected file name ellipsizes.
- Folder with a saved instruction: no `Importar` chip, no detected file shown.
- Workspace with one folder that has a `folder`-scoped legacy instruction (`wide` includes it when `!multi`): label stays "Instruções".
- Search: typing a folder alias or "globais"/"workspace" still finds the row.

---

### Task 1: Labels in the tree builder

**Files:**
- Modify: `src/renderer/lib/customization-tree.ts` (`INSTRUCTION_LABEL` ~154, `instructionCandidates` ~223-308)
- Test: `tests/renderer/lib/customization-tree.test.ts`

**Interfaces:**
- Produces: `TreeItem.name` for instruction rows: personal → `'Instruções globais'`; workspace primary → `'Instruções'` when `!options.multi`, `'Instruções do workspace'` when `options.multi`; folder → the folder alias (`aliasOf(folder, options)`, falling back to `folder`). `TreeItem.folderAlias` is still set on folder rows (unchanged).

- [ ] **Step 1: Write failing tests** in `customization-tree.test.ts`, reusing its `input`/`instruction` helpers and the multi-folder options used by existing folder-row tests:
  - `labels the personal row "Instruções globais" at Início and inside a workspace`
  - `labels the workspace row "Instruções" with one folder`
  - `labels the workspace row "Instruções do workspace" and each folder row with its alias when multi`, including the placeholder case (no saved instruction) and an extra workspace instruction keeping its own name.
  - `finds the folder row by alias and the global row by "globais"` (search via the tree's filter text).
- [ ] **Step 2:** Run `npx vitest run tests/renderer/lib/customization-tree.test.ts` — expect the new tests FAIL (old label `Instruções`).
- [ ] **Step 3:** Replace the single `INSTRUCTION_LABEL` with three constants (`INSTRUCTION_LABEL`, `GLOBAL_INSTRUCTION_LABEL`, `WORKSPACE_INSTRUCTION_LABEL`) and pass the right one in each `row(...)` call; folder rows pass `aliasOf(folder, options) ?? folder`. Add the label to `haystack` for rows whose label is not derived from `value` (folder alias, "globais", "workspace"), keeping the existing `'instructions'` term for personal.
- [ ] **Step 4:** Re-run the file — expect PASS. Also fix the group-label assertion at line ~199 only if it breaks (the group label `Instruções` is unchanged).

### Task 2: Folder row rendering and trailing slot

**Files:**
- Modify: `src/renderer/components/workspace/InstructionTreeRow.tsx` (`ROW_COPY`, `DetectedFile`, `TreeRow` props)
- Test: `tests/renderer/components/workspace/InstructionTreeRow.test.tsx`

**Interfaces:**
- Consumes: Task 1 labels via `item.name`.
- Produces: `kind="folder"` rows render `primary` as the plain `item.name` (no `RowLabel` `· alias` tag), glyph lucide `Folder`; other kinds keep `ScrollText` and `RowLabel`.

- [ ] **Step 1: Update/write tests** in `InstructionTreeRow.test.tsx`:
  - personal row with `item.name='Instruções globais'` shows that text (update the tests at lines ~73-85 and ~183-192 that expect plain "Instruções").
  - `shows only the alias on a folder row` — replace the `'Instruções · api'` assertion (line ~201) with: row text is `api`, no `row-folder` element.
  - `shows an Importar chip, not the file name, for a folder with no instruction but a detected file` — `detected-file` test id stays on the chip element and contains `Importar`; full file name remains in its `title`.
  - `shows no chip once the folder has an instruction`.
- [ ] **Step 2:** Run `npx vitest run tests/renderer/components/workspace/InstructionTreeRow.test.tsx` — expect FAIL.
- [ ] **Step 3:** In `InstructionTreeRow`, pick `glyph={kind === 'folder' ? Folder : ScrollText}`; for `kind === 'folder'` with `item`, `primary` is `item.name` (still honoring `label`). Change `DetectedFile` to a compact chip reading `Importar` with the file name in `title`; keep it `flexShrink: 0` and the label `minWidth`-safe so only text that can shrink (never the alias) ellipsizes. Update `ROW_COPY` labels (`personal: 'Instruções globais'`, fallback only when `item` is absent).
- [ ] **Step 4:** Re-run — expect PASS.

### Task 3: List-level tests and e2e

**Files:**
- Modify (assertions only): `tests/renderer/components/workspace/CustomizationsList.test.tsx` (~77-100, 269), `tests/renderer/components/workspace/CustomizationsList.detected.test.tsx` (~73-93), `tests/renderer/screens/workspace/WorkspaceScreen.test.tsx` (~650), plus any `e2e/` spec asserting the old labels (`grep -rn "Instruções" e2e`).

**Interfaces:**
- Consumes: Tasks 1–2 behavior.

- [ ] **Step 1:** Update expectations: at Início the row reads `Instruções globais`; inside a single-folder workspace the own row reads `Instruções` and the inherited global row `Instruções globais`; in a multi-folder workspace rows read `Instruções do workspace`, `ui-marketplace`, `core-services-folder` (no `Instruções · ui`); the group header and the "+" menu item stay `Instruções`.
- [ ] **Step 2:** Run `npx vitest --project jsdom` — expect PASS.
- [ ] **Step 3:** Run `npm run lint && npm run typecheck && npm test` — expect all green.
- [ ] **Step 4:** If an e2e spec references the old labels, update it, then `npm run build` and run that spec with Playwright (`pkill -f ai-companion-e2e-userdata` first if a stale Electron blocks launch).
- [ ] **Step 5:** Do not commit. Report what was not verified in the running app: visual rendering of the folder glyph and chip, dark theme, truncation at narrow panel widths.
