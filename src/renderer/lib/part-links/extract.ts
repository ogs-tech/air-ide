import { StateField, type EditorState, type Extension } from '@codemirror/state';
import { showTooltip, type EditorView, type Tooltip } from '@codemirror/view';
import { partFileName, partLink, partSlug } from '../../../shared/parts.js';
import type { LinkContext } from './context.js';

/** The selection, when it takes in at least one whole line of text. */
function selectedLines(state: EditorState): { from: number; to: number; text: string } | null {
  const { from, to } = state.selection.main;
  if (state.readOnly || from === to) return null;
  const first = state.doc.lineAt(from);
  if (from !== first.from && first.number === state.doc.lines) return null;
  const whole = from === first.from ? first : state.doc.line(first.number + 1);
  if (whole.to > to) return null;
  const text = state.sliceDoc(from, to);
  return text.trim() === '' ? null : { from, to, text };
}

/** From the first heading, else from the first three words. */
function suggestedName(text: string): string {
  const heading = /^#{1,6}\s+(.+)$/m.exec(text)?.[1];
  return partSlug(heading ?? text.trim().split(/\s+/).slice(0, 3).join(' ')) || 'nova-parte';
}

/** `name`, or the first of `name-2`, `name-3`… that no part has. */
function freeName(name: string, links: LinkContext, doc: string): string {
  // A part extracted and then undone is still registered, but nothing links it: its name is free again.
  const taken = (candidate: string): boolean =>
    !links.canCreate(candidate) &&
    !links.parts().some((p) => partFileName(p.name) === candidate && links.isPending?.(p.target) && !doc.includes(p.target));
  let free = name;
  for (let n = 2; taken(free); n++) free = `${name}-${n}`;
  return free;
}

function extractInto(view: EditorView, links: LinkContext, typed: string): void {
  const selection = selectedLines(view.state);
  if (selection === null) return;
  const name = freeName(partSlug(typed) || suggestedName(selection.text), links, view.state.doc.toString());
  const part = links.extract(name, `${selection.text.trim()}\n`);
  const text = `Read ${partLink(partFileName(part.name), part.target)}${selection.text.endsWith('\n') ? '\n' : ''}`;
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: text },
    selection: { anchor: selection.from + text.length },
    userEvent: 'input.extract',
  });
  view.focus();
}

function popover(state: EditorState, links: LinkContext): Tooltip | null {
  if (links.canExtract?.() === false) return null;
  const selection = selectedLines(state);
  if (selection === null) return null;
  return {
    pos: selection.to,
    create: (view) => {
      const dom = document.createElement('div');
      dom.className = 'cm-instruction-extract';
      const field = document.createElement('input');
      field.setAttribute('aria-label', 'Nome da parte');
      field.value = freeName(suggestedName(selection.text), links, state.doc.toString());
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cm-instruction-action';
      button.textContent = 'Extrair parte';
      // Keeps the selection in the editor while the button is pressed.
      button.onmousedown = (event) => event.preventDefault();
      button.onclick = () => extractInto(view, links, field.value);
      field.onkeydown = (event) => {
        event.stopPropagation();
        if (event.key === 'Enter') extractInto(view, links, field.value);
        if (event.key === 'Escape') {
          view.dispatch({ selection: { anchor: view.state.selection.main.to } });
          view.focus();
        }
      };
      dom.append(field, document.createTextNode('.md '), button);
      return { dom };
    },
  };
}

/** Offers to move the selected lines to a part of their own, leaving a link in their place. */
export function extractPart(links: LinkContext): Extension {
  return StateField.define<Tooltip | null>({
    create: (state) => popover(state, links),
    update: (current, tr) => (tr.docChanged || tr.selection ? popover(tr.state, links) : current),
    provide: (field) => showTooltip.from(field),
  });
}
