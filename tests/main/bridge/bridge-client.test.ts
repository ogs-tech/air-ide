import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readState, request } from '../../../src/main/bridge/bridge-client.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bridge-client-'));
  await writeFile(join(dir, 'state.json'), JSON.stringify({ appPid: 42, reviewEnabled: true }));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Answers every pending request with the tool name it asked for, as the app would. */
async function answerAll(): Promise<void> {
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.request.json')) continue;
    const req = JSON.parse(await readFile(join(dir, file), 'utf8')) as { id: string; tool: string };
    await writeFile(join(dir, `${req.id}.answer.json`), JSON.stringify({ ok: true, text: req.tool }));
  }
}

describe('request', () => {
  it('gives two parallel requests each their own answer and removes the files', async () => {
    const deps = { now: () => 0, isAlive: () => true, parentPid: () => 5, sleep: () => answerAll() };
    const ask = (tool: string) => request(dir, { kind: 'tool', tool, args: {} }, { waitMs: 1000, deps });
    const answers = await Promise.all([ask('a'), ask('b')]);
    expect(answers).toEqual([
      { ok: true, text: 'a' },
      { ok: true, text: 'b' },
    ]);
    expect(await readdir(dir)).toEqual(['state.json']);
  });

  it('reports app-closed when the session directory is released while waiting', async () => {
    const deps = { now: () => 0, isAlive: () => true, parentPid: () => 5, sleep: () => rm(dir, { recursive: true, force: true }) };
    await expect(request(dir, { kind: 'tool', tool: 'a', args: {} }, { waitMs: 1000, deps })).resolves.toBe('app-closed');
  });

  it('gives up, removing the request, when the shell that ran it dies', async () => {
    let parent = 5;
    const deps = { now: () => 0, isAlive: () => true, parentPid: () => parent, sleep: async () => void (parent = 1) };
    await expect(request(dir, { kind: 'tool', tool: 'a', args: {} }, { waitMs: 1000, deps })).resolves.toBe('orphaned');
    expect(await readdir(dir)).toEqual(['state.json']);
  });
});

describe('readState', () => {
  it('rejects a state without the two fields', async () => {
    await writeFile(join(dir, 'state.json'), '{"appPid":"1"}');
    await expect(readState(dir)).rejects.toThrow();
  });
});
