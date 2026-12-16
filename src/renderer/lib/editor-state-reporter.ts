import { MAX_SELECTION_CHARS, type EditorState } from '../../shared/editor-state.js';
import { callIpc } from './ipc.js';

// Module-scoped: the CodeMirror surfaces know the selection, the Workbench knows the open tabs, and main wants
// both in one message. Main refuses the editor tools until the first report arrives.

const DEBOUNCE_MS = 200;

type Selection = { startLine: number; endLine: number; text: string };

/** `undefined` until the Workbench has reported: there is no scope to report under. */
let workspaceId: string | null | undefined;
let openFiles: EditorState['openFiles'] = [];
/** Kept while focus is elsewhere: an agent asks from the terminal. */
let selection: (Selection & { path: string }) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let sent: string | null = null;

function schedule(): void {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(flush, DEBOUNCE_MS);
}

function flush(): void {
  timer = null;
  if (workspaceId === undefined) return;
  const file = selection && openFiles.find((f) => f.path === selection!.path);
  const state: EditorState = {
    workspaceId,
    selection: selection && file ? { ...selection, external: file.external } : null,
    openFiles,
  };
  const serialized = JSON.stringify(state);
  if (serialized === sent) return;
  sent = serialized;
  callIpc('ide.setEditorState', state).catch((err: unknown) => {
    sent = null;
    console.warn('Could not report the editor state', err);
  });
}

export function noteEditorSelection(path: string, next: Selection): void {
  selection = { path, ...next, text: next.text.slice(0, MAX_SELECTION_CHARS + 1) };
  schedule();
}

export function reportOpenFiles(nextWorkspaceId: string | null, files: EditorState['openFiles']): void {
  if (workspaceId !== undefined && workspaceId !== nextWorkspaceId) selection = null;
  workspaceId = nextWorkspaceId;
  openFiles = files;
  if (selection && !files.some((f) => f.path === selection!.path)) selection = null;
  schedule();
}

export function resetEditorStateReporterForTests(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  workspaceId = undefined;
  openFiles = [];
  selection = null;
  sent = null;
}
