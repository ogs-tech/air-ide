import { describe, expect, it, vi } from 'vitest';
import { commitDraftFor, onCommitPopoverRequest, requestCommitPopover } from '../../../src/renderer/lib/commit-draft.js';
import type { SessionSnapshot } from '../../../src/shared/session.js';

const session = (sessionId: string, cwd: string, message?: string, scopeId = 'w1'): SessionSnapshot =>
  ({ sessionId, cwd, scopeId, ...(message ? { commitDraft: { background: true, state: 'ready', message } } : {}) }) as SessionSnapshot;

describe('commitDraftFor', () => {
  it('takes the newest draft of the repo in the open scope', () => {
    const sessions = [session('a', '/r', 'old'), session('b', '/r', 'new'), session('c', '/r'), session('d', '/other', 'x'), session('e', '/r', 'y', 'w2')];
    expect(commitDraftFor(sessions, 'w1', '/r')).toMatchObject({ sessionId: 'b', message: 'new' });
    expect(commitDraftFor(sessions, 'w1', '/none')).toBeUndefined();
  });
});

describe('commit popover request', () => {
  it('waits for the button of its own repo, and opens it once', () => {
    const other = vi.fn();
    const offOther = onCommitPopoverRequest('/a', other);
    requestCommitPopover('/b');
    expect(other).not.toHaveBeenCalled();
    offOther();

    const own = vi.fn();
    const off = onCommitPopoverRequest('/b', own);
    expect(own).toHaveBeenCalledTimes(1);
    off();
    const again = vi.fn();
    onCommitPopoverRequest('/b', again)();
    expect(again).not.toHaveBeenCalled();
  });
});
