import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import {
  findReferences,
  isValidPartName,
  partFileName,
  partLink,
  partSlug,
  type LinkEntry,
} from '../../../shared/parts.js';
import type { LinkContext } from './context.js';

// "Read " offers the parts anywhere in a sentence; "[" does it too, as in any Markdown editor.
const TRIGGER = /(?:\bread\s+\[?|\[)[^[\]()\n]*/i;
const PROBE = partLink('x', '.air-ide/instructions/x.md');

/** Whether a link typed at `pos` would be read as a link, i.e. `pos` is not inside code. */
function inProse(text: string, pos: number): boolean {
  return findReferences(`${text.slice(0, pos)}${PROBE}${text.slice(pos)}`).some((ref) => ref.from === pos);
}

const KIND_PLACE = { part: '', skill: 'skill · ', agent: 'agente · ' } as const;

const placeOf = ({ level }: LinkEntry): string =>
  level.scope === 'personal' ? 'Global' : (level.folder?.split('/').pop() ?? 'Workspace');

export function linkCompletionSource(links: LinkContext): (context: CompletionContext) => CompletionResult | null {
  return (context) => {
    const match = context.matchBefore(TRIGGER);
    if (match === null) return null;
    const head = /^(?:read\s+)?\[?/i.exec(match.text)![0];
    const typed = match.text.slice(head.length);
    const bracket = head.endsWith('[');
    const from = match.from + head.length - (bracket ? 1 : 0);
    if (/\s$/.test(typed) || !inProse(context.state.doc.toString(), from)) return null;

    const insert = (part: LinkEntry) => (view: EditorView, _: Completion, start: number, to: number): void => {
      const tail = bracket && view.state.sliceDoc(to, to + 1) === ']' ? 1 : 0;
      const text = partLink(partFileName(part.name), part.target);
      view.dispatch({
        changes: { from: start, to: to + tail, insert: text },
        selection: { anchor: start + text.length },
        userEvent: 'input.complete',
      });
    };

    const query = partSlug(typed);
    const options: Completion[] = links
      .parts()
      .filter((part) => partFileName(part.name).includes(query))
      .map((part) => ({
        label: partFileName(part.name),
        detail: `${KIND_PLACE[part.type]}${placeOf(part)}`,
        info: () => {
          const preview = document.createElement('div');
          preview.className = 'cm-instruction-peek';
          preview.textContent = part.content.trim() || 'Parte vazia';
          return preview;
        },
        apply: insert(part),
      }));
    if (bracket && isValidPartName(query) && links.canCreate(query)) {
      options.push({
        label: `Criar parte “${query}”`,
        apply: (view, completion, start, to) => insert(links.create(query))(view, completion, start, to),
      });
    }
    // `filter: false`: the list is matched by slug above, so accents and case do not matter.
    return options.length === 0 ? null : { from, options, filter: false };
  };
}
