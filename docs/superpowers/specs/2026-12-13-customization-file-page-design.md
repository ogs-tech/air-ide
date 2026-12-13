# Customization file page (Markdown kinds) — design

Status: draft for approval · 2026-12-13 · mockups: `.superpowers/brainstorm/65270-1797136208/content/{01-estrutura,03-markdown,04-frontmatter}.html`

## Intent

Customizations were built piece by piece: a Markdown tab plus an auto-opening "Properties" modal for skill/agent/instruction, modals for MCP and hook, English labels in places, raw English validation toasts. This change consolidates the **Markdown kinds** (skill, agent, instruction) into one page: the Workbench tab *is* the file. Creating opens the same page as a draft. No modal.

## Decided with the user

- **Approach A — "Página única"** (screen 01): every customization opens as one Workbench page; creating = the same page as a draft. The list stays in the Control Panel (`CustomizationsList`).
- **Option C — "Arquivo fiel", refined** (screens 03 → 04): the editor shows the `.md` with its YAML frontmatter. Toggle **Arquivo | Visualizar** only (no "Formulário").
- **"Onde vale" is not a frontmatter key.** It is where the file lives: a `Global | Este workspace` selector beside the path on create, a read-only pill afterwards.
- **Ativa** is a switch in the header; it writes `enabled: false` only when off (today's serializer rule).
- **Instruction** is the same page without frontmatter.
- Inline help in the editor: hover on a key explains it in pt-BR; an inline hint after `disable-model-invocation: true` reads `só via /<name>`; errors are underlined on their line with a fix ("use minúsculas, números e hífen, como review-pr", "Quis dizer disable-model-invocation?"); autocomplete offers only the keys the kind accepts, each with its description.
- Footer: channel state for this item + save state + the one primary action (`Salvar`, or `Criar skill` / `Criar agente` / `Criar instrução` on a draft).

## Goals

- One create/edit pattern for skill, agent, instruction; Properties modal and `PropertiesForm` removed.
- All copy pt-BR, sentence case. Validation shown on the line, never as an English toast.
- Unknown frontmatter keys keep round-tripping (`ext`), as today.

## Non-goals (this spec)

- MCP and hook pages, the shared state vocabulary, and Diagnóstico as a problems index. They follow in their own spec once their mockups are approved (screen 02 for MCP had no feedback yet).
- Per-channel key hints ("✓ Claude Code · Cursor usa o próprio" from screen 04): which keys each channel honours is not verified, so no channel hint ships.
- A row-menu redesign. Only the "Propriedades" verb goes away.

## Anti-goals

- A file that works in Claude Code stops loading here because the editor rejected a legit key.
- The page claims "Salvo" or a channel state it has not read.

## Design

### What the editor shows

The visible text is `---\n<visible frontmatter>\n---\n\n<body>`, built from the entity:

| Kind | Visible keys, in order | App-managed keys (hidden, preserved on save) |
|---|---|---|
| skill | `name`, `description`, `disable-model-invocation` (only when `true`), then `ext` keys | `type`, `scopes`, `scopeId`, `version`, `tags`, `createdAt`, `updatedAt`, `enabled` |
| agent | `name`, `description`, `model`, `tools`, `deniedTools` (each only when set), then `ext` keys | same |
| instruction | no frontmatter; the whole text is the body | sidecar fields |

*Builder call (not discussed):* app-managed keys are hidden. They are bookkeeping (`createdAt`), or they restate where the file lives (`scopes`) — editing them in text would fight the scope selector. They are taken from the entity as loaded and written back untouched. `enabled` is the header switch.

Parsing the edited text back: known keys map to entity fields (`disable-model-invocation: true` ↔ `explicitOnly`), unknown keys become `ext`, the body becomes `content` / `systemPrompt`. Parsing uses the same YAML codec as main (`yaml` package; strict with the lenient fallback in `frontmatter.ts`), moved to `src/shared/` so both sides read files identically.

### Problems

Each problem has a 1-based line, a severity and a pt-BR message.

| Check | Severity | Message |
|---|---|---|
| Frontmatter not closed / YAML unreadable | error | `O frontmatter não fecha: falta a linha ---` / `YAML inválido: <yaml message>` |
| `name` missing or empty (skill, agent) | error (draft: shown only in footer, see below) | `Falta name` |
| `name` fails `^[a-z0-9][a-z0-9-]*$` | error | `Use minúsculas, números e hífen, como <slugified>` |
| `description` missing or empty (skill, agent) | error | `Falta description` |
| `description` over 1024 chars | error | `description passa de 1024 caracteres` |
| Known key with wrong type (`disable-model-invocation` not boolean; `model` not string; `tools`/`deniedTools` not a string list) | error | `<key> espera <sim/não \| texto \| lista>` |
| Unknown key within edit distance 2 of a known key | **warning** | `Quis dizer <known>?` |

*Builder call (differs from the mockup):* screen 04 showed the typo key blocking Salvar. Unknown keys are legal (`argument-hint`, `allowed-tools` etc. are Claude keys stored in `ext`), so a near-miss is a warning: counted in the footer, does **not** block save. Only errors block.

Server-side `validation` errors (`details.errors[].path`) are mapped to the line of that key (`path` first segment), falling back to line 1, and shown the same way.

### Page layout

```
┌ review-pr · skill            [Arquivo|Visualizar]   Ativa ◉ ┐
│ [Este workspace] .air-ide/skills/review-pr/SKILL.md          │
├──────────────────────────────────────────────────────────────┤
│ 1 ---                                       (tinted band)    │
│ 2 name: review-pr                                            │
│ 3 description: …                                             │
│ 4 disable-model-invocation: true   só via /review-pr         │
│ 5 ---                                                        │
│ …body…                                                       │
├──────────────────────────────────────────────────────────────┤
│ ● Claude  ● Cursor       2 problemas · linhas 2 e 4  [Salvar]│
└──────────────────────────────────────────────────────────────┘
```

- Header: name (from the parsed text; `Nova skill` / `Novo agente` / `Nova instrução` while empty), kind label in pt-BR, `Arquivo | Visualizar`, `Ativa` switch (hidden for plugin items).
- Path line: scope pill (`Global` / `Este workspace`) + display path. On a draft with an open workspace, the pill is a `Global | Este workspace` segmented control (default `Este workspace`); at Início it is the `Global` pill only. Display paths: skill `~/.air-ide/skills/<name>/SKILL.md` or `.air-ide/skills/<name>/SKILL.md`; agent `…/agents/<name>.md`; personal instruction `~/.air-ide/instructions/default.md`; workspace instruction `.air-ide/instructions/project/<name>/INSTRUCTION.md`. `<name>` is `nome` while empty.
- **Visualizar** renders the body only (the frontmatter is not prose).
- Footer, left: one dot + channel name per channel the item goes to, from the same data as today's "Sincronização" section, silent while loading. Right: problems summary (`1 problema · linha 3`, `2 problemas · linhas 2 e 4`), else `Alterações não salvas` when dirty, else `Salvo`; then the primary button, disabled while any error exists or the text is unchanged (edit) — on a draft, disabled until there are no errors, with the footer text `Preencha name e description para criar` while either is missing.
- The `Ativa` switch is part of the draft: flipping it makes the page dirty; Salvar writes it. *(Builder call: one save action per page.)*
- Plugin items: same page, editor read-only, existing `ReadOnlyNotice` above the path line, no switch, no button.
- The old `Global — alterações valem para todos os workspaces.` alert is replaced by the `Global` pill.

### Instruction specifics

No frontmatter. The personal singleton shows nothing else. A workspace instruction needs a name and a description (sidecar): on a draft the header name is an inline text field (`nome-da-instrucao` placeholder, same slug rule and message); a one-line `Descrição` field sits under the path line on both draft and edit. *(Builder call: the mockup did not cover where an instruction's description goes; this is the smallest place.)*

### Draft template

- skill: `---\nname: \ndescription: \n---\n\n`, cursor at the end of line 2.
- agent: same template.
- instruction: empty body, focus on the name field (workspace) or the editor (personal).

### Removed

`PropertiesForm` (+ test), the Properties dialog, `openPropertiesRequest` / `propertiesRequestTabId` plumbing, the instruction `hiddenFields` sets, the "Propriedades" row verb, the English validation toast. Remove the CLAUDE.md legacy note's `PropertiesForm` mention.

## Constraints

- CodeMirror 6 via `@uiw/react-codemirror`; `@codemirror/lint`, `@codemirror/autocomplete`, `@codemirror/view`, `@codemirror/state` are already installed (transitive) — import them; promote to direct dependencies in `package.json` at the lockfile's versions. No new package.
- Strict TS flags; `.js` import suffixes; pt-BR copy, English identifiers.
- Release gate: lint, typecheck, unit tests; e2e specs under `e2e/product/customizations/` updated (they reference the Properties modal).

## Left to the builder

Exact spacing and colors within the tokens (`tokens.ts`; hairline before shadow; frontmatter band uses the `rail` surface), the CodeMirror theme details, component split inside the page.

## Approaches considered

- A "Documento primeiro" (chips + popovers over the body) — friendlier, but hides the real file; rejected by the user in favour of C.
- B editor + side panel — duplicates the frontmatter in a form; rejected.
- C "Arquivo fiel" — chosen; refined into this spec.
