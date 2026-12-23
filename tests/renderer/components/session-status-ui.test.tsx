import { describe, expect, it, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ContextBar } from '../../../src/renderer/components/ContextBar.js';
import { InlinePermission } from '../../../src/renderer/components/workspace/InlinePermission.js';
import { SessionFileBadge } from '../../../src/renderer/components/workspace/SessionFileBadge.js';
import { ExternalConsentBanner } from '../../../src/renderer/components/workspace/ExternalSessionsBlock.js';
import type { SessionSnapshot } from '../../../src/shared/session.js';
import { createAppTheme } from '../../../src/renderer/theme.js';
import { mockApi, ok, renderWithQuery, renderWithTheme, type CallSpy } from '../test-utils.js';

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
  call.mockResolvedValue(ok(null));
});

describe('ContextBar', () => {
  it('is hidden without a known window and flags amber / red levels', () => {
    const { rerender } = renderWithTheme(<ContextBar metrics={{ contextTokens: 10 }} testId="bar" />);
    expect(screen.queryByTestId('bar')).toBeNull();
    rerender(<ContextBar metrics={{ contextTokens: 150_000, contextWindow: 200_000 }} testId="bar" />);
    expect(screen.getByTestId('bar')).toHaveAttribute('data-level', 'warn');
    rerender(<ContextBar metrics={{ contextTokens: 190_000, contextWindow: 200_000 }} testId="bar" />);
    expect(screen.getByTestId('bar')).toHaveAttribute('data-level', 'danger');
  });
});

describe('ContextBar value', () => {
  it('prints the percentage beside the bar and follows it live, back to empty after /clear', () => {
    const { rerender } = renderWithTheme(<ContextBar showValue metrics={{ contextTokens: 100_000, contextWindow: 200_000 }} testId="bar" />);
    expect(screen.getByTestId('bar-value')).toHaveTextContent('50%');
    rerender(<ContextBar showValue metrics={{ contextTokens: 150_000, contextWindow: 200_000 }} testId="bar" />);
    expect(screen.getByTestId('bar-value')).toHaveTextContent('75%');
    rerender(<ContextBar showValue metrics={undefined} testId="bar" />);
    expect(screen.queryByTestId('bar-value')).toBeNull();
  });

  it('omits the value unless asked', () => {
    renderWithTheme(<ContextBar metrics={{ contextTokens: 100_000, contextWindow: 200_000 }} testId="bar" />);
    expect(screen.queryByTestId('bar-value')).toBeNull();
  });
});

describe('ContextBar colours', () => {
  it('draws the ok level in the theme disabled-text colour', () => {
    renderWithTheme(<ContextBar metrics={{ contextTokens: 50_000, contextWindow: 200_000 }} testId="bar" />);
    const fill = screen.getByTestId('bar').firstElementChild as HTMLElement;
    const probe = document.createElement('span');
    probe.style.color = createAppTheme('light').palette.text.disabled;
    document.body.appendChild(probe);
    expect(getComputedStyle(fill).backgroundColor).toBe(getComputedStyle(probe).color);
    probe.remove();
  });
});

describe('SessionFileBadge', () => {
  it('renders nothing for an unmarked file and distinguishes editing, changed and conflict', () => {
    const { rerender } = renderWithTheme(<SessionFileBadge mark={{ editing: [], changed: [] }} conflict={false} testId="m" />);
    expect(screen.queryByTestId('m')).toBeNull();
    rerender(<SessionFileBadge mark={{ editing: ['checkout'], changed: [] }} conflict={false} testId="m" />);
    expect(screen.getByTestId('m')).toHaveAttribute('data-mark', 'editing');
    rerender(<SessionFileBadge mark={{ editing: [], changed: ['checkout'] }} conflict={false} testId="m" />);
    expect(screen.getByTestId('m')).toHaveAttribute('data-mark', 'changed');
    rerender(<SessionFileBadge mark={{ editing: ['checkout'], changed: [] }} conflict testId="m" />);
    expect(screen.getByTestId('m')).toHaveAttribute('data-mark', 'conflict');
  });
});

const asking = (over: Partial<SessionSnapshot> = {}): SessionSnapshot =>
  ({
    sessionId: 's1',
    harness: 'claude',
    status: 'running',
    activity: 'needs-input',
    permissionRequest: { tool: 'Bash', command: 'rm -rf dist', cwd: '/w' },
    metrics: { lastAssistantText: 'Vou limpar o build.' },
    ...over,
  }) as SessionSnapshot;

describe('InlinePermission', () => {
  it('shows the full command, cwd and last assistant sentence, and offers only once / deny / open', () => {
    renderWithTheme(<InlinePermission session={asking()} onOpenSession={() => {}} />);
    expect(screen.getByTestId('inline-permission-command')).toHaveTextContent('rm -rf dist');
    expect(screen.getByText('em /w')).toBeInTheDocument();
    expect(screen.getByTestId('inline-permission-context')).toHaveTextContent('Vou limpar o build.');
    expect(screen.getByRole('button', { name: 'Permitir uma vez' })).toBeInTheDocument();
    expect(screen.queryByText(/sempre/i)).toBeNull();
  });

  it('sends the decision for that session', async () => {
    renderWithTheme(<InlinePermission session={asking()} onOpenSession={() => {}} />);
    await userEvent.click(screen.getByTestId('inline-permission-deny'));
    expect(call).toHaveBeenCalledWith('session.answerPermission', { sessionId: 's1', decision: 'deny' });
  });

  it('renders nothing when no hook raised the request', () => {
    renderWithTheme(<InlinePermission session={asking({ permissionRequest: undefined as never })} onOpenSession={() => {}} />);
    expect(screen.queryByTestId('inline-permission-s1')).toBeNull();
  });
});

describe('external sessions UI', () => {
  it('the consent banner sends the chosen mode', async () => {
    call.mockResolvedValue(ok({ consent: 'exact', hooksInstalled: { claude: true, cursor: false }, sessions: [] }));
    renderWithQuery(<ExternalConsentBanner />);
    await userEvent.click(screen.getByTestId('external-consent-estimated'));
    await waitFor(() => expect(call).toHaveBeenCalledWith('externalSession.setConsent', { mode: 'estimated' }));
  });
});
