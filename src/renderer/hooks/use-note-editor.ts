import { useMemo } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { autocompletion } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { useStableCallback } from './use-stable-callback.js';
import { useActiveWorkspace } from './use-workspaces.js';
import { callIpc } from '../lib/ipc.js';
import { drawCommandSource, nextDrawingPath } from '../lib/note-editor/draw-command.js';
import { imageMarkdown } from '../lib/note-editor/image-links.js';
import { inlineImages } from '../lib/note-editor/inline-images.js';
import { insertImages } from '../lib/note-editor/insert-images.js';
import type { NoteEntry } from '../../shared/notes.js';

/** Creates a drawing beside the note, links it at the cursor and opens it. */
async function drawHere(
  view: EditorView,
  { client, notePath, report, open }: { client: QueryClient; notePath: string; report: (message: string) => void; open: (path: string) => void },
): Promise<void> {
  try {
    const slash = notePath.lastIndexOf('/');
    const dir = slash === -1 ? '' : notePath.slice(0, slash);
    const siblings = await callIpc<NoteEntry[]>('notes.list', { dir });
    const path = nextDrawingPath(notePath, siblings.map((entry) => entry.name));
    await callIpc<void>('notes.create', { path, kind: 'drawing' });
    void client.invalidateQueries({ queryKey: ['notes'] });
    // Link first, then open: the tab takes the focus, and the note must already hold its link.
    if (view.dom.isConnected) {
      const { from, to } = view.state.selection.main;
      const insert = imageMarkdown(path.slice(slash + 1));
      view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input' });
    }
    open(path);
  } catch (err) {
    report(err instanceof Error ? err.message : String(err));
  }
}

/**
 * The CodeMirror extensions only a note gets: inline images, paste/drop of images and the `/` menu
 * ("Desenhar aqui"). The array is stable across renders; `undefined` when the file is not a note or
 * the scope is not known yet. The callbacks may change every render.
 */
export function useNoteEditor(args: {
  notePath: string | null;
  onError: (message: string) => void;
  /** A drawing was created from the note; `path` is relative to the notes root. */
  onOpenDrawing?: ((path: string) => void) | undefined;
}): Extension[] | undefined {
  const { notePath } = args;
  const report = useStableCallback(args.onError);
  const open = useStableCallback(args.onOpenDrawing);
  const client = useQueryClient();
  const { data: active, isSuccess } = useActiveWorkspace();
  const scopeId = active?.id ?? null;
  return useMemo(
    () =>
      notePath === null || !isSuccess
        ? undefined
        : [
            inlineImages({ client, scopeId, notePath }),
            insertImages({
              save: (mime, bytes) => callIpc<{ src: string }>('notes.saveAsset', { notePath, mime, bytes }),
              onError: report,
            }),
            autocompletion({
              override: [drawCommandSource((view) => void drawHere(view, { client, notePath, report, open }))],
              icons: false,
            }),
          ],
    [client, scopeId, notePath, isSuccess, report, open],
  );
}
