import { beforeEach, describe, expect, it } from 'vitest';
import { FakeIdeBridgePort } from '../../../../src/main/application/services/__fixtures__/fake-ide-bridge-port.js';
import { ReviewService } from '../../../../src/main/application/services/review-service.js';
import type { ReviewFilesPort } from '../../../../src/main/application/ports/review-files-port.js';
import type { GitFileDiff } from '../../../../src/shared/git.js';
import type { BridgeRequest } from '../../../../src/shared/ide-bridge.js';
import type { PendingReview } from '../../../../src/shared/review.js';

type ReviewRequest = Extract<BridgeRequest, { kind: 'review' }>;

class FakeFiles implements ReviewFilesPort {
  readonly contents = new Map<string, string>();
  diffKind: GitFileDiff['kind'] = 'text';
  failWith: Error | null = null;

  async read(path: string): Promise<Buffer | null> {
    if (this.failWith) throw this.failWith;
    const text = this.contents.get(path);
    return text === undefined ? null : Buffer.from(text);
  }

  async diff(_before: Buffer | null, _after: Buffer, path: string): Promise<GitFileDiff> {
    if (this.diffKind === 'binary') return { kind: 'binary', path };
    if (this.diffKind === 'too-large') return { kind: 'too-large', path, bytes: 1 };
    return { kind: 'text', path, hunks: [] };
  }
}

const write = (id: string, content = 'new', file_path = '/repo/a.ts'): ReviewRequest => ({
  id,
  pid: 1,
  kind: 'review',
  channel: 'claude',
  payload: { tool_name: 'Write', tool_input: { file_path, content } },
});

const REJECTED = 'The user rejected this edit in AIR IDE. Do not retry it or work around it; ask what they want instead.';

