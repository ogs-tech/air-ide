import { InMemoryFileSystem } from '../../../src/main/infrastructure/filesystem/in-memory-filesystem.js';
import type { EntityPluginDeps } from '../../../src/main/application/services/entity-plugin-helpers.js';
import type { PluginProvenanceService } from '../../../src/main/application/services/plugin-provenance.js';

/** Plugins `a` and `b` each shipping a skill or agent called `name`. */
export function samePluginNames(type: 'skill' | 'agent', name: string): EntityPluginDeps {
  const fs = new InMemoryFileSystem();
  const refs = ['a', 'b'].map((pluginId) => ({ type, name, pluginId, dir: `/plugins/${pluginId}`, provenance: 'workspace-managed' }));
  for (const ref of refs) {
    const file = type === 'skill' ? `skills/${name}/SKILL.md` : `agents/${name}.md`;
    fs.createFile(`${ref.dir}/${file}`, `---\nname: ${name}\ndescription: from ${ref.pluginId}\n---\n\nbody\n`);
  }
  const provenance = {
    scan: async () => refs,
    forScope: async () => new Map([[`${type}/${name}`, 'b']]),
  } as unknown as PluginProvenanceService;
  return { provenance, fs };
}
