import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Square } from 'lucide-react';
import {
  RowContextMenu,
  useRowContextMenu,
  type RowContextMenuAction,
} from '../../../../src/renderer/components/workspace/RowContextMenu.js';
import { renderWithTheme } from '../../test-utils.js';

function Harness({ actions, details }: { actions: readonly RowContextMenuAction[]; details?: readonly string[] }) {
  const menu = useRowContextMenu<true>();
  return (
    <>
      <button type="button" data-testid="opener" onClick={(e) => menu.openMenu(e, true)}>
        open
      </button>
      <RowContextMenu state={menu.state} onClose={menu.closeMenu} actions={actions} {...(details ? { details } : {})} />
    </>
  );
}

const stop = (over: Partial<RowContextMenuAction> = {}): RowContextMenuAction => ({
  key: 'stop',
  label: 'Encerrar',
  glyph: Square,
  onSelect: vi.fn(),
  ...over,
});

describe('RowContextMenu', () => {
  it('shows the details above the actions and never focuses them', async () => {
    renderWithTheme(<Harness actions={[stop()]} details={['opus-5-6 · $1.20']} />);
    await userEvent.click(screen.getByTestId('opener'));
    const details = await screen.findByTestId('row-context-menu-details');
    expect(details).toHaveTextContent('opus-5-6 · $1.20');
    expect(details).not.toHaveAttribute('role', 'menuitem');
    await waitFor(() => expect(screen.getByTestId('row-context-menu-stop')).toHaveFocus());
  });

  it('opens with details only when there are no actions, and Escape closes it', async () => {
    renderWithTheme(<Harness actions={[]} details={['10:05 · durou 12min']} />);
    await userEvent.click(screen.getByTestId('opener'));
    expect(await screen.findByTestId('row-context-menu-details')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem')).toBeNull();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('row-context-menu-details')).toBeNull());
  });

  it('does not run a disabled action', async () => {
    const onSelect = vi.fn();
    renderWithTheme(<Harness actions={[stop({ disabled: true, onSelect })]} />);
    await userEvent.click(screen.getByTestId('opener'));
    const item = await screen.findByTestId('row-context-menu-stop');
    expect(item).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(item);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('anchors to the button when opened from the keyboard', async () => {
    renderWithTheme(<Harness actions={[stop()]} />);
    const opener = screen.getByTestId('opener');
    opener.getBoundingClientRect = () => ({ left: 200, bottom: 300 }) as DOMRect;
    // Enter or Space on a button is a click with `detail` 0 and no pointer position.
    fireEvent.click(opener, { detail: 0 });
    const paper = (await screen.findByRole('menu')).parentElement!;
    expect(paper.style.left).toBe('200px');
    expect(paper.style.top).toBe('300px');
  });
});
