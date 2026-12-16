import { history, undo } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractPart } from '../../../../src/renderer/lib/instruction-links/extract.js';
import { context, link, mount, part } from './fixtures.js';

const DOC = '# App\n\n## Testes\nRun them all.\n\n## Deploy\nVia pipeline.\n';
const views: EditorView[] = [];
const open = (ctx = context([]), doc = DOC): EditorView => {
  const view = mount(doc, [history(), extractPart(ctx)]);
  views.push(view);
  return view;
};
const select = (view: EditorView, text: string): void => {
  const from = view.state.doc.toString().indexOf(text);
  view.dispatch({ selection: { anchor: from, head: from + text.length } });
};
const popover = (view: EditorView): HTMLElement | null => view.dom.querySelector('.cm-instruction-extract');
const field = (view: EditorView): HTMLInputElement => popover(view)!.querySelector('input')!;
const extract = (view: EditorView): void => popover(view)!.querySelector('button')!.click();

afterEach(() => {
  views.splice(0).forEach((view) => view.destroy());
  document.body.innerHTML = '';
});

describe('extractPart', () => {
  it('offers Extrair parte for a whole line, not for a word', () => {
    const view = open();
    select(view, 'them');
    expect(popover(view)).toBeNull();
    select(view, 'Run them all.');
    expect(popover(view)).toHaveTextContent('Extrair parte');
  });

  it.each([
    ['## Testes\nRun them all.\n', 'testes'],
    ['Via pipeline.', 'via-pipeline'],
  ])('prefills the name for %j', (selected, name) => {
    const view = open();
    select(view, selected);
    expect(field(view).value).toBe(name);
  });

  it('gives a taken name the -2 suffix', () => {
    const view = open(context([part('testes')]));
    select(view, '## Testes\nRun them all.\n');
    expect(field(view).value).toBe('testes-2');
  });

  it('replaces the selection with "Read [name](target)" in one undo step', () => {
    const ctx = context([]);
    const view = open(ctx);
    select(view, '## Testes\nRun them all.\n');
    extract(view);
    expect(view.state.doc.toString()).toBe(`# App\n\nRead ${link('testes')}\n\n## Deploy\nVia pipeline.\n`);
    expect(ctx.extract).toHaveBeenCalledWith('testes', '## Testes\nRun them all.\n');
    expect(popover(view)).toBeNull();
    undo(view);
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it('uses the typed name, as a file name', () => {
    const ctx = context([]);
    const view = open(ctx);
    select(view, 'Via pipeline.');
    field(view).value = 'Publicação';
    extract(view);
    expect(ctx.extract).toHaveBeenCalledWith('publicacao', 'Via pipeline.\n');
  });

  it('is not offered in a read-only editor', () => {
    const ctx = context([]);
    const view = mount(DOC, [extractPart(ctx), EditorState.readOnly.of(true)]);
    views.push(view);
    select(view, 'Run them all.');
    expect(popover(view)).toBeNull();
    expect(vi.mocked(ctx.extract)).not.toHaveBeenCalled();
  });
});
