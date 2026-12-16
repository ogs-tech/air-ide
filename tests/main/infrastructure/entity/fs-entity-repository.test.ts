import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsEntityRepository } from '../../../../src/main/infrastructure/entity/fs-entity-repository.js';
import { WORKSPACE_SOURCE, type Skill, type Agent, type Instruction } from '../../../../src/shared/entity.js';

const meta = { version: '0.1.0', createdAt: '2026-04-26T10:00:00.000Z', updatedAt: '2026-04-26T10:00:00.000Z' };

let ws: string;
beforeEach(async () => { ws = await mkdtemp(join(tmpdir(), 'sde-fs-entity-')); });
afterEach(async () => { await rm(ws, { recursive: true, force: true }); });

describe('FsEntityRepository — skill', () => {
  it('writes SKILL.md under skills/<name>/ and reads it back', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    const skill: Skill = {
      urn: 'urn:skill:demo', kind: 'skill', enabled: true, name: 'demo', description: 'd', scopes: ['personal'],
      metadata: meta, source: WORKSPACE_SOURCE, content: '# Demo\n',
    };
    await repo.save(skill);
    const onDisk = await readFile(join(ws, 'skills', 'demo', 'SKILL.md'), 'utf8');
    expect(onDisk).toContain('name: demo');
    const back = (await repo.get('urn:skill:demo')) as Skill;
    expect(back.content.trim()).toBe('# Demo');
  });

  it('round-trips scopes/scopeId for a workspace-scoped skill through disk', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    const skill: Skill = {
      urn: 'urn:skill:acme', kind: 'skill', enabled: true, name: 'acme', description: 'd', scopes: ['workspace'],
      scopeId: 'ws-1', metadata: meta, source: WORKSPACE_SOURCE, content: '# Acme\n',
    };
    await repo.save(skill);
    const back = (await repo.get('urn:skill:acme')) as Skill;
    expect(back.scopes).toEqual(['workspace']);
    expect(back.scopeId).toBe('ws-1');
  });
});

describe('FsEntityRepository — scope role', () => {
  const skill = (scope: 'personal' | 'workspace'): Skill => ({
    urn: 'urn:skill:demo', kind: 'skill', enabled: true, name: 'demo', description: 'd', scopes: [scope],
    ...(scope === 'workspace' ? { scopeId: 'ws-1' } : {}),
    metadata: meta, source: WORKSPACE_SOURCE, content: '# Demo\n',
  });

  it('refuses to store an entity of the other scope', async () => {
    await expect(new FsEntityRepository(ws, 'personal').save(skill('workspace'))).rejects.toMatchObject({ kind: 'internal' });
    await expect(new FsEntityRepository(ws, 'workspace').save(skill('personal'))).rejects.toMatchObject({ kind: 'internal' });
  });

  it('list leaves out files of the other scope found in its dir', async () => {
    await new FsEntityRepository(ws, 'personal').save(skill('personal'));
    expect(await new FsEntityRepository(ws, 'workspace').list({ kind: 'skill' })).toEqual([]);
  });
});

const personal = (content: string, enabled = true): Instruction => ({
  urn: 'urn:instruction:default', kind: 'instruction', enabled, name: 'default', description: '',
  scopes: ['personal'], metadata: meta, source: WORKSPACE_SOURCE, content,
});

describe('FsEntityRepository — instruction', () => {
  it('stores frontmatter-free markdown at instructions/<name>.md', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    const ins: Instruction = {
      urn: 'urn:instruction:default', kind: 'instruction', enabled: true, name: 'default', description: '',
      scopes: ['personal'], metadata: meta, source: WORKSPACE_SOURCE, content: '# Hi\n',
    };
    await repo.save(ins);
    const onDisk = await readFile(join(ws, 'instructions', 'instructions.md'), 'utf8');
    expect(onDisk.startsWith('---')).toBe(false);
    expect(onDisk).toContain('# Hi');
  });

  it('stores the personal instruction at instructions/instructions.md', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    await repo.save(personal('# Hi\n'));
    expect(await readFile(join(ws, 'instructions', 'instructions.md'), 'utf8')).toBe('# Hi\n');
    expect(await repo.filePath('urn:instruction:default')).toBe(join(ws, 'instructions', 'instructions.md'));
  });
});

