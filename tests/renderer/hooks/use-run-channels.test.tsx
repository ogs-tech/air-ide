import { describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useAppSkillChannel } from '../../../src/renderer/hooks/use-run-channels.js';
import { makeTestQueryClient, mockApi, ok } from '../test-utils.js';

/** Renders the hook once both of its queries have answered. */
async function channelFor(installed: string[], enabled: Record<string, boolean>) {
  const call = mockApi();
  call.mockImplementation(async (method: string) => {
    if (method === 'session.availableHarnesses') return ok(installed);
    return ok({ adapters: Object.fromEntries(Object.entries(enabled).map(([id, on]) => [id, { enabled: on }])) });
  });
  const client = makeTestQueryClient();
  const { result } = renderHook(() => useAppSkillChannel(), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(client.isFetching()).toBe(0));
  return result.current;
}

const all = { claude: true, cursor: true, lmstudio: true };

describe('useAppSkillChannel', () => {
  it('prefers Claude when both are available', async () => {
    expect(await channelFor(['claude', 'cursor'], all)).toBe('claude');
  });

  it('falls back to Cursor when Claude is off or missing', async () => {
    expect(await channelFor(['claude', 'cursor'], { ...all, claude: false })).toBe('cursor');
    expect(await channelFor(['cursor'], all)).toBe('cursor');
  });

  it('is null with only LM Studio', async () => {
    expect(await channelFor(['lmstudio'], all)).toBeNull();
  });
});
