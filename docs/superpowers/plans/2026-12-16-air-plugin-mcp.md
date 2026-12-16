# `air` plugin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents in Claude and Cursor sessions can read the editor and open files, and every edit they propose is shown as a diff and applied only after the user accepts it.

**Architecture:** The app writes one static plugin folder per channel and passes it with `--plugin-dir`. The plugin holds a blocking `PreToolUse` hook (review) and an MCP server (editor tools). Both are small Node scripts run by the app's own Electron binary, and they talk to the app through a per-session directory of request and answer files. In main, `ReviewService` owns pending reviews and `EditorBridgeService` answers the tools; `SessionService` only holds the session in "needs input" while a review is pending.

**Tech Stack:** Electron 41, electron-vite 5, React + MUI, react-query, Vitest, Playwright. No new dependency: the MCP server is hand-written JSON-RPC over stdio (the alternative, `@modelcontextprotocol/sdk`, is not worth it for three tools), and hunks come from `git diff --no-index` through the existing `parseFileDiff`.

**Spec:** `docs/superpowers/specs/2026-12-16-air-plugin-mcp-design.md`

## Verified while planning

Throwaway plugins, `claude` 2.1.348 and `cursor-agent` 2026.12.15. Do not repeat these.

| Fact | Consequence |
|---|---|
| Claude `--plugin-dir` loads `hooks/hooks.json` and `.mcp.json`; `${VAR}` expands; hooks inherit the PTY's env | Plugin files are static; everything per session goes through env vars |
| Claude `permissionDecision: "allow"` skips the permission prompt; `"deny"` and exit code 2 leave the file untouched; no output falls back to the CLI's own rules | One click per edit; "review off" = no output |
| Claude MCP tools prompt unless `permissions.allow` has `mcp__plugin_<plugin>_<server>`; passing it in `--settings` works | Add the rule to the app's existing `--settings` JSON |
| Claude sends `server/discover` before `initialize` | Unknown methods must answer JSON-RPC error `-32601`, never hang |
| Cursor: `allow`, `deny` and a crashing hook behave as expected; `{}` falls back to its own rules; **empty output blocks** (`failClosed`) | "Review off" prints `{}` for Cursor, nothing for Claude |
| Cursor loads the plugin's MCP server without `--approve-mcps` | Do not pass it: it approves *every* MCP server the user has |
| Cursor names the server `plugin-<folder name>-ide` | The plugin folder is named `air` |
| The Electron binary runs both scripts with `ELECTRON_RUN_AS_NODE=1` | No `node` on `PATH` needed |

Still open, checked in Task 11: Cursor's own prompt after `allow` outside "Run Everything" (this machine runs in that mode), and waits of many minutes.

## Changes from the spec

1. **Requests do not go in the signal file.** The existing `PreToolUse` signal hook runs in parallel with ours on every edit and appends its line in three separate writes, so lines can interleave and a lost request would hang the agent. Each session gets a directory instead, with one file per request.
2. **The selection is not written to disk.** The state file holds only `appPid` and `reviewEnabled`; `get_selection` and `list_open_files` are requests like `open_file`.
3. **A CLI without `--plugin-dir` still starts**, without plugin or review, and the UI says review is unavailable.

## Global Constraints

- Nothing is written to `~/.claude` or `~/.cursor` for this feature.
- Every failure denies, with a reason the agent can read. Only "review off" and Claude's plan mode give no decision.
- Wait limit 3600 s (`REVIEW_WAIT_MS`); hook `timeout` 3900 in both `hooks.json` files.
- Reviewed tools: Claude `Edit|MultiEdit|Write`, Cursor `Write`. Review is on by default, per session.
- LM Studio gets no plugin.
- Plugin name `air`, MCP server name `ide`, tools `get_selection`, `list_open_files`, `open_file`.
- Services depend on ports, never on `node:fs`. Imports end in `.js`. Strict TS.
- UI copy in pt-BR (**Recusar** / **Aceitar**); code, tests and text read by the agent in English.
- **Do not commit**, on any task. Work on `main` and leave the working tree for the author's review.
- No UI code before the mockups of Task 7 are approved.

## Review Focus

- The user presses Esc in the terminal, or the CLI dies, while a hook waits → the review disappears and the session leaves "waiting" (Tasks 2 and 4).
- `old_string` is missing, repeated without `replace_all`, or the file uses CRLF → deny with the cause, or a correct diff; never an unseen edit (Task 3).
- Another signal arrives during a review (a parallel tool, a key typed in the terminal) → the session still shows as waiting (Task 5).
- An older CLI without `--plugin-dir` → the session starts as it does today (Task 5).
- Claude in plan mode → the hook gives no decision, so an **Aceitar** can never bypass plan mode (Task 1).

