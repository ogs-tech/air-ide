import { describe, expect, it } from 'vitest';
import { sharedBranch } from '../../../../../src/renderer/components/workspace/git/shared-branch.js';

describe('sharedBranch', () => {
  it('returns the branch held by a strict majority', () => {
    expect(sharedBranch(['main', 'main', 'feat/x'])).toBe('main');
  });

  it('returns undefined on a tie', () => {
    expect(sharedBranch(['main', 'feat/x'])).toBeUndefined();
  });

  it('returns undefined on a 2 vs 2 split', () => {
    expect(sharedBranch(['main', 'main', 'feat/x', 'feat/x'])).toBeUndefined();
  });

  it('returns the only branch of a single repo', () => {
    expect(sharedBranch(['main'])).toBe('main');
  });

  it('returns undefined for no repos', () => {
    expect(sharedBranch([])).toBeUndefined();
  });

  it('treats detached HEAD as a branch label', () => {
    expect(sharedBranch(['HEAD', 'HEAD', 'main'])).toBe('HEAD');
  });
});
