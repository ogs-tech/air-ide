/** What the renderer tells main about the editor, so agent sessions can ask for it. `path` is what a file tab uses: workspace-relative, or absolute when external. */
export interface EditorFileRef {
  path: string;
  external: boolean;
}

export interface EditorState {
  /** `null` = Início. */
  workspaceId: string | null;
  /** 1-based lines. */
  selection: (EditorFileRef & { startLine: number; endLine: number; text: string }) | null;
  openFiles: (EditorFileRef & { unsaved: boolean })[];
}

export const MAX_SELECTION_CHARS = 100_000;

/** Push channel main→renderer: a session's agent asked for a file to be opened. */
export const IDE_OPEN_FILE_CHANNEL = 'ide:open-file' as const;

export interface IdeOpenFileEvent {
  sessionId: string;
  path: string;
  line?: number;
}