## File map

| File | Responsibility |
|---|---|
| `src/shared/ide-bridge.ts` | Env names, wire types, limits |
| `src/shared/review.ts`, `src/shared/editor-state.ts` | Types shared with the renderer |
| `src/main/bridge/{bridge-client,review-hook,mcp-server}.ts` | Logic of the two scripts, testable without a process |
| `src/main/bridge/{review-hook,mcp-server}-main.ts` | Entry points: stdin, stdout, exit code |
| `src/main/application/ports/{ide-bridge-port,review-files-port}.ts` | Ports |
| `src/main/infrastructure/ide-bridge/fs-ide-bridge-adapter.ts` | Request and answer files, liveness |
| `src/main/infrastructure/git/git-review-files-adapter.ts` | Reads bytes, makes hunks |
| `src/main/application/edit-proposal.ts` | Payload + file → proposed content (pure) |
| `src/main/application/agent-plugin.ts` | Contents of the plugin folders (pure) |
| `src/main/application/services/{review-service,editor-bridge-service,agent-plugin-installer}.ts` | Use cases |
| `src/main/ipc/ide-handlers.ts` | `review.*` and `ide.*` |
| `src/renderer/components/workspace/review/*`, `src/renderer/hooks/use-review.ts` | Diff tab, switch, row entry |
| `src/renderer/lib/editor-state-reporter.ts` | Reports selection and open files to main |

---

### Task 1: Wire contract and review hook

**Files:**
- Create: `src/shared/ide-bridge.ts`, `src/main/bridge/bridge-client.ts`, `src/main/bridge/review-hook.ts`, `src/main/bridge/review-hook-main.ts`
- Modify: `electron.vite.config.ts`, `electron.vite.alt.config.ts`
- Test: `tests/main/bridge/review-hook.test.ts`, `tests/main/bridge/bridge-client.test.ts`

**Interfaces (produced, in `src/shared/ide-bridge.ts`):**

```ts
export const BRIDGE_DIR_ENV = brandEnv('BRIDGE_DIR');   // per session
export const BRIDGE_NODE_ENV = brandEnv('NODE');        // process.execPath
export const BRIDGE_BIN_ENV = brandEnv('BRIDGE_BIN');   // folder of the built scripts
export const AGENT_PLUGIN_NAME = 'air';
export const AGENT_PLUGIN_SERVER = 'ide';
export const REVIEW_WAIT_MS = 3_600_000;
export const REVIEW_HOOK_TIMEOUT_S = 3_900;
export type BridgeChannel = 'claude' | 'cursor';
export interface BridgeState { appPid: number; reviewEnabled: boolean }
export type BridgeRequest =
  | { id: string; pid: number; kind: 'review'; channel: BridgeChannel; payload: Record<string, unknown> }
  | { id: string; pid: number; kind: 'tool'; tool: string; args: Record<string, unknown> };
export type ReviewAnswer = { decision: 'allow' } | { decision: 'deny'; reason: string };
export type ToolAnswer = { ok: true; text: string } | { ok: false; error: string };
```

Files in the session's directory: `state.json`, `<id>.request.json`, `<id>.answer.json`. `id` is a UUID. Every write is temp file + rename, mode `0600`.

- `bridge-client.ts`: `request<A>(dir: string, body: { kind: 'review'; channel; payload } | { kind: 'tool'; tool; args }, opts: { waitMs: number; deps?: BridgeDeps }): Promise<A | 'timeout' | 'app-closed'>` (adds `id` and `pid`; polls every 150 ms; removes both files when it returns) and `readState(dir: string): Promise<BridgeState>`.
- `BridgeDeps { now(): number; sleep(ms: number): Promise<void>; isAlive(pid: number): boolean }`, defaulting to the real ones.
- `review-hook.ts`: `runReviewHook(input: { channel: BridgeChannel; stdin: string; env: NodeJS.ProcessEnv; deps?: BridgeDeps }): Promise<string>` returns the stdout text and never rejects.

- [ ] **Step 1: Failing tests.** Use a temp directory and a fake clock. In `review-hook.test.ts`, with `deny(channel, text)` asserting the channel's deny shape and a reason containing `text`:

