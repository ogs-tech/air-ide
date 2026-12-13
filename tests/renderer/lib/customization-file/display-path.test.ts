import { describe, expect, it } from 'vitest';
import { displayPath } from '../../../../src/renderer/lib/customization-file/display-path.js';

describe('displayPath', () => {
  it.each([
    ['skill', 'review-pr', 'workspace', '.air-ide/skills/review-pr/SKILL.md'],
    ['skill', '', 'personal', '~/.air-ide/skills/nome/SKILL.md'],
    ['agent', 'reviewer', 'workspace', '.air-ide/agents/reviewer.md'],
    ['agent', 'reviewer', 'personal', '~/.air-ide/agents/reviewer.md'],
    ['instruction', 'default', 'personal', '~/.air-ide/instructions/default.md'],
    ['instruction', 'web', 'workspace', '.air-ide/instructions/project/web/INSTRUCTION.md'],
  ] as const)('%s %s (%s)', (kind, name, scope, expected) => {
    expect(displayPath(kind, name, scope)).toBe(expected);
  });

  it('prefixes the folder of a multi-folder workspace entity', () => {
    expect(displayPath('skill', 'x', 'workspace', '/repos/web')).toBe('web/.air-ide/skills/x/SKILL.md');
  });
});
