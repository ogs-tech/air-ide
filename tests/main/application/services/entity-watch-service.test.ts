import { describe, it, expect, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FsEntityRepository } from '../../../../src/main/infrastructure/entity/fs-entity-repository.js';
import { EntityWatchService } from '../../../../src/main/application/services/entity-watch-service.js';
import type { FileWatcherPort } from '../../../../src/main/application/ports/file-watcher-port.js';
import { WORKSPACE_SOURCE, type Skill } from '../../../../src/shared/entity.js';

const dataDir = '/home/user/.air-ide';

const skill: Skill = {
  urn: 'urn:skill:demo', kind: 'skill', enabled: true, name: 'demo', description: 'd', scopes: ['personal'],
  metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: WORKSPACE_SOURCE, content: 'b',
};

function fakeWatcher(): { watcher: FileWatcherPort; trigger: (path: string) => void; close: ReturnType<typeof vi.fn> } {
  let captured: ((path: string) => void) | undefined;
  const close = vi.fn(async () => undefined);
  const watcher: FileWatcherPort = {
    watch: vi.fn((_patterns, onChange) => {
      captured = onChange;
      return { close };
    }),
  };
  return { watcher, trigger: (path: string) => captured?.(path), close };
}

const repo = (over: Partial<ConstructorParameters<typeof EntityWatchService>[1]>): ConstructorParameters<typeof EntityWatchService>[1] => ({
  get: vi.fn(),
  list: vi.fn(async () => []),
  filePath: vi.fn(async () => ''),
  ...over,
});

describe('EntityWatchService', () => {
  it('start() watches dataDir itself, skipping the folders that never hold entity sources', () => {
    const { watcher } = fakeWatcher();
    const service = new EntityWatchService([dataDir], repo({ get: vi.fn() }), { syncEntity: vi.fn() }, watcher);
    service.start();
    expect(watcher.watch).toHaveBeenCalledWith([dataDir], expect.any(Function), [
      join(dataDir, 'marketplaces-cache'),
      join(dataDir, 'plugins'),
      join(dataDir, '_backups'),
    ]);
  });

  it('on a recognized path, re-syncs the entity and notifies listeners', async () => {
    const { watcher, trigger } = fakeWatcher();
    const get = vi.fn(async () => skill);
    const syncEntity = vi.fn(async () => []);
    const service = new EntityWatchService([dataDir], repo({ get }), { syncEntity }, watcher);
    const listener = vi.fn();
    service.onEntityChanged(listener);
    service.start();

    trigger(join(dataDir, 'skills', 'demo', 'SKILL.md'));
    await vi.waitFor(() => expect(syncEntity).toHaveBeenCalled());

    expect(get).toHaveBeenCalledWith('urn:skill:demo');
    expect(syncEntity).toHaveBeenCalledWith({ entity: skill });
    expect(listener).toHaveBeenCalledWith({ kind: 'skill', urn: 'urn:skill:demo' });
  });

  it('ignores a path outside the canonical entity conventions', async () => {
    const { watcher, trigger } = fakeWatcher();
    const get = vi.fn(async () => skill);
    const syncEntity = vi.fn(async () => []);
    const service = new EntityWatchService([dataDir], repo({ get }), { syncEntity }, watcher);
    service.start();

    trigger(join(dataDir, 'settings.json'));
    await Promise.resolve();

    expect(get).not.toHaveBeenCalled();
    expect(syncEntity).not.toHaveBeenCalled();
  });

  it('tolerates a malformed/missing entity by skipping the sync silently', async () => {
    const { watcher, trigger } = fakeWatcher();
    const get = vi.fn(async () => { throw new Error('boom'); });
    const syncEntity = vi.fn(async () => []);
    const service = new EntityWatchService([dataDir], repo({ get }), { syncEntity }, watcher);
    const listener = vi.fn();
    service.onEntityChanged(listener);
    service.start();

    trigger(join(dataDir, 'skills', 'broken', 'SKILL.md'));
    await vi.waitFor(() => expect(get).toHaveBeenCalled());

    expect(syncEntity).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });

  it('a change to a part emits instruction-part and does not sync adapters', async () => {
    const { watcher, trigger } = fakeWatcher();
    const syncEntity = vi.fn(async () => []);
    const service = new EntityWatchService([dataDir], repo({}), { syncEntity }, watcher);
    const listener = vi.fn();
    service.onEntityChanged(listener);
    service.start();

    trigger(join(dataDir, 'instructions', 'testes.md'));
    await vi.waitFor(() => expect(listener).toHaveBeenCalledWith({ kind: 'part', urn: 'urn:part:testes' }));
    expect(syncEntity).not.toHaveBeenCalled();
  });

  it('a change to instructions.md syncs the entity stored at that path', async () => {
    const { watcher, trigger } = fakeWatcher();
    const main = join(dataDir, 'instructions', 'instructions.md');
    const instruction = { ...skill, urn: 'urn:instruction:acme', kind: 'instruction' as const, name: 'acme' };
    const elsewhere = { ...instruction, urn: 'urn:instruction:default', name: 'default' };
    const syncEntity = vi.fn(async () => []);
    const service = new EntityWatchService(
      [dataDir],
      repo({
        list: vi.fn(async () => [elsewhere, instruction]),
        filePath: vi.fn(async (urn: string) => (urn === 'urn:instruction:acme' ? main : '/other/instructions/instructions.md')),
        get: vi.fn(async () => instruction),
      }),
      { syncEntity },
      watcher,
    );
    service.start();

    trigger(main);
    await vi.waitFor(() => expect(syncEntity).toHaveBeenCalledWith({ entity: instruction }));
  });

  it('syncs a first instructions.md written without meta.json', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'watch-'));
    const { watcher, trigger } = fakeWatcher();
    const syncEntity = vi.fn(async () => []);
    const service = new EntityWatchService([dir], new FsEntityRepository(dir, 'workspace', 'ws-1'), { syncEntity }, watcher);
    const listener = vi.fn();
    service.onEntityChanged(listener);
    service.start();

    const main = join(dir, 'instructions', 'instructions.md');
    await mkdir(dirname(main), { recursive: true });
    await writeFile(main, '# Rules\n', 'utf8');
    trigger(main);

    await vi.waitFor(() => expect(listener).toHaveBeenCalled());
    expect(syncEntity).toHaveBeenCalledWith({ entity: expect.objectContaining({ kind: 'instruction', scopeId: 'ws-1' }) });
    await rm(dir, { recursive: true, force: true });
  });

  it('stop() closes the underlying watcher handle', async () => {
    const { watcher, close } = fakeWatcher();
    const service = new EntityWatchService([dataDir], repo({ get: vi.fn() }), { syncEntity: vi.fn() }, watcher);
    service.start();
    await service.stop();
    expect(close).toHaveBeenCalled();
  });
});
