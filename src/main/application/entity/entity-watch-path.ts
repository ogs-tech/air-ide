import { relative, sep } from 'node:path';
import type { EntityKind } from '../../../shared/entity.js';
import { MAIN_INSTRUCTION_FILE } from '../../../shared/parts.js';

export interface WatchedEntityTarget {
  kind: EntityKind | 'part';
  name: string;
}

/**
 * Reverse of `FsEntityRepository`'s private `fileFor`/instruction path
 * conventions — maps an absolute path a file watcher reports back under
 * `dataDir` to the entity it belongs to, or `null` for any path that isn't
 * a canonical entity source file or an instruction part (a `meta.json` sidecar, an
 * unrelated file inside a skill's own directory, etc.).
 */
export function mapFilePathToEntity(dataDir: string, absolutePath: string): WatchedEntityTarget | null {
  const rel = relative(dataDir, absolutePath);
  if (rel.startsWith('..') || rel === '') return null;
  const parts = rel.split(sep);

  if (parts.length === 3 && parts[0] === 'skills' && parts[2] === 'SKILL.md') {
    return { kind: 'skill', name: parts[1]! };
  }
  // Any other Markdown of a skill or an agent is one of its parts.
  if (parts.length >= 3 && (parts[0] === 'skills' || parts[0] === 'agents')) {
    const file = parts[parts.length - 1]!;
    return file.endsWith('.md') && !file.startsWith('.') ? { kind: 'part', name: file.slice(0, -'.md'.length) } : null;
  }
  if (parts.length === 2 && parts[0] === 'agents' && parts[1]!.endsWith('.md')) {
    return { kind: 'agent', name: parts[1]!.slice(0, -'.md'.length) };
  }
  if (parts.length === 2 && (parts[0] === 'mcps' || parts[0] === 'hooks') && parts[1]!.endsWith('.json')) {
    return { kind: parts[0] === 'mcps' ? 'mcp' : 'hook', name: parts[1]!.slice(0, -'.json'.length) };
  }
  if (parts.length === 2 && parts[0] === 'instructions' && parts[1]!.endsWith('.md') && !parts[1]!.startsWith('.')) {
    // The main file's name lives in meta.json, not in its path.
    if (parts[1] === MAIN_INSTRUCTION_FILE) return { kind: 'instruction', name: '' };
    return { kind: 'part', name: parts[1]!.slice(0, -'.md'.length) };
  }
  return null;
}
