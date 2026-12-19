import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { DRAWING_EXTENSION } from '../../../shared/notes.js';
import { codeRanges } from '../../../shared/parts.js';

// A `/` that starts a word (line start or after a space), and what was typed after it.
const TRIGGER = /(?:^|\s)\/([\p{L}]*)$/u;
const WORDS = ['desenhar', 'desenho', 'draw'];

/**
 * Typing `/` in a note offers "Desenhar aqui". Choosing it takes the typed `/…` out of the text and
 * calls `draw`, which creates the drawing and writes its link where the cursor is.
 */
export function drawCommandSource(draw: (view: EditorView) => void): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(TRIGGER);
    if (match === null) return null;
    const typed = TRIGGER.exec(match.text)?.[1]?.toLowerCase() ?? '';
    const slash = match.to - typed.length - 1;
    if (!WORDS.some((word) => word.startsWith(typed))) return null;
    if (codeRanges(context.state.doc.toString()).some(([from, to]) => slash >= from && slash < to)) return null;
    const option: Completion = {
      label: 'Desenhar aqui',
      apply: (view, _completion, from, to) => {
        view.dispatch({ changes: { from, to, insert: '' }, selection: { anchor: from }, userEvent: 'input.complete' });
        draw(view);
      },
    };
    // `filter: false`: the label is not what the user types, "/des" is.
    return { from: slash, options: [option], filter: false };
  };
}

/** `daily/a.md` + the names in `daily` → `daily/a-<n>.excalidraw.svg`, the first free `n` from 1. */
export function nextDrawingPath(notePath: string, siblings: readonly string[]): string {
  const slash = notePath.lastIndexOf('/');
  const dir = slash === -1 ? '' : notePath.slice(0, slash + 1);
  const file = notePath.slice(slash + 1);
  const dot = file.lastIndexOf('.');
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const taken = new Set(siblings);
  for (let n = 1; ; n += 1) {
    const name = `${stem}-${n}${DRAWING_EXTENSION}`;
    if (!taken.has(name)) return `${dir}${name}`;
  }
}