describe('ReviewService', () => {
  let bridge: FakeIdeBridgePort;
  let files: FakeFiles;
  let service: ReviewService;
  let announced: Array<[string, PendingReview[]]>;
  let time: number;

  beforeEach(() => {
    bridge = new FakeIdeBridgePort();
    files = new FakeFiles();
    files.contents.set('/repo/a.ts', 'old');
    time = 1000;
    service = new ReviewService({
      bridge,
      files,
      clock: { now: () => new Date(time++) },
      appPid: 7,
      pluginDirFor: (channel) => `/plugins/${channel}/air`,
      toWorkspacePath: async (path) => (path.startsWith('/repo/') ? path.slice('/repo/'.length) : null),
    });
    announced = [];
    service.onPendingChange((id, reviews) => announced.push([id, reviews]));
  });

  const answers = () => bridge.answers.map((a) => [a.requestId, a.answer]);
  const latest = () => announced.at(-1)?.[1].map((r) => r.id);

  it('prepares the bridge with the app pid and hands out the channel’s plugin', async () => {
    await expect(service.prepare('s', 'cursor', false)).resolves.toEqual({ pluginDir: '/plugins/cursor/air', bridgeDir: '/bridge/s' });
    expect(bridge.states.get('s')).toEqual({ appPid: 7, reviewEnabled: false });
    await service.setReviewEnabled('s', true);
    expect(bridge.states.get('s')).toEqual({ appPid: 7, reviewEnabled: true });
  });

  it('tells why a review left the list: accepted path, rejected, or neither', async () => {
    const outcomes: unknown[] = [];
    service.onPendingChange((_id, _reviews, outcome) => outcomes.push(outcome));
    await service.handleRequest('s', write('r1'));
    await service.answer('r1', 'accept');
    await service.handleRequest('s', write('r2'));
    await service.answer('r2', 'reject');
    await service.handleRequest('s', write('r3'));
    service.handleWithdrawn('s', 'r3');
    expect(outcomes).toEqual([undefined, { accepted: '/repo/a.ts' }, undefined, { accepted: null }, undefined, undefined]);
  });

  it('keeps a review answerable when its answer could not be written', async () => {
    await service.handleRequest('s', write('r1'));
    const write_ = bridge.answer.bind(bridge);
    bridge.answer = async () => Promise.reject(new Error('disk full'));
    await expect(service.answer('r1', 'accept')).rejects.toThrow('disk full');
    bridge.answer = write_;
    await service.answer('r1', 'accept');
    expect(answers()).toEqual([['r1', { decision: 'allow' }]]);
  });

  it('announces a request and allows it on accept', async () => {
    await service.handleRequest('s', write('r1'));
    expect(announced).toEqual([['s', [{ id: 'r1', path: '/repo/a.ts', tool: 'Write', requestedAt: 1000 }]]]);
    await expect(service.get('r1')).resolves.toMatchObject({ sessionId: 's', workspacePath: 'a.ts', stale: false, diff: { kind: 'text' } });
    await service.answer('r1', 'accept');
    expect(answers()).toEqual([['r1', { decision: 'allow' }]]);
    expect(latest()).toEqual([]);
  });

  it('denies with the rejection reason on reject', async () => {
    await service.handleRequest('s', write('r1'));
    await service.answer('r1', 'reject');
    expect(answers()).toEqual([['r1', { decision: 'deny', reason: REJECTED }]]);
    expect(latest()).toEqual([]);
  });

  it.each([
    ['a failed proposal', { ...write('r1'), payload: { tool_name: 'Edit', tool_input: { file_path: '/repo/a.ts', old_string: 'z', new_string: 'y' } } }, 'old_string was not found', null],
    ['a missing path', { ...write('r1'), payload: { tool_name: 'Write', tool_input: { content: 'x' } } }, 'names no file', null],
    ['a failing read', write('r1'), 'EACCES', new Error('EACCES')],
  ])('denies %s at once, leaving nothing pending', async (_name, request, text, failure) => {
    files.failWith = failure;
    await service.handleRequest('s', request as ReviewRequest);
    expect(bridge.answers[0]?.answer).toMatchObject({ decision: 'deny', reason: expect.stringContaining(text) });
    expect(announced).toEqual([]);
  });

  it('allows a proposal identical to the file without asking', async () => {
    await service.handleRequest('s', write('r1', 'old'));
    expect(answers()).toEqual([['r1', { decision: 'allow' }]]);
    expect(announced).toEqual([]);
  });

  it('lists a session’s reviews oldest first and answers them independently', async () => {
    await service.handleRequest('s', write('r1'));
    await service.handleRequest('s', write('r2', 'x', '/repo/b.ts'));
    expect(latest()).toEqual(['r1', 'r2']);
    await service.answer('r2', 'accept');
    expect(latest()).toEqual(['r1']);
    await expect(service.get('r1')).resolves.toMatchObject({ id: 'r1' });
  });

  it('refuses to accept a file that changed on disk, but still rejects it', async () => {
    await service.handleRequest('s', write('r1'));
    files.contents.set('/repo/a.ts', 'changed');
    await expect(service.get('r1')).resolves.toMatchObject({ stale: true });
    await expect(service.answer('r1', 'accept')).rejects.toMatchObject({ kind: 'validation', details: { reason: 'stale-review' } });
    expect(bridge.answers).toEqual([]);
    await service.answer('r1', 'reject');
    expect(bridge.answers).toHaveLength(1);
  });

  it.each(['binary', 'too-large'] as const)('can still accept a %s diff', async (kind) => {
    files.diffKind = kind;
    await service.handleRequest('s', write('r1'));
    await service.answer('r1', 'accept');
    expect(answers()).toEqual([['r1', { decision: 'allow' }]]);
  });

  it('drops a withdrawn request without answering it', async () => {
    await service.handleRequest('s', write('r1'));
    service.handleWithdrawn('s', 'r1');
    expect(latest()).toEqual([]);
    expect(bridge.answers).toEqual([]);
  });

  it('never announces a request withdrawn or ended while its diff was being built', async () => {
    const withdrawn = service.handleRequest('s', write('r1'));
    service.handleWithdrawn('s', 'r1');
    await withdrawn;
    const ended = service.handleRequest('s', write('r2'));
    service.end('s');
    await ended;
    expect(announced).toEqual([]);
    expect(answers()).toEqual([['r2', { decision: 'deny', reason: 'The session ended before this edit was reviewed.' }]]);
  });

  it('denies everything pending when the session ends', async () => {
    await service.handleRequest('s', write('r1'));
    await service.handleRequest('s', write('r2'));
    await service.handleRequest('other', write('r3'));
    service.end('s');
    expect(bridge.answers.map((a) => a.requestId)).toEqual(['r1', 'r2']);
    expect(bridge.answers[0]?.answer).toEqual({ decision: 'deny', reason: 'The session ended before this edit was reviewed.' });
    expect(announced.at(-1)).toEqual(['s', []]);
    await expect(service.get('r3')).resolves.toMatchObject({ id: 'r3' });
  });

  it('release ends the session and drops its directory', async () => {
    await service.handleRequest('s', write('r1'));
    await service.release('s');
    expect(bridge.answers).toHaveLength(1);
    expect(bridge.released).toEqual(['s']);
  });

  it('fails not_found for an unknown id and for a second answer', async () => {
    await expect(service.get('nope')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(service.answer('nope', 'accept')).rejects.toMatchObject({ kind: 'not_found' });
    await service.handleRequest('s', write('r1'));
    const both = await Promise.allSettled([service.answer('r1', 'accept'), service.answer('r1', 'accept')]);
    expect(both.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(bridge.answers).toHaveLength(1);
  });

  it('leaves pending reviews pending when review is turned off', async () => {
    await service.prepare('s', 'claude', true);
    await service.handleRequest('s', write('r1'));
    await service.setReviewEnabled('s', false);
    await expect(service.get('r1')).resolves.toMatchObject({ id: 'r1' });
  });
});
