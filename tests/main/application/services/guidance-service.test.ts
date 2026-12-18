import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GuidanceService } from '../../../../src/main/application/services/guidance-service.js';
import { PartService } from '../../../../src/main/application/services/part-service.js';
import { FsPartStore } from '../../../../src/main/infrastructure/entity/fs-part-store.js';
import type { Instruction } from '../../../../src/shared/entity.js';
import { INSTRUCTION_OWNER } from '../../../../src/shared/parts.js';
import type { Workspace } from '../../../../src/shared/workspace.js';

let home: string;
let globalDataDir: string;
let ws: Workspace;
let stored: Instruction[];
let saves: Array<{ instruction: Instruction; isCreate: boolean | undefined; partExisted: boolean }>;
let failSave: boolean;

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false);
const partFile = (dataDir: string, name: string): string => join(dataDir, 'instructions', `${name}.md`);

function instruction(over: Partial<Instruction> = {}): Instruction {
  return {
    urn: 'urn:instruction:default', kind: 'instruction', enabled: true, name: 'default', description: '', scopes: ['personal'],
    metadata: { version: '1.0.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' }, content: '# Regras', ...over,
  } as Instruction;
}

function build(): GuidanceService {
  const parts = new PartService({
    store: new FsPartStore(),
    registry: { load: async () => ({ schemaVersion: 2, workspaces: [ws], activeWorkspaceId: ws.id }) },
    instructions: { list: async () => stored },
    homedir: home,
    globalDataDir,
    workspace: ws,
  });
  return new GuidanceService({
    parts,
    instructions: {
      list: async () => stored,
      save: async ({ instruction: next, isCreate }) => {
        saves.push({ instruction: next, isCreate, partExisted: await exists(partFile(globalDataDir, 'tdd')) });
        if (failSave) throw new Error('disk full');
        stored = [...stored.filter((i) => i.urn !== next.urn), next];
      },
    },
  });
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'guidance-service-'));
  globalDataDir = join(home, '.air-ide');
  ws = { id: 'ws-1', name: 'Acme', rootPath: join(home, 'acme'), createdAt: '' };
  await mkdir(globalDataDir, { recursive: true });
  await mkdir(ws.rootPath, { recursive: true });
  stored = [];
  saves = [];
  failSave = false;
});
afterEach(() => rm(home, { recursive: true, force: true }));

const personal = { scope: 'personal' } as const;
const line = `Ao usar tdd, leia [tdd](~/.air-ide/instructions/tdd.md)`;

describe('GuidanceService.save', () => {
  it('writes the part before it saves the instruction that points at it', async () => {
    stored = [instruction()];
    const part = await build().save({ level: personal, name: 'tdd', content: '# TDD', seed: instruction() });
    expect(part).toMatchObject({ name: 'tdd', content: '# TDD' });
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ isCreate: false, partExisted: true });
    expect(saves[0]!.instruction.content).toBe(`# Regras\n\n${line}\n`);
  });

  it('creates the level\'s instruction from the seed when there is none', async () => {
    await build().save({ level: personal, name: 'tdd', content: '# TDD', seed: instruction({ content: '' }) });
    expect(saves[0]).toMatchObject({ isCreate: true });
    expect(saves[0]!.instruction.content).toBe(`${line}\n`);
  });

  it('deletes the new part when the instruction cannot be saved, and says why', async () => {
    stored = [instruction()];
    failSave = true;
    await expect(build().save({ level: personal, name: 'tdd', content: '# TDD', seed: instruction() })).rejects.toThrow('disk full');
    expect(await exists(partFile(globalDataDir, 'tdd'))).toBe(false);
  });

  it('refuses a name that is already a part, leaving it and the instruction as they were', async () => {
    stored = [instruction()];
    const service = build();
    await service.save({ level: personal, name: 'tdd', content: '# TDD', seed: instruction() });
    saves = [];
    await expect(service.save({ level: personal, name: 'tdd', content: 'other', seed: instruction() })).rejects.toThrow();
    expect(saves).toHaveLength(0);
  });

  it('picks the instruction of the workspace level, not Global\'s', async () => {
    stored = [instruction(), instruction({ urn: 'urn:instruction:acme', name: 'acme', scopes: ['workspace'], scopeId: 'ws-1', content: '# Acme' })];
    await build().save({ level: { scope: 'workspace' }, name: 'tdd', content: '# TDD', seed: instruction() });
    expect(saves[0]!.instruction.name).toBe('acme');
    expect(saves[0]!.instruction.content).toContain('Ao usar tdd, leia [tdd](');
  });
});

describe('GuidanceService.delete', () => {
  it('removes the part and the line the app added', async () => {
    stored = [instruction()];
    const service = build();
    await service.save({ level: personal, name: 'tdd', content: '# TDD', seed: instruction() });
    saves = [];
    await service.delete({ level: personal, owner: INSTRUCTION_OWNER, name: 'tdd' });
    expect(await exists(partFile(globalDataDir, 'tdd'))).toBe(false);
    expect(stored[0]!.content).toBe('# Regras\n');
  });

  it('keeps a line the user has edited, and still removes the part', async () => {
    stored = [instruction({ content: `# Regras\n\nSempre que usar tdd, leia [tdd](~/.air-ide/instructions/tdd.md)\n` })];
    const service = build();
    await mkdir(join(globalDataDir, 'instructions'), { recursive: true });
    await new FsPartStore().write(partFile(globalDataDir, 'tdd'), '# TDD');
    saves = [];
    await service.delete({ level: personal, owner: INSTRUCTION_OWNER, name: 'tdd' });
    expect(await exists(partFile(globalDataDir, 'tdd'))).toBe(false);
    expect(saves).toHaveLength(0);
  });
});
