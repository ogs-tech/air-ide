import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { RepoMeta } from '../../../../../src/renderer/components/workspace/git/RepoMeta.js';
import type { GitStatus } from '../../../../../src/shared/git.js';
import { renderWithTheme } from '../../../test-utils.js';

const repo = (head: Partial<Extract<GitStatus, { isRepo: true }>['head']> = {}, changed = 0): GitStatus => ({
  isRepo: true,
  head: { name: 'main', oid: 'abc', upstream: 'origin/main', ahead: 0, behind: 0, ...head },
  state: 'clean',
  files: Array.from({ length: changed }, (_, i) => ({ path: `f${i}.ts`, index: 'unmodified' as const, worktree: 'modified' as const, conflicted: false })),
  truncated: false,
});

describe('RepoMeta', () => {
  it('shows ahead/behind when the branch diverges from upstream', () => {
    renderWithTheme(<RepoMeta status={repo({ ahead: 2 })} />);
    expect(screen.getByTestId('repo-ahead-behind')).toHaveTextContent('↑2 ↓0');
  });

  it('shows nothing about ahead/behind when in sync', () => {
    renderWithTheme(<RepoMeta status={repo()} />);
    expect(screen.queryByTestId('repo-ahead-behind')).not.toBeInTheDocument();
  });

  it('hides the branch but keeps the pill when showBranch is false', () => {
    renderWithTheme(<RepoMeta status={repo({}, 3)} showBranch={false} />);
    expect(screen.queryByText('main')).not.toBeInTheDocument();
    expect(screen.getByText('M 3')).toBeInTheDocument();
  });

  it('renders nothing when the branch is hidden and the repo is clean and in sync', () => {
    const { container } = renderWithTheme(<RepoMeta status={repo()} showBranch={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps ahead/behind when the branch is hidden', () => {
    renderWithTheme(<RepoMeta status={repo({ ahead: 2 })} showBranch={false} />);
    expect(screen.getByTestId('repo-ahead-behind')).toHaveTextContent('↑2 ↓0');
  });

  it('shows the branch by default and HEAD when detached', () => {
    const { unmount } = renderWithTheme(<RepoMeta status={repo()} />);
    expect(screen.getByText('main')).toBeInTheDocument();
    unmount();
    renderWithTheme(<RepoMeta status={repo({ name: null })} />);
    expect(screen.getByText('HEAD')).toBeInTheDocument();
  });

  it('keeps the changes pill', () => {
    renderWithTheme(<RepoMeta status={repo({ ahead: 1 }, 3)} />);
    expect(screen.getByText('M 3')).toBeInTheDocument();
  });
});
