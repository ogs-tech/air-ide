import { join } from 'node:path';
import type { Entity, EntityChangedEvent } from '../../../shared/entity.js';
import { entityUrn } from '../../../shared/entity.js';
import type { EntityRepository } from '../ports/entity-repository.js';
import type { FileWatcherHandle, FileWatcherPort } from '../ports/file-watcher-port.js';
import type { AdapterManager } from './adapter-manager.js';
import { mapFilePathToEntity } from '../entity/entity-watch-path.js';

export type { EntityChangedEvent };

/** Data-dir folders with no entity source in them; watching them only costs file descriptors. */
const UNWATCHED_DIRS = ['marketplaces-cache', 'plugins', '_backups'] as const;

/**
 * Keeps adapter destinations (Claude symlinks, Cursor's materialized copies)
 * in sync with a workspace's canonical entity files even when they're edited
 * outside the app's own save() flow — e.g. a `claude` session (opened via a
 * tree row's "New Action") writing to a Skill/Agent/Instruction's source file
 * directly. Re-syncing (rather than the app's own `EntityService.save()`)
 * deliberately skips rename-detection and `updatedAt` stamping — those only
 * make sense for an app-driven save, not "the file on disk just changed."
 */
export class EntityWatchService {
  private handle: FileWatcherHandle | null = null;
  private readonly listeners = new Set<(event: EntityChangedEvent) => void>();

  constructor(
    /** Global's data dir, plus the open workspace's when there is one. */
    private readonly dataDirs: readonly string[],
    private readonly repository: Pick<EntityRepository, 'get' | 'list' | 'filePath'>,
    private readonly adapterManager: Pick<AdapterManager, 'syncEntity'>,
    private readonly watcher: FileWatcherPort,
  ) {}

  start(): void {
    if (this.handle) return;
    // Watches each dataDir as a whole (recursively) — the watcher port has no
    // glob support (chokidar v4 dropped it), so filtering down to the four
    // canonical entity source files happens in handleChange below, reusing
    // the same mapFilePathToEntity every other change is checked against.
    this.handle = this.watcher.watch(
      [...this.dataDirs],
      (path) => {
        void this.handleChange(path);
      },
      this.dataDirs.flatMap((dataDir) => UNWATCHED_DIRS.map((name) => join(dataDir, name))),
    );
  }

  async stop(): Promise<void> {
    await this.handle?.close();
    this.handle = null;
  }

  onEntityChanged(listener: (event: EntityChangedEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async handleChange(absolutePath: string): Promise<void> {
    const target = this.dataDirs
      .map((dataDir) => mapFilePathToEntity(dataDir, absolutePath))
      .find((candidate) => candidate !== null);
    if (!target) return;
    if (target.kind === 'part') {
      // Parts are never synced: the channels only read the main file.
      this.emit({ kind: 'part', urn: `urn:part:${target.name}` });
      return;
    }
    let entity: Entity;
    try {
      const urn = target.kind === 'instruction' ? await this.instructionUrnAt(absolutePath) : entityUrn(target.kind, target.name);
      if (urn === undefined) return;
      entity = await this.repository.get(urn);
    } catch {
      // Malformed frontmatter or a file still mid-write — same tolerance
      // FsEntityRepository.list already gives a single broken entity.
      return;
    }
    await this.adapterManager.syncEntity({ entity });
    this.emit({ kind: entity.kind, urn: entity.urn });
  }

  private emit(event: EntityChangedEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private async instructionUrnAt(absolutePath: string): Promise<string | undefined> {
    for (const { urn } of await this.repository.list({ kind: 'instruction' })) {
      if ((await this.repository.filePath(urn)) === absolutePath) return urn;
    }
    return undefined;
  }
}
