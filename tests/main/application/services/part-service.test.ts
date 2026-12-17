import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PartService } from '../../../../src/main/application/services/part-service.js';
import { FsPartStore } from '../../../../src/main/infrastructure/entity/fs-part-store.js';
import type { Workspace } from '../../../../src/shared/workspace.js';

let home: string;
let globalDataDir: string;
let api: Workspace;
let other: Workspace;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'part-service-'));
  globalDataDir = join(home, '.air-ide');
  api = { id: 'ws-api', name: 'API', rootPath: join(home, 'acme-api'), createdAt: '' };
  other = { id: 'ws-web', name: 'Web', rootPath: join(home, 'acme-web'), createdAt: '' };
  for (const dir of [globalDataDir, api.rootPath, other.rootPath]) await mkdir(dir, { recursive: true });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(home, { recursive: true, force: true });
});

const fileIn = (dataDir: string, name: string): string => join(dataDir, 'instructions', `${name}.md`);
const apiDir = (): string => join(api.rootPath, '.air-ide');
const webDir = (): string => join(other.rootPath, '.air-ide');

async function put(dataDir: string, name: string, content: string): Promise<void> {
  const path = fileIn(dataDir, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, 'utf8');
}
const read = (dataDir: string, name: string): Promise<string> => readFile(fileIn(dataDir, name), 'utf8');

const link = (name: string, scope: 'local' | 'global' = 'local'): string =>
  `[${name}](${scope === 'local' ? '' : '~/'}.air-ide/instructions/${name}.md)`;

function service(args: { workspace?: Workspace | null; registered?: Workspace[]; store?: FsPartStore } = {}): PartService {
  const workspace = args.workspace === undefined ? api : args.workspace;
  const registered = args.registered ?? [api, other];
  return new PartService({
    store: args.store ?? new FsPartStore(),
    registry: { load: async () => ({ schemaVersion: 2, workspaces: registered, activeWorkspaceId: workspace?.id ?? null }) },
    instructions: {
      list: async () => [
        { urn: 'urn:instruction:default', scopes: ['personal'] },
        { urn: 'urn:instruction:acme-api', scopes: ['workspace'] },
      ],
    },
    homedir: home,
    globalDataDir,
    workspace,
  });
}

const personalLevel = { scope: 'personal' } as const;
const workspaceLevel = { scope: 'workspace' } as const;

describe('PartService.list', () => {
  it('lists parts of every open level, in the order the owner mentions them, unmentioned last', async () => {
    await put(apiDir(), 'instructions', `Read ${link('zeta')}\nRead ${link('beta')}\n`);
    for (const name of ['alpha', 'beta', 'zeta']) await put(apiDir(), name, `# ${name}\n`);
    await put(globalDataDir, 'commits', '# Commits\n');
    const parts = await service().list();
    expect(parts.map((p) => [p.level.scope, p.name, p.order])).toEqual([
      ['personal', 'commits', null],
      ['workspace', 'zeta', 0],
      ['workspace', 'beta', 1],
      ['workspace', 'alpha', null],
    ]);
    expect(parts[0]).toMatchObject({ target: '~/.air-ide/instructions/commits.md', ownerUrn: 'urn:instruction:default' });
    expect(parts[1]).toMatchObject({ target: '.air-ide/instructions/zeta.md', ownerUrn: 'urn:instruction:acme-api', content: '# zeta\n' });
  });

  it('counts closed workspaces in usedByOthers and excludes the owner', async () => {
    await put(globalDataDir, 'instructions', `Read ${link('commits', 'global')}\n`);
    await put(globalDataDir, 'commits', '# Commits\n');
    await put(apiDir(), 'instructions', `Read ${link('commits', 'global')}\n`);
    await put(webDir(), 'instructions', `Read ${link('commits', 'global')}\n`);
    const [commits] = await service({ workspace: null }).list();
    expect(commits!.usedByOthers).toBe(2);
  });

  it('counts a part that links to another part as a user', async () => {
    await put(apiDir(), 'a', `Read ${link('b')}\n`);
    await put(apiDir(), 'b', '# b\n');
    expect((await service().list()).find((p) => p.name === 'b')!.usedByOthers).toBe(1);
  });

  it('still resolves when a registered workspace folder is gone', async () => {
    await put(apiDir(), 'a', '# a\n');
    const gone: Workspace = { id: 'ws-gone', name: 'Gone', rootPath: join(home, 'gone'), createdAt: '' };
    expect((await service({ registered: [api, gone] }).list()).map((p) => p.name)).toEqual(['a']);
  });
});