```ts
it('prints the allow decision in each channel format', ...)
// claude → {"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow"}}
// cursor → {"permission":"allow"}
it('passes the rejection reason to the agent', ...)
// claude → permissionDecision "deny" + permissionDecisionReason; cursor → permission "deny" + agent_message + user_message
it('gives no decision when review is off', ...)                 // claude '' ; cursor '{}' ; no request file written
it('gives no decision in Claude plan mode', ...)                // payload.permission_mode === 'plan' → ''
it('denies when nobody answers within REVIEW_WAIT_MS', ...)     // deny 'timed out'
it('denies when the app process is gone', ...)                  // isAlive(appPid) false → deny 'AIR IDE was closed'
it('denies when the bridge directory env is missing', ...)      // deny 'could not be reviewed'
it('denies when state.json is missing or not JSON', ...)        // deny 'could not be reviewed'
it('denies when stdin is not JSON', ...)                        // deny 'could not be reviewed'
```

  In `bridge-client.test.ts`: two parallel requests each get their own answer; request and answer files are gone afterwards.
- [ ] **Step 2:** `npx vitest run tests/main/bridge` → FAIL (modules missing).
- [ ] **Step 3:** Implement the three modules. `review-hook-main.ts` takes the channel from `argv[2]`, reads stdin, writes the result, exits 0; any escape exits 2.
- [ ] **Step 4:** In both Vite configs, turn `main.build.lib.entry` into `{ index, 'review-hook', 'mcp-server' }`, pointing at `src/main/index.ts` and the two `-main.ts` files. Create `mcp-server-main.ts` with `export {};` until Task 6.
- [ ] **Step 5:** `npx vitest run tests/main/bridge` → PASS. `npm run build && ls out/main` → lists `index.js`, `review-hook.js`, `mcp-server.js`. Then `echo '{}' | ELECTRON_RUN_AS_NODE=1 ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron out/main/review-hook.js claude` → prints a deny.

### Task 2: Bridge adapter

**Files:**
- Create: `src/main/application/ports/ide-bridge-port.ts`, `src/main/infrastructure/ide-bridge/fs-ide-bridge-adapter.ts`, `src/main/application/services/__fixtures__/fake-ide-bridge-port.ts`
- Test: `tests/main/infrastructure/ide-bridge/fs-ide-bridge-adapter.test.ts`

**Interfaces:**
- Consumes: the Task 1 types.
- Produces:

```ts
export interface IdeBridgePort {
  /** Creates the directory, or empties it, and returns its absolute path. */
  prepare(sessionId: string, state: BridgeState): Promise<string>;
  writeState(sessionId: string, state: BridgeState): Promise<void>;
  answer(sessionId: string, requestId: string, answer: ReviewAnswer | ToolAnswer): Promise<void>;
  release(sessionId: string): Promise<void>;
  onRequest(listener: (sessionId: string, request: BridgeRequest) => void): void;
  /** The asking process died before it was answered. */
  onWithdrawn(listener: (sessionId: string, requestId: string) => void): void;
}
```

- `new FsIdeBridgeAdapter(dir: string, deps?: { isAlive(pid: number): boolean; sweepMs: number })`, default sweep 2000 ms. Session folders are `encodeURIComponent(sessionId)`, as in `FsSessionSignalAdapter`, with mode `0700`.

- [ ] **Step 1: Failing tests:** a request file is reported once; two written together are both reported; a malformed file or a name that is not a UUID is ignored and later requests still arrive; `answer` leaves a complete JSON file; a request whose `pid` is dead is withdrawn within one sweep, and an answered one never is; `prepare` on an existing folder removes old requests without reporting them; `release` deletes the folder and stops the timer; a session id containing `:` and `/` works.
- [ ] **Step 2:** `npx vitest run tests/main/infrastructure/ide-bridge` → FAIL.
- [ ] **Step 3:** Implement with `fs.watch` on the folder, plus a rescan on each sweep, so a missed event costs at most 2 s.
- [ ] **Step 4:** Same command → PASS.

### Task 3: Proposed content and diff

**Files:**
- Create: `src/main/application/edit-proposal.ts`, `src/main/application/ports/review-files-port.ts`, `src/main/infrastructure/git/git-review-files-adapter.ts`
- Test: `tests/main/application/edit-proposal.test.ts`, `tests/main/infrastructure/git/git-review-files-adapter.test.ts`

**Interfaces (produced):**

```ts
export interface ReviewFilesPort {
  read(absPath: string): Promise<Buffer | null>;            // null = the file does not exist
  diff(before: Buffer | null, after: Buffer, path: string): Promise<GitFileDiff>;
}
export type Proposal = { ok: true; after: Buffer } | { ok: false; reason: string };
/** Absolute path of the file a payload writes; null when it names none. */
export function proposalPath(payload: Record<string, unknown>): string | null;
export function buildProposal(payload: Record<string, unknown>, before: Buffer | null): Proposal;
```

