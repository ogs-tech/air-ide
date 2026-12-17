import type { Agent, Skill } from '../../shared/entity.js';
import type { LinkKind, PartLevel } from '../../shared/parts.js';

/** A skill or agent by where it is stored. */
export interface CustomizationRef {
  level: PartLevel;
  kind: LinkKind;
  name: string;
}

export function levelOfEntity(entity: Pick<Skill | Agent, 'scopes' | 'folder'>): PartLevel {
  if (entity.scopes[0] !== 'workspace') return { scope: 'personal' };
  return { scope: 'workspace', ...(entity.folder !== undefined ? { folder: entity.folder } : {}) };
}
