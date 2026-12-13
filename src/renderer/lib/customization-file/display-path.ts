import type { Scope } from '../../../shared/entity.js';

/** Where the item's file lives, as shown on the page. `folder` is set for an entity of one folder of a multi-folder workspace. */
export function displayPath(kind: 'skill' | 'agent' | 'instruction', name: string, scope: Scope, folder?: string): string {
  const folderName = folder?.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
  const root = scope === 'personal' ? '~/.air-ide' : `${folderName !== undefined ? `${folderName}/` : ''}.air-ide`;
  const file = name === '' ? 'nome' : name;
  if (kind === 'skill') return `${root}/skills/${file}/SKILL.md`;
  if (kind === 'agent') return `${root}/agents/${file}.md`;
  return scope === 'personal' ? `${root}/instructions/default.md` : `${root}/instructions/project/${file}/INSTRUCTION.md`;
}
