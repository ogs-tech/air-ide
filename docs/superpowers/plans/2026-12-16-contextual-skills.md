# Contextual skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A ✦ button where the task happens starts a session with an AIR skill already invoked (first two: commit and instructions), and the AIR plugin that ships them is listed, read-only, in Customizações.

**Architecture:** The skills are static files of the existing `air` plugin. `session.spawn` takes an optional `skill`; `SessionService` turns it into the CLI's initial prompt argument, or into the skill's text when the CLI cannot load the plugin. AIR is listed through its own IPC method, `agentPlugin.get`, so it never enters a plugin registry and every existing reader of installed plugins stays untouched.

**Tech Stack:** Electron, React + MUI, react-query, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-16-contextual-skills-design.md`. Listing mockup: `docs/superpowers/specs/2026-12-16-contextual-skills-mockup.html`, option A.

## Verified while planning

Throwaway plugins, `claude` 2.1.349 and `cursor-agent` 2026.12.15. Do not repeat these.

| Fact | Consequence |
|---|---|
| Claude runs `/air:commit` from `--plugin-dir`, with `disable-model-invocation: true` | Skill folder `commit` |
| Cursor loads `skills/` too, but without a namespace: `/commit` works, `/air:commit` does not | The command differs per channel |
| In Cursor, a user's own `commit` skill **wins** over the plugin's | AIR's Cursor folders and names are `air-commit`, `air-instructions`; `/air-commit` works |
| In Claude, `--add-dir` and `--mcp-config` take many values and swallow a prompt placed after them; `-- <prompt>` at the end works in both CLIs, also with Cursor's `--resume <id>` | The prompt is always the last argument, after `--` |
| Text after the command reaches the skill without any placeholder, spaces included | One skill text for both channels, no `$ARGUMENTS` |
| In an untrusted folder both CLIs show the trust dialog first, and the prompt does not answer it | Nothing to build |
| Claude titles sessions that started with a slash command (`ai-title`) | The app only needs a name until that title arrives |
| `FsEntityRepository` lists an `instructions.md` without `meta.json` (existing test) | Task 5 only adds the watch-and-sync half |
| MCP health already drops `plugin:*` / `plugin-*` servers of plugins that are not installed | `ide` is never reported outside a session; Task 6 pins it |

Not verified: a real interactive session past the trust dialog, and whether the user's answer "yes" in Claude is followed by the CLI's own permission prompt for `git commit` (expected, harmless).

## Changes from the spec

1. **Cursor gets `skills/air-commit` and `skills/air-instructions`**, not `skills/commit`. Otherwise the ✦ would run the user's own `commit` skill there. The list still shows `commit` and `instructions`.
2. **The Git view's "Commit" button opens with nothing staged**, as long as the repo has changes. Today it is disabled then, which would make ✦ unreachable in the case the spec covers ("with nothing staged, it asks what to include").
3. **`CommitBox` exists only in the Explorer's Git view** (`CommitBar` → `CommitPopover`). The footer has no commit popover, so there is one place to change.
4. **"Nova sessão" on an AIR skill runs that skill**, like its ✦. The current behavior (a draft `@path`) would resolve the name to the user's own skill.

## Global Constraints

- **No commits.** The author reviews the working tree and makes one commit. Work on `main`, no branch or worktree. This replaces the commit step of the usual template.
- Nothing is written to `~/.claude` or `~/.cursor` for this feature.
- The invocation is never typed into the PTY.
- Skill text, code, comments and test names in English; UI copy in pt-BR, sentence case.
- Exact copy: `✦ Commit com IA`, `Do app`, `Esta skill vem com o app e é somente leitura.`, `Visualizar`, `Nova sessão`.
- The commit skill adds no co-author or "Generated with" trailer and never pushes.
- Channels: the first available of Claude, then Cursor. With neither, every ✦ is hidden. LM Studio takes no plugin.
- Imports end in `.js`; services depend on ports only.
- Each task ends with `npm run lint && npm run typecheck` and its own tests green.

## Review Focus

Inputs the spec implies but does not spell out, most likely first. Each is pinned in the task named.

1. `/clear`, resume or the browser toggle on a ✦ session: the skill must not run again (Task 2).
2. A double click on ✦: one session, not two (Task 3).
3. A user's own `commit` skill: the ✦ still runs AIR's, opening one never shows the other, and neither row shows the other's state (Tasks 1, 7).
4. Início with nothing created: the "Nenhuma customização ainda" hint still shows, although AIR is always listed (Task 7).
5. ✦ on a Global instruction row from inside a workspace: the session runs in the home folder and edits `~/.air-ide`, not the workspace's file (Task 5).

## File Structure

| File | Responsibility |
|---|---|
| `src/shared/app-skills.ts` (new) | Skill names, labels, the `session.spawn` payload type |
| `src/main/application/agent-skills.ts` (new) | Text of both skills; file per channel; initial prompt per channel (pure) |
| `src/main/application/agent-plugin.ts` | Adds the skill files; `describeAgentPlugin()` for the listing |
| `src/shared/agent-plugin-info.ts` (new) | Type of the listing |
| `src/main/ipc/agent-plugin-handlers.ts` (new) | `agentPlugin.get` |
| `src/renderer/lib/app-skill-starter.ts` (new) | Registered opener + pure anchor choice |
| `src/renderer/components/workspace/PluginItems.tsx` (new) | The per-kind list under a plugin, extracted from `PluginTreeRow` |
| `src/renderer/components/workspace/AppPluginTreeRow.tsx` (new) | The AIR row |

---

### Task 1: The two skills in the plugin

**Files:**
- Create: `src/shared/app-skills.ts`, `src/main/application/agent-skills.ts`
- Modify: `src/main/application/agent-plugin.ts`
- Test: `tests/main/application/agent-skills.test.ts`, `tests/main/application/agent-plugin.test.ts`

**Interfaces (produced):**

```ts
// src/shared/app-skills.ts
export const APP_SKILL_NAMES = ['commit', 'instructions'] as const;
export type AppSkillName = (typeof APP_SKILL_NAMES)[number];
/** What a session is called until its CLI names the conversation. */
export const APP_SKILL_LABEL: Record<AppSkillName, string>; // commit: 'Commit', instructions: 'Instruções'
export interface SessionSkill { name: AppSkillName; args?: string }

