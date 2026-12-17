---
title: Entity schema
description: Field contract for the canonical Entity model (skill, agent, instruction) — flat TS shape, on-disk frontmatter rules, per-kind constraints and validation error shape.
---

# Entity schema

An **entity** is the canonical, tool-agnostic unit synced to Claude Code — the `Entity` interface in [`src/shared/entity.ts`](../../../../src/shared/entity.ts). It replaced the old polymorphic `Customization`/`CustomizationFrontmatter` model: fields are **flat** on the object (`entity.name`, `entity.description`, `entity.content`) rather than nested under `frontmatter`/`body`, and every entity carries a `urn` (`urn:{kind}:{name}`).

Five kinds are implemented — `skill`, `agent`, `instruction`, `mcp` and `hook`. `mcp` and `hook` are pure data and are stored as one JSON file each (`mcps/<name>.json`, `hooks/<name>.json`) instead of Markdown + frontmatter. The former `command` kind has been **removed**: a slash-command is now a `skill` with `explicitOnly: true` (↔ frontmatter `disable-model-invocation: true`). Existing `commands/*.md` files under the workspace are orphaned — there is no migration.

```ts
interface Entity {
  urn: string;              // `urn:{kind}:{name}`
  kind: EntityKind;
  name: string;
  description: string;
  scopes: Scope[];
  scopeId?: string;          // a Workspace.id — required for scopes[0] === 'workspace'; absent for 'personal'
  metadata: EntityMetadata; // version, tags?, createdAt, updatedAt
  source: EntitySource;     // { kind: 'workspace' } | { kind: 'plugin'; pluginId; provenance }
  ext?: Record<string, unknown>;
}

interface Skill extends Entity { kind: 'skill'; content: string; explicitOnly?: boolean; }
interface Agent extends Entity { kind: 'agent'; systemPrompt: string; model?: string; tools?: string[]; deniedTools?: string[]; }

type Scope = 'personal' | 'workspace';  // personal = Global (~/.air-ide); workspace = one opened folder

// One interface, two valid shapes picked by scopes[0] (enforced by instructionEntitySchema;
// isPersonalInstruction / isWorkspaceInstruction tell them apart): the personal singleton
// (name === 'default', scopes ['personal'], no scopeId) or a workspace instruction (any other
// slug, scopes ['workspace'], scopeId = Workspace.id). Neither carries a path field —
// resolveScopePath turns scopeId into the workspace root at point of use.
interface Instruction extends Entity { kind: 'instruction'; content: string; }
```

`skill` and `agent` are still stored as a Markdown file with a YAML frontmatter block followed by a body — `EntitySerializer` (`src/main/application/entity/entity-serializer.ts`) maps the flat fields to/from frontmatter:

```markdown
---
name: my-skill
type: skill
description: Short, one-line summary of what this entity does.
scopes:
  - workspace
scopeId: 3f9a2b1c-...  # Workspace.id — omitted entirely for scopes: [personal]
version: 1.0.0
createdAt: 2026-05-04T12:00:00.000Z
updatedAt: 2026-05-04T12:00:00.000Z
tags:
  - example
---

# Body

Free Markdown — this becomes `content` (skill) or `systemPrompt` (agent).
```

