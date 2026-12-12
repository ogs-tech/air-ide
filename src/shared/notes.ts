/** One row of the Notas tree (`notes.list`); `name` is the bare file or folder name. */
export interface NoteEntry {
  name: string;
  kind: 'file' | 'dir';
}