- [ ] **Step 1: Failing tests** for `buildProposal`:
  - `Write` (same payload in both channels) → `after` equals `content`, with or without an existing file.
  - `Edit` replaces one match; `replace_all: true` replaces all; `MultiEdit` applies `edits` in order, each on the previous result.
  - `old_string` absent → `ok: false`, reason contains `old_string was not found`. Two matches without `replace_all` → reason contains `matches more than once`.
  - `new_string` of `'$& $1'` is inserted literally.
  - A CRLF file with a multi-line `old_string` using `\n` → matches, and the result is still CRLF throughout.
  - Empty `old_string` with `before === null` → creates the file with `new_string`; with an existing non-empty file → `ok: false`.
  - `Edit` on a file that does not exist, on bytes that are not valid UTF-8, or with an unknown tool → `ok: false`.
  - `proposalPath` resolves a relative `file_path` against `payload.cwd`, then `workspace_roots[0]`; missing → `null`.

  For the adapter (real git, temp dir): changed text gives hunks with the right line numbers; a new file is all additions; NUL bytes → `kind: 'binary'`; over `DIFF_MAX_BYTES` → `kind: 'too-large'`; a user's `diff.external` setting is ignored; `path` in the result is the caller's path, not the temp file's.
- [ ] **Step 2:** `npx vitest run tests/main/application/edit-proposal.test.ts tests/main/infrastructure/git/git-review-files-adapter.test.ts` → FAIL.
- [ ] **Step 3:** Implement. `diff` uses `addedFileDiff` for a new file. Otherwise it writes both versions to a temp folder, runs `git diff --no-index --no-color --no-ext-diff --no-textconv -U3 -- a b` with `execFile` (exit code 1 means "they differ"), parses with `parseFileDiff`, and always deletes the folder.
- [ ] **Step 4:** Same command → PASS.

### Task 4: ReviewService

**Files:**
- Create: `src/shared/review.ts`, `src/main/application/services/review-service.ts`
- Test: `tests/main/application/services/review-service.test.ts`

**Interfaces:**
- Consumes: `IdeBridgePort`, `ReviewFilesPort`, `buildProposal`, `proposalPath`.
- Produces in `src/shared/review.ts`:

```ts
export interface PendingReview { id: string; path: string; tool: string; requestedAt: number }
export interface ReviewDetail extends PendingReview {
  sessionId: string;
  /** The path as the open workspace's tree names it; null when it is outside it. */
  workspacePath: string | null;
  diff: GitFileDiff;
  /** The file changed on disk since the proposal was built. */
  stale: boolean;
}
export type ReviewDecision = 'accept' | 'reject';
```

- Produces in `review-service.ts`:

```ts
export interface AgentBridge {
  prepare(sessionId: string, channel: BridgeChannel, reviewEnabled: boolean): Promise<{ pluginDir: string; bridgeDir: string }>;
  setReviewEnabled(sessionId: string, enabled: boolean): Promise<void>;
  /** The process ended: denies and forgets what is pending. */
  end(sessionId: string): void;
  release(sessionId: string): Promise<void>;
  onPendingChange(listener: (sessionId: string, reviews: PendingReview[]) => void): void;
}
export class ReviewService implements AgentBridge {
  constructor(deps: { bridge: IdeBridgePort; files: ReviewFilesPort; clock: ClockPort; appPid: number;
    pluginDirFor(channel: BridgeChannel): string; toWorkspacePath(absPath: string): string | null });
  handleRequest(sessionId: string, request: Extract<BridgeRequest, { kind: 'review' }>): Promise<void>;
  handleWithdrawn(sessionId: string, requestId: string): void;
  get(reviewId: string): Promise<ReviewDetail>;
  answer(reviewId: string, decision: ReviewDecision): Promise<void>;
}
```

- [ ] **Step 1: Failing tests** with `FakeIdeBridgePort` and a fake `ReviewFilesPort`:
  - A request becomes pending and is announced; `accept` answers `{ decision: 'allow' }`; `reject` answers deny with exactly `The user rejected this edit in AIR IDE. Do not retry it or work around it; ask what they want instead.` Both announce the shorter list.
  - A failed proposal, a missing path, or a `read`/`diff` that throws → immediate deny with the reason, nothing pending.
  - A proposal identical to the file → immediate allow, nothing pending.
  - Two reviews in one session are listed oldest first and answered independently.
  - File changed on disk → `get` returns `stale: true`, and `accept` rejects with `validation` (`details.reason: 'stale-review'`), sends nothing and keeps it pending; `reject` still works.
  - A `binary` or `too-large` diff can still be accepted.
  - A withdrawn request is dropped and announced, with no answer sent.
  - `end` denies everything pending with `The session ended before this edit was reviewed.`
  - `get` or `answer` with an unknown id → `not_found`; a second `answer` → `not_found`.
  - Turning review off writes the state and leaves pending reviews pending.
