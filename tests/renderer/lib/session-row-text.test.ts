import { describe, expect, it } from 'vitest';
import { isStartingUp, rateLimitText, rowDetails, rowTime } from '../../../src/renderer/lib/session-row-text.js';
import type { SessionListRow } from '../../../src/renderer/lib/session-rows.js';
import type { SessionHistoryEntry } from '../../../src/shared/session-history.js';
import type { SessionSnapshot } from '../../../src/shared/session.js';
import type { ExternalSession } from '../../../src/shared/external-session.js';

const at = (hours: number, minutes: number): number => new Date(2026, 8, 10, hours, minutes).getTime();
const NOW = at(12, 0);
const ago = (minutes: number): number => NOW - minutes * 60_000;

const history = (over: Partial<SessionHistoryEntry> = {}): SessionHistoryEntry =>
  ({
    model: 'claude-opus-5-6',
    costUsd: 1.2,
    endedAt: new Date(at(10, 5)).toISOString(),
    durationMs: 12 * 60_000,
    ...over,
  }) as SessionHistoryEntry;

const live = (over: Partial<SessionSnapshot> = {}): SessionSnapshot => ({ status: 'running', ...over }) as SessionSnapshot;
const context = (fraction: number) => ({ contextTokens: fraction * 1000, contextWindow: 1000 });

const row = (over: Partial<SessionListRow>): SessionListRow => ({
  key: 'k',
  testId: 't',
  label: 'l',
  harness: 'claude',
  state: 'idle',
  live: null,
  external: null,
  history: null,
  sortAt: 0,
  waitingSince: null,
  idleSince: null,
  workingSince: null,
  closing: false,
  ...over,
});

const working = row({
  state: 'working',
  workingSince: ago(2),
  live: live({ activityDetail: 'Edit CartService.ts', metrics: context(0.45) }),
  history: history(),
});
const needsInput = row({
  state: 'needs-input',
  waitingSince: ago(4),
  live: live({ metrics: context(0.62) }),
  history: history({ costUsd: 0.84 }),
});
const closed = row({ state: 'exited', history: history({ costUsd: 0.47 }) });
const externalIdle = row({
  state: 'idle',
  idleSince: ago(5),
  external: { terminal: 'iTerm2', label: 'infra' } as ExternalSession,
});

describe('rowTime', () => {
  it('counts a working turn, says how long an idle one has stopped, and when a closed one ended', () => {
    expect(rowTime(working, NOW)).toBe('2min');
    expect(rowTime(externalIdle, NOW)).toBe('há 5min');
    expect(rowTime(closed, NOW)).toBe('10:05');
  });

  it('is empty in Pergunta, where the reason pill takes its place', () => {
    expect(rowTime(needsInput, NOW)).toBe('');
  });
});

describe('rowDetails', () => {
  it('shows the current tool, then model, cost and context while working', () => {
    expect(rowDetails(working, NOW)).toEqual(['Edit CartService.ts', 'opus-5-6 · $1.20 · contexto 45%']);
  });

  it('says "Iniciando…" while a turn runs with no transcript', () => {
    const starting = row({ state: 'working', live: live() });
    expect(rowDetails(starting, NOW)).toEqual(['Iniciando…']);
    expect(isStartingUp(starting)).toBe(true);
  });

  it('is not starting up once the live metrics name a model, nor outside the app', () => {
    expect(isStartingUp(row({ state: 'working', live: live({ metrics: { model: 'claude-opus-5-6' } }) }))).toBe(false);
    expect(isStartingUp(row({ state: 'working', external: {} as ExternalSession }))).toBe(false);
  });

  it('says how long it has waited for you', () => {
    expect(rowDetails(needsInput, NOW)).toEqual(['Espera por você há 4min', 'opus-5-6 · $0.84 · contexto 62%']);
  });

  it('adds the rate-limit note to an idle row', () => {
    const limited = row({
      idleSince: ago(5),
      live: live({ metrics: { rateLimit: { message: 'x', resetsAt: NOW + 14 * 60_000 } } }),
      history: history({ costUsd: 0.31 }),
    });
    expect(rowDetails(limited, NOW)).toEqual(['Parada há 5min', 'Limite de uso · volta em 14 min', 'opus-5-6 · $0.31']);
  });

  it('says when a closed one ran and for how long', () => {
    expect(rowDetails(closed, NOW)).toEqual(['10:05 · durou 12min', 'opus-5-6 · $0.47']);
  });

  it('starts a closing row with "Encerrando…"', () => {
    const closing = row({ state: 'exited', closing: true, live: live({ metrics: { model: 'claude-opus-5-6' } }) });
    expect(rowDetails(closing, NOW)).toEqual(['Encerrando…', 'opus-5-6']);
  });

  it('shows where an external session runs', () => {
    expect(rowDetails(externalIdle, NOW)).toEqual(['iTerm2 · infra', 'Parada há 5min']);
  });

  it('leaves out a cost with no published price', () => {
    const unpriced = row({ state: 'exited', history: history({ model: 'gpt-5', costUsd: null }) });
    expect(rowDetails(unpriced, NOW)).toEqual(['10:05 · durou 12min', 'gpt-5']);
  });

  it('takes model and cost from the live metrics of a session with no history here', () => {
    const foreign = row({
      idleSince: ago(5),
      live: live({ metrics: { model: 'claude-opus-5-6', costUsd: 0.31, ...context(0.45) } }),
    });
    expect(rowDetails(foreign, NOW)).toEqual(['Parada há 5min', 'opus-5-6 · $0.31 · contexto 45%']);
  });
});

describe('rateLimitText', () => {
  it('shows the return time when known and plain text otherwise', () => {
    expect(rateLimitText({ message: 'x', resetsAt: 14 * 60_000 }, 0)).toBe('Limite de uso · volta em 14 min');
    expect(rateLimitText({ message: 'x' }, 0)).toBe('Limite de uso');
  });
});
