import { autocompletion, type CompletionSource } from '@codemirror/autocomplete';
import { linter, type Diagnostic } from '@codemirror/lint';
import { RangeSetBuilder, type Extension, type Text } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  hoverTooltip,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { FRONTMATTER_KEYS } from './frontmatter-keys.js';
import type { Problem } from './problems.js';

type Kind = 'skill' | 'agent';

const KEY_LINE = /^([\w-]+)[ \t]*:/;

/** Line number of the closing `---`, or `null` when the document has no closed frontmatter. */
function closingLine(doc: Text): number | null {
  if (doc.line(1).text !== '---') return null;
  for (let n = 2; n <= doc.lines; n++) if (doc.line(n).text === '---') return n;
  return null;
}

/** Keys declared between the fences. */
function declaredKeys(doc: Text, closing: number): Set<string> {
  const keys = new Set<string>();
  for (let n = 2; n < closing; n++) {
    const key = KEY_LINE.exec(doc.line(n).text)?.[1];
    if (key !== undefined) keys.add(key);
  }
  return keys;
}

export function problemsToDiagnostics(doc: Text, problems: Problem[]): Diagnostic[] {
  return problems.map(({ line, severity, message }) => {
    const { from, to } = doc.line(Math.min(Math.max(line, 1), doc.lines));
    return { from, to, severity, message };
  });
}

export function frontmatterCompletions(kind: Kind): CompletionSource {
  return (context) => {
    const { doc } = context.state;
    const closing = closingLine(doc);
    const line = doc.lineAt(context.pos);
    if (closing === null || line.number === 1 || line.number >= closing) return null;
    const typed = line.text.slice(0, context.pos - line.from);
    if (!/^[\w-]*$/.test(typed) || (typed === '' && !context.explicit)) return null;
    const present = declaredKeys(doc, closing);
    const options = FRONTMATTER_KEYS[kind]
      .filter(({ key }) => !present.has(key) && key.startsWith(typed))
      .map(({ key, description }) => ({ label: key, info: description, apply: `${key}: ` }));
    return options.length === 0 ? null : { from: line.from, options };
  };
}

export function keyHoverInfo(kind: Kind, lineText: string): string | null {
  const key = KEY_LINE.exec(lineText)?.[1];
  return FRONTMATTER_KEYS[kind].find((k) => k.key === key)?.description ?? null;
}

export function slashHint(lineText: string, name: string): string | null {
  return name !== '' && /^disable-model-invocation:[ \t]*true[ \t]*$/.test(lineText) ? `só via /${name}` : null;
}

class SlashHintWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }

  override eq(other: SlashHintWidget): boolean {
    return other.text === this.text;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-slash-hint';
    span.textContent = this.text;
    return span;
  }
}

const bandLine = Decoration.line({ class: 'cm-frontmatter' });

/** The frontmatter band and the inline slash hint. */
function decorate(doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const closing = closingLine(doc);
  if (closing === null) return builder.finish();
  let name = '';
  for (let n = 2; n < closing; n++) name = /^name:[ \t]*(\S+)[ \t]*$/.exec(doc.line(n).text)?.[1] ?? name;
  for (let n = 1; n <= closing; n++) {
    const line = doc.line(n);
    builder.add(line.from, line.from, bandLine);
    const hint = slashHint(line.text, name);
    if (hint !== null) builder.add(line.to, line.to, Decoration.widget({ widget: new SlashHintWidget(hint), side: 1 }));
  }
  return builder.finish();
}

const decorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = decorate(view.state.doc);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) this.decorations = decorate(update.state.doc);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function keyTooltip(kind: Kind): Extension {
  return hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos);
    const closing = closingLine(view.state.doc);
    const info = keyHoverInfo(kind, line.text);
    if (info === null || closing === null || line.number >= closing) return null;
    const end = line.from + line.text.indexOf(':');
    if (pos > end) return null;
    return {
      pos: line.from,
      end,
      above: true,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'cm-key-info';
        dom.textContent = info;
        return { dom };
      },
    };
  });
}

export function frontmatterExtensions({
  kind,
  getProblems,
  completion = true,
}: {
  kind: Kind;
  getProblems: () => Problem[];
  /** `false` when the editor's links configure autocompletion, with `frontmatterCompletions` among their sources. */
  completion?: boolean;
}): Extension[] {
  return [
    decorations,
    linter((view) => problemsToDiagnostics(view.state.doc, getProblems()), { delay: 100 }),
    ...(completion ? [autocompletion({ override: [frontmatterCompletions(kind)] })] : []),
    keyTooltip(kind),
  ];
}
