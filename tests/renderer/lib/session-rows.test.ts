import { describe, expect, it } from 'vitest';
import {
  applyClosing,
  buildSessionRows,
  closedDividerIndex,
  closedDividerLabel,
  countRows,
  liveInScope,
  type SessionListRow,
} from '../../../src/renderer/lib/session-rows.js';
import type { ExternalSession } from '../../../src/shared/external-session.js';
import type { SessionSnapshot } from '../../../src/shared/session.js';
import type { SessionHistoryEntry } from '../../../src/shared/session-history.js';
import type { Workspace } from '../../../src/shared/workspace.js';

const app = (sessionId: string, activity: 'working' | 'idle', since: number): SessionSnapshot =>
  ({
    sessionId,
    harness: 'claude',
    conversationId: `conv-${sessionId}`,
    anchor: { kind: 'workspace', workspaceId: 'acme' },
    scopeId: 'acme',
    cwd: '/repos/acme',
    label: sessionId,
    status: 'running',
    activity,
    activitySince: since,
  }) as SessionSnapshot;

const outside = (id: string, over: Partial<ExternalSession> = {}): ExternalSession => ({
  id,
  harness: 'claude',
  cwd: '/repos/infra',
  label: 'infra',
  closed: false,
  precision: 'measured',
  lastEventAt: 1,
  activity: 'idle',
  activitySince: 1,
  ...over,
});

const entry = (conversationId: string, endedAt = '2026-09-10T10:05:00.000Z'): SessionHistoryEntry =>
  ({ harness: 'claude', conversationId, title: `title ${conversationId}`, endedAt }) as SessionHistoryEntry;

describe('buildSessionRows', () => {
  const build = (over: Partial<Parameters<typeof buildSessionRows>[0]>): string[] =>
    buildSessionRows({ pending: new Set(), live: [], external: [], history: [], ...over }).map((r) => r.key);
  const untitled = (sessionId: string, status: 'running' | 'exited'): SessionSnapshot => ({
    ...app(sessionId, 'idle', 1),
    label: 'Untitled',
    status,
  });

  it('leaves out an idle external session nobody has titled: there is no conversation yet', () => {
    expect(build({ external: [outside('claude-proc:1', { precision: 'estimated' })] })).toEqual([]);
  });

  it.each([
    ['working', { activity: 'working' as const }],
    ['asking', { activity: 'needs-input' as const }],
    ['titled', { title: 'fix the build' }],
  ])('keeps an external session that is %s', (_why, over) => {
    expect(build({ external: [outside('y', over)] })).toEqual(['external:y']);
  });

  it('leaves out an ended session that never had a conversation, but not a running one', () => {
    expect(build({ live: [untitled('gone', 'exited'), untitled('new', 'running')] })).toEqual(['new']);
  });

  it('keeps an ended untitled session that has a transcript', () => {
    expect(build({ live: [untitled('a', 'exited')], history: [entry('conv-a')] })).toEqual(['a']);
  });

  it('sorts external and app sessions together by state', () => {
    const rows = buildSessionRows({
      pending: new Set(),
      live: [app('a', 'idle', 200), app('b', 'working', 50)],
      external: [
        outside('y', { lastEventAt: 100, title: 'infra work' }),
        outside('x', { activity: 'needs-input', activitySince: 10 }),
      ],
      history: [entry('old')],
    });
    expect(rows.map((r) => r.key)).toEqual(['external:x', 'b', 'a', 'external:y', 'old']);
  });

  it('drops a closed external session and lists its transcript once, as history', () => {
    const rows = buildSessionRows({
      pending: new Set(), live: [], external: [outside('c1', { closed: true })], history: [entry('c1')] });
    expect(rows.map((r) => [r.key, r.state])).toEqual([['c1', 'exited']]);
  });

  it('drops a closed external session that has no transcript', () => {
    expect(buildSessionRows({
      pending: new Set(), live: [], external: [outside('c1', { closed: true })], history: [] })).toEqual([]);
  });

  it('lists a running external session once when its transcript is in the history', () => {
    const rows = buildSessionRows({
      pending: new Set(), live: [], external: [outside('c1')], history: [entry('c1')] });
    expect(rows.map((r) => r.key)).toEqual(['external:c1']);
  });

  it("titles a running external session from its transcript when it reports none", () => {
    const [row] = buildSessionRows({
      pending: new Set(), live: [], external: [outside('c1')], history: [entry('c1')] });
    expect(row).toMatchObject({ label: 'title c1', testId: 'tree-external-session-c1' });
  });

  it('titles a live session of another scope from the title map', () => {
    const [row] = buildSessionRows({
      pending: new Set(),
      live: [{ ...app('a', 'idle', 1), label: 'Untitled' }],
      external: [],
      history: [],
      titles: new Map([['conv-a', 'Fix the cart']]),
    });
    expect(row).toMatchObject({ label: 'Fix the cart', history: null });
  });
});

