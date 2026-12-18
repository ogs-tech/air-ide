/** One string per item, used as its Workbench tab id and its row identity: two items never share one by sharing a name. */
import type { TreeItem } from './customization-tree.js';
import { levelKey, type Part } from '../../shared/parts.js';
import type { Agent, Instruction, Skill } from '../../shared/entity.js';

type Identified = Pick<Skill | Agent | Instruction, 'urn' | 'source' | 'scopes' | 'folder'>;

export function entityTabId(e: Identified): string {
  if (e.source.kind === 'plugin') return `entity:plugin:${e.source.pluginId}:${e.urn}`;
  const level =
    e.scopes[0] === 'workspace'
      ? { scope: 'workspace' as const, ...(e.folder !== undefined ? { folder: e.folder } : {}) }
      : { scope: 'personal' as const };
  return `entity:${levelKey(level)}:${e.urn}`;
}

export const partTabId = (part: Pick<Part, 'id'>): string => `part:${part.id}`;
export const mcpTabId = (serverId: string): string => `mcp:${serverId}`;
export const detectedTabId = (detectedId: string): string => `detected:${detectedId}`;

export function itemIdentity(item: TreeItem): string {
  const { entity } = item;
  switch (entity.kind) {
    case 'skill':
    case 'agent':
      return entityTabId(entity.value);
    case 'instruction':
      return entity.value ? entityTabId(entity.value) : item.urn;
    case 'mcp':
      return mcpTabId(entity.value.id);
    case 'hook':
      return `hook:${entity.value.id}`;
    case 'detected':
      return detectedTabId(entity.value.id);
    case 'plugin':
      return `plugin:${entity.value.id}`;
    case 'app-plugin':
      return `plugin:${item.name}`;
  }
}
