import type { Extension } from '@codemirror/state';
import { ViewPlugin, type EditorView } from '@codemirror/view';
import { imageProblem } from '../../../shared/notes.js';
import { imageMarkdown } from './image-links.js';

export interface InsertImagesContext {
  /** Stores the bytes and answers the link target, relative to the note. */
  save: (mime: string, bytes: Uint8Array) => Promise<{ src: string }>;
  onError: (message: string) => void;
}

const isImage = (file: File): boolean => file.type.startsWith('image/');

async function readBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Pasting or dropping image files into a note saves each one and writes its `![](…)` link where the
 * cursor is once the save ends. Anything else — text, other files — is left to the editor.
 */
export function insertImages(ctx: InsertImagesContext): Extension {
  return ViewPlugin.fromClass(
    class {
      destroyed = false;

      destroy(): void {
        this.destroyed = true;
      }

      /** One at a time, so the links keep the order of the files. */
      async ingest(view: EditorView, files: File[]): Promise<void> {
        let first = true;
        for (const file of files) {
          const problem = imageProblem(file.type, file.size);
          if (problem !== null) {
            ctx.onError(problem);
            continue;
          }
          try {
            const { src } = await ctx.save(file.type, await readBytes(file));
            if (this.destroyed) return;
            const { from, to } = view.state.selection.main;
            const insert = `${first ? '' : '\n'}${imageMarkdown(src)}`;
            view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.paste' });
            first = false;
          } catch (err) {
            ctx.onError(err instanceof Error ? err.message : String(err));
          }
        }
      }
    },
    {
      eventHandlers: {
        paste(event: ClipboardEvent, view) {
          const data = event.clipboardData;
          if (view.state.readOnly || !data) return false;
          const images = Array.from(data.files).filter(isImage);
          // Excel and Numbers put a picture of the cells next to the text: the text wins.
          if (images.length === 0 || data.getData('text/plain') !== '') return false;
          event.preventDefault();
          void this.ingest(view, images);
          return true;
        },
        drop(event: DragEvent, view) {
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (view.state.readOnly || files.length === 0 || !files.every(isImage)) return false;
          event.preventDefault();
          event.stopPropagation();
          let pos: number | null = null;
          try {
            pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          } catch {
            pos = null; // no layout to measure
          }
          if (pos !== null) view.dispatch({ selection: { anchor: pos } });
          void this.ingest(view, files);
          return true;
        },
      },
    },
  );
}
