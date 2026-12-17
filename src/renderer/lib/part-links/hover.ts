import type { Extension } from '@codemirror/state';
import { EditorView, hoverTooltip, type Tooltip } from '@codemirror/view';
import { findReferences, type PartReference } from '../../../shared/parts.js';
import type { LinkContext } from './context.js';

const referenceAt = (view: EditorView, pos: number, links: LinkContext): PartReference | undefined =>
  findReferences(view.state.doc.toString(), { relative: links.relative === true }).find((ref) => pos >= ref.from && pos <= ref.to);

function element(tag: string, className: string, text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(text: string, onClick: () => void): HTMLElement {
  const node = element('button', 'cm-instruction-action', text) as HTMLButtonElement;
  node.type = 'button';
  node.onclick = onClick;
  return node;
}

/** Takes the link out, and the whole line when it holds nothing but `Read` and the link. */
function removeLink(view: EditorView, ref: PartReference): void {
  const line = view.state.doc.lineAt(ref.from);
  const rest = line.text.slice(0, ref.from - line.from) + line.text.slice(ref.to - line.from);
  const changes = /^\s*read\s*$/i.test(rest)
    ? { from: line.from, to: Math.min(line.to + 1, view.state.doc.length) }
    : { from: ref.from, to: ref.to };
  view.dispatch({ changes, userEvent: 'delete' });
  view.focus();
}

export function linkTooltip(view: EditorView, pos: number, links: LinkContext): Tooltip | null {
  const ref = referenceAt(view, pos, links);
  if (ref === undefined) return null;
  return {
    pos: ref.from,
    end: ref.to,
    create: () => {
      const dom = element('div', 'cm-instruction-hover');
      if (links.exists(ref.target)) {
        const part = links.parts().find((p) => p.target === ref.target);
        dom.append(element('div', 'cm-instruction-peek', part?.content.trim() || 'Parte vazia'));
        if (links.isPending?.(ref.target)) dom.append(element('div', 'cm-instruction-note', 'Criada ao salvar.'));
        else dom.append(button('Abrir', () => links.open(ref.target)), element('span', 'cm-instruction-note', 'ou ⌘ clique'));
      } else {
        const file = ref.target.split('/').pop()!;
        dom.append(
          element('div', 'cm-instruction-title', `${decodeURIComponent(file)} não existe mais`),
          element('div', 'cm-instruction-note', 'O agente não consegue ler este arquivo.'),
          ...(links.canRecreate?.(ref.target) === false ? [] : [button('Criar parte', () => links.recreate(ref.target))]),
          button('Remover link', () => removeLink(view, ref)),
        );
      }
      return { dom };
    },
  };
}

/** Hovering shows the part; ⌘ click opens it. A plain click only moves the cursor. */
export function linkHover(links: LinkContext): Extension {
  return [
    hoverTooltip((view, pos) => linkTooltip(view, pos, links), { hoverTime: 250 }),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (!event.metaKey && !event.ctrlKey) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        const ref = pos === null ? undefined : referenceAt(view, pos, links);
        if (ref === undefined || !links.exists(ref.target) || links.isPending?.(ref.target)) return false;
        event.preventDefault();
        links.open(ref.target);
        return true;
      },
    }),
  ];
}
