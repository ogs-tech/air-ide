import { CompletionContext, type Completion } from '@codemirror/autocomplete';
import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { linkCompletionSource } from '../../../../src/renderer/lib/instruction-links/completion.js';
import { context, link, mount, part } from './fixtures.js';

const parts = [part('commits'), part('deploy-api'), part('codigo')];
const ctx = context(parts);

/** `|` is the cursor. */
function complete(marked: string, linkContext = ctx) {
  const at = marked.indexOf('|');
  const doc = marked.replace('|', '');
  const state = EditorState.create({ doc, extensions: [markdown()] });
  return linkCompletionSource(linkContext)(new CompletionContext(state, at, false));
}
const labels = (marked: string): string[] => {
  const result = complete(marked);
  return result === null || result instanceof Promise ? [] : result.options.map((o) => o.label);
};

/** Applies the option called `label` on a real view and returns the text. */
function accept(marked: string, label: string, linkContext = ctx): string {
  const at = marked.indexOf('|');
  const view = mount(marked.replace('|', ''), []);
  const result = linkCompletionSource(linkContext)(new CompletionContext(view.state, at, false));
  if (result === null || result instanceof Promise) throw new Error('no completions');
  const option = result.options.find((o) => o.label === label)!;
  (option.apply as (v: EditorView, c: Completion, from: number, to: number) => void)(view, option, result.from, at);
  return view.state.doc.toString();
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('linkCompletionSource', () => {
  it.each(['Read |', 'read |', 'When relevant, read |'])('"%s" offers every referenceable part', (typed) => {
    expect(labels(typed)).toEqual(['commits', 'deploy-api', 'codigo']);
  });

  it('"Read com" filters by name and ignores accents', () => {
    expect(labels('Read com|')).toEqual(['commits']);
    expect(labels('Read Códi|')).toEqual(['codigo']);
  });

  it.each(['Read the diff|', 'Thread |', 'Read commits |'])('"%s" offers nothing', (typed) => {
    expect(complete(typed)).toBeNull();
  });

  it('"[" offers the list anywhere, and Criar parte for a new name only there', () => {
    expect(labels('Veja [|')).toEqual(['commits', 'deploy-api', 'codigo']);
    expect(labels('Read [deploy|')).toEqual(['deploy-api', 'Criar parte “deploy”']);
    expect(labels('Read deploy|')).toEqual(['deploy-api']);
  });

  it('accepting inserts [name](target) and swallows the "]" added by bracket closing', () => {
    expect(accept('Read com|', 'commits')).toBe(`Read ${link('commits')}`);
    expect(accept('Veja [com|] agora', 'commits')).toBe(`Veja ${link('commits')} agora`);
  });

  it('Criar parte registers the part and links it', () => {
    const linkContext = context(parts);
    expect(accept('[deploy|]', 'Criar parte “deploy”', linkContext)).toBe(link('deploy'));
    expect(linkContext.create).toHaveBeenCalledWith('deploy');
  });

  it.each(['```\nRead |\n```', 'use `Read |` here'])('offers nothing inside code: %s', (typed) => {
    expect(complete(typed)).toBeNull();
  });
});