describe('PartService.save', () => {
  it('refuses an invalid name, a reserved name, and an existing name when isCreate', async () => {
    await put(apiDir(), 'a', '# a\n');
    const save = (name: string) => service().save({ level: workspaceLevel, owner: { kind: 'instruction' }, name, content: 'x', isCreate: true });
    await expect(save('Not Valid')).rejects.toMatchObject({ kind: 'validation' });
    await expect(save('../up')).rejects.toMatchObject({ kind: 'validation' });
    await expect(save('instructions')).rejects.toMatchObject({ kind: 'validation' });
    await expect(save('a')).rejects.toMatchObject({ kind: 'validation', details: { reason: 'name-taken' } });
  });

  it('saves a new part and edits one an agent named off the slug rule', async () => {
    const created = await service().save({ level: workspaceLevel, owner: { kind: 'instruction' }, name: 'testes', content: '# T\n', isCreate: true });
    expect(created).toMatchObject({ name: 'testes', content: '# T\n', target: '.air-ide/instructions/testes.md' });
    await put(apiDir(), 'Meus Testes', 'old\n');
    await service().save({ level: workspaceLevel, owner: { kind: 'instruction' }, name: 'Meus Testes', content: 'new\n', isCreate: false });
    expect(await read(apiDir(), 'Meus Testes')).toBe('new\n');
  });

  it('refuses a workspace part at Início', async () => {
    await expect(
      service({ workspace: null }).save({ level: workspaceLevel, owner: { kind: 'instruction' }, name: 'a', content: '', isCreate: true }),
    ).rejects.toMatchObject({ kind: 'validation' });
  });
});

