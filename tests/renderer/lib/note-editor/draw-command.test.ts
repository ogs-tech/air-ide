import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompletionContext, type Completion } from '@codemirror/autocomplete';
import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { drawCommandSource, nextDrawingPath } from '../../../../src/renderer/lib/note-editor/draw-command.js';

const views: EditorView[] = [];
afterEach(() => {
  views.splice(0).forEach((v) => v.destroy());
  document.body.innerHTML = '';
});

/** `|` is the cursor. */
function offer(marked: string, draw: (view: EditorView) => void = () => undefined) {
  const at = marked.indexOf('|');
  const parent = document.body.appendChild(document.createElement('div'));
  const view = new EditorView({ parent, state: EditorState.create({ doc: marked.replace('|', ''), extensions: [markdown()] }) });
  views.push(view);
  const result = drawCommandSource(draw)(new CompletionContext(view.state, at, false));
  if (result instanceof Promise) throw new Error('unexpected async result');
  return { view, result, at };
}

describe('drawCommandSource', () => {
  it.each(['/|', '/des|', 'texto /|', '/Desenh|'])('offers "Desenhar aqui" for %s', (typed) => {
    expect(offer(typed).result?.options.map((o) => o.label)).toEqual(['Desenhar aqui']);
  });

  it.each(['/xyz|', 'http:/|', 'http://|', 'a/b|', 'a/|', '```\n/|\n```', 'use `/|` here', 'nada|'])('offers nothing for %s', (typed) => {
    expect(offer(typed).result).toBeNull();
  });

  it('choosing it removes the typed "/des", then calls draw', () => {
    const draw = vi.fn();
    const { view, result, at } = offer('antes /des|', draw);
    const option = result!.options[0]!;
    let textWhenDrawing = '';
    draw.mockImplementation((v: EditorView) => (textWhenDrawing = v.state.doc.toString()));
    (option.apply as (v: EditorView, c: Completion, from: number, to: number) => void)(view, option, result!.from, at);
    expect(view.state.doc.toString()).toBe('antes ');
    expect(textWhenDrawing).toBe('antes ');
    expect(draw).toHaveBeenCalledWith(view);
  });
});

describe('nextDrawingPath', () => {
  it('names the drawing after the note, beside it, with the first free number', () => {
    expect(nextDrawingPath('daily/a.md', ['a-1.excalidraw.svg'])).toBe('daily/a-2.excalidraw.svg');
    expect(nextDrawingPath('daily/a.md', [])).toBe('daily/a-1.excalidraw.svg');
    expect(nextDrawingPath('b.txt', [])).toBe('b-1.excalidraw.svg');
    expect(nextDrawingPath('Reunião (1).md', [])).toBe('Reunião (1)-1.excalidraw.svg');
  });
});