Where an entity's files live depends on its scope: a `personal` entity is stored in Global's data dir (`~/.air-ide/`), a `workspace` entity in that workspace's own data dir (`<root>/.air-ide/`) — the paths below are relative to that dir. `ScopedEntityRepository` routes each write by `scopes[0]`, so changing an entity's scope moves its files between the two (see [Architecture](../../architecture/reference/architecture.md#global--workspace)).

`instruction` is stored **frontmatter-free**: the file is the body (`content`) verbatim so the assistant-facing target (`AGENTS.md`, `CLAUDE.md`) never has to strip YAML. The storage layout differs by scope:

- One data dir holds **one instruction**: its body at `instructions/instructions.md`, plus one `.md` per [part](#parts-and-links) beside it.
- **Personal** singleton (Global): metadata is defaulted on read; `instructions/meta.json` exists only while it is turned off (`{ "enabled": false }`).
- **Workspace** (the workspace's data dir): `instructions/meta.json` is the sidecar (`InstructionSidecar`: `name`, `description`, `version`, `createdAt`, `updatedAt`, `tags?`, `scope: 'workspace'`, `scopeId`). A body written by hand, with no sidecar, is named after its folder. Both files are written atomically. Saving a second instruction into the same data dir is a `validation` error.
- The former layouts (`instructions/default.md`, `instructions/project/<slug>/`, `global-instructions/default.md`) are moved once by `InstructionLayoutMigration`, with a backup under `~/.air-ide/_backups/`.

The old dead fields (`activation`, `globs`) were removed; the on-disk model is exactly what's described above.

Entities are validated by `EntityValidator` (`src/main/application/services/entity-validator.ts`) against the Zod schemas in [`src/main/application/schemas/entity-schema.ts`](../../../../src/main/application/schemas/entity-schema.ts) — one schema per kind (`skillEntitySchema`, `agentEntitySchema`, `instructionEntitySchema`). This replaced the old, since-removed `schema-validator.ts`/`SchemaValidator`.

## Common fields

All three kinds share these fields (defined once in `entity-schema.ts`'s `entityBase`, extended per kind). The on-disk frontmatter keys for `skill`/`agent` are unchanged from before the refactor; `metadata.*` maps to top-level frontmatter keys (`version`, `tags`, `createdAt`, `updatedAt`), and `kind` maps to frontmatter `type`.

| Field | Type | Required | Rule |
|---|---|---|---|
| `name` | string | yes | Slug — must match `^[a-z0-9][a-z0-9-]*$` (lowercase, digits, hyphens; no leading hyphen). |
| `kind` (frontmatter `type`) | enum | yes | One of `skill` · `agent` · `instruction`. |
| `description` | string | yes for skill/agent | 1–1024 characters for `skill`/`agent` (empty string rejected); always `''` for `instruction` (frontmatter-free, see above). |
| `scopes` | array | yes | At least 1 entry, no duplicates, each `personal` or `workspace`. All three kinds are single-scope: exactly `['personal']` or `['workspace']` — enforced per-kind by a `superRefine` (see [Per-kind rules](#per-kind-rules)). |
| `scopeId` | string | conditional | Required (non-empty) when `scopes[0]` is `workspace`; must be absent when `scopes[0]` is `personal`. References a `Workspace.id` — resolved to a path at use time by `resolveScopePath` (see [Scope semantics](#scope-semantics)). On save, `EntityService` additionally requires it to be the **open** workspace (`validation`, `details.reason` `no-active-workspace` at Início or `scope-id-mismatch` otherwise). |
| `metadata.version` | string | yes | Semver `^\d+\.\d+\.\d+(-[\w.-]+)?$` (e.g. `1.2.3`, `1.2.3-rc.1`). |
| `metadata.createdAt` | string | yes | ISO 8601 datetime (e.g. `2026-05-04T12:00:00.000Z`). |
| `metadata.updatedAt` | string | yes | ISO 8601 datetime. |
| `metadata.tags` | array | no | Optional. Each tag must match `^[a-z0-9-]+$`. |
| `enabled` | boolean | yes | `false` keeps the canonical copy but writes it to no channel (every destination removed); `true` syncs it. Written to disk **only when `false`** — absent = `true`, so existing files need no migration. Storage per kind: `skill`/`agent` frontmatter key `enabled: false`; workspace instruction `"enabled": false` in its `meta.json`; personal instruction the sidecar `instructions/meta.json` holding `{ "enabled": false }` (deleted when re-enabled, so the body stays clean); `mcp`/`hook` the `enabled` JSON field. A disabled entity has no destinations, so the key never reaches a channel. Toggled by `entity.setEnabled`. |
| `source` | object | yes | `{ kind: 'workspace' }` or `{ kind: 'plugin'; pluginId; provenance }`. Plugin-sourced entities reject `save`/`delete` (`OperationNotAllowedForOriginError`). |

> Every kind's Zod schema uses `.passthrough()`, so unknown frontmatter keys are kept on `entity.ext` rather than rejected. Adapters and renderer code, however, only read the fields above.

## Per-kind rules

Each kind's schema extends the common base. Only the differences are listed.

### `skill`

- `content: string` (the Markdown body).
- `explicitOnly?: boolean` — maps to frontmatter `disable-model-invocation: true` when set. A skill with `explicitOnly: true` is not offered for implicit model invocation — this is exactly what the removed `command` kind used to mean; commands are now expressed this way.
- `scopes`/`scopeId` follow the shared single-scope rule (see [Common fields](#common-fields)): `personal` | `workspace`, with `scopeId` required for `workspace`. Scope picks both the store — `skills/<name>/` under Global's `~/.air-ide/` for `personal`, under the workspace's `<root>/.air-ide/` for `workspace` — and the adapter sync destination (see [Scope semantics](#scope-semantics)).
- `kind` (frontmatter `type`) must be the literal `skill`.

### `agent`

- `systemPrompt: string` (the Markdown body — the old `body` field, renamed).
- `model?: string`, `tools?: string[]`, `deniedTools?: string[]` — optional frontmatter fields, passed through verbatim.
- `scopes`/`scopeId` follow the same single-scope rule as `skill` (see above).
- `kind` (frontmatter `type`) must be the literal `agent`.

### `instruction`

Split by `scopes[0]`: **Personal** is the machine-wide singleton (stored in Global), **Workspace** carries a
`scopeId` resolved against a `Workspace` (stored in that workspace's data dir; one per data dir) — see
[Architecture](../../architecture/reference/architecture.md#global--workspace). Both are stored frontmatter-free.

| Variant | `name` | `scopes` | `scopeId` |
|---|---|---|---|
| Personal (singleton) | must be the literal `default` | exactly `["personal"]` | must be absent |
| Workspace (one per data dir) | any slug except `default` | exactly `["workspace"]` | required, references a `Workspace.id` |
| Folder (multi-folder workspace) | any slug except `default`; the folder's alias by default | exactly `["workspace"]` | required, references a `Workspace.id` |

A folder instruction is a workspace instruction with `folder` set — the same meaning as `Entity.folder`: the
absolute path of a workspace folder. Like for skills and agents it is **derived from where the file is stored**
(`<folder>/.air-ide/instructions/`) and never written to `meta.json`. No `folder` = the
workspace-wide instruction. A urn is unique across the whole workspace, so a folder instruction's name must not
collide with another instruction's (`folderInstructionName` in `src/shared/instruction-names.ts` appends
`-folder` when the alias is taken, e.g. by the workspace-wide one seeded from the primary folder's name).

Enforced by `instructionEntitySchema` in `entity-schema.ts` (branch via `superRefine`) and by the domain
guards `personalInstructionId()` and `projectInstructionSlug()` in `src/main/domain/instruction-id.ts`.
`resolveScopePath(entity, { workspaceService })` (`src/main/application/resolve-scope-path.ts`)
maps `scopeId` to a concrete absolute path at sync/session-spawn time — the path itself is never persisted
on the entity, only the id.

Project-era data (`scopes: ['project']` entities, `repoPath`-only sidecars) is no longer read: the one-time
boot migration (`WorkspaceModelMigration`) rescoped it to `workspace` and moved it into the target
workspace's data dir — see `docs/technical/architecture/reference/architecture.md`'s "Global / Workspace" section.

## Parts and links

A **part** is a plain `.md` file that belongs to an instruction, a skill or an agent. It is not an entity: no
sidecar, no urn, never synced on its own. MCP servers and hooks are JSON and have none. The rules live in
`src/shared/parts.ts`.

| Owner | File | Link in the owner's text |
|---|---|---|
| Instruction | `instructions/<part>.md` | `.air-ide/instructions/<part>.md` or `~/…` |
| Skill | any `.md` under `skills/<name>/` but `SKILL.md`; the app creates them in `references/` | relative to the skill folder |
| Agent | `agents/<name>/<part>.md` | `.air-ide/agents/<name>/<part>.md` or `~/…` |

- File name: `^[a-z0-9][a-z0-9-]*$`, up to 64 characters, never `instructions`, when the app creates or renames it.
- Any of those texts can also link to a **skill** (`…/skills/<name>/SKILL.md`) or an **agent**
  (`…/agents/<name>.md`), with the same Markdown: `Read [name](path)`. Plugin and detected items have no such file.
- A level links to its own files and to those of the levels above it: folder → workspace → Global. A skill's or
  agent's parts are linked only by that skill or agent.
- A skill reaches the channel with its whole folder. An agent's parts stay out of `.claude/agents` and
  `.cursor/agents`, which channels scan recursively, and are read by path.
- Renaming or moving a skill or agent keeps its folder; deleting it, or an instruction, deletes its parts.
- A link to a missing file makes the owner's status `error`, with the names in `brokenParts`.
- A skill that links to another customization is not self-contained: published in a plugin, that link does not
  resolve.

### `mcp`

- `def: McpServerDef` — Claude's `mcpServers.<name>` shape (`{ command, args?, env? }`, or `{ type: 'http' | 'sse', url, headers? }`), validated by `mcpServerDefSchema`.
- `name` is the server key and the file name: `^[A-Za-z0-9][A-Za-z0-9_.-]*$` (looser than the slug rule, since existing server names like `my_server` or `Notion` must stay importable).
- `scopes`/`scopeId` follow the shared single-scope rule. `env`/`headers` values are stored in plain text.

### `hook`

- `event: string`, `matcher?: string`, `handler` (Claude's handler shape: `command`, `http`, `mcp_tool`, `prompt` or `agent`, validated by `hookHandlerSchema`) — one (event, matcher, handler) tuple per entity, in Claude's shape. Cursor receives the translatable subset (see [Adapter targets](../../channels/reference/adapter-targets.md#merged-entries-mcp-and-hooks)).
- `name` (slug; generated as `hook-<8 hex>` in the UI), `scopes`/`scopeId` as above.

## Body

The Markdown body is unconstrained at the schema layer — `content: string` (skill/instruction) or `systemPrompt: string` (agent). Validation only covers the structured fields (frontmatter for skill/agent; the flat `Entity` fields in memory for instruction, since instruction has no on-disk frontmatter to validate).

## Scope semantics

| Scope | Meaning | Adapter target (typical) |
|---|---|---|
| `personal` | Global — applies machine-wide for the author. Stored in `~/.air-ide/`. | `~/.claude/` (instruction: **both** `~/.claude/CLAUDE.md` and `~/AGENTS.md`; skill/agent: `~/.claude/skills/<name>` / `~/.claude/agents/<name>.md`; and — when Cursor is enabled — the Cursor equivalents, personal instruction via the plugin under `~/.cursor/plugins/air-ide/`). |
| `workspace` | Applies to the `Workspace` (an opened folder) the entity's `scopeId` references. Stored in `<rootPath>/.air-ide/`. | For a workspace instruction: `<resolved Workspace.rootPath>/.claude/CLAUDE.md` + `<resolved Workspace.rootPath>/AGENTS.md`. For a workspace skill/agent: `<resolved Workspace.rootPath>/.claude/skills/<name>` / `.claude/agents/<name>.md` (and the Cursor equivalents). |

## Validation result

`EntityValidator.validate(entity)` (`src/main/application/services/entity-validator.ts`) does not return a result object — it **throws** on failure:

```ts
class EntityValidator {
  validate(entity: Entity): void; // throws DomainError on failure
}
```

On success it returns `void`. On failure it throws:

```ts
new DomainError('validation', 'Entity failed validation', {
  errors: Array<{ path: string; message: string }>,
});
```

`path` is the dotted Zod issue path rooted at the **entity field**, not `frontmatter` (e.g. `name`, `metadata.version`, `scopes[0]`) — there is no `frontmatter.` prefix, since the in-memory model is flat. `message` is Zod's own issue message (or the custom message supplied in `entity-schema.ts`, e.g. `'instruction name must be "default"'`). The dispatcher maps this straight to `IpcError { kind: 'validation', message: 'Entity failed validation', details: { errors } }` — see [IPC contract](../../architecture/reference/ipc-contract.md#dispatch-and-error-mapping). This replaced the old `SchemaValidator.validate()` → `ValidationResult` API and its curated error-`kind` taxonomy (`required`, `format`, `min-length`, …), which no longer exists; there is no per-issue `kind` field today, only `path` + `message`.

## See also

- [Architecture overview](../../architecture/reference/architecture.md) — where the validator sits in the layers.
- [IPC contract](../../architecture/reference/ipc-contract.md) — `skill.*` / `agent.*` / `instruction.*` methods that carry these entities over IPC.
- [PRD — schema validation as should-have](../../../product/about/explanation/prd.md#5-scope) — why the schema is currently lenient (`passthrough`) and what it would tighten if promoted from should-have.