- [ ] **Step 2:** `npx vitest run tests/main/application/services/review-service.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Keep `before` and `after` in memory; staleness is a byte comparison of a fresh `read` with `before`, repeated inside `answer`.
- [ ] **Step 4:** Same command → PASS.

### Task 5: Plugin, spawn and session state

**Files:**
- Create: `src/main/application/agent-plugin.ts`, `src/main/application/services/agent-plugin-installer.ts`, `src/main/ipc/ide-handlers.ts`
- Modify: `src/main/infrastructure/session-runtime/cli-profiles.ts`, `node-pty-session-adapter.ts`, `src/main/application/ports/session-runtime-port.ts`, `src/main/application/session-activity.ts`, `src/main/application/services/session-service.ts`, `src/shared/session.ts`, `src/main/ipc/session-handlers.ts`, `src/main/ipc/registry.ts`, `src/main/index.ts`, `src/main/application/services/file-browser-service.ts`, `__fixtures__/fake-session-runtime-port.ts`
- Test: `tests/main/application/agent-plugin.test.ts`, `tests/main/ipc/ide-handlers.test.ts`; extend the tests of session-service, session-activity, composite-and-profiles, node-pty-session-adapter, file-browser-service and session-handlers

**Interfaces (produced):**
- `agentPluginFiles(channel: BridgeChannel): Record<string, string>` (relative path → content) and `new AgentPluginInstaller(fs: WritableFileSystemPort, baseDir: string)` with `install(): Promise<void>` and `dirFor(channel): string` → `<baseDir>/<channel>/air`; `baseDir` is `~/.air-ide/agent-plugin`.
- `CliProfile.pluginArgs: ((pluginDir: string) => string[]) | null`: `['--plugin-dir', dir]` for Claude and Cursor, `null` for LM Studio.
- `SessionRuntimePort.supportsPlugin(): Promise<boolean>`: false when `pluginArgs` is null; otherwise whether `<bin> --help` (10 s limit) mentions `--plugin-dir`. Cache only `true`.
- `SessionSpawnOptions.plugin?: { pluginDir: string; bridgeDir: string }`.
- `SessionSnapshot.reviewEnabled?: boolean` (absent = unavailable), `SessionSnapshot.pendingReviews?: PendingReview[]`, `SessionAttention.kind` gains `'review'`.
- `SessionService`: option `bridge?: AgentBridge`; method `setReviewEnabled(sessionId: string, enabled: boolean): Promise<SessionSnapshot>`.
- `applyReviewHold(state: ActivityState, reviews: readonly PendingReview[], now: number): boolean` in `session-activity.ts`.
- `FileBrowserService.toWorkspacePath(abs: string): string | null`, the inverse of `resolveAbsolutePath`, including folder aliases.
- IPC: `review.get { reviewId } → ReviewDetail`, `review.answer { reviewId, decision } → null`, `session.setReviewEnabled { sessionId, enabled } → SessionSnapshot`.

Plugin contents:

| | Claude | Cursor |
|---|---|---|
| Manifest | `.claude-plugin/plugin.json` | `.cursor-plugin/plugin.json` |
| Hook | `hooks/hooks.json`: `PreToolUse`, matcher `Edit\|MultiEdit\|Write`, `timeout: 3900` | `hooks/hooks.json`: `version: 1`, `preToolUse`, matcher `Write`, `timeout: 3900`, `failClosed: true` |
| MCP | `.mcp.json`, `${VAR}` | `mcp.json` and an identical `.mcp.json` (verified with both present), `${env:VAR}` |

Hook command: `ELECTRON_RUN_AS_NODE=1 "$AIR_IDE_NODE" "$AIR_IDE_BRIDGE_BIN/review-hook.js" <channel> || exit 2`. The `|| exit 2` matters: Claude treats any other failure code as "carry on". The MCP entry runs `mcp-server.js` the same way, with `ELECTRON_RUN_AS_NODE` and `AIR_IDE_BRIDGE_DIR` in its `env`.

- [ ] **Step 1: Failing tests:**
  - `agent-plugin`: each channel's files match the table; the command ends in `|| exit 2`; running it with `sh -c` and a nonexistent `AIR_IDE_NODE` exits 2.
  - Profiles and adapter: the plugin args and `AIR_IDE_BRIDGE_DIR` are passed on start, on resume and on the missing-conversation retry; LM Studio gets neither; `supportsPlugin` is false for a stub whose `--help` lacks the flag.
  - `claudeSignalSettings()` includes `permissions.allow: ['mcp__plugin_air_ide']`.
  - `toWorkspacePath`: one folder, several folders (alias prefix), outside → `null`, and `/repos/acme-2/x` is not inside `/repos/acme`.
  - `SessionService`:

```ts
it('starts a session with review on and the plugin attached', ...)
it('starts without the plugin when the CLI does not support it, leaving reviewEnabled absent', ...)
it('fails the spawn when the bridge cannot be prepared, instead of running unreviewed', ...) // session_spawn_failed
it('shows needs-input with attention review while a review is pending', ...)   // detail = file name
it('keeps waiting when a working signal or an answer key arrives during a review', ...)
it('returns to waiting for the review after a permission prompt raised meanwhile is answered', ...)
it('goes back to working with the file marked as being edited once accepted', ...)
it('does not list a rejected file as changed', ...)
it('ends pending reviews on kill, exit, remove and browser restart', ...)
it('keeps the review setting across resume and the /clear replacement', ...)
it('refuses setReviewEnabled when review is unavailable', ...)                 // validation
```

  - `ide-handlers`: parameters are validated, and `decision` accepts only `accept` or `reject`.
- [ ] **Step 2:** `npx vitest run --project node` → the new tests FAIL.
- [ ] **Step 3:** Implement. In `setActivity`, while `pendingReviews` is not empty, any change other than `needs-input` is replaced by the review hold. `applyReviewHold` clears `editingFile` when it is the reviewed path *before* applying, because `applyActivityChange` would otherwise record it as changed. Call `bridge.end` from `markExited` and before the kill in `setBrowserEnabled`, and `bridge.release` from `remove`.
- [ ] **Step 4:** Wire `src/main/index.ts`: install the plugin folders at startup; build `FsIdeBridgeAdapter` on `~/.air-ide/session-bridge` and `ReviewService` before `SessionService`; add `AIR_IDE_NODE` (`process.execPath`) and `AIR_IDE_BRIDGE_BIN` (the folder of the built main bundle) to the Claude and Cursor env builders. `toWorkspacePath` must read the *current* `fileBrowserService`, which is rebuilt on every activation.
- [ ] **Step 5:** `npx vitest run --project node && npm run typecheck` → PASS.

### Task 6: MCP server and editor tools (main side)

**Files:**
- Create: `src/shared/editor-state.ts`, `src/main/bridge/mcp-server.ts`, `src/main/application/services/editor-bridge-service.ts`
- Modify: `src/main/bridge/mcp-server-main.ts`, `src/main/ipc/ide-handlers.ts`, `src/preload/index.ts`, `src/main/index.ts`
- Test: `tests/main/bridge/mcp-server.test.ts`, `tests/main/application/services/editor-bridge-service.test.ts`, extend `ide-handlers.test.ts`

**Interfaces (produced):**

```ts
// src/shared/editor-state.ts — `path` is what a file tab uses: workspace-relative, or absolute when external
export interface EditorFileRef { path: string; external: boolean }
export interface EditorState {
  workspaceId: string | null; // null = Início
  selection: (EditorFileRef & { startLine: number; endLine: number; text: string }) | null; // 1-based
  openFiles: (EditorFileRef & { unsaved: boolean })[];
}
export const MAX_SELECTION_CHARS = 100_000;
export const IDE_OPEN_FILE_CHANNEL = 'ide:open-file';
export interface IdeOpenFileEvent { sessionId: string; path: string; line?: number }
```

- `createMcpServer(call: (tool: string, args: Record<string, unknown>) => Promise<ToolAnswer>): { handle(line: string): Promise<string | null> }`
- `class EditorBridgeService { constructor(deps: { scopeOf(sessionId: string): string | null | undefined; browser(): FileBrowserService | null; openFile(event: IdeOpenFileEvent): void }); setEditorState(state: EditorState): void; handle(sessionId: string, tool: string, args: Record<string, unknown>): Promise<ToolAnswer> }`
- IPC `ide.setEditorState: EditorState → null`; preload `window.api.ide.onOpenFile(listener): () => void`.

- [ ] **Step 1: Failing tests.**
  - Server: `initialize` echoes the client's `protocolVersion` and names the server `ide`; `tools/list` returns the three tools with schemas (`open_file`: `path` required, `line` optional integer ≥ 1); `tools/call` returns `{ content: [{ type: 'text', text }] }`, with `isError: true` when `ok` is false; `server/discover` and other unknown methods → error `-32601`; notifications → `null`; invalid JSON → error `-32700`, and the next line still works.
  - Service: a session whose scope differs from `state.workspaceId` gets `{ ok: false, error: "This session's workspace is not the active one in AIR IDE, so its editor is not available." }` for all three tools, and no path leaks; `get_selection` returns JSON with the absolute `path`, `startLine`, `endLine`, `text`; a selection over the limit is cut and has `truncated: true`; no editor → `No file is open in the AIR IDE editor.`; `list_open_files` returns absolute paths with `unsaved`; `open_file` accepts an absolute or workspace-relative path and emits the tree path; a missing file, a folder, or a path outside the workspace (including through a symlink) → `ok: false` and nothing emitted.
- [ ] **Step 2:** `npx vitest run tests/main/bridge tests/main/application/services/editor-bridge-service.test.ts` → FAIL.
- [ ] **Step 3:** Implement. `mcp-server-main.ts` reads stdin by line and calls `request(dir, …, { waitMs: 10_000 })`; a timeout or closed app becomes `{ ok: false, error: 'AIR IDE did not answer.' }`. In `index.ts`, route bridge requests by `kind`.
- [ ] **Step 4:** Same command, then `npm run typecheck` → PASS.

### Task 7: Mockups (gate)

**Files:**
- Create: `docs/superpowers/specs/2026-12-16-air-plugin-mcp-mockup.html`

- [ ] **Step 1:** Draw side-by-side options, one recommended, in light and dark with the values of `src/renderer/tokens.ts`:
  - the diff tab: header (file, session, channel), **Recusar** / **Aceitar**, and the states *stale* (only **Recusar**), *unsaved changes*, *binary or too large*, and several reviews queued;
  - the session row and tab while waiting, with the way to reopen a closed diff;
  - the per-session review switch: on, off, unavailable.
- [ ] **Step 2:** Ask the author to choose. **Stop until approved**, then record the choice at the top of Task 8.

### Task 8: Review UI

**Approved mockup (author, 2026-12-16): A, A, A** — actions on top of the diff tab; a pill on the session row (opens the oldest review); the switch in the session status line.

Layout, position and copy beyond the fixed labels come from the approved mockup. The behaviour below does not depend on it.

**Files:**
- Create: `src/renderer/hooks/use-review.ts`, `src/renderer/components/workspace/review/ReviewTab.tsx`, `ReviewSwitch.tsx`, `ReviewRowEntry.tsx`
- Modify: `src/renderer/screens/workspace/open-tabs.ts`, `WorkspaceScreen.tsx`, `src/renderer/lib/tab-tone.ts`, `src/renderer/lib/session-attention.ts`, `src/renderer/components/workspace/SessionsTreeGroup.tsx`, `src/renderer/components/SessionPanel.tsx`
- Test: `tests/renderer/components/workspace/review/ReviewTab.test.tsx`, `ReviewSwitch.test.tsx`; extend the `WorkspaceScreen`, `SessionsTreeGroup`, open-tabs and session-attention tests

**Interfaces:**
- Consumes: `review.get`, `review.answer`, `session.setReviewEnabled`, `SessionSnapshot.pendingReviews`, `DiffBody`.
- Produces: `useReview(reviewId: string, visible: boolean)` (refetches every 2 s while visible, to notice stale files); `OpenTab` variant `{ id: string; kind: 'review'; reviewId: string; sessionId: string; path: string }` with id `review:<reviewId>`, not persisted; `ReviewTab({ reviewId, visible, unsaved, onAnswered })`.

- [ ] **Step 1: Failing tests.**
  - `ReviewTab`: draws the diff through `DiffBody`; each button sends its decision once, even when double-clicked; `stale` shows the warning and no **Aceitar**; `unsaved` shows the warning above an enabled **Aceitar**; `binary` and `too-large` keep both buttons; a failed answer shows the error and re-enables them.
  - `WorkspaceScreen`: a new review of the session in front opens its tab and focuses it; of another session in this scope, opens it without focus; of a session from another scope that has no tab here, opens nothing; a tab the user closed does not reopen by itself but does from the session row; when the review ends for any reason its tab closes, and if it was in front focus goes to the next pending review of that session, else to the session's tab.
  - `open-tabs`: `toPersisted` drops review tabs. `attentionLabel({ kind: 'review', detail: 'a.ts' })` → `Revisão: a.ts`.
  - `ReviewSwitch`: reflects `reviewEnabled`, toggles it, and shows "unavailable" when it is absent; LM Studio sessions do not show it.
- [ ] **Step 2:** `npx vitest run --project jsdom` → the new tests FAIL.
- [ ] **Step 3:** Implement. Detect new reviews from `useSessions()` against a ref of ids already seen. A file is `unsaved` when a dirty file tab matches `workspacePath`, or `path` for an external tab.
- [ ] **Step 4:** `npx vitest run --project jsdom && npm run typecheck && npm run lint` → PASS.

### Task 9: Editor state and `open_file` (renderer side)

**Files:**
- Create: `src/renderer/lib/editor-state-reporter.ts`
- Modify: `src/renderer/components/ds/CodeEditorView.tsx`, `src/renderer/screens/workspace/WorkspaceScreen.tsx`
- Test: `tests/renderer/lib/editor-state-reporter.test.ts`, extend `WorkspaceScreen.test.tsx`

**Interfaces:**
- Consumes: `EditorState`, `ide.setEditorState`, `window.api.ide.onOpenFile`.
- Produces: `noteEditorSelection(path: string, selection: { startLine: number; endLine: number; text: string }): void` and `reportOpenFiles(workspaceId: string | null, files: EditorState['openFiles']): void`.

- [ ] **Step 1: Failing tests:** reports are debounced by 200 ms and skipped when nothing changed; **the selection survives focus moving to the terminal** (that is when the agent asks for it); it is dropped when its file's tab closes or the workspace changes; an empty selection reports the cursor line with `text: ''`; text over `MAX_SELECTION_CHARS` is cut to the limit plus one character, so main can tell it was truncated. In `WorkspaceScreen`: an open-file event opens the file and reveals the line; it takes focus only when the asking session is in front.
- [ ] **Step 2:** `npx vitest run --project jsdom` → FAIL.
- [ ] **Step 3:** Implement. Extend `publishCursor` in `CodeEditorView` for editors that have a `path`; give `openFileTab` an option to open without activating.
- [ ] **Step 4:** `npx vitest run --project jsdom && npm run typecheck` → PASS.

### Task 10: End-to-end journeys

**Files:**
- Create: `e2e/fixtures/stub-agent.cjs`, `e2e/technical/sessions/edit-review-protocol.spec.ts`, `e2e/product/sessions/review-edits.spec.ts`, `e2e/product/sessions/editor-tools.spec.ts`
- Modify: `e2e/fixtures/cli-stubs.ts`

**Interfaces:**
- Stub prompts: `edit <file> <old> <new>` and `tool <name> [json]`. `stub-agent.cjs`, run with `$AIR_IDE_NODE`, reads the hook command and MCP entry **from the folder given in `--plugin-dir`**, sends the channel's real payload shape, applies the edit only on allow, and prints `edit applied` or `edit denied: <reason>`. A third prompt, `interrupt-edit`, starts an edit and kills the hook after 1 s.
- The stubs answer `--help` with a line containing `--plugin-dir`. New stub option `pluginDir: false` omits it.

- [ ] **Step 1:** Write the specs, each session starting with a readable first prompt so its row has a title:
  - Protocol, for Claude and Cursor: accept changes the file; reject leaves it and the stub prints the reason; `interrupt-edit` clears the waiting state; a file changed meanwhile cannot be accepted; review off applies without a tab; a CLI without the flag still starts.
  - Product: an edit opens the diff in front and **Aceitar** applies it; a closed diff reopens from the session row; `/clear`, Encerrar and delete each remove the review tab and leave the file untouched; switching Início ↔ workspace during a review keeps it pending and answerable on return; a review from a session that is not in front does not take focus.
  - Tools: select text, click into the terminal, `tool get_selection` prints that text; `tool open_file` opens the tab; a session of another workspace prints the "not the active one" answer.
- [ ] **Step 2:** `npm run build && npx playwright test e2e/technical/sessions e2e/product/sessions` → PASS. If Electron does not launch: `pkill -f ai-companion-e2e-userdata`.

### Task 11: Docs and real CLIs

**Files:**
- Create: `docs/product/sessions/how-to/review-agent-edits.md`
- Modify: `docs/product/sessions/index.md`, `docs/product/sessions/reference/read-session-state.md`, `docs/technical/architecture/reference/{architecture,ipc-contract,on-disk-layout}.md`, `CLAUDE.md` (one bullet under Architecture)

- [ ] **Step 1:** Document the feature, the new IPC, `agent-plugin/` and `session-bridge/`, and the limits: shell commands, deletions and `NotebookEdit` are not reviewed; subagent edits are; `disableAllHooks` in the user's Claude settings turns review off without the app knowing; LM Studio has no support.
- [ ] **Step 2:** `npm run lint && npm run typecheck && npm test` → all green.
- [ ] **Step 3:** With the author, in the running app:

| Check | If it fails |
|---|---|
| Claude: accept, reject, Esc during a review, the three `ide` tools | Fix before finishing |
| Cursor outside "Run Everything": does its own prompt appear after **Aceitar**? | Document the second prompt; do not pass `--force`, which would also approve shell commands |
| Cursor outside "Run Everything": are the MCP tools usable? | Document Cursor's own approval; do not pass `--approve-mcps` |
| A review left open for 15 minutes, in each CLI, then accepted | Lower `REVIEW_WAIT_MS` below the limit observed |
| Light and dark themes against the approved mockup | Fix before finishing |

- [ ] **Step 4:** Report what was not verified. There is no packaged build in this repo yet, so the spec's "verify in a packaged build" stays open.
