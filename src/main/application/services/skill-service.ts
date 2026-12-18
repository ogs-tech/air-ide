import { basename, dirname } from 'node:path';
import { copyFolder, hasSymlink } from '../entity/folder-copy.js';
import { DomainError } from '../../domain/errors.js';
import type { EntityService } from './entity-service.js';
import type { Skill } from '../../../shared/entity.js';
import { entityUrn, WORKSPACE_SOURCE } from '../../../shared/entity.js';
import type { SyncResult } from '../../../shared/sync-result.js';
import type { Scope } from '../ports/scope.js';
import type { SkillId } from '../../domain/skill-id.js';
import { OperationNotAllowedForOriginError } from '../../domain/plugin-errors.js';
import {
  collectPluginEntities,
  PLUGIN_COMMAND_SPEC,
  PLUGIN_SKILL_SPEC,
  assertEntityNotPluginSourced,
  type EntityPluginDeps,
} from './entity-plugin-helpers.js';

export interface SaveSkillResult {
  skill: Skill;
  syncReport: SyncResult[];
}

export class SkillService {
  constructor(
    private readonly base: EntityService,
    private readonly pluginDeps?: EntityPluginDeps,
  ) {}

  async list(scope: Scope = 'personal'): Promise<Skill[]> {
    const workspace = (await this.base.list('skill')) as Skill[];
    if (!this.pluginDeps) return workspace;
    const plugin = (await collectPluginEntities(
      this.pluginDeps,
      PLUGIN_SKILL_SPEC,
      scope,
    )) as Skill[];
    // A plugin's slash-commands are explicit-only Skills; a real skill of the same plugin wins over its command.
    const commands = (await collectPluginEntities(
      this.pluginDeps,
      PLUGIN_COMMAND_SPEC,
      scope,
    )) as Skill[];
    const perPlugin = (s: Skill): string => `${s.source.kind === 'plugin' ? s.source.pluginId : ''}/${s.name}`;
    const skillNames = new Set(plugin.map(perPlugin));
    return [...workspace, ...plugin, ...commands.filter((c) => !skillNames.has(perPlugin(c)))];
  }

  /**
   * A plugin's skill or command as an own Global one, free to edit: the other files of the folder come along. A taken
   * name gets `-copia`, `-copia-2`…
   */
  async copyFromPlugin({ pluginId, name }: { pluginId: string; name: string }): Promise<SaveSkillResult> {
    const deps = this.pluginDeps;
    const source = (await this.list('personal')).concat(await this.list('project')).find(
      (s) => s.name === name && s.source.kind === 'plugin' && s.source.pluginId === pluginId,
    );
    if (!deps || !source?.file) throw new DomainError('not_found', `Plugin skill not found: ${pluginId}/${name}`);
    // A command is its one file; a skill is its folder.
    const folder = basename(source.file.path) === 'SKILL.md' ? dirname(source.file.path) : null;
    if (folder !== null && (await hasSymlink(deps.fs, folder))) {
      throw new DomainError('validation', `Cannot copy '${name}': its folder holds a symbolic link`);
    }

    const taken = new Set((await this.base.list('skill')).map((s) => s.name));
    let copy = name;
    for (let n = 1; taken.has(copy); n += 1) copy = n === 1 ? `${name}-copia` : `${name}-copia-${n}`;

    const { file: _file, folder: _folder, scopeId: _scopeId, ...rest } = source;
    const result = await this.save({
      skill: {
        ...rest,
        urn: entityUrn('skill', copy),
        name: copy,
        // A command file may carry none, and a skill needs one.
        description: source.description || `Comando ${name} do plugin ${pluginId}`,
        scopes: ['personal'],
        source: WORKSPACE_SOURCE,
      },
      isCreate: true,
    });
    if (folder === null) return result;
    try {
      await copyFolder(deps.fs, folder, dirname(await this.base.filePath(result.skill.urn)), 'SKILL.md');
    } catch (err) {
      await this.base.delete({ urn: result.skill.urn, removeSymlinks: true });
      throw err;
    }
    return result;
  }

  private async hasOwn(name: string): Promise<boolean> {
    return (await this.base.list('skill')).some((s) => s.name === name);
  }

  async get(id: SkillId): Promise<Skill> {
    return (await this.base.get(entityUrn('skill', id))) as Skill;
  }

  resolvePath(id: SkillId): Promise<string> {
    return this.base.filePath(entityUrn('skill', id));
  }

  async save(input: { skill: Skill; isCreate?: boolean; scope?: Scope }): Promise<SaveSkillResult> {
    if (input.skill.source.kind === 'plugin') {
      throw new OperationNotAllowedForOriginError(
        `Cannot save a skill provided by plugin '${input.skill.source.pluginId}'`,
        { origin: 'plugin', operation: 'save' },
      );
    }
    await assertEntityNotPluginSourced(this.pluginDeps, {
      kind: 'skill',
      operation: 'save',
      name: input.skill.name,
      scope: input.scope ?? 'personal',
      isOwn: input.isCreate === true || (await this.hasOwn(input.skill.name)),
    });
    const result = await this.base.save({
      entity: { ...input.skill, source: WORKSPACE_SOURCE },
      ...(input.isCreate !== undefined ? { isCreate: input.isCreate } : {}),
    });
    return { skill: result.entity as Skill, syncReport: result.syncReport };
  }

  async delete(input: { id: SkillId; removeSymlinks: boolean; scope?: Scope }): Promise<{
    ok: true;
    syncReport?: SyncResult[];
  }> {
    await assertEntityNotPluginSourced(this.pluginDeps, {
      kind: 'skill',
      operation: 'delete',
      name: input.id,
      scope: input.scope ?? 'personal',
      isOwn: await this.hasOwn(input.id),
    });
    return this.base.delete({ urn: entityUrn('skill', input.id), removeSymlinks: input.removeSymlinks });
  }
}
