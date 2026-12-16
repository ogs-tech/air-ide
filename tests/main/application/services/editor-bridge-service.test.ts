import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditorBridgeService } from '../../../../src/main/application/services/editor-bridge-service.js';
import { FileBrowserService } from '../../../../src/main/application/services/file-browser-service.js';
import { NodeFileBrowserAdapter } from '../../../../src/main/infrastructure/filesystem/node-file-browser-adapter.js';
import { MAX_SELECTION_CHARS, type EditorState, type IdeOpenFileEvent } from '../../../../src/shared/editor-state.js';

const NOT_ACTIVE = "This session's workspace is not the active one in AIR IDE, so its editor is not available.";

describe('EditorBridgeService', () => {
  let tmp: string;
  let root: string;
  let opened: IdeOpenFileEvent[];
  let service: EditorBridgeService;

  beforeEach(async () => {
    tmp = await realpath(await mkdtemp(join(tmpdir(), 'editor-bridge-')));
    root = join(tmp, 'ws');
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'src', 'a.ts'), 'x');
    await writeFile(join(tmp, 'secret'), 's');
    await symlink(join(tmp, 'secret'), join(root, 'link'));
    opened = [];
    const browser = new FileBrowserService(new NodeFileBrowserAdapter(), root);
    service = new EditorBridgeService({
      scopeOf: (id) => ({ mine: 'w1', other: 'w2' })[id],
      browser: () => browser,
      openFile: (event) => opened.push(event),
    });
  });
  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  const state = (over: Partial<EditorState> = {}): EditorState => ({ workspaceId: 'w1', selection: null, openFiles: [], ...over });
  const text = async (sessionId: string, tool: string, args: Record<string, unknown> = {}) => {
    const answer = await service.handle(sessionId, tool, args);
    if (!answer.ok) throw new Error(answer.error);
    return answer.text;
  };

  it.each(['get_selection', 'list_open_files', 'open_file'])('refuses %s to a session of another workspace, leaking nothing', async (tool) => {
    service.setEditorState(state({ openFiles: [{ path: 'src/a.ts', external: false, unsaved: false }] }));
    await expect(service.handle('other', tool, { path: 'src/a.ts' })).resolves.toEqual({ ok: false, error: NOT_ACTIVE });
    await expect(service.handle('gone', tool, { path: 'src/a.ts' })).resolves.toEqual({ ok: false, error: NOT_ACTIVE });
    expect(opened).toEqual([]);
  });

  it('refuses everything until the app has reported its editor', async () => {
    await expect(service.handle('mine', 'get_selection', {})).resolves.toEqual({ ok: false, error: NOT_ACTIVE });
  });

  it('returns the selection with its absolute path', async () => {
    service.setEditorState(state({ selection: { path: 'src/a.ts', external: false, startLine: 2, endLine: 3, text: 'abc' } }));
    expect(JSON.parse(await text('mine', 'get_selection'))).toEqual({ path: join(root, 'src/a.ts'), startLine: 2, endLine: 3, text: 'abc' });
  });

  it('cuts a selection over the limit and says so', async () => {
    const selection = { path: '/ext/big', external: true, startLine: 1, endLine: 1, text: 'a'.repeat(MAX_SELECTION_CHARS + 1) };
    service.setEditorState(state({ selection }));
    const result = JSON.parse(await text('mine', 'get_selection')) as { text: string; truncated: boolean; path: string };
    expect(result.text).toHaveLength(MAX_SELECTION_CHARS);
    expect(result).toMatchObject({ truncated: true, path: '/ext/big' });
  });

  it('says when no file is open', async () => {
    service.setEditorState(state());
    await expect(text('mine', 'get_selection')).resolves.toBe('No file is open in the AIR IDE editor.');
  });

  it('lists open files by absolute path', async () => {
    service.setEditorState(
      state({
        openFiles: [
          { path: 'src/a.ts', external: false, unsaved: true },
          { path: '/ext/b', external: true, unsaved: false },
        ],
      }),
    );
    expect(JSON.parse(await text('mine', 'list_open_files'))).toEqual({
      files: [
        { path: join(root, 'src/a.ts'), unsaved: true },
        { path: '/ext/b', unsaved: false },
      ],
    });
  });

  it('opens an absolute or a workspace-relative path as the tree names it', async () => {
    service.setEditorState(state());
    await text('mine', 'open_file', { path: join(root, 'src/a.ts'), line: 4 });
    await text('mine', 'open_file', { path: './src/a.ts' });
    expect(opened).toEqual([
      { sessionId: 'mine', path: 'src/a.ts', line: 4 },
      { sessionId: 'mine', path: 'src/a.ts' },
    ]);
  });

  it.each([
    ['a missing file', 'src/nope.ts'],
    ['a folder', 'src'],
    ['the root', '.'],
    ['a path outside', '../secret'],
    ['an absolute path outside', '/etc/hosts'],
    ['a symlink leading outside', 'link'],
  ])('refuses %s', async (_name, path) => {
    service.setEditorState(state());
    await expect(service.handle('mine', 'open_file', { path })).resolves.toMatchObject({ ok: false });
    expect(opened).toEqual([]);
  });

  it('validates open_file arguments and rejects unknown tools', async () => {
    service.setEditorState(state());
    for (const args of [{}, { path: 1 }, { path: 'src/a.ts', line: 0 }, { path: 'src/a.ts', line: 1.5 }]) {
      await expect(service.handle('mine', 'open_file', args)).resolves.toMatchObject({ ok: false });
    }
    await expect(service.handle('mine', 'rm', {})).resolves.toMatchObject({ ok: false });
    expect(opened).toEqual([]);
  });
});
