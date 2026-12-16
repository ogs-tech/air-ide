import { watch, type FSWatcher } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IdeBridgePort } from '../../application/ports/ide-bridge-port.js';
import { isProcessAlive, readState } from '../../bridge/bridge-client.js';
import type { BridgeRequest, BridgeState, ReviewAnswer, ToolAnswer } from '../../../shared/ide-bridge.js';

const REQUEST_FILE = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.request\.json$/;
const DEFAULT_SWEEP_MS = 2000;

interface Channel {
  dir: string;
  watcher: FSWatcher;
  timer: NodeJS.Timeout;
  seen: Set<string>;
  /** Reported and not yet answered: request id → asking pid. */
  open: Map<string, number>;
  scanning: boolean;
  dirty: boolean;
}

/**
 * One directory per session under `dir`, one file per request. `fs.watch` reports new ones; the periodic sweep
 * rescans (so a missed event costs at most one interval) and withdraws requests whose process is gone.
 */
export class FsIdeBridgeAdapter implements IdeBridgePort {
  private readonly channels = new Map<string, Channel>();
  private requestListener: ((sessionId: string, request: BridgeRequest) => void) | null = null;
  private withdrawnListener: ((sessionId: string, requestId: string) => void) | null = null;

  constructor(
    private readonly dir: string,
    private readonly deps: { isAlive(pid: number): boolean; sweepMs: number } = { isAlive: isProcessAlive, sweepMs: DEFAULT_SWEEP_MS },
  ) {}

  onRequest(listener: (sessionId: string, request: BridgeRequest) => void): void {
    this.requestListener = listener;
  }

  onWithdrawn(listener: (sessionId: string, requestId: string) => void): void {
    this.withdrawnListener = listener;
  }

  async prepare(sessionId: string, state: BridgeState): Promise<string> {
    await this.release(sessionId);
    const dir = this.dirOf(sessionId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeAtomic(join(dir, 'state.json'), state);
    const channel: Channel = {
      dir,
      watcher: watch(dir, () => this.schedule(sessionId)),
      timer: setInterval(() => this.sweep(sessionId), this.deps.sweepMs),
      seen: new Set(),
      open: new Map(),
      scanning: false,
      dirty: false,
    };
    channel.watcher.on('error', () => {});
    channel.timer.unref();
    this.channels.set(sessionId, channel);
    return dir;
  }

  async writeState(sessionId: string, state: BridgeState): Promise<void> {
    const channel = this.channels.get(sessionId);
    if (channel) await writeAtomic(join(channel.dir, 'state.json'), state);
  }

  async answer(sessionId: string, requestId: string, answer: ReviewAnswer | ToolAnswer): Promise<void> {
    const channel = this.channels.get(sessionId);
    if (!channel) return;
    await writeAtomic(join(channel.dir, `${requestId}.answer.json`), answer);
    channel.open.delete(requestId);
  }

  async release(sessionId: string): Promise<void> {
    const channel = this.channels.get(sessionId);
    this.channels.delete(sessionId);
    if (channel) {
      channel.watcher.close();
      clearInterval(channel.timer);
    }
    await rm(this.dirOf(sessionId), { recursive: true, force: true });
  }

  /** Deletes session directories whose app is gone. Another running instance keeps its own. */
  async removeStale(): Promise<void> {
    for (const name of await readdir(this.dir).catch(() => [])) {
      const dir = join(this.dir, name);
      const state = await readState(dir).catch(() => null);
      if (state && !this.deps.isAlive(state.appPid)) await rm(dir, { recursive: true, force: true });
    }
  }

  private dirOf(sessionId: string): string {
    return join(this.dir, encodeURIComponent(sessionId));
  }

  private sweep(sessionId: string): void {
    const channel = this.channels.get(sessionId);
    if (!channel) return;
    for (const [requestId, pid] of channel.open) {
      if (this.deps.isAlive(pid)) continue;
      channel.open.delete(requestId);
      void rm(join(channel.dir, `${requestId}.request.json`), { force: true });
      this.withdrawnListener?.(sessionId, requestId);
    }
    this.schedule(sessionId);
  }

  private schedule(sessionId: string): void {
    const channel = this.channels.get(sessionId);
    if (!channel) return;
    if (channel.scanning) {
      channel.dirty = true;
      return;
    }
    channel.scanning = true;
    void this.scan(sessionId, channel)
      .catch(() => {
        // The directory vanished (released), or a file did; the next event or sweep retries.
      })
      .finally(() => {
        channel.scanning = false;
        if (channel.dirty) {
          channel.dirty = false;
          this.schedule(sessionId);
        }
      });
  }

  private async scan(sessionId: string, channel: Channel): Promise<void> {
    for (const name of await readdir(channel.dir)) {
      const id = REQUEST_FILE.exec(name)?.[1];
      if (!id || channel.seen.has(id)) continue;
      const text = await readFile(join(channel.dir, name), 'utf8');
      if (this.channels.get(sessionId) !== channel) return;
      channel.seen.add(id);
      const request = parseRequest(text, id);
      if (!request) continue;
      channel.open.set(id, request.pid);
      this.requestListener?.(sessionId, request);
    }
  }
}

async function writeAtomic(file: string, value: unknown): Promise<void> {
  await writeFile(`${file}.tmp`, JSON.stringify(value), { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** `null` for anything that is not a request for `id`. */
function parseRequest(text: string, id: string): BridgeRequest | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw) || raw['id'] !== id || typeof raw['pid'] !== 'number') return null;
  const pid = raw['pid'];
  const { kind, channel, payload, tool, args } = raw;
  if (kind === 'review' && (channel === 'claude' || channel === 'cursor') && isObject(payload)) return { id, pid, kind, channel, payload };
  if (kind === 'tool' && typeof tool === 'string' && isObject(args)) return { id, pid, kind, tool, args };
  return null;
}
