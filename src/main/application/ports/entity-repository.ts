import type { Entity, EntityKind } from '../../../shared/entity.js';

export interface EntityListQuery {
  kind?: EntityKind;
}

export interface EntityRepository {
  list(query?: EntityListQuery): Promise<Entity[]>;
  get(urn: string): Promise<Entity>;
  save(entity: Entity): Promise<Entity>;
  delete(urn: string): Promise<void>;
  exists(urn: string): Promise<boolean>;
  /** Absolute path of the entity's own canonical source file on disk. Rejects `not_found` for a urn that doesn't exist, same as `get`. */
  filePath(urn: string): Promise<string>;
  /** The folder that holds a skill's or agent's other files; `null` when there is none. */
  assetsPath(urn: string): Promise<string | null>;
  /** Copies that folder, from wherever it was, beside the entity `urn` of this store. Its `SKILL.md` stays as saved. */
  copyAssets(from: string, urn: string): Promise<void>;
}
