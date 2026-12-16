import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FsIdeBridgeAdapter } from '../../../../src/main/infrastructure/ide-bridge/fs-ide-bridge-adapter.js';
import type { BridgeRequest } from '../../../../src/shared/ide-bridge.js';

const STATE = { appPid: 1, reviewEnabled: true };
const settle = () => new Promise((r) => setTimeout(r, 120));

describe('FsIdeBridgeAdapter', () => {
  let root: string;
  let dead: Set<number>;
  let adapter: FsIdeBridgeAdapter;
  let got: Array<[string, BridgeRequest]>;
  let withdrawn: Array<[string, string]>;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ide-bridge-'));
    dead = new Set();
    adapter = new FsIdeBridgeAdapter(root, { isAlive: (pid) => !dead.has(pid), sweepMs: 40 });
    got = [];
    withdrawn = [];
    adapter.onRequest((id, request) => got.push([id, request]));
    adapter.onWithdrawn((id, requestId) => withdrawn.push([id, requestId]));
  });
  afterEach(async () => {
    await adapter.release('s');
    await rm(root, { recursive: true, force: true });
  });

  const waitFor = async (predicate: () => boolean): Promise<void> => {
    for (let i = 0; i < 150 && !predicate(); i++) await new Promise((r) => setTimeout(r, 20));
    expect(predicate()).toBe(true);
  };

  /** Writes a request the way the bridge client does: temp file, then rename. */
  async function ask(dir: string, over: Partial<BridgeRequest> = {}): Promise<string> {
    const id = randomUUID();
    const body = { id, pid: 100, kind: 'tool', tool: 'get_selection', args: {}, ...over };
    await writeFile(join(dir, `${id}.tmp`), JSON.stringify(body));
    await rename(join(dir, `${id}.tmp`), join(dir, `${id}.request.json`));
    return id;
  }

  it('creates a private session directory holding the state', async () => {
    const dir = await adapter.prepare('s', STATE);
    expect(JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'))).toEqual(STATE);
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    await adapter.writeState('s', { ...STATE, reviewEnabled: false });
    expect(JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'))).toEqual({ ...STATE, reviewEnabled: false });
  });

  it('clears what a dead app left behind, never a live one’s', async () => {
    const old = await adapter.prepare('old', { ...STATE, appPid: 50 });
    const live = await adapter.prepare('s', STATE);
    dead.add(50);
    await adapter.removeStale();
    await expect(stat(old)).rejects.toThrow();
    await expect(stat(live)).resolves.toBeDefined();
    await adapter.release('old');
  });

  it('reports each request once, including two written together', async () => {
    const dir = await adapter.prepare('s', STATE);
    const ids = await Promise.all([ask(dir), ask(dir)]);
    await waitFor(() => got.length === 2);
    await settle();
    expect(got.map(([, r]) => r.id).sort()).toEqual([...ids].sort());
    expect(got[0]?.[0]).toBe('s');
  });

  it('ignores a malformed file or a name that is not a UUID and keeps delivering', async () => {
    const dir = await adapter.prepare('s', STATE);
    await writeFile(join(dir, `${randomUUID()}.request.json`), 'nope');
    await writeFile(join(dir, 'x.request.json'), JSON.stringify({ id: 'x', pid: 1, kind: 'tool', tool: 'a', args: {} }));
    await settle();
    const id = await ask(dir);
    await waitFor(() => got.length === 1);
    expect(got[0]?.[1].id).toBe(id);
  });

  it('leaves a complete JSON answer and never withdraws an answered request', async () => {
    const dir = await adapter.prepare('s', STATE);
    const id = await ask(dir);
    await waitFor(() => got.length === 1);
    await adapter.answer('s', id, { decision: 'allow' });
    expect(JSON.parse(await readFile(join(dir, `${id}.answer.json`), 'utf8'))).toEqual({ decision: 'allow' });
    dead.add(100);
    await settle();
    expect(withdrawn).toEqual([]);
  });

  it('withdraws a request whose process died', async () => {
    const dir = await adapter.prepare('s', STATE);
    const id = await ask(dir);
    await waitFor(() => got.length === 1);
    dead.add(100);
    await waitFor(() => withdrawn.length === 1);
    await settle();
    expect(withdrawn).toEqual([['s', id]]);
  });

  it('prepare on an existing directory drops old requests without reporting them', async () => {
    const dir = await adapter.prepare('s', STATE);
    await adapter.release('s');
    const again = await adapter.prepare('s', STATE);
    await ask(again);
    await waitFor(() => got.length === 1);
    expect(await adapter.prepare('s', STATE)).toBe(dir);
    await settle();
    expect(got).toHaveLength(1);
    expect(await readdir(dir)).toEqual(['state.json']);
  });

  it('release deletes the directory and stops reporting', async () => {
    const dir = await adapter.prepare('s', STATE);
    const id = await ask(dir);
    await waitFor(() => got.length === 1);
    await adapter.release('s');
    await expect(stat(dir)).rejects.toThrow();
    dead.add(100);
    await settle();
    expect(withdrawn).toEqual([]);
    await expect(adapter.answer('s', id, { decision: 'allow' })).resolves.toBeUndefined();
  });

  it('works with a session id containing ":" and "/"', async () => {
    const dir = await adapter.prepare('entity:urn:skill:a/b', STATE);
    await ask(dir);
    await waitFor(() => got.length === 1);
    expect(got[0]?.[0]).toBe('entity:urn:skill:a/b');
    await adapter.release('entity:urn:skill:a/b');
  });
});
