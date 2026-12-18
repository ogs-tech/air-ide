import { describe, it, expect } from 'vitest';
import { SkillService } from '../../../../src/main/application/services/skill-service.js';
import { EntityService } from '../../../../src/main/application/services/entity-service.js';
import { InMemoryEntityRepository } from '../../../../src/main/infrastructure/entity/in-memory-entity-repository.js';
import { FixedClock } from '../../../../src/main/infrastructure/clock/fixed-clock.js';
import type { AdapterManager } from '../../../../src/main/application/services/adapter-manager.js';
import { vi } from 'vitest';
import { WORKSPACE_SOURCE, type Skill } from '../../../../src/shared/entity.js';
import { skillId } from '../../../../src/main/domain/skill-id.js';
import { scopedRepository } from '../../helpers/scoped-repository.js';
import { samePluginNames } from '../../helpers/same-plugin-names.js';
import { InMemoryFileSystem } from '../../../../src/main/infrastructure/filesystem/in-memory-filesystem.js';
import type { PluginProvenanceService } from '../../../../src/main/application/services/plugin-provenance.js';

const skill = (name = 'demo'): Skill => ({
  urn: `urn:skill:${name}`, kind: 'skill', enabled: true, name, description: 'd', scopes: ['personal'],
  metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: WORKSPACE_SOURCE, content: 'b',
});

const setup = () => {
  const repo = new InMemoryEntityRepository();
  const adapterManager = { syncEntity: vi.fn().mockResolvedValue([]), removeEntity: vi.fn().mockResolvedValue([]) } as unknown as AdapterManager;
  const base = new EntityService(scopedRepository({ global: repo }).scoped, new FixedClock(new Date('2026-04-26T10:00:00.000Z')), adapterManager);
  return { repo, service: new SkillService(base) };
};

describe('SkillService', () => {
  it('lists only workspace skills when there are no plugin deps', async () => {
    const { service } = setup();
    await service.save({ skill: skill(), isCreate: true });
    const list = await service.list();
    expect(list.map((s) => s.name)).toEqual(['demo']);
    expect(list[0]?.source).toEqual(WORKSPACE_SOURCE);
  });

  it('rejects saving a plugin-sourced skill', async () => {
    const { service } = setup();
    const pluginSkill: Skill = { ...skill(), source: { kind: 'plugin', pluginId: 'p', provenance: 'workspace-managed' } };
    await expect(service.save({ skill: pluginSkill })).rejects.toMatchObject({ kind: 'validation' });
  });

  it('a user’s skill named commit is listed, saved and deleted', async () => {
    const { service } = setup();
    await service.save({ skill: skill('commit'), isCreate: true });
    expect((await service.list()).map((s) => s.urn)).toEqual(['urn:skill:commit']);
    await service.delete({ id: skillId('commit'), removeSymlinks: true });
    expect(await service.list()).toEqual([]);
  });

  it('gets by branded id', async () => {
    const { service } = setup();
    await service.save({ skill: skill(), isCreate: true });
    expect((await service.get(skillId('demo'))).urn).toBe('urn:skill:demo');
  });

  it('resolvePath returns the skill\'s canonical source file path', async () => {
    const { service } = setup();
    await service.save({ skill: skill(), isCreate: true });
    expect(await service.resolvePath(skillId('demo'))).toBe('/in-memory/urn:skill:demo');
  });
});

describe('SkillService with plugins shipping the same name', () => {
  const own = (): Skill => skill('tdd');
  const withPlugins = () => {
    const adapterManager = { syncEntity: vi.fn().mockResolvedValue([]), removeEntity: vi.fn().mockResolvedValue([]) } as unknown as AdapterManager;
    const base = new EntityService(scopedRepository({ global: new InMemoryEntityRepository() }).scoped, new FixedClock(new Date('2026-04-26T10:00:00.000Z')), adapterManager);
    return new SkillService(base, samePluginNames('skill', 'tdd'));
  };

  it('lists an own skill beside plugin skills of the same name', async () => {
    const service = withPlugins();
    await service.save({ skill: own(), isCreate: true });
    const list = await service.list();
    expect(list.map((e) => e.name)).toEqual(['tdd', 'tdd', 'tdd']);
    expect(list.map((e) => (e.source.kind === 'plugin' ? e.source.pluginId : e.source.kind))).toEqual(['workspace', 'a', 'b']);
  });

  it('saves and deletes an own skill whose name a plugin also ships', async () => {
    const service = withPlugins();
    await service.save({ skill: own(), isCreate: true });
    await expect(service.save({ skill: own() })).resolves.toBeDefined();
    await expect(service.delete({ id: skillId('tdd'), removeSymlinks: true })).resolves.toMatchObject({ ok: true });
  });

  it('still rejects deleting a name that only a plugin has', async () => {
    await expect(withPlugins().delete({ id: skillId('tdd'), removeSymlinks: true })).rejects.toMatchObject({ kind: 'validation' });
  });
});

