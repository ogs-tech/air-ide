import { describe, it, expect } from 'vitest';
import {
  canReference,
  findReferences,
  isValidPartName,
  linkTarget,
  partId,
  partLink,
  partSlug,
  resolveTarget,
  rewriteReferences,
} from '../../src/shared/parts.js';

const ctx = { folder: '/w/acme', homedir: '/Users/x' };

describe('part names', () => {
  it('slugs a typed name, stripping accents', () => {
    expect(partSlug('Padrões de commit')).toBe('padroes-de-commit');
    expect(partSlug('!!!')).toBe('');
    expect(partSlug(`${'a'.repeat(63)} b`)).toBe('a'.repeat(63));
  });

  it('refuses the reserved name and anything off the slug rule', () => {
    expect(isValidPartName('testes')).toBe(true);
    expect(isValidPartName('instructions')).toBe(false);
    expect(isValidPartName('-a')).toBe(false);
    expect(isValidPartName('a'.repeat(65))).toBe(false);
  });

  it('tells apart the same name on different levels', () => {
    const ids = [
      partId({ scope: 'personal' }, 'a'),
      partId({ scope: 'workspace' }, 'a'),
      partId({ scope: 'workspace', folder: '/w/api' }, 'a'),
    ];
    expect(new Set(ids).size).toBe(3);
  });
});

describe('link targets', () => {
  it('is relative inside the folder and home-based outside it', () => {
    expect(linkTarget('/w/acme/.air-ide/instructions/testes.md', ctx)).toBe('.air-ide/instructions/testes.md');
    expect(linkTarget('/Users/x/.air-ide/instructions/commits.md', ctx)).toBe('~/.air-ide/instructions/commits.md');
  });

  it('resolves only paths to part files', () => {
    expect(resolveTarget('~/.air-ide/instructions/commits.md', ctx)).toBe('/Users/x/.air-ide/instructions/commits.md');
    expect(resolveTarget('.air-ide/instructions/testes.md', ctx)).toBe('/w/acme/.air-ide/instructions/testes.md');
    expect(resolveTarget('~/.air-ide/workspaces/ws-1/data/instructions/shared.md', ctx)).toBe(
      '/Users/x/.air-ide/workspaces/ws-1/data/instructions/shared.md',
    );
    expect(resolveTarget('docs/readme.md', ctx)).toBeNull();
    expect(resolveTarget('.air-ide/instructions/../../secret.md', ctx)).toBeNull();
    expect(resolveTarget('.air-ide/instructions/instructions.md', ctx)).toBeNull();
    expect(resolveTarget('https://x.dev/.air-ide/instructions/a.md', ctx)).toBeNull();
    expect(resolveTarget('.air-ide/instructions/a%.md', ctx)).toBeNull();
    expect(resolveTarget('.air-ide/instructions/a.md', { ...ctx, folder: null })).toBeNull();
  });

  it('round-trips a file created with a space in its name', () => {
    const target = linkTarget('/w/acme/.air-ide/instructions/meus testes.md', ctx);
    expect(partLink('meus testes', target)).toBe('[meus testes](.air-ide/instructions/meus%20testes.md)');
    expect(resolveTarget(target, ctx)).toBe('/w/acme/.air-ide/instructions/meus testes.md');
  });
});

describe('findReferences', () => {
  it('returns the offsets of the whole link', () => {
    expect(findReferences('Read [testes](.air-ide/instructions/testes.md)')).toEqual([
      { label: 'testes', target: '.air-ide/instructions/testes.md', from: 5, to: 46 },
    ]);
  });

  it('ignores code spans, fences, images and other links', () => {
    expect(findReferences('`[a](.air-ide/instructions/a.md)`')).toEqual([]);
    expect(findReferences('```\n[a](.air-ide/instructions/a.md)\n```')).toEqual([]);
    expect(findReferences('~~~md\n[a](.air-ide/instructions/a.md)')).toEqual([]);
    expect(findReferences('![a](.air-ide/instructions/a.md)')).toEqual([]);
    expect(findReferences('[docs](https://example.com)')).toEqual([]);
  });

  it('sees a link after a fence closes and after a stray backtick', () => {
    expect(findReferences('```\nx\n```\n[a](.air-ide/instructions/a.md)')).toHaveLength(1);
    expect(findReferences('a ` b\n\n[a](.air-ide/instructions/a.md) `c`')).toHaveLength(1);
  });
});

describe('rewriteReferences', () => {
  it('rewrites the path, and the label only when it was the old name', () => {
    const md =
      'Read [a](.air-ide/instructions/a.md) and [my rules](.air-ide/instructions/a.md)\n`[a](.air-ide/instructions/a.md)`\n[a](~/.air-ide/instructions/a.md)';
    const result = rewriteReferences(md, {
      matches: (t) => t === '.air-ide/instructions/a.md',
      newTarget: '.air-ide/instructions/b.md',
      oldName: 'a',
      newName: 'b',
    });
    expect(result).toBe(
      'Read [b](.air-ide/instructions/b.md) and [my rules](.air-ide/instructions/b.md)\n`[a](.air-ide/instructions/a.md)`\n[a](~/.air-ide/instructions/a.md)',
    );
  });
});

describe('canReference', () => {
  it('allows the same level or a level above, never sideways or downward', () => {
    const api = { scope: 'workspace', folder: '/w/api' } as const;
    const web = { scope: 'workspace', folder: '/w/web' } as const;
    const ws = { scope: 'workspace' } as const;
    const global = { scope: 'personal' } as const;
    expect(canReference(api, ws)).toBe(true);
    expect(canReference(api, global)).toBe(true);
    expect(canReference(api, api)).toBe(true);
    expect(canReference(api, web)).toBe(false);
    expect(canReference(ws, api)).toBe(false);
    expect(canReference(global, ws)).toBe(false);
  });
});

describe('links of skills and agents', () => {
  const ctx = { folder: '/w', homedir: '/h' };
  const inSkill = { ...ctx, base: '/w/.air-ide/skills/review' };

  it('recognizes agent parts, skill files and agent files by path', () => {
    for (const path of ['agents/a.md', 'agents/a/notes.md', 'skills/s/SKILL.md', 'skills/s/references/deep/x.md']) {
      expect(resolveTarget(`.air-ide/${path}`, ctx)).toBe(`/w/.air-ide/${path}`);
    }
    expect(resolveTarget('~/.air-ide/skills/s/SKILL.md', ctx)).toBe('/h/.air-ide/skills/s/SKILL.md');
  });

  it('reads a relative .md link only inside a skill', () => {
    expect(resolveTarget('references/x.md', inSkill)).toBe('/w/.air-ide/skills/review/references/x.md');
    expect(resolveTarget('./x.md', inSkill)).toBe('/w/.air-ide/skills/review/x.md');
    expect(resolveTarget('references/x.md', ctx)).toBeNull();
    expect(resolveTarget('scripts/run.sh', inSkill)).toBeNull();
    expect(resolveTarget('../x.md', inSkill)).toBeNull();
    expect(resolveTarget('https://a.dev/x.md', inSkill)).toBeNull();
  });

  it('finds relative references only when asked to', () => {
    expect(findReferences('Read [x](references/x.md)', { relative: true })).toHaveLength(1);
    expect(findReferences('Read [x](references/x.md)')).toHaveLength(0);
  });

  it('keeps one id per owner', () => {
    expect(partId({ scope: 'personal' }, 'x')).toBe('personal:x');
    expect(partId({ scope: 'personal' }, 'x', { kind: 'skill', name: 's' })).toBe('personal:skill/s:x');
  });
});