// src/main/application/agent-skills.ts
export function agentSkillFile(channel: BridgeChannel, name: AppSkillName): { path: string; content: string };
export function agentSkillPrompt(channel: BridgeChannel, skill: SessionSkill, pluginLoaded: boolean): string;
```

- [ ] **Step 1: Failing tests**

```ts
it('names the skill per channel, so a Cursor user skill called commit cannot replace it', () => {
  expect(agentSkillFile('claude', 'commit').path).toBe('skills/commit/SKILL.md');
  expect(agentSkillFile('cursor', 'commit').path).toBe('skills/air-commit/SKILL.md');
  expect(agentSkillFile('claude', 'commit').content).toMatch(/^---\nname: commit\n/);
  expect(agentSkillFile('cursor', 'commit').content).toMatch(/^---\nname: air-commit\n/);
});
it.each(APP_SKILL_NAMES)('%s is explicit-only in both channels', (name) => {
  for (const channel of ['claude', 'cursor'] as const)
    expect(agentSkillFile(channel, name).content).toContain('\ndisable-model-invocation: true\n');
});
it('invokes the skill, with its arguments', () => {
  expect(agentSkillPrompt('claude', { name: 'commit' }, true)).toBe('/air:commit');
  expect(agentSkillPrompt('cursor', { name: 'commit' }, true)).toBe('/air-commit');
  expect(agentSkillPrompt('claude', { name: 'instructions', args: '/a b/instructions.md' }, true)).toBe('/air:instructions /a b/instructions.md');
});
it('sends the text without frontmatter when the plugin is not loaded', () => {
  const prompt = agentSkillPrompt('claude', { name: 'instructions', args: '/x/instructions.md' }, false);
  expect(prompt).not.toMatch(/^[-/]/); // neither an option nor a command
  expect(prompt).not.toContain('disable-model-invocation');
  expect(prompt.endsWith('\n\nARGUMENTS: /x/instructions.md')).toBe(true);
});
```

In `agent-plugin.test.ts`, add the two skill paths to both `Object.keys(...)` expectations.

- [ ] **Step 2: Run** `npx vitest run tests/main/application/agent-skills.test.ts tests/main/application/agent-plugin.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement.** Both bodies, identical in the two channels:

`commit` (description: `Propose a commit for this repository and make it after you approve`):

