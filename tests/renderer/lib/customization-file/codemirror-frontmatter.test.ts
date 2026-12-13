import { afterEach, describe, expect, it } from 'vitest';
import { CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { diagnosticCount, forceLinting } from '@codemirror/lint';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  frontmatterCompletions,
  frontmatterExtensions,
  keyHoverInfo,
  problemsToDiagnostics,
  slashHint,
} from '../../../../src/renderer/lib/customization-file/codemirror-frontmatter.js';

/** `|` marks the cursor. */
async function complete(kind: 'skill' | 'agent', marked: string, explicit = false): Promise<CompletionResult | null> {
  const pos = marked.indexOf('|');
  const state = EditorState.create({ doc: marked.replace('|', '') });
  return (await frontmatterCompletions(kind)(new CompletionContext(state, pos, explicit))) ?? null;
}

const views: EditorView[] = [];
function mount(doc: string): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: frontmatterExtensions({ kind: 'skill', getProblems: () => [{ line: 2, severity: 'error', message: 'm' }] }),
    }),
  });
  views.push(view);
  return view;
}

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
});

describe('frontmatterCompletions', () => {
  it('completes only missing keys of the kind', async () => {
    const result = await complete('agent', '---\nname: x\nmo|\n---\n');
    expect(result?.options.map((o) => o.label)).toEqual(['model']);
  });

  it('offers every missing key with its description when asked explicitly', async () => {
    const result = await complete('skill', '---\nname: x\n|\n---\n', true);
    expect(result?.options.map((o) => o.label)).toEqual(['description', 'disable-model-invocation']);
    expect(result?.options[1]?.info).toBe('true: só roda quando você chama por /nome.');
  });

  it('offers nothing in the body or after the colon', async () => {
    expect(await complete('skill', '---\nname: x\n---\n\nde|')).toBeNull();
    expect(await complete('skill', '---\nname: de|\n---\n')).toBeNull();
  });
});

describe('pure pieces', () => {
  it('turns problems into whole-line diagnostics', () => {
    const { doc } = EditorState.create({ doc: '---\nname: X\n---\n' });
    expect(problemsToDiagnostics(doc, [{ line: 2, severity: 'error', message: 'm' }, { line: 99, severity: 'warning', message: 'w' }])).toEqual([
      { from: 4, to: 11, severity: 'error', message: 'm' },
      { from: 16, to: 16, severity: 'warning', message: 'w' },
    ]);
  });

  it('explains a key on hover', () => {
    expect(keyHoverInfo('skill', 'disable-model-invocation: true')).toBe('true: só roda quando você chama por /nome.');
    expect(keyHoverInfo('skill', 'argument-hint: x')).toBeNull();
  });

  it('hints the slash command', () => {
    expect(slashHint('disable-model-invocation: true', 'review-pr')).toBe('só via /review-pr');
    expect(slashHint('disable-model-invocation: false', 'review-pr')).toBeNull();
    expect(slashHint('disable-model-invocation: true', '')).toBeNull();
  });
});

describe('frontmatterExtensions', () => {
  it('bands the frontmatter lines and shows the slash hint', () => {
    const view = mount('---\nname: review-pr\ndisable-model-invocation: true\n---\n\nbody\n');
    expect(view.dom.querySelectorAll('.cm-frontmatter')).toHaveLength(4);
    expect(view.dom.querySelector('.cm-slash-hint')?.textContent).toBe('só via /review-pr');
  });

  it('lints with the given problems', async () => {
    const view = mount('---\nname: X\n---\n');
    forceLinting(view);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(diagnosticCount(view.state)).toBe(1);
  });
});