describe('PartService.rename', () => {
  it('rewrites the owner, other parts, and closed workspaces with updateLinks', async () => {
    await put(globalDataDir, 'commits', '# Commits\n');
    await put(globalDataDir, 'instructions', `Read ${link('commits', 'global')}\n`);
    await put(globalDataDir, 'other', `See ${link('commits', 'global')}\n`);
    await put(webDir(), 'instructions', `Read ${link('commits', 'global')}\n`);

    expect(await service().usage({ level: personalLevel, owner: { kind: 'instruction' }, name: 'commits' })).toEqual({
      users: [
        { label: 'Instruções', place: 'Global' },
        { label: 'other', place: 'Global' },
        { label: 'Instruções', place: 'acme-web' },
      ],
      unreachable: [],
    });
    const result = await service().rename({ level: personalLevel, owner: { kind: 'instruction' }, name: 'commits', newName: 'git', updateLinks: true });

    expect(result).toMatchObject({ updated: 3, unreachable: [], part: { name: 'git' } });
    const expected = '[git](~/.air-ide/instructions/git.md)';
    expect(await read(globalDataDir, 'instructions')).toBe(`Read ${expected}\n`);
    expect(await read(globalDataDir, 'other')).toBe(`See ${expected}\n`);
    expect(await read(webDir(), 'instructions')).toBe(`Read ${expected}\n`);
  });

  it('moves only the file without updateLinks', async () => {
    await put(apiDir(), 'a', '# a\n');
    await put(apiDir(), 'instructions', `Read ${link('a')}\n`);
    const result = await service().rename({ level: workspaceLevel, owner: { kind: 'instruction' }, name: 'a', newName: 'b', updateLinks: false });
    expect(result.updated).toBe(0);
    expect(await read(apiDir(), 'b')).toBe('# a\n');
    expect(await read(apiDir(), 'instructions')).toBe(`Read ${link('a')}\n`);
  });

  it("leaves links to Global's testes alone when renaming the folder's testes", async () => {
    await put(apiDir(), 'testes', '# folder\n');
    await put(globalDataDir, 'testes', '# global\n');
    await put(apiDir(), 'instructions', `Read ${link('testes')} and ${link('testes', 'global')}\n`);
    await service().rename({ level: workspaceLevel, owner: { kind: 'instruction' }, name: 'testes', newName: 'unit', updateLinks: true });
    expect(await read(apiDir(), 'instructions')).toBe(`Read ${link('unit')} and ${link('testes', 'global')}\n`);
  });

  it('fails with name-taken and changes nothing', async () => {
    await put(apiDir(), 'a', '# a\n');
    await put(apiDir(), 'b', '# b\n');
    await expect(
      service().rename({ level: workspaceLevel, owner: { kind: 'instruction' }, name: 'a', newName: 'b', updateLinks: true }),
    ).rejects.toMatchObject({ kind: 'validation', details: { reason: 'name-taken' } });
    expect([await read(apiDir(), 'a'), await read(apiDir(), 'b')]).toEqual(['# a\n', '# b\n']);
  });

  it('restores every text already written when one write fails', async () => {
    await put(globalDataDir, 'commits', '# Commits\n');
    const text = `Read ${link('commits', 'global')}\n`;
    await put(globalDataDir, 'instructions', text);
    await put(webDir(), 'instructions', text);
    const store = new FsPartStore();
    const write = store.write.bind(store);
    vi.spyOn(store, 'write').mockImplementation(async (path, content) => {
      if (path.startsWith(webDir())) throw new Error('disk full');
      await write(path, content);
    });

    await expect(
      service({ store }).rename({ level: personalLevel, owner: { kind: 'instruction' }, name: 'commits', newName: 'git', updateLinks: true }),
    ).rejects.toThrow('disk full');

    expect(await read(globalDataDir, 'instructions')).toBe(text);
    expect(await read(webDir(), 'instructions')).toBe(text);
    expect((await readdir(join(globalDataDir, 'instructions'))).sort()).toEqual(['commits.md', 'instructions.md']);
  });

  it('reports unreachable folders and still succeeds', async () => {
    await put(globalDataDir, 'commits', '# Commits\n');
    const gone: Workspace = { id: 'ws-gone', name: 'Gone', rootPath: join(home, 'gone'), createdAt: '' };
    const result = await service({ registered: [api, gone] }).rename({
      level: personalLevel, owner: { kind: 'instruction' }, name: 'commits', newName: 'git', updateLinks: true,
    });
    expect(result.unreachable).toEqual([gone.rootPath]);
  });
});

describe('PartService.mainPath', () => {
  const main = (dataDir: string): string => fileIn(dataDir, 'instructions');

  it('gives each open level its own file, without creating it', async () => {
    expect(service().mainPath(personalLevel)).toBe(main(globalDataDir));
    expect(service().mainPath(workspaceLevel)).toBe(main(apiDir()));
    await expect(readdir(apiDir())).rejects.toMatchObject({ code: 'ENOENT' });

    const multi: Workspace = { ...api, extraFolders: [other.rootPath] };
    expect(service({ workspace: multi }).mainPath({ scope: 'workspace', folder: other.rootPath })).toBe(main(webDir()));
    expect(service({ workspace: multi }).mainPath(workspaceLevel)).toBe(main(join(home, '.air-ide', 'workspaces', 'ws-api', 'data')));
  });

  it('refuses a level that is not open', () => {
    expect(() => service({ workspace: null }).mainPath(workspaceLevel)).toThrow(expect.objectContaining({ kind: 'validation' }));
  });
});

