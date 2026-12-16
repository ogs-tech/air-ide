import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFile } from '../../fixtures/app.js';
import { useSessionsApp } from '../../fixtures/sessions-app.js';

// The whole chain — plugin folder, hook script run by Electron-as-Node, per-session bridge files, ReviewService,
// IPC — with only the model replaced: `stub-agent.cjs` calls the hook the way each CLI does.

const app = useSessionsApp();
const { call, idle, output, type } = app;

interface Pending {
  sessionId: string;
  activity?: string;
  reviewEnabled?: boolean;
  pendingReviews?: { id: string }[];
}
const find = async (id: string): Promise<Pending | undefined> => (await call<Pending[]>('session.list')).find((s) => s.sessionId === id);

/** A file of its own per test, so one test's edit never leaks into the next. */
const file = (name: string): { read: () => string; write: (text: string) => void } => {
  const path = () => join(app.acmeRoot, name);
  return { read: () => readFileSync(path(), 'utf8'), write: (text) => writeFile(path(), text) };
};

const propose = async (sessionId: string, name: string): Promise<string> => {
  await type(sessionId, `edit ${name} one two\r`);
  await expect.poll(async () => (await find(sessionId))?.pendingReviews?.length ?? 0).toBe(1);
  expect((await find(sessionId))?.activity).toBe('needs-input');
  return (await find(sessionId))!.pendingReviews![0]!.id;
};

for (const channel of ['claude', 'cursor']) {
  test.describe(`Sessions › edit review protocol › ${channel}`, () => {
    test('Accept lets the CLI write the file', async () => {
      const target = file(`${channel}-accept.txt`);
      target.write('one\n');
      const s = await idle('acme', channel);
      const reviewId = await propose(s.sessionId, `${channel}-accept.txt`);
      expect(target.read()).toBe('one\n');

      await call('review.answer', { reviewId, decision: 'accept' });
      await expect.poll(() => output(s.sessionId)).toContain('edit applied');
      expect(target.read()).toBe('two\n');
      await expect.poll(async () => (await find(s.sessionId))?.activity).toBe('idle');
    });

    test('Reject leaves the file alone and tells the agent why', async () => {
      const target = file(`${channel}-reject.txt`);
      target.write('one\n');
      const s = await idle('acme', channel);
      const reviewId = await propose(s.sessionId, `${channel}-reject.txt`);

      await call('review.answer', { reviewId, decision: 'reject' });
      await expect.poll(() => output(s.sessionId)).toContain('edit denied: The user rejected this edit');
      expect(target.read()).toBe('one\n');
    });

    test('An interrupted edit clears the waiting state', async () => {
      const target = file(`${channel}-interrupt.txt`);
      target.write('one\n');
      const s = await idle('acme', channel);
      await type(s.sessionId, `interrupt-edit ${channel}-interrupt.txt one two\r`);
      await expect.poll(() => output(s.sessionId)).toContain('edit interrupted');
      await expect.poll(async () => (await find(s.sessionId))?.pendingReviews?.length ?? 0, { timeout: 10_000 }).toBe(0);
      expect((await find(s.sessionId))?.activity).not.toBe('needs-input');
      expect(target.read()).toBe('one\n');
    });

    test('A file changed meanwhile cannot be accepted', async () => {
      const target = file(`${channel}-stale.txt`);
      target.write('one\n');
      const s = await idle('acme', channel);
      const reviewId = await propose(s.sessionId, `${channel}-stale.txt`);
      target.write('one, edited by hand\n');

      await expect(call('review.answer', { reviewId, decision: 'accept' })).rejects.toThrow(/changed on disk/);
      await call('review.answer', { reviewId, decision: 'reject' });
      await expect.poll(() => output(s.sessionId)).toContain('edit denied');
      expect(target.read()).toBe('one, edited by hand\n');
    });

    test('With review off the edit applies without asking', async () => {
      const target = file(`${channel}-off.txt`);
      target.write('one\n');
      const s = await idle('acme', channel);
      await call('session.setReviewEnabled', { sessionId: s.sessionId, enabled: false });

      await type(s.sessionId, `edit ${channel}-off.txt one two\r`);
      await expect.poll(() => output(s.sessionId)).toContain('edit applied');
      expect(target.read()).toBe('two\n');
      expect((await find(s.sessionId))?.pendingReviews ?? []).toHaveLength(0);
    });
  });
}
