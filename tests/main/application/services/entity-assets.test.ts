import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { EntityService } from '../../../../src/main/application/services/entity-service.js';
import { ScopedEntityRepository } from '../../../../src/main/application/entity/scoped-entity-repository.js';
import { FsEntityRepository } from '../../../../src/main/infrastructure/entity/fs-entity-repository.js';
import type { AdapterManager } from '../../../../src/main/application/services/adapter-manager.js';
import { WORKSPACE_SOURCE, type Agent, type Skill } from '../../../../src/shared/entity.js';

let dir: string;
let service: EntityService;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'entity-assets-'));
  const repo = new ScopedEntityRepository({ repository: new FsEntityRepository(dir, 'personal'), dataDir: dir }, null);
  const adapters = { syncEntity: vi.fn().mockResolvedValue([]), removeEntity: vi.fn().mockResolvedValue([]) };
  service = new EntityService(repo, { now: () => new Date('2026-12-17T00:00:00Z') }, adapters as unknown as AdapterManager);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const meta = { version: '0.1.0', createdAt: '', updatedAt: '' };
const base = { enabled: true, description: 'd', scopes: ['personal' as const], metadata: meta, source: WORKSPACE_SOURCE };
const skill = (name: string, urn = ''): Skill => ({ ...base, urn, kind: 'skill', name, content: '# S\n' });
const agent = (name: string, urn = ''): Agent => ({ ...base, urn, kind: 'agent', name, systemPrompt: '# A\n' }) as Agent;

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content, 'utf8');
}
const read = (path: string): Promise<string> => readFile(join(dir, path), 'utf8');
const missing = (path: string): Promise<void> => expect(stat(join(dir, path))).rejects.toMatchObject({ code: 'ENOENT' });

describe('EntityService — files beside a skill or agent', () => {
  it('keeps every file of a renamed skill', async () => {
    await service.save({ entity: skill('old'), isCreate: true });
    await put('skills/old/references/a.md', 'A');
    await put('skills/old/scripts/run.sh', 'echo');
    await service.save({ entity: skill('new', 'urn:skill:old') });
    expect(await read('skills/new/references/a.md')).toBe('A');
    expect(await read('skills/new/scripts/run.sh')).toBe('echo');
    expect(await read('skills/new/SKILL.md')).toContain('name: new');
    await missing('skills/old');
  });

  it("keeps a renamed agent's parts and deletes them with the agent", async () => {
    await service.save({ entity: agent('old'), isCreate: true });
    await put('agents/old/notes.md', 'N');
    await service.save({ entity: agent('new', 'urn:agent:old') });
    expect(await read('agents/new/notes.md')).toBe('N');
    await missing('agents/old');
    await service.delete({ urn: 'urn:agent:new', removeSymlinks: false });
    await missing('agents/new');
  });
});