describe('PartService.delete and brokenReferences', () => {
  it('deletes the file', async () => {
    await put(apiDir(), 'a', '# a\n');
    await service().delete({ level: workspaceLevel, owner: { kind: 'instruction' }, name: 'a' });
    await expect(read(apiDir(), 'a')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it("attributes a part's broken link to its owner instruction", async () => {
    await put(apiDir(), 'instructions', `Read ${link('a')} and ${link('missing-main')}\n`);
    await put(apiDir(), 'a', `Read ${link('gone', 'global')}\n`);
    await put(globalDataDir, 'instructions', '# nothing linked\n');
    expect(await service().brokenReferences()).toEqual({ 'urn:instruction:acme-api': ['missing-main', 'gone'] });
  });
});

describe('PartService — parts of skills and agents', () => {
  const skill = { kind: 'skill', name: 'review' } as const;
  const at = (path: string): string => join(apiDir(), path);
  async function file(path: string, content: string): Promise<void> {
    await mkdir(dirname(at(path)), { recursive: true });
    await writeFile(at(path), content, 'utf8');
  }
  const text = (path: string): Promise<string> => readFile(at(path), 'utf8');

  it('lists each owner’s parts with the link its text holds', async () => {
    await file('skills/review/SKILL.md', 'Read [b](references/b.md)\n');
    await file('skills/review/references/b.md', '# b\n');
    await file('skills/review/a.md', '# a\n');
    await file('agents/architect.md', 'Read [notes](.air-ide/agents/architect/notes.md)\n');
    await file('agents/architect/notes.md', '# notes\n');
    const parts = await service().list();
    expect(parts.map((p) => [p.ownerUrn, p.name, p.target, p.order])).toEqual([
      ['urn:agent:architect', 'notes', '.air-ide/agents/architect/notes.md', 0],
      ['urn:skill:review', 'references/b', 'references/b.md', 0],
      ['urn:skill:review', 'a', 'a.md', null],
    ]);
  });

  it('lists skills and agents as link destinations', async () => {
    await file('skills/review/SKILL.md', '# r\n');
    await file('agents/architect.md', '# a\n');
    expect((await service().customizations()).map((c) => [c.type, c.name, c.target])).toEqual([
      ['skill', 'review', '.air-ide/skills/review/SKILL.md'],
      ['agent', 'architect', '.air-ide/agents/architect.md'],
    ]);
  });

  it('creates a skill part in references/ and refuses a path that leaves the owner', async () => {
    const saved = await service().save({ level: workspaceLevel, owner: skill, name: 'references/x', content: 'X', isCreate: true });
    expect(saved.target).toBe('references/x.md');
    expect(await text('skills/review/references/x.md')).toBe('X');
    await expect(
      service().save({ level: workspaceLevel, owner: skill, name: '../x', content: '', isCreate: true }),
    ).rejects.toMatchObject({ kind: 'validation' });
  });

  it('renames a skill part inside its folder and keeps the link relative', async () => {
    await file('skills/review/SKILL.md', 'Read [a](references/a.md)\n');
    await file('skills/review/references/a.md', '# a\n');
    const result = await service().rename({ level: workspaceLevel, owner: skill, name: 'references/a', newName: 'b', updateLinks: true });
    expect(result.part.name).toBe('references/b');
    expect(await text('skills/review/SKILL.md')).toBe('Read [b](references/b.md)\n');
  });

  it('follows a renamed agent: its own part links always, other texts when asked', async () => {
    await file('agents/new.md', 'Read [notes](.air-ide/agents/old/notes.md)\n');
    await file('agents/new/notes.md', '# n\n');
    await file('instructions/instructions.md', 'Read [old](.air-ide/agents/old.md)\n');
    const from = { level: workspaceLevel, kind: 'agent', name: 'old' } as const;
    expect((await service().linkUsage({ from, to: { ...from, name: 'new' } })).users).toEqual([{ label: 'Instruções', place: 'acme-api' }]);

    await service().relink({ from, to: { ...from, name: 'new' }, updateLinks: false });
    expect(await text('agents/new.md')).toBe('Read [notes](.air-ide/agents/new/notes.md)\n');
    expect(await text('instructions/instructions.md')).toContain('agents/old.md');

    await service().relink({ from, to: { ...from, name: 'new' }, updateLinks: true });
    expect(await text('instructions/instructions.md')).toBe('Read [new](.air-ide/agents/new.md)\n');
  });

  it('reports broken links of a skill and an agent under their own urn', async () => {
    await file('skills/review/SKILL.md', 'Read [gone](references/gone.md)\n');
    await file('agents/architect.md', 'Read [nope](.air-ide/skills/nope/SKILL.md)\n');
    expect(await service().brokenReferences()).toEqual({ 'urn:skill:review': ['gone'], 'urn:agent:architect': ['nope'] });
  });
});
