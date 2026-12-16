import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { InstructionLayoutMigration } from '../../../../src/main/application/services/instruction-layout-migration.js';
import { NodeFsAdapter } from '../../../../src/main/infrastructure/filesystem/node-fs-adapter.js';
import { CURSOR_RULE_MDC_MARKER } from '../../../../src/main/application/entity/cursor-plugin-manifest.js';
import { FixedClock } from '../../../../src/main/infrastructure/clock/fixed-clock.js';

let tmp: string;
let root: string;
let dataDir: string;
let backups: string;

beforeEach(async () => {
  tmp = await realpath(await mkdtemp(join(tmpdir(), 'instr-layout-')));
  root = join(tmp, 'acme');
  dataDir = join(root, '.air-ide');
  backups = join(tmp, 'backups');
  await mkdir(dataDir, { recursive: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(tmp, { recursive: true, force: true });
});

const instructions = (path = ''): string => join(dataDir, 'instructions', path);

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, 'utf8');
}

const projectInstruction = async (slug: string, body: string): Promise<void> => {
  await write(instructions(join('project', slug, 'INSTRUCTION.md')), body);
  await write(instructions(join('project', slug, 'meta.json')), JSON.stringify({ description: slug, scope: 'workspace', scopeId: 'ws-1' }));
};

/** Every file under `instructions/`, relative path → content. */
async function tree(dir = instructions()): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else out[relative(dir, path)] = await readFile(path, 'utf8');
    }
  };
  await walk(dir);
  return out;
}

const migration = (fs = new NodeFsAdapter()): InstructionLayoutMigration =>
  new InstructionLayoutMigration(fs, new FixedClock(new Date('2026-12-16T10:00:00.000Z')), backups);

const run = (args: { root?: string | null } = {}) => migration().run({ dataDir, root: args.root === undefined ? root : args.root });

describe('InstructionLayoutMigration', () => {
  it('moves default.md and default.meta.json', async () => {
    await write(instructions('default.md'), '# Global\n');
    await write(instructions('default.meta.json'), '{"enabled":false}');
    expect(await run({ root: null })).toEqual({ migrated: true, demoted: [] });
    expect(await tree()).toEqual({ 'instructions.md': '# Global\n', 'meta.json': '{"enabled":false}' });
  });

  it('moves global-instructions/default.md when there is no default.md', async () => {
    await write(join(dataDir, 'global-instructions', 'default.md'), '# Old global\n');
    await run({ root: null });
    expect(await tree()).toEqual({ 'instructions.md': '# Old global\n' });
  });

  it('moves project/<slug>/INSTRUCTION.md and keeps the slug as name in meta.json', async () => {
    await projectInstruction('acme-api', '# Acme\n');
    await run();
    const files = await tree();
    expect(Object.keys(files).sort()).toEqual(['instructions.md', 'meta.json']);
    expect(files['instructions.md']).toBe('# Acme\n');
    expect(JSON.parse(files['meta.json']!)).toMatchObject({ name: 'acme-api', description: 'acme-api', scopeId: 'ws-1' });
    await expect(readdir(instructions('project'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('makes the one .claude/CLAUDE.md points to the main instruction and the others parts', async () => {
    await projectInstruction('old-rules', '# Old rules\n');
    await projectInstruction('web', '# Web\n');
    await mkdir(join(root, '.claude'), { recursive: true });
    await symlink(instructions(join('project', 'web', 'INSTRUCTION.md')), join(root, '.claude', 'CLAUDE.md'));
    expect(await run()).toEqual({ migrated: true, demoted: ['old-rules'] });
    const files = await tree();
    expect(files['instructions.md']).toBe('# Web\n');
    expect(files['old-rules.md']).toBe('# Old rules\n');
    expect(JSON.parse(files['meta.json']!).name).toBe('web');
  });

  it('makes the first by name the main one when there is no symlink', async () => {
    await projectInstruction('bravo', '# Bravo\n');
    await projectInstruction('alpha', '# Alpha\n');
    expect(await run()).toEqual({ migrated: true, demoted: ['bravo'] });
    expect((await tree())['instructions.md']).toBe('# Alpha\n');
  });

  it('turns a demoted instruction named "instructions" into instructions-2.md', async () => {
    await projectInstruction('alpha', '# Alpha\n');
    await projectInstruction('instructions', '# Named badly\n');
    expect(await run()).toEqual({ migrated: true, demoted: ['instructions'] });
    expect((await tree())['instructions-2.md']).toBe('# Named badly\n');
  });

  it('does not overwrite a part that already has that name', async () => {
    await write(instructions('bravo.md'), '# Kept\n');
    await projectInstruction('alpha', '# Alpha\n');
    await projectInstruction('bravo', '# Bravo\n');
    await run();
    const files = await tree();
    expect([files['bravo.md'], files['bravo-2.md']]).toEqual(['# Kept\n', '# Bravo\n']);
  });

  it('backs up instructions/ before touching it', async () => {
    await projectInstruction('acme', '# Acme\n');
    await run();
    const [stamp] = await readdir(backups);
    const [level] = await readdir(join(backups, stamp!));
    expect(await readFile(join(backups, stamp!, level!, 'instructions', 'project', 'acme', 'INSTRUCTION.md'), 'utf8')).toBe('# Acme\n');
  });

  it('changes nothing the second time', async () => {
    await projectInstruction('acme', '# Acme\n');
    await run();
    const before = await tree();
    expect(await run()).toEqual({ migrated: false, demoted: [] });
    expect(await tree()).toEqual(before);
    expect(await readdir(backups)).toHaveLength(1);
  });

  it('does nothing in a data dir with no instruction', async () => {
    expect(await run()).toEqual({ migrated: false, demoted: [] });
  });

  it('finishes a run interrupted after any single step', async () => {
    const seed = async (): Promise<void> => {
      await rm(dataDir, { recursive: true, force: true });
      await projectInstruction('alpha', '# Alpha\n');
      await projectInstruction('bravo', '# Bravo\n');
    };
    await seed();
    await run();
    const expected = await tree();

    for (const method of ['writeFile', 'rename', 'remove'] as const) {
      for (let failAt = 1; ; failAt++) {
        await seed();
        const fs = new NodeFsAdapter();
        const original = fs[method].bind(fs) as (...args: unknown[]) => Promise<void>;
        let calls = 0;
        let failed = false;
        vi.spyOn(fs, method).mockImplementation(async (...args: unknown[]) => {
          if (++calls === failAt) {
            failed = true;
            throw new Error('died here');
          }
          await original(...args);
        });
        await migration(fs).run({ dataDir, root }).catch(() => undefined);
        if (!failed) break;
        await run();
        expect({ method, failAt, files: await tree() }).toEqual({ method, failAt, files: expected });
      }
    }
  });

  it('removes the Cursor rule of a demoted instruction only when the app owns it', async () => {
    const rules = join(root, '.cursor', 'rules');
    await write(join(rules, 'mine.mdc'), `---\n${CURSOR_RULE_MDC_MARKER}\n---\nbody\n`);
    await write(join(rules, 'theirs.mdc'), '# hand written\n');
    await migration().removeStaleCursorRules(root, ['mine', 'theirs', 'absent']);
    expect(await readdir(rules)).toEqual(['theirs.mdc']);
  });
});