describe('SkillService.copyFromPlugin', () => {
  const md = (name: string): string => `---\nname: ${name}\ndescription: From the plugin\n---\n\nPlugin body.\n`;

  const setupPlugin = async (failOn: ConstructorParameters<typeof InMemoryFileSystem>[0] = []) => {
    const fs = new InMemoryFileSystem(failOn);
    await fs.mkdir('/kit/skills/tdd/references', { recursive: true });
    await fs.writeFile('/kit/skills/tdd/SKILL.md', md('tdd'));
    await fs.writeFile('/kit/skills/tdd/references/a.md', 'extra');
    await fs.mkdir('/kit/commands', { recursive: true });
    await fs.writeFile('/kit/commands/ship.md', 'Ship it.\n');
    const ref = (type: 'skill' | 'command', name: string) => ({ type, name, pluginId: 'kit', dir: '/kit', provenance: 'workspace-managed' as const });
    const provenance = {
      scan: async (scope: string) => (scope === 'personal' ? [ref('skill', 'tdd'), ref('command', 'ship')] : []),
      forScope: async () => new Map(),
    } as unknown as PluginProvenanceService;
    const { service: own, repo } = setup();
    const adapterManager = { syncEntity: vi.fn().mockResolvedValue([]), removeEntity: vi.fn().mockResolvedValue([]) } as unknown as AdapterManager;
    const base = new EntityService(scopedRepository({ global: repo }).scoped, new FixedClock(new Date('2026-04-26T10:00:00.000Z')), adapterManager);
    return { fs, own, service: new SkillService(base, { provenance, fs }) };
  };
  const copy = { pluginId: 'kit', name: 'tdd' };

  it('copies a plugin skill with all its files into Global, keeping a free name', async () => {
    const { fs, service } = await setupPlugin();
    const { skill: copied } = await service.copyFromPlugin(copy);
    expect(copied).toMatchObject({ name: 'tdd', urn: 'urn:skill:tdd', scopes: ['personal'], source: WORKSPACE_SOURCE, content: expect.stringContaining('Plugin body.') });
    expect(copied.file).toBeUndefined();
    expect(await fs.readFile('/in-memory/references/a.md')).toBe('extra');
    expect(await fs.pathExists('/in-memory/SKILL.md')).toBe(false);
  });

  it('appends -copia, then -copia-2, leaving what exists alone', async () => {
    const { own, service } = await setupPlugin();
    await own.save({ skill: skill('tdd'), isCreate: true });
    expect((await service.copyFromPlugin(copy)).skill.name).toBe('tdd-copia');
    expect((await service.copyFromPlugin(copy)).skill.name).toBe('tdd-copia-2');
    expect((await own.get(skillId('tdd'))).content).toBe('b');
  });

  it('copies a plugin command as an explicit-only skill', async () => {
    const { service } = await setupPlugin();
    const { skill: copied } = await service.copyFromPlugin({ pluginId: 'kit', name: 'ship' });
    expect(copied).toMatchObject({ name: 'ship', explicitOnly: true });
    expect(copied.description).not.toBe('');
  });

  it('refuses a folder with a symlink', async () => {
    const { fs, own, service } = await setupPlugin();
    await fs.symlink({ target: '/elsewhere', path: '/kit/skills/tdd/references/link' });
    await expect(service.copyFromPlugin(copy)).rejects.toMatchObject({ kind: 'validation' });
    expect(await own.list()).toEqual([]);
  });

  it('removes the partial copy when a file fails', async () => {
    const { own, service } = await setupPlugin([{ op: 'copyFile', path: '/in-memory/references/a.md', code: 'EACCES' }]);
    await expect(service.copyFromPlugin(copy)).rejects.toMatchObject({ code: 'EACCES' });
    expect(await own.list()).toEqual([]);
  });

  it('says when the plugin item is not there', async () => {
    const { service } = await setupPlugin();
    await expect(service.copyFromPlugin({ pluginId: 'kit', name: 'nope' })).rejects.toMatchObject({ kind: 'not_found' });
  });
});
