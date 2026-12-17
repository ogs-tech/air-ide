import { StateEffect, type Extension, type Range } from '@codemirror/state';
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view';
import { findReferences } from '../../../shared/parts.js';
import type { LinkContext } from './context.js';

const refresh = StateEffect.define<null>();

function decorate(view: EditorView, links: LinkContext): DecorationSet {
  const ranges: Array<Range<Decoration>> = [];
  for (const ref of findReferences(view.state.doc.toString(), { relative: links.relative === true })) {
    const nameEnd = ref.from + 1 + ref.label.length;
    const broken = links.exists(ref.target) ? '' : ' cm-instruction-broken';
    if (ref.label !== '') {
      ranges.push(Decoration.mark({ class: `cm-instruction-link${broken}` }).range(ref.from + 1, nameEnd));
    }
    ranges.push(Decoration.mark({ class: 'cm-instruction-path' }).range(nameEnd, ref.to));
  }
  return Decoration.set(ranges, true);
}

/** Plain Markdown stays on screen: the name reads as a link and the path recedes. */
export function linkDecorations(links: LinkContext): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private readonly unsubscribe: (() => void) | undefined;

      constructor(view: EditorView) {
        this.decorations = decorate(view, links);
        this.unsubscribe = links.onChange?.(() => view.dispatch({ effects: refresh.of(null) }));
      }

      update(update: ViewUpdate): void {
        const asked = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(refresh)));
        if (update.docChanged || asked) this.decorations = decorate(update.view, links);
      }

      destroy(): void {
        this.unsubscribe?.();
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