```markdown
Make one commit in the Git repository of the current folder. Answer in the language the user writes in; until they write, use the language of the project's commit history.

1. Run `git status` and read the staged diff (`git diff --staged`). If this is not a Git repository or there are no changes, say so and stop.
2. If nothing is staged, list the changed files and ask which to include. Stage only what the user names. If something is staged, leave the rest alone.
3. Find the project's commit convention: the contributing guide, agent instructions (`AGENTS.md`, `CLAUDE.md`), commitlint config, `git config commit.template`, and the last 30 commit subjects. With none of them, use Conventional Commits.
4. Show the files and the proposed message, then ask whether to commit. Mention anything in the diff that should not be committed, such as a secret or debug code.
5. Commit only after the user clearly says yes to that message. A request to change it is not a yes: show the new message and ask again.
6. Show the new commit's hash and subject. If a hook fails, show its output and ask what to do.

Never push, amend, or skip hooks. Use exactly the approved message: no co-author line and no "Generated with" line, even if your defaults add one.
```

`instructions` (description: `Create or change the instructions your agents read, at one level`):

```markdown
Help the user change the instructions their agents read. Answer in the language the user writes in.

The request may come with the path of the file to change. Without one, ask which level to change:
- Global, for every project: `~/.air-ide/instructions/instructions.md`
- This project: `.air-ide/instructions/instructions.md` in the project folder

1. Read that file and the parts it links to. If it does not exist yet, say you will create it.
2. Ask what the agents should do differently, unless the user already said it.
3. Edit the file. Change only what the request needs.

Rules:
- Edit only files in that `instructions` folder. `CLAUDE.md`, `AGENTS.md` and Cursor rules are produced from it by AIR IDE: never edit them.
- The main file is plain Markdown without frontmatter. Do not create `meta.json`.
- Keep the main file short: every session reads all of it. Write direct, checkable rules and remove what they replace.
- Move a long topic to a part: a file beside it, named in lowercase letters, digits and hyphens (`testing.md`).
- Link a part as `[testing](.air-ide/instructions/testing.md)`, relative to the project folder. When the instructions folder is under the home folder and not in a project, use the path from home: `[testing](~/.air-ide/instructions/testing.md)`. Say when to read it: "Before writing tests, read [testing](…)".
- The user may review each edit as a diff. If one is refused, ask what to change instead of trying again.
```

`agentPluginFiles(channel)` spreads both files into its result.

- [ ] **Step 4: Run** the same command. Expected: PASS.

---

### Task 2: `session.spawn` with a skill

**Files:**
- Modify: `src/main/application/ports/session-runtime-port.ts`, `src/main/infrastructure/session-runtime/node-pty-session-adapter.ts`, `src/main/application/services/session-service.ts`, `src/main/ipc/session-handlers.ts`, `src/renderer/components/workspace/SessionsTreeGroup.tsx` (`liveLabelOf`)
- Test: the matching files in `tests/main/**` and `tests/renderer/components/workspace/SessionsTreeGroup.test.tsx`

**Interfaces:**
- Consumes: `SessionSkill`, `APP_SKILL_LABEL`, `agentSkillPrompt` (Task 1).
- Produces: `SessionSpawnOptions.initialPrompt?: string`; `SessionService.spawn(anchor, harness?: ChannelId, skill?: SessionSkill)`; IPC `session.spawn { anchor, harness?, skill?: { name, args? } }`.

- [ ] **Step 1: Failing tests**

`node-pty-session-adapter.test.ts`, with the existing argument-recording stub:
- `puts the initial prompt last, after --`: with `addDirs`, `mcpConfigPath` and `plugin` set, the last two args are `['--', '/air:commit']`.
- `passes no -- without an initial prompt`.

`session-service.test.ts`, in the `agent plugin and review` block:

```ts
it('starts a session with the skill as its initial prompt and name', async () => {
  const s = await service.spawn(WORKSPACE_ANCHOR, 'claude', { name: 'commit' });
  expect(claudeSession.spawnCalls[0]?.opts.initialPrompt).toBe('/air:commit');
  expect(s.label).toBe('Commit');
  expect(claudeSession.writes).toEqual([]);
});
it('sends the skill text when the CLI cannot load the plugin', async () => {
  claudeSession.plugin = false;
  await service.spawn(WORKSPACE_ANCHOR, 'claude', { name: 'commit' });
  expect(claudeSession.spawnCalls[0]?.opts.initialPrompt).toMatch(/^Make one commit/);
});
it.each(['resume', '/clear', 'browser toggle'])('does not run the skill again on %s', …); // second spawnCall: initialPrompt undefined
it('after /clear the new session is Untitled', …);
it('refuses a skill on LM Studio and on an entity anchor', …); // DomainError 'validation'; no spawnCalls
```

