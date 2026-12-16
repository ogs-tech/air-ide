import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReviewTab } from '../../../../../src/renderer/components/workspace/review/ReviewTab.js';
import { fail, mockApi, ok, renderWithQuery, type CallSpy } from '../../../test-utils.js';
import type { ReviewDetail } from '../../../../../src/shared/review.js';

const detail = (over: Partial<ReviewDetail> = {}): ReviewDetail => ({
  id: 'r1',
  sessionId: 's1',
  path: '/repos/acme/src/cart.ts',
  workspacePath: 'src/cart.ts',
  tool: 'Edit',
  requestedAt: 1,
  stale: false,
  diff: {
    kind: 'text',
    path: '/repos/acme/src/cart.ts',
    hunks: [{ header: '@@ -1 +1 @@', oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ kind: 'add', text: 'new line', newNo: 1 }] }],
  },
  ...over,
});

let call: CallSpy;
let current: ReviewDetail;
const answers = () => call.mock.calls.filter(([method]) => method === 'review.answer').map(([, params]) => params);

function route(answer: () => unknown = () => ok(null)): void {
  call.mockImplementation(async (method: string) => {
    if (method === 'review.get') return ok(current);
    if (method === 'review.answer') return answer();
    if (method === 'session.list') {
      return ok([{ sessionId: 's1', label: 'Ajustar carrinho', harness: 'claude', status: 'running', pendingReviews: [{ id: 'r1' }, { id: 'r2' }] }]);
    }
    return ok(undefined);
  });
}

beforeEach(() => {
  call = mockApi();
  current = detail();
  route();
});

const show = (over: { unsaved?: boolean; onAnswered?: () => void } = {}) =>
  renderWithQuery(<ReviewTab reviewId="r1" visible unsaved={() => over.unsaved ?? false} onAnswered={over.onAnswered ?? vi.fn()} />);

describe('ReviewTab', () => {
  it('draws the file, the session, its place in the queue and the diff', async () => {
    show();
    expect(await screen.findByTestId('git-diff')).toHaveTextContent('new line');
    const header = screen.getByTestId('review-header');
    expect(header).toHaveTextContent('src/cart.ts');
    await waitFor(() => expect(header).toHaveTextContent('Ajustar carrinho · Claude'));
    expect(header).toHaveTextContent('1 de 2');
  });

  it.each([
    ['Aceitar', 'accept'],
    ['Recusar', 'reject'],
  ])('%s sends its decision once, even when double-clicked', async (name, decision) => {
    const onAnswered = vi.fn();
    show({ onAnswered });
    const button = await screen.findByRole('button', { name });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(onAnswered).toHaveBeenCalledTimes(1));
    expect(answers()).toEqual([{ reviewId: 'r1', decision }]);
  });

  it('offers only Recusar when the file changed on disk', async () => {
    current = detail({ stale: true });
    show();
    expect(await screen.findByTestId('review-stale')).toHaveTextContent('mudou no disco');
    expect(screen.queryByRole('button', { name: 'Aceitar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recusar' })).toBeEnabled();
  });

  it('warns about unsaved changes above an enabled Aceitar', async () => {
    show({ unsaved: true });
    expect(await screen.findByTestId('review-unsaved')).toHaveTextContent('não salvas');
    expect(screen.getByRole('button', { name: 'Aceitar' })).toBeEnabled();
  });

  it.each([
    [{ kind: 'binary' as const, path: 'p' }, 'git-diff-binary'],
    [{ kind: 'too-large' as const, path: 'p', bytes: 2_000_000 }, 'git-diff-too-large'],
  ])('keeps both buttons for a %j diff', async (diff, testId) => {
    current = detail({ diff });
    show();
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aceitar' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Recusar' })).toBeEnabled();
  });

  it('says when the proposal creates an empty file', async () => {
    current = detail({ diff: { kind: 'text', path: 'p', hunks: [] } });
    show();
    expect(await screen.findByTestId('review-empty-file')).toHaveTextContent('Cria um arquivo vazio');
  });

  it('shows why an answer failed and lets the user try again', async () => {
    route(() => fail('internal', 'disk full'));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Aceitar' }));
    expect(await screen.findByTestId('review-error')).toHaveTextContent('disk full');
    expect(screen.getByRole('button', { name: 'Aceitar' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Aceitar' }));
    await waitFor(() => expect(answers()).toHaveLength(2));
  });
});
