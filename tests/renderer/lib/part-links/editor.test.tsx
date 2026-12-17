import { startCompletion } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodeEditorView } from '../../../../src/renderer/components/ds/CodeEditorView.js';
import { instructionLinks } from '../../../../src/renderer/lib/instruction-links/index.js';
import { linkTooltip } from '../../../../src/renderer/lib/instruction-links/hover.js';
import { renderWithShell } from '../../test-utils.js';
import { context, link, mount, part } from './fixtures.js';

const parts = [part('commits', 'One line, imperative.')];
const views: EditorView[] = [];
const open = (doc: string, ctx = context(parts)): EditorView => {
  const view = mount(doc, instructionLinks(ctx));
  views.push(view);
  return view;
};
const tooltip = (view: EditorView, ctx = context(parts)): HTMLElement => {
  const found = linkTooltip(view, view.state.doc.toString().indexOf('[') + 1, ctx)!;
  return found.create(view).dom;
};
const click = (dom: HTMLElement, name: string): void =>
  [...dom.querySelectorAll('button')].find((b) => b.textContent === name)!.click();

afterEach(() => {
  views.splice(0).forEach((view) => view.destroy());
  document.body.innerHTML = '';
});

describe('link decorations', () => {
  it('styles the name as a link and recedes the path, without changing the text', () => {
    const doc = `Read ${link('commits')}`;
    const view = open(doc);
    expect(view.dom.querySelector('.cm-instruction-link')).toHaveTextContent('commits');
    expect(view.dom.querySelector('.cm-instruction-path')).toHaveTextContent('](.air-ide/instructions/commits.md)');
    expect(view.dom.querySelector('.cm-instruction-broken')).toBeNull();
    expect(view.state.doc.toString()).toBe(doc);
  });

  it('gives a missing part the broken style, and refreshes when the parts change', () => {
    let known = false;
    let changed: () => void = () => {};
    const view = open(
      `Read ${link('commits')}`,
      context([], { exists: () => known, onChange: (listener) => ((changed = listener), () => {}) }),
    );
    expect(view.dom.querySelector('.cm-instruction-broken')).toHaveTextContent('commits');
    known = true;
    changed();
    expect(view.dom.querySelector('.cm-instruction-broken')).toBeNull();
  });

  it('⌘ click opens the part; a plain click does not', () => {
    const ctx = context(parts);
    const doc = `Read ${link('commits')}`;
    const view = open(doc, ctx);
    vi.spyOn(view, 'posAtCoords').mockReturnValue(doc.indexOf('[') + 2);
    view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(ctx.open).not.toHaveBeenCalled();
    view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, metaKey: true }));
    expect(ctx.open).toHaveBeenCalledWith('.air-ide/instructions/commits.md');
  });
});

describe('link tooltip', () => {
  it('shows a preview and Abrir on a good link', () => {
    const ctx = context(parts);
    const view = open(`Read ${link('commits')}`, ctx);
    const dom = tooltip(view, ctx);
    expect(dom).toHaveTextContent('One line, imperative.');
    click(dom, 'Abrir');
    expect(ctx.open).toHaveBeenCalledWith('.air-ide/instructions/commits.md');
  });

  it('offers Criar parte and Remover link on a broken one', () => {
    const ctx = context([]);
    const view = open(`Read ${link('gone')}`, ctx);
    const dom = tooltip(view, ctx);
    expect(dom).toHaveTextContent('gone.md não existe mais');
    click(dom, 'Criar parte');
    expect(ctx.recreate).toHaveBeenCalledWith('.air-ide/instructions/gone.md');
  });

  it.each([
    [`a\nRead ${link('gone')}\nb`, 'a\nb'],
    [`See ${link('gone')} first.`, 'See  first.'],
  ])('Remover link drops the whole line only when it holds just Read and the link', (doc, expected) => {
    const ctx = context([]);
    const view = open(doc, ctx);
    click(tooltip(view, ctx), 'Remover link');
    expect(view.state.doc.toString()).toBe(expected);
  });

  it('is absent away from a link', () => {
    const view = open('plain text');
    expect(linkTooltip(view, 2, context(parts))).toBeNull();
  });
});

describe('inside CodeEditorView', () => {
  it('lists the parts, alongside the autocompletion basicSetup already enables', async () => {
    const extensions = instructionLinks(context(parts));
    renderWithShell(<CodeEditorView value="Read " onChange={vi.fn()} extensions={extensions} testId="body-editor" />);
    const dom = screen.getByTestId('body-editor').querySelector('.cm-editor') as HTMLElement;
    const view = EditorView.findFromDOM(dom)!;
    view.dispatch({ selection: { anchor: 5 } });
    view.focus();
    startCompletion(view);
    await waitFor(() => expect(document.querySelector('.cm-tooltip-autocomplete')).toHaveTextContent('commits'));
    expect(document.querySelector('.cm-tooltip-autocomplete')).toHaveClass('cm-instruction-completion');
  });
});
