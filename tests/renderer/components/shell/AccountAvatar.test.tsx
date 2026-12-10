import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountAvatar } from '../../../../src/renderer/components/shell/AccountAvatar.js';
import { registerConfigOpener } from '../../../../src/renderer/lib/workspace-area-store.js';
import { mockApi, ok, renderWithShell } from '../../test-utils.js';

beforeEach(() => {
  mockApi().mockImplementation(async () => ok({ name: 'Odenir Gomes', color: '#3D5CC2' }));
});
afterEach(() => registerConfigOpener(null));

describe('<AccountAvatar>', () => {
  it('shows the account initials and opens Config › Contas on click', async () => {
    const opener = vi.fn();
    registerConfigOpener(opener);
    renderWithShell(<AccountAvatar />);
    const button = await screen.findByTestId('rail-account-avatar');
    await screen.findByText('OG');
    await userEvent.setup().click(button);
    expect(opener).toHaveBeenCalledWith('account');
  });
});

describe('ExplorerRail', () => {
  it('ends with the account avatar, below the destinations', async () => {
    const { ExplorerRail } = await import('../../../../src/renderer/components/workspace/ExplorerRail.js');
    const { Files } = await import('lucide-react');
    renderWithShell(<ExplorerRail items={[{ testId: 'rail-x', label: 'X', glyph: Files, active: false, onClick: () => {} }]} />);
    const nav = screen.getByTestId('explorer-rail');
    const avatar = await screen.findByTestId('rail-account-avatar');
    expect(nav.lastElementChild?.contains(avatar)).toBe(true);
  });
});