describe('FsEntityRepository — list & delete', () => {
  it('lists skills and agents, and get on a missing urn rejects not_found', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    await repo.save({ urn: 'urn:skill:a', kind: 'skill', name: 'a', description: 'd',
      scopes: ['personal'], metadata: meta, source: WORKSPACE_SOURCE, content: 'b' } as Skill);
    expect((await repo.list({ kind: 'skill' })).map((e) => e.name)).toEqual(['a']);
    await repo.delete('urn:skill:a');
    await expect(repo.get('urn:skill:a')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('rejects delete of a missing skill with not_found', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    await expect(repo.delete('urn:skill:missing')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('list skips a skill with malformed frontmatter instead of throwing for the whole kind', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    await repo.save({ urn: 'urn:skill:good', kind: 'skill', name: 'good', description: 'd',
      scopes: ['personal'], metadata: meta, source: WORKSPACE_SOURCE, content: 'b' } as Skill);
    await mkdir(join(ws, 'skills', 'broken'), { recursive: true });
    await writeFile(join(ws, 'skills', 'broken', 'SKILL.md'), '---\nnot: [valid, yaml\n---\nbody\n', 'utf8');
    const list = await repo.list({ kind: 'skill' });
    expect(list.map((e) => e.name)).toEqual(['good']);
  });

  it('list skips an agent with malformed frontmatter instead of throwing for the whole kind', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    await repo.save({ urn: 'urn:agent:good', kind: 'agent', name: 'good', description: 'd',
      scopes: ['personal'], metadata: meta, source: WORKSPACE_SOURCE, systemPrompt: 'b' } as Agent);
    await mkdir(join(ws, 'agents'), { recursive: true });
    await writeFile(join(ws, 'agents', 'broken.md'), '---\nnot: [valid, yaml\n---\nbody\n', 'utf8');
    const list = await repo.list({ kind: 'agent' });
    expect(list.map((e) => e.name)).toEqual(['good']);
  });
});

describe('FsEntityRepository — workspace instruction storage', () => {
  const projectInstruction = (name = 'acme', scopeId = 'ws-1'): Instruction => ({
    urn: `urn:instruction:${name}`,
    kind: 'instruction', enabled: true,
    name,
    description: `${name} rules`,
    scopes: ['workspace'],
    scopeId,
    metadata: meta,
    source: WORKSPACE_SOURCE,
    content: `# ${name}\n\nProject-only rules.\n`,
  });

  it('stores a workspace instruction at instructions/instructions.md with its name in meta.json', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await repo.save(projectInstruction('acme', 'ws-1'));

    const body = await readFile(join(ws, 'instructions', 'instructions.md'), 'utf8');
    expect(body.startsWith('---')).toBe(false);
    expect(body).toContain('Project-only rules.');

    const metaJson = JSON.parse(await readFile(join(ws, 'instructions', 'meta.json'), 'utf8'));
    expect(metaJson).toMatchObject({
      name: 'acme',
      description: 'acme rules',
      version: '0.1.0',
      scope: 'workspace',
      scopeId: 'ws-1',
    });
    expect(metaJson.repoPath).toBeUndefined();
  });

  it('get rehydrates scopeId, description and version from meta.json', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await repo.save(projectInstruction('bravo', 'ws-2'));
    const back = (await repo.get('urn:instruction:bravo')) as Instruction;
    expect(back.name).toBe('bravo');
    expect(back.scopeId).toBe('ws-2');
    expect(back.scopes).toEqual(['workspace']);
    expect(back.description).toBe('bravo rules');
    expect(back.metadata.version).toBe('0.1.0');
    expect(back.content).toContain('Project-only rules.');
  });

  const instructionsFile = (name: string): string => join(ws, 'instructions', name);
  const seed = async (files: Record<string, string>): Promise<void> => {
    await mkdir(join(ws, 'instructions'), { recursive: true });
    for (const [name, content] of Object.entries(files)) await writeFile(instructionsFile(name), content, 'utf8');
  };

  it('reads the URN from meta.json, not from the directory', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await repo.save(projectInstruction('acme-api'));
    expect((await repo.list({ kind: 'instruction' })).map((e) => e.urn)).toEqual(['urn:instruction:acme-api']);
    await expect(repo.get('urn:instruction:other')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(repo.exists('urn:instruction:other')).resolves.toBe(false);
  });

  it('refuses a second instruction in the same data dir', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await repo.save(projectInstruction('acme'));
    await expect(repo.save(projectInstruction('bravo'))).rejects.toMatchObject({ kind: 'validation' });
    expect(await readFile(instructionsFile('instructions.md'), 'utf8')).toContain('# acme');
  });

  it('an instructions.md without meta.json is listed with the fallback name', async () => {
    const dataDir = join(ws, 'Acme API', '.air-ide');
    await mkdir(join(dataDir, 'instructions'), { recursive: true });
    await writeFile(join(dataDir, 'instructions', 'instructions.md'), '# By hand\n', 'utf8');
    const repo = new FsEntityRepository(dataDir, 'workspace', 'ws-1');
    expect(await repo.list({ kind: 'instruction' })).toMatchObject([{ name: 'acme-api', scopeId: 'ws-1' }]);
  });

  it('get rejects a meta.json with no scopeId when the workspace is unknown', async () => {
    await seed({ 'instructions.md': '# x\n', 'meta.json': JSON.stringify({ name: 'legacy', repoPath: '/r' }) });
    await expect(new FsEntityRepository(ws, 'workspace').get('urn:instruction:legacy')).rejects.toThrow(/requires sidecar.scopeId/);
  });

  it('get rejects with validation when meta.json is malformed', async () => {
    await seed({ 'instructions.md': '# body\n', 'meta.json': '{not json' });
    const repo = new FsEntityRepository(ws, 'workspace');
    await expect(repo.get('urn:instruction:acme')).rejects.toMatchObject({ kind: 'validation' });
    await expect(repo.list({ kind: 'instruction' })).rejects.toMatchObject({ kind: 'validation' });
  });

  it('a part is not listed as an entity', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await repo.save(projectInstruction('acme'));
    await writeFile(instructionsFile('testes.md'), '# Testes\n', 'utf8');
    expect((await repo.list({ kind: 'instruction' })).map((e) => e.name)).toEqual(['acme']);
  });

  it('deleting an instruction removes its parts and meta.json', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await repo.save(projectInstruction('acme'));
    await writeFile(instructionsFile('testes.md'), '# Testes\n', 'utf8');
    await repo.delete('urn:instruction:acme');
    await expect(readdir(join(ws, 'instructions'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(repo.exists('urn:instruction:acme')).resolves.toBe(false);
  });

  it('delete keeps a file that is not Markdown', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await repo.save(projectInstruction('acme'));
    await writeFile(instructionsFile('diagram.png'), 'x', 'utf8');
    await repo.delete('urn:instruction:acme');
    expect(await readdir(join(ws, 'instructions'))).toEqual(['diagram.png']);
  });

  it('delete of a missing instruction rejects with not_found', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await expect(repo.delete('urn:instruction:ghost')).rejects.toMatchObject({ kind: 'not_found' });
  });
});

