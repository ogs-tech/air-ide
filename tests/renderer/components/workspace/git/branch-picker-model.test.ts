import { describe, expect, it } from 'vitest';
import {
  canCreateFrom,
  filterBranches,
  relativeTime,
  switchTarget,
} from '../../../../../src/renderer/components/workspace/git/branch-picker-model.js';
import type { GitBranch } from '../../../../../src/shared/git.js';

const b = (name: string, kind: GitBranch['kind'] = 'local'): GitBranch => ({
  name,
  kind,
  current: false,
  committedAt: null,
  subject: '',
});

const all = [b('main'), b('feat/Login'), b('fix/x'), b('origin/feat/login-ui', 'remote')];

describe('branch-picker-model', () => {
  it('filterBranches matches case-insensitively on any substring and keeps section split', () => {
    expect(filterBranches(all, 'LOGIN')).toEqual({
      local: [all[1]],
      remote: [all[3]],
    });
    expect(filterBranches(all, '')).toEqual({ local: all.slice(0, 3), remote: [all[3]] });
    expect(filterBranches(all, 'zzz')).toEqual({ local: [], remote: [] });
  });

  it('canCreateFrom is false for empty and for an exact local match, true otherwise', () => {
    expect(canCreateFrom('', all)).toBe(false);
    expect(canCreateFrom('   ', all)).toBe(false);
    expect(canCreateFrom('main', all)).toBe(false);
    expect(canCreateFrom('mai', all)).toBe(true);
    expect(canCreateFrom('feat/login-ui', all)).toBe(true);
  });

  it('switchTarget strips the remote name so git creates the tracking branch', () => {
    expect(switchTarget(b('feat/a'))).toBe('feat/a');
    expect(switchTarget(b('origin/feat/a/b', 'remote'))).toBe('feat/a/b');
  });

  it('relativeTime renders pt-BR spans and tolerates null', () => {
    const now = Date.parse('2026-12-12T12:00:00Z');
    expect(relativeTime(null, now)).toBe('');
    expect(relativeTime('2026-12-12T11:59:40Z', now)).toBe('agora');
    expect(relativeTime('2026-12-12T11:00:00Z', now)).toBe('há 1 h');
    expect(relativeTime('2026-12-09T12:00:00Z', now)).toBe('há 3 dias');
    expect(relativeTime('2026-12-11T12:00:00Z', now)).toBe('há 1 dia');
    expect(relativeTime('2026-10-12T12:00:00Z', now)).toBe('há 2 meses');
  });
});
