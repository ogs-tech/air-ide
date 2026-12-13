import { describe, expect, it } from 'vitest';
import { fromEditableText } from '../../../../src/renderer/lib/customization-file/customization-text.js';
import {
  analyzeCustomizationText,
  serverProblems,
  slugify,
  summarizeProblems,
  type Problem,
} from '../../../../src/renderer/lib/customization-file/problems.js';
import { agent, skill } from './fixtures.js';

const run = (text: string): Problem[] => analyzeCustomizationText('skill', text, fromEditableText(skill(), text));
const runAgent = (text: string): Problem[] => analyzeCustomizationText('agent', text, fromEditableText(agent(), text));
const error = (line: number, message: string): Problem => ({ line, severity: 'error', message });
const at = (line: number): Problem => error(line, 'm');

describe('analyzeCustomizationText', () => {
  it('accepts a complete file', () => {
    expect(run('---\nname: review-pr\ndescription: d\n---\n\nbody\n')).toEqual([]);
  });

  it('reports an unclosed frontmatter', () => {
    expect(run('---\nname: x\n')).toEqual([error(1, 'O frontmatter não fecha: falta a linha ---')]);
  });

  it('reports unreadable YAML', () => {
    expect(run('---\n[oops\n---\n')[0]?.message).toMatch(/^YAML inválido: /);
  });

  it('flags missing or empty name and description', () => {
    expect(run('---\nname: \n---\n')).toEqual([error(1, 'Falta description'), error(2, 'Falta name')]);
    expect(run('body only\n')).toEqual([error(1, 'Falta name'), error(1, 'Falta description')]);
  });

  it('flags a bad name with a slug suggestion', () => {
    expect(run('---\nname: Review PR\ndescription: d\n---\n')).toEqual([
      error(2, 'Use minúsculas, números e hífen, como review-pr'),
    ]);
  });

  it('flags a description over 1024 characters', () => {
    expect(run(`---\nname: x\ndescription: ${'a'.repeat(1025)}\n---\n`)).toEqual([error(3, 'description passa de 1024 caracteres')]);
  });

  it('flags known keys with the wrong type', () => {
    expect(run('---\nname: x\ndescription: d\ndisable-model-invocation: maybe\n---\n')).toEqual([
      error(4, 'disable-model-invocation espera sim/não'),
    ]);
    expect(runAgent('---\nname: x\ndescription: d\nmodel: 4\ntools:\n  a: 1\n---\n')).toEqual([
      error(4, 'model espera texto'),
      error(5, 'tools espera lista'),
    ]);
  });

  it('accepts comma-separated tools', () => {
    expect(runAgent('---\nname: x\ndescription: d\ntools: Read, Grep\n---\n')).toEqual([]);
  });

  it('warns on a near-miss key without an error', () => {
    expect(run('---\nname: x\ndescription: d\ndisable-model-invocaton: true\n---\n')).toEqual([
      { line: 4, severity: 'warning', message: 'Quis dizer disable-model-invocation?' },
    ]);
  });

  it('accepts unrelated unknown keys', () => {
    expect(run('---\nname: x\ndescription: d\nargument-hint: x\nallowed-tools: Read, Grep\n---\n')).toEqual([]);
  });

  it('reports nothing for an instruction', () => {
    const text = '# anything\n';
    expect(analyzeCustomizationText('instruction', text, fromEditableText(skill(), text))).toEqual([]);
  });
});

describe('serverProblems', () => {
  const text = '---\nname: x\ndescription: d\n---\n';

  it('places an error on the line of its key, in pt-BR', () => {
    expect(serverProblems(text, [{ path: 'name', message: 'm' }])).toEqual([error(2, 'Use minúsculas, números e hífen, como x')]);
    expect(serverProblems(text, [{ path: 'description', message: 'm' }])).toEqual([error(3, 'Valor inválido em description')]);
    expect(serverProblems('---\ndescription: \n---\n', [{ path: 'description', message: 'm' }])).toEqual([error(2, 'Falta description')]);
  });

  it('maps unknown server paths to line 1', () => {
    expect(serverProblems(text, [{ path: 'scopeId', message: 'm' }])).toEqual([error(1, 'Valor inválido em scopeId')]);
  });
});

describe('summarizeProblems', () => {
  it('summarizes distinct lines', () => {
    expect(summarizeProblems([])).toBeNull();
    expect(summarizeProblems([at(3)])).toBe('1 problema · linha 3');
    expect(summarizeProblems([at(2), at(4)])).toBe('2 problemas · linhas 2 e 4');
    expect(summarizeProblems([at(2), at(4), at(4)])).toBe('3 problemas · linhas 2 e 4');
    expect(summarizeProblems([at(2), at(4), at(9)])).toBe('3 problemas · linhas 2, 4 e 9');
  });
});

describe('slugify', () => {
  it('lowercases, strips accents and collapses separators', () => {
    expect(slugify('  Revisão de PR! ')).toBe('revisao-de-pr');
  });
});

describe('near-miss exceptions', () => {
  it('does not second-guess the Claude key hooks, two edits away from tools', () => {
    expect(runAgent('---\nname: x\ndescription: d\nhooks: x\n---\n')).toEqual([]);
  });
});
