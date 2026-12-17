import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CommitBox } from '../../../../../src/renderer/components/workspace/git/CommitBox.js';
import type { CommitDraft } from '../../../../../src/shared/session.js';

const ready = (message: string): CommitDraft => ({ background: true, state: 'ready', message });
const generating: CommitDraft = { background: true, state: 'generating' };

const setup = (draft?: CommitDraft) => {
  const onOpenDraft = vi.fn();
  const box = (next?: CommitDraft) => (
    <CommitBox stagedCount={1} hasChanges busy={false} onCommit={vi.fn()} onCommitWithAi={vi.fn()} onOpenDraft={onOpenDraft} {...(next ? { draft: next } : {})} />
  );
  const view = render(box(draft));
  const field = () => screen.getByTestId<HTMLTextAreaElement>('git-commit-message');
  return { onOpenDraft, field, show: (next?: CommitDraft) => view.rerender(box(next)) };
};

describe('CommitBox draft', () => {
  it.each([
    [generating, 'git-commit-ai-generating'],
    [{ background: true, state: 'needs-you' } as const, 'git-commit-ai-answer'],
  ])('opens the session from the %o state', (draft, testId) => {
    const { onOpenDraft } = setup(draft);
    fireEvent.click(screen.getByTestId(testId));
    expect(onOpenDraft).toHaveBeenCalled();
  });

  it('fills the empty field with the proposed message, and again after generating anew', () => {
    const { field, show } = setup(generating);
    show(ready('feat: one'));
    expect(field().value).toBe('feat: one');
    show(undefined);
    expect(field().value).toBe('');
    show(ready('feat: two'));
    expect(field().value).toBe('feat: two');
  });

  it('keeps what the user typed until they take the suggestion', () => {
    const { field, show } = setup(generating);
    fireEvent.change(field(), { target: { value: 'mine' } });
    show(ready('feat: one'));
    expect(field().value).toBe('mine');
    fireEvent.click(screen.getByTestId('git-commit-ai-use'));
    expect(field().value).toBe('feat: one');
    expect(screen.getByTestId('git-commit-ai').textContent).toContain('Gerar de novo');
  });

  it('does not offer the suggestion back once the user edits it', () => {
    const { field } = setup(ready('feat: one'));
    fireEvent.change(field(), { target: { value: 'feat: one, edited' } });
    expect(screen.queryByTestId('git-commit-ai-use')).toBeNull();
  });
});
