import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { vi } from 'vitest';
import type { LinkContext } from '../../../../src/renderer/lib/instruction-links/index.js';
import type { InstructionPart } from '../../../../src/shared/instruction-parts.js';

export const part = (name: string, content = `# ${name}`): InstructionPart => ({
  id: `workspace:${name}`,
  level: { scope: 'workspace' },
  name,
  content,
  absPath: `/r/.air-ide/instructions/${name}.md`,
  target: `.air-ide/instructions/${name}.md`,
  ownerUrn: null,
  order: null,
  usedByOthers: 0,
});

export const link = (name: string): string => `[${name}](.air-ide/instructions/${name}.md)`;

export function context(parts: InstructionPart[], over: Partial<LinkContext> = {}): LinkContext {
  return {
    parts: () => parts,
    exists: (target) => parts.some((p) => p.target === target),
    open: vi.fn(),
    canCreate: (name) => !parts.some((p) => p.name === name),
    create: vi.fn((name: string) => part(name, '')),
    recreate: vi.fn(),
    extract: vi.fn((name: string, content: string) => part(name, content)),
    ...over,
  };
}

export function mount(doc: string, extensions: Extension): EditorView {
  const parent = document.body.appendChild(document.createElement('div'));
  return new EditorView({ parent, state: EditorState.create({ doc, extensions: [markdown(), extensions] }) });
}