Also: the text fallback when the service has no `bridge`; the Cursor prompt is `/air-commit`.

`session-handlers.test.ts`: `skill` reaches the service; an unknown `skill.name` is `validation`; omitting it keeps today's calls unchanged.

`SessionsTreeGroup.test.tsx`: a live workspace session labelled `Commit` with no history entry reads "Commit"; with a history title, the title wins.

- [ ] **Step 2: Run** `npx vitest run tests/main/infrastructure/session-runtime tests/main/application/services/session-service.test.ts tests/main/ipc/session-handlers.test.ts tests/renderer/components/workspace/SessionsTreeGroup.test.tsx`. Expected: the new cases FAIL.

- [ ] **Step 3: Implement**
- Adapter: `withExtras` appends `...(opts.initialPrompt !== undefined ? ['--', opts.initialPrompt] : [])` last.
- `launch` and `spawnPty` take `{ review?: boolean; skill?: SessionSkill }` in place of their trailing `inheritedReview` / `review` parameter. Only the `spawn → launch` path passes `skill`. `spawnPty` builds the prompt after `bridge.prepare`, with `pluginLoaded = plugin !== undefined`.
- Label of a new session: `skill ? APP_SKILL_LABEL[skill.name] : UNTITLED_LABEL` for workspace and Início anchors.
- `liveLabelOf`: `entry?.title ?? session.label` for those anchors. `session.label` already is `Untitled` or a real title.

- [ ] **Step 4: Run** the same command. Expected: PASS.

---

### Task 3: The starter and "✦ Commit com IA"

**Files:**
- Create: `src/renderer/lib/app-skill-starter.ts`
- Modify: `src/renderer/hooks/use-run-channels.ts`, `src/renderer/screens/workspace/WorkspaceScreen.tsx`, `src/renderer/components/workspace/git/{CommitBox,CommitPopover,CommitBar,GitViews}.tsx`, `src/renderer/components/workspace/git/use-git-actions.ts`, `src/renderer/hooks/use-git.ts`
- Test: `tests/renderer/lib/app-skill-starter.test.ts`, `tests/renderer/hooks/use-run-channels.test.tsx`, `tests/renderer/components/workspace/ExplorerPanelContent.test.tsx` (its `git.generateCommitMessage` cases go)

**Interfaces (produced):**

```ts
// src/renderer/lib/app-skill-starter.ts
export type AppSkillRequest =
  | { name: 'commit'; folder?: string }
  | { name: 'instructions'; level?: PartLevel };
export function registerAppSkillStarter(next: ((request: AppSkillRequest) => void) | null): void;
export function startAppSkill(request: AppSkillRequest): void; // no-op while WorkspaceScreen is not mounted
export function appSkillAnchor(request: AppSkillRequest, open: { workspaceId: string; folders: readonly string[] } | null): SessionAnchor;

// src/renderer/hooks/use-run-channels.ts
/** Where a ✦ starts its session: the first available of Claude and Cursor, or `null` (hide the ✦). */
export function useAppSkillChannel(): 'claude' | 'cursor' | null;
```

- [ ] **Step 1: Failing tests**

`appSkillAnchor`, with `open = { workspaceId: 'w', folders: ['/a', '/b'] }` unless said:

| Request | Anchor |
|---|---|
| `commit`, folder `/b` | workspace `w`, `folders: ['/b']` |
| `commit`, no folder | workspace `w`, no `folders` |
| `instructions`, level `{ scope: 'personal' }` | `{ kind: 'personal' }`, although a workspace is open |
| `instructions`, level workspace + folder `/b` | workspace `w`, `folders: ['/b']` |
| `instructions`, level workspace, no folder | workspace `w`, `folders: ['/a', '/b']`; no `folders` when the workspace has one folder |
| any without folder or level, `open = null` | `{ kind: 'personal' }` |

`useAppSkillChannel`: Claude when both are available; Cursor when Claude is disabled or not installed; `null` with only LM Studio.

`ExplorerPanelContent.test.tsx`:
- `✦ Commit com IA starts the skill in the repo's folder and closes the popover` (spy on the registered starter: called once with `{ name: 'commit', folder }`).
- `the commit popover opens with changes and nothing staged`: the bar reads `Commit`, ✦ is enabled, the plain Commit is disabled.
- `the bar is disabled on a clean repo`.
- `the ✦ is hidden without Claude and Cursor; message, Amend and Commit still work`.

- [ ] **Step 2: Run** those three files with `npx vitest run`. Expected: FAIL.

