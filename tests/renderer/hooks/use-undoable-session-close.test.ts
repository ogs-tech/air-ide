import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Toast } from '../../../src/renderer/components/Toast.js';
import { sessionsQueryKey } from '../../../src/renderer/hooks/use-sessions.js';
import { UNDO_DELETE_WINDOW_MS } from '../../../src/renderer/hooks/use-undoable-delete.js';
import { sessionTabId, useUndoableSessionClose } from '../../../src/renderer/hooks/use-undoable-session-close.js';
import { isDeletePending, onDeleted } from '../../../src/renderer/lib/pending-delete-store.js';
import { fail, mockApi, ok, type CallSpy } from '../test-utils.js';

let call: CallSpy;
let events: string[];
let stopListening: () => void;
let unmountAll: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  events = [];
  call = mockApi();
  call.mockImplementation(async (method: string) => {
    events.push(method);
    return ok(undefined);
  });
  stopListening = onDeleted((keys) => events.push(`deleted ${keys.join(',')} pending=${isDeletePending(keys[0]!)}`));
});

afterEach(async () => {
  // The pending store is module-level: unmounting carries out whatever a test left behind.
  unmountAll?.();
  unmountAll = null;
  await act(async () => { await vi.runAllTimersAsync(); });
  stopListening();
  vi.useRealTimers();
});

const setup = () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const hook = renderHook(
    () => {
      useQuery({ queryKey: sessionsQueryKey, queryFn: async () => { events.push('refetch'); return []; } });
      return useUndoableSessionClose();
    },
    { wrapper },
  );
  unmountAll = hook.unmount;
  return hook;
};

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const kills = () => call.mock.calls.filter(([method]) => method === 'session.kill').map(([, params]) => params);

describe('useUndoableSessionClose', () => {
  it('conceals the tab at once and kills only after 6 s', async () => {
    const { result } = setup();
    act(() => result.current.request({ sessionIds: ['s1'], message: 'Sessão encerrada' }));
    expect(isDeletePending(sessionTabId('s1'))).toBe(true);
    await advance(UNDO_DELETE_WINDOW_MS - 100);
    expect(kills()).toEqual([]);
    await advance(100);
    expect(kills()).toEqual([{ sessionId: 's1' }]);
  });

  it('undo before the window ends never kills', async () => {
    const onUndo = vi.fn();
    const { result } = setup();
    act(() => result.current.request({ sessionIds: ['s1'], message: 'Sessão encerrada', onUndo }));
    act(() => result.current.toast?.action?.onClick());
    await advance(UNDO_DELETE_WINDOW_MS * 2);
    expect(kills()).toEqual([]);
    expect(onUndo).toHaveBeenCalledOnce();
    expect(isDeletePending(sessionTabId('s1'))).toBe(false);
    expect(result.current.toast).toBeNull();
  });

  it('undo of one session in a batch still ends the others', async () => {
    const { result } = setup();
    act(() => result.current.request({ sessionIds: ['s1', 's2'], message: '2 sessões encerradas' }));
    let undone: boolean | undefined;
    act(() => { undone = result.current.undo('s1'); });
    expect(undone).toBe(true);
    expect(result.current.undo('other')).toBe(false);
    await advance(UNDO_DELETE_WINDOW_MS);
    expect(kills()).toEqual([{ sessionId: 's2' }]);
  });

  it('refetches the sessions before the row stops reading closed', async () => {
    const { result } = setup();
    await advance(0);
    events.length = 0;
    act(() => result.current.request({ sessionIds: ['s1'], message: 'm' }));
    await advance(UNDO_DELETE_WINDOW_MS);
    expect(events).toEqual(['session.kill', 'refetch', 'deleted session:s1 pending=true']);
    expect(isDeletePending(sessionTabId('s1'))).toBe(false);
  });

  it('keeps the toast for the whole window, even after clicking elsewhere, and clears it at the end', async () => {
    const onDismiss = vi.fn();
    const { result } = setup();
    act(() => result.current.request({ sessionIds: ['s1'], message: 'Sessão encerrada' }));
    const shown = render(createElement(Toast, { toast: result.current.toast, onDismiss, durationMs: 1000 }));
    await advance(2000);
    fireEvent.click(document.body);
    expect(onDismiss).not.toHaveBeenCalled();
    shown.unmount();
    await advance(UNDO_DELETE_WINDOW_MS);
    expect(result.current.toast).toBeNull();
  });

  it('a second close gets its own full window and toast', async () => {
    const { result } = setup();
    act(() => result.current.request({ sessionIds: ['s1'], message: 'first' }));
    await advance(4000);
    act(() => result.current.request({ sessionIds: ['s2'], message: 'second' }));
    await advance(2000);
    expect(kills()).toEqual([{ sessionId: 's1' }]);
    expect(result.current.toast?.message).toBe('second');
    await advance(4000);
    expect(kills()).toEqual([{ sessionId: 's1' }, { sessionId: 's2' }]);
  });

  it('brings the tab back with an error toast when the kill fails', async () => {
    call.mockResolvedValue(fail('internal', 'boom'));
    const { result } = setup();
    act(() => result.current.request({ sessionIds: ['s1'], message: 'm' }));
    await advance(UNDO_DELETE_WINDOW_MS);
    expect(result.current.toast).toMatchObject({ variant: 'error', message: 'Não foi possível encerrar a sessão: boom' });
    expect(events.filter((e) => e.startsWith('deleted'))).toEqual([]);
    expect(isDeletePending(sessionTabId('s1'))).toBe(false);
  });

  it('replace moves the pending close to the new id', async () => {
    const { result } = setup();
    act(() => result.current.request({ sessionIds: ['old'], message: 'm' }));
    let replaced: boolean | undefined;
    act(() => { replaced = result.current.replace('old', 'new'); });
    expect(replaced).toBe(true);
    expect(isDeletePending(sessionTabId('new'))).toBe(true);
    expect(isDeletePending(sessionTabId('old'))).toBe(false);
    expect(result.current.replace('unknown', 'x')).toBe(false);
    await advance(UNDO_DELETE_WINDOW_MS);
    expect(kills()).toEqual([{ sessionId: 'new' }]);
  });

  it('flush and unmount kill what is pending, once', async () => {
    const { result, unmount } = setup();
    act(() => result.current.request({ sessionIds: ['s1'], message: 'm' }));
    await act(async () => { await result.current.flush(); });
    expect(kills()).toEqual([{ sessionId: 's1' }]);
    act(() => result.current.request({ sessionIds: ['s2'], message: 'm' }));
    unmount();
    unmountAll = null;
    await advance(UNDO_DELETE_WINDOW_MS * 2);
    expect(kills()).toEqual([{ sessionId: 's1' }, { sessionId: 's2' }]);
  });
});
