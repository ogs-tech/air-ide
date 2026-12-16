import { isAbsolute, posix } from 'node:path';
import { MAX_SELECTION_CHARS, type EditorFileRef, type EditorState, type IdeOpenFileEvent } from '../../../shared/editor-state.js';
import type { ToolAnswer } from '../../../shared/ide-bridge.js';
import type { FileBrowserService } from './file-browser-service.js';

const NOT_ACTIVE = "This session's workspace is not the active one in AIR IDE, so its editor is not available.";
const NOTHING_OPEN = 'No file is open in the AIR IDE editor.';

const ok = (value: unknown): ToolAnswer => ({ ok: true, text: typeof value === 'string' ? value : JSON.stringify(value) });
const fail = (error: string): ToolAnswer => ({ ok: false, error });

/** Answers the agent plugin's editor tools from what the renderer last reported. */
export class EditorBridgeService {
  private state: EditorState | null = null;

  constructor(
    private readonly deps: {
      /** The session's scope; `undefined` for an unknown session. */
      scopeOf(sessionId: string): string | null | undefined;
      browser(): FileBrowserService | null;
      openFile(event: IdeOpenFileEvent): void;
    },
  ) {}

  setEditorState(state: EditorState): void {
    this.state = state;
  }

  async handle(sessionId: string, tool: string, args: Record<string, unknown>): Promise<ToolAnswer> {
    const state = this.state;
    // Before any path is looked at: another workspace's session learns nothing.
    if (state === null || this.deps.scopeOf(sessionId) !== state.workspaceId) return fail(NOT_ACTIVE);
    try {
      if (tool === 'get_selection') return await this.selection(state);
      if (tool === 'list_open_files') {
        const files = await Promise.all(
          state.openFiles.map(async (file) => ({ path: await this.absolute(file), unsaved: file.unsaved })),
        );
        return ok({ files });
      }
      if (tool === 'open_file') return await this.open(sessionId, args);
      return fail(`Unknown tool: ${tool}`);
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  private async absolute(ref: EditorFileRef): Promise<string> {
    const browser = this.deps.browser();
    return ref.external || !browser ? ref.path : (await browser.locate(ref.path)).abs;
  }

  private async selection(state: EditorState): Promise<ToolAnswer> {
    const { selection } = state;
    if (!selection) return ok(NOTHING_OPEN);
    const truncated = selection.text.length > MAX_SELECTION_CHARS;
    return ok({
      path: await this.absolute(selection),
      startLine: selection.startLine,
      endLine: selection.endLine,
      text: selection.text.slice(0, MAX_SELECTION_CHARS),
      ...(truncated ? { truncated } : {}),
    });
  }

  private async open(sessionId: string, args: Record<string, unknown>): Promise<ToolAnswer> {
    const { path, line } = args;
    if (typeof path !== 'string' || path === '') return fail("'path' is required.");
    if (line !== undefined && !(typeof line === 'number' && Number.isInteger(line) && line >= 1)) {
      return fail("'line' must be an integer of at least 1.");
    }
    const browser = this.deps.browser();
    if (!browser) return fail('Opening files needs a workspace open in AIR IDE.');
    const relative = isAbsolute(path) ? await browser.toWorkspacePath(path) : posix.normalize(path);
    if (relative === null) return fail(`${path} is outside the workspace.`);
    // Containment (including through symlinks) first, then existence.
    await browser.locate(relative);
    const parent = posix.dirname(relative);
    const siblings = await browser.listDir(parent === '.' ? '' : parent, true);
    if (!siblings.some((entry) => entry.name === posix.basename(relative) && entry.kind !== 'dir')) {
      return fail(`${path} is not a file in the workspace.`);
    }
    this.deps.openFile({ sessionId, path: relative, ...(line !== undefined ? { line } : {}) });
    return ok(`Opened ${relative} in AIR IDE.`);
  }
}