describe('FsEntityRepository — filePath', () => {
  it('resolves a skill urn to its SKILL.md path', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    await repo.save({ urn: 'urn:skill:demo', kind: 'skill', name: 'demo', description: 'd',
      scopes: ['personal'], metadata: meta, source: WORKSPACE_SOURCE, content: '# Demo\n' } as Skill);
    expect(await repo.filePath('urn:skill:demo')).toBe(join(ws, 'skills', 'demo', 'SKILL.md'));
  });

  it('resolves a workspace instruction urn to instructions.md', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    await repo.save({
      urn: 'urn:instruction:acme', kind: 'instruction', name: 'acme', description: 'acme rules',
      scopes: ['workspace'], scopeId: 'ws-1', metadata: meta, source: WORKSPACE_SOURCE, content: '# Acme\n',
    } as Instruction);
    expect(await repo.filePath('urn:instruction:acme')).toBe(join(ws, 'instructions', 'instructions.md'));
  });

  it('rejects with not_found for a urn that does not exist', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    await expect(repo.filePath('urn:skill:missing')).rejects.toMatchObject({ kind: 'not_found' });
  });
});

describe('FsEntityRepository — enabled round-trip', () => {
  const exists = async (path: string): Promise<boolean> => readFile(path, 'utf8').then(() => true, () => false);

  it('round-trips a disabled skill and agent', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    const skill: Skill = {
      urn: 'urn:skill:demo', kind: 'skill', name: 'demo', description: 'd', scopes: ['personal'], enabled: false,
      metadata: meta, source: WORKSPACE_SOURCE, content: '# Demo\n',
    };
    const agent: Agent = {
      urn: 'urn:agent:rev', kind: 'agent', name: 'rev', description: 'r', scopes: ['personal'], enabled: false,
      metadata: meta, source: WORKSPACE_SOURCE, systemPrompt: 'Review.',
    };
    await repo.save(skill);
    await repo.save(agent);
    expect((await repo.get('urn:skill:demo')).enabled).toBe(false);
    expect((await repo.get('urn:agent:rev')).enabled).toBe(false);
    await repo.save({ ...skill, enabled: true });
    expect((await repo.get('urn:skill:demo')).enabled).toBe(true);
  });

  it('stores a workspace instruction flag in meta.json and drops it when re-enabled', async () => {
    const repo = new FsEntityRepository(ws, 'workspace');
    const ins: Instruction = {
      urn: 'urn:instruction:acme', kind: 'instruction', name: 'acme', description: 'a', scopes: ['workspace'],
      scopeId: 'ws-1', enabled: false, metadata: meta, source: WORKSPACE_SOURCE, content: '# Acme\n',
    };
    const metaPath = join(ws, 'instructions', 'meta.json');
    await repo.save(ins);
    expect(JSON.parse(await readFile(metaPath, 'utf8')).enabled).toBe(false);
    expect((await repo.get('urn:instruction:acme')).enabled).toBe(false);
    await repo.save({ ...ins, enabled: true });
    expect(JSON.parse(await readFile(metaPath, 'utf8'))).not.toHaveProperty('enabled');
    expect((await repo.get('urn:instruction:acme')).enabled).toBe(true);
  });

  it('stores the personal instruction flag in meta.json, body untouched', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    const ins: Instruction = {
      urn: 'urn:instruction:default', kind: 'instruction', name: 'default', description: '', scopes: ['personal'],
      enabled: false, metadata: meta, source: WORKSPACE_SOURCE, content: '# Hi\n',
    };
    const sidecar = join(ws, 'instructions', 'meta.json');
    const body = join(ws, 'instructions', 'instructions.md');
    await repo.save(ins);
    expect(JSON.parse(await readFile(sidecar, 'utf8'))).toEqual({ enabled: false });
    expect(await readFile(body, 'utf8')).toBe('# Hi\n');
    expect((await repo.get('urn:instruction:default')).enabled).toBe(false);
    await repo.save({ ...ins, enabled: true });
    expect(await exists(sidecar)).toBe(false);
    expect(await readFile(body, 'utf8')).toBe('# Hi\n');
    expect((await repo.get('urn:instruction:default')).enabled).toBe(true);
  });

  it('deleting the personal instruction removes its sidecar too', async () => {
    const repo = new FsEntityRepository(ws, 'personal');
    await repo.save({
      urn: 'urn:instruction:default', kind: 'instruction', name: 'default', description: '', scopes: ['personal'],
      enabled: false, metadata: meta, source: WORKSPACE_SOURCE, content: '# Hi\n',
    } as Instruction);
    await repo.delete('urn:instruction:default');
    expect(await exists(join(ws, 'instructions', 'meta.json'))).toBe(false);
  });
});
