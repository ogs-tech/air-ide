import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ActiveRowContext, CustomizationRow } from '../../../../src/renderer/components/workspace/CustomizationRow.js';
import { mockApi, ok, renderWithShell } from '../../test-utils.js';
import { rowId, treeItem } from './tree-item-fixture.js';
import type { Skill } from '../../../../src/shared/entity.js';

const value = { urn: 'urn:skill:tdd', kind: 'skill', name: 'tdd', source: { kind: 'workspace' }, scopes: ['personal'] } as unknown as Skill;
const item = (disabled = false) => treeItem({ kind: 'skill', value }, { urn: value.urn, name: 'tdd', disabled });
const noMenu = () => [];

const render = (ui: React.ReactElement) => {
  mockApi().mockImplementation(async () => ok(undefined));
  return renderWithShell(ui);
};

describe('CustomizationRow', () => {
  it('marks the active item as selected', () => {
    render(
      <ActiveRowContext.Provider value="entity:personal:urn:skill:tdd">
        <CustomizationRow item={item()} depth={1} menu={noMenu} />
      </ActiveRowContext.Provider>,
    );
    expect(screen.getByTestId(rowId(item()))).toHaveClass('Mui-selected');
  });

  it('is not selected when another tab is in front', () => {
    render(
      <ActiveRowContext.Provider value="entity:plugin:kit:urn:skill:tdd">
        <CustomizationRow item={item()} depth={1} menu={noMenu} />
      </ActiveRowContext.Provider>,
    );
    expect(screen.getByTestId(rowId(item()))).not.toHaveClass('Mui-selected');
  });

  it('shows the name and description in a tooltip', async () => {
    render(<CustomizationRow item={item()} depth={1} description="Test first" menu={noMenu} />);
    expect(screen.getByTestId(rowId(item()))).not.toHaveTextContent('Test first');
    await userEvent.setup().hover(screen.getByTestId(rowId(item())));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('tddTest first');
  });

  it('offers the quick action by keyboard, without opening the row', async () => {
    const onOpen = vi.fn();
    const run = vi.fn();
    render(<CustomizationRow item={item()} depth={1} onOpen={onOpen} menu={noMenu} quickAction={{ kind: 'new-session', label: 'Nova sessão com esta skill', testId: 'quick', onClick: run }} />);
    const user = userEvent.setup();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Nova sessão com esta skill' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(run).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('offers Ativar and no ▷ when disabled', async () => {
    const onActivate = vi.fn();
    render(<CustomizationRow item={item(true)} depth={1} onActivate={onActivate} menu={noMenu} quickAction={{ kind: 'new-session', label: 'Nova sessão', testId: 'quick', onClick: vi.fn() }} />);
    expect(screen.queryByTestId('quick')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ativar' }));
    expect(onActivate).toHaveBeenCalled();
  });

  it('names a disabled row as desativado, with no word on it', () => {
    render(<CustomizationRow item={item(true)} depth={1} menu={noMenu} />);
    expect(screen.getByRole('button', { name: 'tdd, desativado' })).toHaveTextContent(/^tdd$/);
  });

  it('opens on Enter', async () => {
    const onOpen = vi.fn();
    render(<CustomizationRow item={item()} depth={1} onOpen={onOpen} menu={noMenu} />);
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('has no ⋯ when its menu is empty', () => {
    render(<CustomizationRow item={item()} depth={1} menu={noMenu} />);
    expect(screen.queryByTestId(`row-actions-${rowId(item())}-btn`)).not.toBeInTheDocument();
  });
});
