import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';
import { ChannelSyncDots } from '../../../../src/renderer/components/ds/ChannelSyncDots.js';

const URN = 'urn:skill:tdd';
const settings = { adapters: { claude: { enabled: true }, cursor: { enabled: true }, lmstudio: { enabled: true } } };
const report = {
  generatedAt: '', worst: 'error', counts: { ok: 1, warning: 0, error: 1 },
  checks: [
    { id: 'a', category: 'symlink', severity: 'ok', title: 't', entityUrn: URN, channel: 'claude', target: '/h/.claude/skills/tdd', observedAt: '' },
    { id: 'b', category: 'generated-file', severity: 'error', title: 'Arquivo divergente', entityUrn: URN, channel: 'cursor', observedAt: '' },
  ],
};

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
});

describe('ChannelSyncDots', () => {
  it('renders one labelled dot per channel and nothing while loading', async () => {
    call.mockImplementation(async (method: string) => (method === 'settings.get' ? ok(settings) : ok(report)));
    renderWithShell(<ChannelSyncDots urn={URN} entityEnabled />);
    expect(screen.queryByTestId('channel-dots')).not.toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Claude: Ligado por link simbólico' })).toHaveTextContent('Claude');
    expect(screen.getByRole('img', { name: /^Cursor: Arquivo divergente/ })).toBeInTheDocument();
    // LM Studio never receives customizations: the item does not go there.
    expect(screen.queryByText('LM Studio')).not.toBeInTheDocument();
  });

  it('renders nothing for a disabled item', async () => {
    call.mockImplementation(async (method: string) => (method === 'settings.get' ? ok(settings) : ok(report)));
    renderWithShell(<ChannelSyncDots urn={URN} entityEnabled={false} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('channel-dots')).not.toBeInTheDocument();
  });
});
