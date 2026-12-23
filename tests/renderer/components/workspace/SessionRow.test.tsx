import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Square } from 'lucide-react';
import { SessionRow, type SessionRowProps } from '../../../../src/renderer/components/workspace/SessionRow.js';
import { renderWithTheme } from '../../test-utils.js';

const draw = (props: Partial<SessionRowProps> = {}) =>
  renderWithTheme(
    <SessionRow
      testId="row"
      label="api"
      harness="claude"
      state="idle"
      time="há 5min"
      details={['opus-5-6 · $1.20 · contexto 45%']}
      actions={[{ key: 'stop', label: 'Encerrar', glyph: Square, onSelect: vi.fn() }]}
      onOpen={vi.fn()}
      {...props}
    />,
  );

describe('SessionRow', () => {
  it('draws the channel as one mark badged with the state', () => {
    draw({ harness: 'cursor', state: 'exited' });
    expect(screen.queryByText(/cursor/i)).toBeNull();
    const indicator = screen.getByTestId('row-indicator');
    expect(indicator.querySelectorAll('svg').length).toBe(2);
  });

  it.each([
    ['needs-input', 'Pergunta'],
    ['working', 'Trabalhando'],
    ['idle', 'Ocioso'],
    ['exited', 'Fechado'],
  ] as const)('shows a distinct mark and accessible name for %s', (state, name) => {
    draw({ state });
    const indicator = screen.getByTestId('row-indicator');
    expect(indicator).toHaveAttribute('data-state', state);
    expect(indicator).toHaveAccessibleName(name);
  });

  it.each([
    ['permission', 'Permissão'],
    ['question', 'Pergunta'],
    ['review', 'Revisão'],
  ] as const)('shows only the %s pill on the right in Pergunta', (kind, text) => {
    draw({ state: 'needs-input', time: '', attention: { kind, detail: 'Bash' } });
    expect(screen.getByTestId('row-reason')).toHaveTextContent(new RegExp(`^${text}$`));
    expect(screen.queryByTestId('row-time')).toBeNull();
  });

  it.each(['working', 'idle', 'exited'] as const)('shows the time on the right when %s', (state) => {
    draw({ state });
    expect(screen.getByTestId('row-time')).toHaveTextContent('há 5min');
    expect(screen.queryByTestId('row-reason')).toBeNull();
  });

  it('shows the note after the title', () => {
    draw({ note: 'site' });
    expect(screen.getByTestId('row-note')).toHaveTextContent('site');
  });

  it('draws no model, cost or context', () => {
    draw();
    expect(screen.getByTestId('row')).not.toHaveTextContent(/opus|\$|%/);
  });

  it('opens the same menu from the ⋯ and from a right-click', async () => {
    draw();
    await userEvent.click(screen.getByTestId('row-actions-row-btn'));
    let menu = await screen.findByRole('menu');
    expect(within(menu).getByTestId('row-context-menu-details')).toHaveTextContent('opus-5-6');
    expect(within(menu).getByTestId('row-context-menu-stop')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    fireEvent.contextMenu(screen.getByTestId('row'));
    menu = await screen.findByRole('menu');
    expect(within(menu).getByTestId('row-context-menu-stop')).toBeInTheDocument();
  });

  it('keeps the Revisão pill clickable beside the ⋯', async () => {
    const onOpenReview = vi.fn();
    const onOpen = vi.fn();
    draw({ state: 'needs-input', time: '', attention: { kind: 'review' }, pendingReviews: 2, onOpenReview, onOpen });
    expect(screen.getByTestId('row-review')).toHaveTextContent('Revisão +1');
    await userEvent.click(screen.getByTestId('row-review'));
    expect(onOpenReview).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('does not nest a button inside the row button', () => {
    draw();
    expect(screen.getByTestId('row')).not.toContainElement(screen.getByTestId('row-actions-row-btn'));
  });
});
