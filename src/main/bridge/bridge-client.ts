/** The asking side of the bridge, used by the hook and the MCP server. */
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BridgeChannel, BridgeState } from '../../shared/ide-bridge.js';

const POLL_MS = 150;

export interface BridgeDeps {
  now(): number;
  sleep(ms: number): Promise<void>;
  isAlive(pid: number): boolean;
  parentPid(): number;
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: it exists, it just is not ours to signal.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const REAL_DEPS: BridgeDeps = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  isAlive: isProcessAlive,
  parentPid: () => process.ppid,
};

export async function readState(dir: string): Promise<BridgeState> {
  const state = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as Partial<BridgeState>;
  if (typeof state.appPid !== 'number' || typeof state.reviewEnabled !== 'boolean') throw new Error('invalid bridge state');
  return { appPid: state.appPid, reviewEnabled: state.reviewEnabled };
}

export type BridgeRequestBody =
  | { kind: 'review'; channel: BridgeChannel; payload: Record<string, unknown> }
  | { kind: 'tool'; tool: string; args: Record<string, unknown> };

/** Publishes one request and waits for its answer; both files are gone when it returns. */
export async function request<A>(
  dir: string,
  body: BridgeRequestBody,
  opts: { waitMs: number; deps?: BridgeDeps },
): Promise<A | 'timeout' | 'app-closed' | 'orphaned'> {
  const deps = opts.deps ?? REAL_DEPS;
  // An interrupt may kill only the shell the hook runs under; a new parent means nobody is listening any more.
  const parent = deps.parentPid();
  const { appPid } = await readState(dir);
  const id = randomUUID();
  const requestFile = join(dir, `${id}.request.json`);
  const answerFile = join(dir, `${id}.answer.json`);
  await writeFile(`${requestFile}.tmp`, JSON.stringify({ ...body, id, pid: process.pid }), { mode: 0o600 });
  await rename(`${requestFile}.tmp`, requestFile);
  const deadline = deps.now() + opts.waitMs;
  try {
    for (;;) {
      const answer = await readFile(answerFile, 'utf8').catch(() => null);
      if (answer !== null) return JSON.parse(answer) as A;
      // A released session takes its state file with it: nobody is left to answer.
      const alive = deps.isAlive(appPid) && (await readState(dir).then(() => true, () => false));
      if (!alive) return 'app-closed';
      if (deps.parentPid() !== parent) return 'orphaned';
      if (deps.now() >= deadline) return 'timeout';
      await deps.sleep(POLL_MS);
    }
  } finally {
    await rm(requestFile, { force: true });
    await rm(answerFile, { force: true });
  }
}
