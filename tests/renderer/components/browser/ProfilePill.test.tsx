import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfilePill } from '../../../../src/renderer/components/browser/ProfilePill.js';
import { registerConfigOpener } from '../../../../src/renderer/lib/workspace-area-store.js';
import { mockApi, ok, renderWithShell } from '../../test-utils.js';

beforeEach(() => {
  mockApi().mockImplementation(async (method: string) =>
    method === 'profile.list'
      ? ok({ profiles: [{ id: 'default', name: 'Padrão' }, { id: 'work', name: 'Trabalho' }], newTabProfileId: 'default' })
      : ok(null),
  );
});

describe('<ProfilePill>', () => {
  it('shows the tab profile name', async () => {
    renderWithShell(<ProfilePill profileId="work" onSelect={() => {}} />);
    expect(await screen.findByText('Trabalho')).toBeInTheDocument();
  });

  it('lists every profile, marks the current one, and selecting another reports it', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    renderWithShell(<ProfilePill profileId="default" onSelect={onSelect} />);
    await user.click(await screen.findByTestId('browser-profile-pill'));
    expect(screen.getByTestId('browser-profile-option-default')).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByTestId('browser-profile-option-work'));
    expect(onSelect).toHaveBeenCalledWith('work');
  });

  it('does not report a selection of the profile already in use', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    renderWithShell(<ProfilePill profileId="default" onSelect={onSelect} />);
    await user.click(await screen.findByTestId('browser-profile-pill'));
    await user.click(screen.getByTestId('browser-profile-option-default'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('"Gerenciar perfis…" opens Config › Contas', async () => {
    const opener = vi.fn();
    registerConfigOpener(opener);
    const user = userEvent.setup();
    renderWithShell(<ProfilePill profileId="default" onSelect={() => {}} />);
    await user.click(await screen.findByTestId('browser-profile-pill'));
    await user.click(screen.getByTestId('browser-manage-profiles'));
    expect(opener).toHaveBeenCalledWith('account');
    registerConfigOpener(null);
  });
});