describe('closing sessions', () => {
  const pending = new Set(['session:b']);
  const live = [app('a', 'idle', 1), app('b', 'working', 2), { ...app('c', 'idle', 3), status: 'exited', endedAt: 9e12 } as SessionSnapshot];

  it('reads a closing session as Fechado, first among the closed rows', () => {
    const rows = buildSessionRows({ live: applyClosing(live, pending), external: [], history: [], pending });
    expect(rows.map((r) => [r.key, r.state, r.closing])).toEqual([
      ['a', 'idle', false],
      ['b', 'exited', true],
      ['c', 'exited', false],
    ]);
  });

  it('hides a closing session of another scope', () => {
    const scoped = liveInScope(applyClosing(live, pending), { kind: 'personal' });
    expect(scoped.map((s) => s.sessionId)).toEqual(['a']);
  });
});

describe('countRows', () => {
  it('does not count a running external session as closed', () => {
    const history = [entry('c1'), entry('old')];
    const rows = buildSessionRows({
      pending: new Set(), live: [], external: [outside('c1')], history });
    expect(countRows({ rows, history, liveCount: 0, historyTotal: 2 })).toMatchObject({ idle: 1, exited: 1 });
  });
});

const workspaces = [{ id: 'acme', name: 'acme-api' }] as Workspace[];

describe('closed divider', () => {
  const idle = { state: 'idle' } as SessionListRow;
  const closed = { state: 'exited' } as SessionListRow;

  it('places the divider before the first closed row, only when both kinds are present', () => {
    expect(closedDividerIndex([idle, closed])).toBe(1);
    expect(closedDividerIndex([closed])).toBeNull();
    expect(closedDividerIndex([idle])).toBeNull();
  });

  it('names the scope in the divider', () => {
    expect(closedDividerLabel({ kind: 'workspace', workspaceId: 'acme' }, workspaces)).toBe('Fechadas em acme-api');
    expect(closedDividerLabel({ kind: 'personal' }, workspaces)).toBe('Fechadas no Início');
    expect(closedDividerLabel({ kind: 'workspace', workspaceId: 'acme' }, undefined)).toBe('Fechadas');
  });
});

describe('liveInScope', () => {
  const snap = (sessionId: string, scopeId: string | null, status: 'running' | 'exited'): SessionSnapshot =>
    ({ sessionId, scopeId, status }) as SessionSnapshot;
  const all = [
    snap('run-a', 'a', 'running'),
    snap('end-a', 'a', 'exited'),
    snap('end-b', 'b', 'exited'),
    snap('run-home', null, 'running'),
    snap('end-home', null, 'exited'),
  ];
  const ids = (list: readonly SessionSnapshot[]) => list.map((s) => s.sessionId);

  it('lists every running session plus the ended ones of the workspace', () => {
    expect(ids(liveInScope(all, { kind: 'workspace', workspaceId: 'a' }))).toEqual(['run-a', 'end-a', 'run-home']);
  });

  it('at Início keeps only Início ended sessions, not those of every workspace', () => {
    expect(ids(liveInScope(all, { kind: 'personal' }))).toEqual(['run-a', 'run-home', 'end-home']);
  });

  it('lists everything for the all scope', () => {
    expect(liveInScope(all, { kind: 'all' })).toHaveLength(5);
  });
});
