import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as ipc from '../../../src/renderer/lib/ipc.js';
import { noteEditorSelection, reportOpenFiles, resetEditorStateReporterForTests } from '../../../src/renderer/lib/editor-state-reporter.js';
import { MAX_SELECTION_CHARS } from '../../../src/shared/editor-state.js';

const file = { path: 'src/a.ts', external: false, unsaved: false };
const picked = { startLine: 2, endLine: 3, text: 'two\nthree' };

let call: ReturnType<typeof vi.spyOn>;
const reports = () => (call.mock.calls as unknown as Array<[string, unknown]>).map(([method, params]) => (method === 'ide.setEditorState' ? params : null));
const last = () => reports().at(-1) as { workspaceId: string | null; selection: unknown; openFiles: unknown[] };

beforeEach(() => {
  vi.useFakeTimers();
  resetEditorStateReporterForTests();
  call = vi.spyOn(ipc, 'callIpc').mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('editor state reporter', () => {
  it('reports once, 200 ms after the last change', () => {
    reportOpenFiles('w1', []);
    reportOpenFiles('w1', [file]);
    vi.advanceTimersByTime(199);
    expect(call).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reports()).toEqual([{ workspaceId: 'w1', selection: null, openFiles: [file] }]);
  });

  it('skips a report that says nothing new', () => {
    reportOpenFiles('w1', [file]);
    vi.advanceTimersByTime(200);
    reportOpenFiles('w1', [{ ...file }]);
    vi.advanceTimersByTime(200);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('keeps the selection until its file closes', () => {
    reportOpenFiles('w1', [file]);
    noteEditorSelection('src/a.ts', picked);
    vi.advanceTimersByTime(200);
    expect(last().selection).toEqual({ path: 'src/a.ts', external: false, ...picked });
    reportOpenFiles('w1', [file, { path: 'b.ts', external: false, unsaved: false }]);
    vi.advanceTimersByTime(200);
    expect(last().selection).toMatchObject({ path: 'src/a.ts' });
    reportOpenFiles('w1', []);
    vi.advanceTimersByTime(200);
    expect(last().selection).toBeNull();
  });

  it('drops the selection when the workspace changes', () => {
    reportOpenFiles('w1', [file]);
    noteEditorSelection('src/a.ts', picked);
    reportOpenFiles(null, [file]);
    vi.advanceTimersByTime(200);
    expect(last()).toMatchObject({ workspaceId: null, selection: null });
  });

  it('cuts a huge selection to one character over the limit, so main can tell', () => {
    reportOpenFiles('w1', [file]);
    noteEditorSelection('src/a.ts', { ...picked, text: 'x'.repeat(MAX_SELECTION_CHARS + 50) });
    vi.advanceTimersByTime(200);
    expect((last().selection as { text: string }).text).toHaveLength(MAX_SELECTION_CHARS + 1);
  });
});