- [ ] **Step 3: Implement**
- `CommitBox` loses `onGenerate` and all generate/replace state, the `git-generate-*` elements and the "Faça stage…" hint. It gains `hasChanges: boolean` and `onCommitWithAi?: () => void`. The button (`data-testid="git-commit-ai"`, label `✦ Commit com IA`) takes the place of `✦ Gerar`, is rendered only when `onCommitWithAi` is given, and is disabled when `busy || !hasChanges`.
- `CommitBar` takes `changedCount` (`repo.files.length`) and `folder?`; disabled when `busy || changedCount === 0`; label `Commit (n)` with staged files, else `Commit`.
- `WorkspaceScreen` registers the starter beside `registerReviewOpener`. It calls `session.spawn { anchor, harness, skill }`, then does what `spawnSession` does after its own spawn (open the tab, invalidate `sessionsQueryKey`, error toast). A ref ignores requests while one is in flight (Review Focus 2). Resolving a level's path arrives in Task 5; until then only `commit` is started.
- Remove `useGitGenerateCommitMessage` and `generateCommitMessage` from the renderer.

- [ ] **Step 4: Run** `npx vitest run --project jsdom`. Expected: PASS.

---

### Task 4: Remove the commit message generator

**Files:**
- Delete: `src/main/application/services/commit-message-service.ts`, `src/main/application/services/git/{commit-convention,commit-prompt}.ts`, `src/main/application/ports/{commit-message-generator-port,convention-source-port}.ts`, `src/main/infrastructure/claude-cli/claude-cli-commit-message-generator.ts`, `src/main/infrastructure/git/fs-convention-source.ts`, and their tests
- Modify: `src/main/index.ts`, `src/main/application/workspace-scoped-services.ts`, `src/main/ipc/{registry,git-handlers}.ts`, `src/shared/git.ts` (`GitGenerateCommitMessageResult`), `src/main/application/ports/repo-git-port.ts`, `src/main/infrastructure/git/simple-git-repo-client.ts`, `src/main/application/services/__fixtures__/fake-repo-git-port.ts`
- Test: `tests/main/ipc/{git-handlers,registry,settings-set-language}.test.ts`, `tests/main/application/workspace-scoped-services.test.ts`, `tests/main/infrastructure/git/simple-git-repo-client.test.ts`

**Interfaces:** `buildGitHandlers(service: GitService)`. `RepoGitPort` loses `stagedDiff`, `stagedStat`, `recentSubjects` and `commitTemplate`, which only the generator used, and helpers left unused by that go too. `claude-cli-mcp-probe.ts` and the publisher's own `commitMessage` field are unrelated: keep them.

- [ ] **Step 1:** Delete and unwire. No new test: the behavior is gone, and the existing suites must stay green without its cases.
- [ ] **Step 2: Run** `grep -rniE "generateCommitMessage|CommitMessageService|CommitMessageGenerator|ConventionSource|commit-prompt|commit-convention" src tests e2e`. Expected: no output.
- [ ] **Step 3: Run** `npm run typecheck && npx vitest run --project node`. Expected: PASS.

---

### Task 5: ✦ on the instruction rows

**Files:**
- Modify: `src/main/application/services/instruction-part-service.ts`, `src/main/ipc/instruction-part-handlers.ts`, `src/renderer/components/workspace/{InstructionTreeRow,CustomizationsList}.tsx`, `src/renderer/screens/workspace/WorkspaceScreen.tsx`
- Test: `tests/main/application/services/{instruction-part-service,entity-watch-service}.test.ts`, `tests/main/ipc/instruction-part-handlers.test.ts`, `tests/renderer/components/workspace/{InstructionTreeRow,CustomizationsList}.test.tsx`

**Interfaces:**
- Consumes: `startAppSkill`, `useAppSkillChannel` (Task 3).
- Produces: `InstructionPartService.mainPath(level: PartLevel): string`; IPC `instructionPart.mainPath { level } → { absolutePath: string }`; `InstructionTreeRow` prop `onAskAi?: () => void`.

