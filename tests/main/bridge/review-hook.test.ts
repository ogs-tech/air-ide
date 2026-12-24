import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BridgeDeps } from '../../../src/main/bridge/bridge-client.js';
import { runReviewHook } from '../../../src/main/bridge/review-hook.js';
import { BRIDGE_DIR_ENV, REVIEW_WAIT_MS, type BridgeChannel, type ReviewAnswer } from '../../../src/shared/ide-bridge.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'review-hook-'));
  await writeFile(join(dir, 'state.json'), JSON.stringify({ appPid: 42 }));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A fake app that answers on the first poll; with no answer it just lets the clock run. */
function app(answer?: ReviewAnswer, opts: { alive?: boolean } = {}): BridgeDeps {
  let time = 0;
  return {
    now: () => time,
    isAlive: () => opts.alive ?? true,
    parentPid: () => 5,
    sleep: async () => {
      time += REVIEW_WAIT_MS / 4;
      if (!answer) return;
      for (const file of await readdir(dir)) {
        if (file.endsWith('.request.json')) {
          await writeFile(join(dir, file.replace('.request.json', '.answer.json')), JSON.stringify(answer));
        }
      }
    },
  };
}

const PAYLOAD = JSON.stringify({ tool_name: 'Write', tool_input: { file_path: '/tmp/a', content: 'x' } });

const run = (channel: BridgeChannel, deps: BridgeDeps, stdin = PAYLOAD, env: NodeJS.ProcessEnv = { [BRIDGE_DIR_ENV]: dir }) =>
  runReviewHook({ channel, stdin, env, deps });

function expectDeny(channel: BridgeChannel, out: string, text: string): void {
  const parsed = JSON.parse(out) as {
    permission?: string;
    agent_message?: string;
    user_message?: string;
    hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
  };
  if (channel === 'claude') {
    expect(parsed.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(parsed.hookSpecificOutput.permissionDecisionReason).toContain(text);
  } else {
    expect(parsed.permission).toBe('deny');
    expect(parsed.agent_message).toContain(text);
    expect(parsed.user_message).toContain(text);
  }
}

describe.each(['claude', 'cursor'] as const)('runReviewHook (%s)', (channel) => {
  it('passes the rejection reason to the agent', async () => {
    expectDeny(channel, await run(channel, app({ decision: 'deny', reason: 'nope' })), 'nope');
  });

  it('denies when nobody answers within the wait limit', async () => {
    expectDeny(channel, await run(channel, app()), 'timed out');
  });

  it('denies when the app process is gone', async () => {
    expectDeny(channel, await run(channel, app(undefined, { alive: false })), 'AIR IDE was closed');
  });

  it('denies when the bridge directory env is missing', async () => {
    expectDeny(channel, await run(channel, app(), PAYLOAD, {}), 'could not be reviewed');
  });

  it('denies when state.json is not JSON', async () => {
    await writeFile(join(dir, 'state.json'), 'nope');
    expectDeny(channel, await run(channel, app()), 'could not be reviewed');
  });

  it('denies when stdin is not JSON', async () => {
    expectDeny(channel, await run(channel, app(), 'nope'), 'could not be reviewed');
  });

  it('denies when the answer is not a decision', async () => {
    expectDeny(channel, await run(channel, app({} as ReviewAnswer)), 'could not be reviewed');
  });
});

describe('runReviewHook output format', () => {
  it('prints the allow decision in each channel format', async () => {
    expect(JSON.parse(await run('claude', app({ decision: 'allow' })))).toEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' },
    });
    expect(JSON.parse(await run('cursor', app({ decision: 'allow' })))).toEqual({ permission: 'allow' });
  });

  it.each(['acceptEdits', 'auto', 'bypassPermissions', 'dontAsk', 'plan'])('leaves a Claude edit to the CLI in %s mode', async (mode) => {
    const stdin = JSON.stringify({ tool_name: 'Write', permission_mode: mode });
    await expect(run('claude', app({ decision: 'allow' }), stdin)).resolves.toBe('');
    expect(await readdir(dir)).toEqual(['state.json']);
  });

  it.each(['default', 'some-future-mode'])('reviews a Claude edit in %s mode', async (mode) => {
    const stdin = JSON.stringify({ tool_name: 'Write', permission_mode: mode });
    expectDeny('claude', await run('claude', app({ decision: 'deny', reason: 'nope' }), stdin), 'nope');
  });

  it('reviews every Cursor edit, whatever mode the payload claims', async () => {
    const stdin = JSON.stringify({ tool_name: 'Write', permission_mode: 'auto' });
    expectDeny('cursor', await run('cursor', app({ decision: 'deny', reason: 'nope' }), stdin), 'nope');
  });

  it('sends the payload and the channel to the app', async () => {
    const seen: unknown[] = [];
    const deps = app({ decision: 'allow' });
    const answering = deps.sleep;
    deps.sleep = async (ms) => {
      const file = (await readdir(dir)).find((f) => f.endsWith('.request.json'));
      if (file) seen.push(JSON.parse(await readFile(join(dir, file), 'utf8')));
      await answering(ms);
    };
    await run('cursor', deps);
    expect(seen[0]).toMatchObject({ kind: 'review', channel: 'cursor', payload: { tool_name: 'Write' }, pid: process.pid });
  });
});
