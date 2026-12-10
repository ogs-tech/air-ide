import { describe, expect, it } from 'vitest';
import type { GitStatus } from '../../../src/shared/git.js';
import { pickFocusRepo, sortDirtyFirst } from '../../../src/renderer/lib/repo-focus.js';

const clean: GitStatus = {
  isRepo: true,
  head: { name: 'main', oid: 'a', ahead: 0, behind: 0 },
  state: 'clean',
  files: [],
  truncated: false,
};
const dirty: GitStatus = {
  ...clean,
  files: [{ path: 'x.ts', index: 'unmodified', worktree: 'modified', conflicted: false }],
};
const noRepo: GitStatus = { isRepo: false };

describe('pickFocusRepo', () => {
  it('prefers the active folder when it is a repo, ignoring other dirty repos', () => {
    const r = pickFocusRepo({ folders: ['/a', '/b'], statuses: [dirty, clean], activeFolder: '/b' });
    expect(r).toEqual({ focus: '/b', extraDirty: 0 });
  });
  it('falls to the first dirty repo and counts the other dirty ones', () => {
    const r = pickFocusRepo({ folders: ['/a', '/b', '/c'], statuses: [clean, dirty, dirty], activeFolder: undefined });
    expect(r).toEqual({ focus: '/b', extraDirty: 1 });
  });
  it('falls to the first repo when all are clean', () => {
    const r = pickFocusRepo({ folders: ['/a', '/b'], statuses: [clean, clean], activeFolder: undefined });
    expect(r).toEqual({ focus: '/a', extraDirty: 0 });
  });
  it('ignores an active folder that is not among the folders', () => {
    const r = pickFocusRepo({ folders: ['/a', '/b'], statuses: [clean, dirty], activeFolder: '/zzz' });
    expect(r).toEqual({ focus: '/b', extraDirty: 0 });
  });
  it('skips a non-repo first folder', () => {
    const r = pickFocusRepo({ folders: ['/a', '/b'], statuses: [noRepo, clean], activeFolder: undefined });
    expect(r).toEqual({ focus: '/b', extraDirty: 0 });
  });
  it('returns null when nothing is a repo or statuses are pending', () => {
    expect(pickFocusRepo({ folders: ['/a', '/b'], statuses: [noRepo, undefined], activeFolder: '/a' })).toEqual({ focus: null, extraDirty: 0 });
  });
});

describe('sortDirtyFirst', () => {
  it('puts dirty repos first and keeps the rest in original order', () => {
    const out = sortDirtyFirst(['/a', '/b', '/c', '/d'], [clean, undefined, dirty, noRepo]);
    expect(out).toEqual(['/c', '/a', '/b', '/d']);
  });
});