- [ ] **Step 1: Failing tests**
- `mainPath` gives, without touching disk: Global → `<globalDataDir>/instructions/instructions.md`; single-folder workspace → `<root>/.air-ide/instructions/instructions.md`; one folder of a multi-folder workspace → that folder's; its shared level → `<home>/.air-ide/workspaces/<id>/data/instructions/instructions.md`. A level that is not open is `validation`.
- `entity-watch-service.test.ts`, with a real `FsEntityRepository` on a temp dir: `syncs a first instructions.md written without meta.json` (`syncEntity` gets the instruction with the workspace's `scopeId`, and the change event is emitted).
- `InstructionTreeRow`: with `onAskAi`, the ✦ (`data-testid="row-ai-<rowTestId>"`, accessible name `Editar instruções com IA`) shows on a saved row, on a placeholder and on a row offering a detected file. Clicking it calls `onAskAi` once and does not open the row. Without the prop there is no ✦.
- `CustomizationsList`: each row passes its own level: `personal`, `workspace`, `workspace` + folder. From inside a workspace the Global row still passes `personal` (Review Focus 5). No ✦ when `useAppSkillChannel()` is `null`.

- [ ] **Step 2: Run** those files with `npx vitest run`. Expected: FAIL.

- [ ] **Step 3: Implement**
- `mainPath` joins `openLevel(level).dataDir`, `INSTRUCTIONS_DIR` and `MAIN_INSTRUCTION_FILE`.
- The ✦ is an icon button (`Sparkles`, 14) in the row's `actions`, before `⋯`, revealed on hover and focus like it. It stops propagation.
- `WorkspaceScreen`'s starter: for `instructions` with a level, resolve `instructionPart.mainPath` first and pass it as `skill.args`; without a level, pass no args.

- [ ] **Step 4: Run** the same files. Expected: PASS.

---

### Task 6: AIR in main: what it ships, and the refusals

**Files:**
- Create: `src/shared/agent-plugin-info.ts`, `src/main/ipc/agent-plugin-handlers.ts`
- Modify: `src/main/application/agent-plugin.ts`, `src/shared/entity.ts`, `src/shared/mcp.ts`, `src/main/application/services/plugin-service.ts`, `src/main/ipc/registry.ts`
- Test: `tests/main/application/agent-plugin.test.ts`, `tests/main/ipc/agent-plugin-handlers.test.ts`, `tests/main/application/services/{plugin-service,skill-service}.test.ts`, `tests/main/application/services/health/` (the MCP runtime collector's file)

**Interfaces (produced):**

```ts
// src/shared/agent-plugin-info.ts
/** Display name and tree key. Plugin ids are lowercase, so no installed plugin can have it. */
export const AGENT_PLUGIN_TITLE = 'AIR';
export interface AgentPluginHook {
  id: string; event: string; matcher: string;
  handler: { type: 'command'; command: string; timeout: number };
  source: { kind: 'plugin'; pluginId: string };
}
export interface AgentPluginInfo { skills: Skill[]; mcps: McpServer[]; hooks: AgentPluginHook[] }

// src/shared/entity.ts: EntityProvenance gains 'app' (McpProvenance's plugin variant in mcp.ts too)
export function isAppSource(source: EntitySource): boolean; // plugin source with provenance 'app'

// src/main/application/agent-plugin.ts
export function describeAgentPlugin(): AgentPluginInfo;
```

Urns: `urn:skill:air:commit`, `urn:skill:air:instructions`, `urn:mcp:air:ide`, `urn:hook:air:review`. The prefix keeps them apart from a user's own `commit` and from Claude's built-in `ide` (Review Focus 3).

- [ ] **Step 1: Failing tests**

```ts
it('describes each item once, read-only, under its own urn', () => {
  const air = describeAgentPlugin();
  expect(air.skills.map((s) => [s.urn, s.name, s.explicitOnly])).toEqual([
    ['urn:skill:air:commit', 'commit', true],
    ['urn:skill:air:instructions', 'instructions', true],
  ]);
  expect(air.mcps.map((m) => m.name)).toEqual(['ide']);
  expect(air.mcps[0]?.health).toBeUndefined();
  expect(air.hooks.map((h) => h.event)).toEqual(['PreToolUse']);
  expect(air.skills.every((s) => isAppSource(s.source))).toBe(true);
});
```

- `plugin-service.test.ts`: `remove`, `toggle`, `update`, `deleteOwned` and `publish` of `air` each reject with `OperationNotAllowedForOriginError` (`details.origin: 'app'`) and touch neither settings nor registry. A real plugin named `air` in the registry can still be toggled and removed. `list('personal')` never contains AIR.
- `skill-service.test.ts`: `a user's skill named commit is listed, saved and deleted`.
- MCP runtime collector: failing logs for `plugin:air:ide` and `plugin-air-ide` produce no check.

- [ ] **Step 2: Run** those files with `npx vitest run`. Expected: FAIL, except the skill-service and collector cases, which pin behavior that already holds.

- [ ] **Step 3: Implement**
- `describeAgentPlugin` reads the Claude files: skills through `parseEntityFile`, then the urn above, `scopes: ['personal']` and `source: { kind: 'plugin', pluginId: 'air', provenance: 'app' }`; the server has `scope: 'plugin'`, `transport: 'stdio'`, `enabled: true`.
- `PluginService`: a private `assertNotAppPlugin(id, scope, operation)` at the top of the five methods, throwing when `id === AGENT_PLUGIN_NAME` and neither the app's registry nor Claude's has it.
- `agentPlugin.get {}` returns `describeAgentPlugin()`. Do not add AIR to `PluginProvenanceService`, `pluginService.list` or `customization.status`.

- [ ] **Step 4: Run** the same files. Expected: PASS.

---

### Task 7: AIR in Customizações

**Files:**
- Create: `src/renderer/hooks/use-agent-plugin.ts`, `src/renderer/components/workspace/PluginItems.tsx`, `src/renderer/components/workspace/AppPluginTreeRow.tsx`
- Modify: `src/renderer/lib/customization-tree.ts`, `src/renderer/hooks/use-customization-tree.ts`, `src/renderer/components/workspace/{PluginTreeRow,EntityTreeRow,McpTreeRow,CustomizationsList}.tsx`, `src/renderer/components/ReadOnlyNotice.tsx`, `src/renderer/components/workspace/customization-page/{CustomizationPage,PathLine}.tsx`
- Test: `tests/renderer/lib/customization-tree.test.ts`, `tests/renderer/components/workspace/{AppPluginTreeRow,EntityTreeRow,McpTreeRow,CustomizationsList}.test.tsx`, the `CustomizationPage` test file

**Interfaces:**
- Consumes: `agentPlugin.get`, `AGENT_PLUGIN_TITLE`, `isAppSource` (Task 6); `startAppSkill`, `useAppSkillChannel` (Task 3).
- Produces: `TreeInput.agentPlugin?: AgentPluginInfo`; `TreeEntity` variant `{ kind: 'app-plugin'; items: TreeItem[] }`; `CustomizationTree.blank: boolean` (no row besides AIR and placeholders, ignoring search and chip).

- [ ] **Step 1: Failing tests**

`customization-tree.test.ts`:
- `lists AIR once in Plugins, with its four items nested`: origin `local` at Início, `global` inside a workspace. The Plugins count includes it, and no kind group lists its items.
- `keeps a user's commit skill beside AIR's`: two rows, distinct `key` and `urn`. An `error` status on `urn:skill:commit` or `urn:mcp:ide` does not reach AIR's items.
- `searching "commit" shows AIR with only its commit skill`.
- `an installed plugin called air keeps its own row and items`.
- `blank is true with only AIR, false with one user skill`.

Components:
- The AIR row shows `AIR` and `Do app`, expands to Skills 2 · MCP 1 · Hooks 1, has no `⋯` and no context menu.
- An AIR skill row: a click calls `onEdit('skill', value, false)` (the customization page); its menu is exactly `Visualizar`, `Nova sessão`; `Nova sessão` calls `startAppSkill({ name: 'commit' })` and not `onNewAction`. With no skill channel the menu is only `Visualizar`.
- The AIR MCP row does not open `McpPage`; its tooltip reads `Ferramentas do editor, disponíveis dentro das sessões`.
- The page for an AIR skill: notice `Esta skill vem com o app e é somente leitura.`, chip `Plugin AIR`, path `skills/commit/SKILL.md`, no save button, no `ChannelSyncDots`. For another plugin's skill the current notice is unchanged.
- `CustomizationsList` at Início with only AIR still shows `control-panel-blank` (Review Focus 4).

- [ ] **Step 2: Run** those files with `npx vitest run`. Expected: FAIL.

- [ ] **Step 3: Implement**
- `useAgentPlugin()`: query key `['agent-plugin']`, `staleTime: Infinity`. Anything without a `skills` array counts as absent, since existing tests mock unknown methods.
- The model nests AIR's items with `parent: AGENT_PLUGIN_TITLE` and treats `app-plugin` like `plugin` wherever it checks for a plugin row. Items use their own urn, not `entityUrn(kind, name)`.
- Extract `groupByKind` and the per-kind list from `PluginTreeRow` into `PluginItems`, used by both plugin rows; no behavior change there.
- Session usage reads the names the CLIs report: `air:commit` for the skill, `plugin_air_ide` for the server.
- `isBlank` in `CustomizationsList` becomes `!filtered && tree.blank`.

- [ ] **Step 4: Run** `npx vitest run --project jsdom`. Expected: PASS. Existing tests that count plugins or the total change only if they mock `agentPlugin.get`.

---

### Task 8: E2E, docs and final gate

**Files:**
- Modify: `e2e/fixtures/cli-stubs.ts`, `e2e/fixtures/stub-agent.cjs`, `e2e/product/customizations/browse-and-search.spec.ts`
- Create: `e2e/product/sessions/contextual-skills.spec.ts`
- Docs: `CLAUDE.md`; `docs/technical/architecture/reference/{architecture,ipc-contract,on-disk-layout}.md`; `docs/product/source-control/how-to/use-the-git-panel.md`; `docs/product/customizations/how-to/{write-instructions,install-plugins-and-marketplaces}.md`; `docs/product/sessions/how-to/start-and-manage-sessions.md`

- [ ] **Step 1: Teach the stubs.** The text after a final `--` is handled as a first prompt, printed as `> <first line>` like the real CLIs echo it.
- `/air:commit` and `/air-commit` (title `Commit staged changes`): print the staged file names and `Proposed: Update notes. Commit? (yes/no)`. The next line `yes` runs `git commit -m "Update notes"` and prints `committed`; anything else prints `nothing committed`.
- `/air:instructions <path>` (title `Edit the instructions`): print `editing <path>`.
- New action `write <path> <text>` in `stub-agent.cjs`: like `edit`, for a file that may not exist, with Claude's `Write` payload (`file_path`, `content`).

- [ ] **Step 2: Write the specs.** Titles must be readable and the driven session selected, as in `review-edits.spec.ts`.

`contextual-skills.spec.ts`:
- `✦ Commit com IA opens a focused session in the repo and commits only after the yes`: the tab is active, its row is selected and reads `Commit` then the CLI's title; `cwd` is the repo; `git log` is unchanged until `yes`.
- `Answering no leaves the repository as it was`.
- `/clear does not run the skill again`, `Encerrar ends it`, `Switching to Início and back keeps it running`.
- `✦ on a workspace with no instructions creates them after Aceitar`: the row becomes a saved one and `<root>/.claude/CLAUDE.md` exists.
- `✦ on the Global row, from a workspace, edits the home file`: the prompt holds `~/.air-ide`'s absolute path and `cwd` is the home folder.
- `An old CLI gets the skill as text` (`pluginDir: false`): the first prompt starts with `Make one commit`.

`browse-and-search.spec.ts`: AIR expands at Início and, in a workspace, under Global; its `commit` opens read-only with the notice; a user's own `commit` opens editable in another tab.

- [ ] **Step 3: Run** `npm run test:e2e`. Expected: PASS. Fix older specs that assert a plugin count or a total without AIR. If a stale Electron blocks the launch: `pkill -f ai-companion-e2e-userdata`.

- [ ] **Step 4: Docs.**
- `CLAUDE.md`: the app has no headless AI path any more. AI work runs in a session with an AIR skill, and the `air` bullet gains the skills, the per-channel names and `agentPlugin.get`.
- `ipc-contract.md`: remove `git.generateCommitMessage` (table and the `folder` list); add `session.spawn`'s `skill`, `instructionPart.mainPath` and `agentPlugin.get`.
- `architecture.md`: remove `commit-message-service`; in "Agent plugin bounded context" describe the skills, why Cursor's names differ, and why AIR is outside the plugin registries.
- `on-disk-layout.md`: `agent-plugin/*` also holds the skills.
- Product docs: "Generate the message with AI" becomes "Commit with AI"; ✦ on instruction rows; the AIR row under Plugins; both commands typed by hand (`/air:commit` in Claude, `/air-commit` in Cursor).
- `grep -rn "claude -p" CLAUDE.md docs/product docs/technical` must not describe it as an app feature.
- Screenshot `use-the-git-panel/04-commit-popover.png` shows the old button: regenerate it with `npm run docs:screenshots` and keep only the images this change affects.

- [ ] **Step 5: Gate.** Run `npm run lint && npm run typecheck && npm test`. Expected: all green, coverage thresholds met.

- [ ] **Step 6: Check in the running app and report what was not checked.** With `npm run dev`: ✦ commit and ✦ instructions in a real `claude` session and, with Claude disabled, in `cursor-agent`; a folder the CLI does not trust yet (the dialog waits, then the skill runs); AIR and the ✦ in light and dark themes.
