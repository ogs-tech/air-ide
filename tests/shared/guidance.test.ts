import { describe, it, expect } from 'vitest';
import { addGuideLine, guideLine, guidePartName, hasGuide, removeGuideLine } from '../../src/shared/guidance.js';

const target = '~/.air-ide/instructions/tdd.md';

describe('guidePartName', () => {
  it('slugs the name of what the guide is for', () => {
    expect(guidePartName('Padrões de Commit')).toBe('padroes-de-commit');
  });

  it('renames the reserved name instructions', () => {
    expect(guidePartName('instructions')).toBe('instructions-uso');
  });
});

describe('guide line', () => {
  it('reads as an instruction to the AI', () => {
    expect(guideLine('tdd', target)).toBe(`Ao usar tdd, leia [tdd](${target})`);
  });

  it('adds the line on its own paragraph to a text without a trailing newline', () => {
    expect(addGuideLine('# Regras', 'tdd', target)).toBe(`# Regras\n\n${guideLine('tdd', target)}\n`);
  });

  it('adds it to an empty text without a leading blank line', () => {
    expect(addGuideLine('', 'tdd', target)).toBe(`${guideLine('tdd', target)}\n`);
  });

  it('keeps a text that already ends in a newline from gaining a second blank line', () => {
    expect(addGuideLine('# Regras\n', 'tdd', target)).toBe(`# Regras\n\n${guideLine('tdd', target)}\n`);
  });

  it('does not add a second link to the same part', () => {
    const once = addGuideLine('# Regras', 'tdd', target);
    expect(addGuideLine(once, 'tdd', target)).toBe(once);
    // A link the user wrote by hand counts too.
    expect(addGuideLine(`Veja [outro](${target})`, 'tdd', target)).toBe(`Veja [outro](${target})`);
  });

  it('removes only an untouched line', () => {
    const text = addGuideLine('# Regras', 'tdd', target);
    expect(removeGuideLine(text, target)).toBe('# Regras\n');
    const edited = text.replace('Ao usar tdd', 'Sempre que usar tdd');
    expect(removeGuideLine(edited, target)).toBe(edited);
  });

  it('leaves other guide lines alone', () => {
    const other = '~/.air-ide/instructions/lint.md';
    const text = addGuideLine(addGuideLine('# Regras', 'tdd', target), 'lint', other);
    expect(removeGuideLine(text, target)).toBe(`# Regras\n\n${guideLine('lint', other)}\n`);
  });

  it('knows whether a text has the guide of a name', () => {
    const text = addGuideLine('# Regras', 'tdd', target);
    expect(hasGuide(text, 'tdd')).toBe(true);
    expect(hasGuide(text, 'lint')).toBe(false);
  });
});
