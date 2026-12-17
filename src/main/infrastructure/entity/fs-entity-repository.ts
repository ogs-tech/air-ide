import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, rmdir, unlink, writeFile, access, cp } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { Entity, EntityKind, Instruction, InstructionSidecar, Scope } from '../../../shared/entity.js';
import { WORKSPACE_SOURCE, parseUrn } from '../../../shared/entity.js';
import { instructionSlug } from '../../../shared/instruction-names.js';
import { MAIN_INSTRUCTION_FILE } from '../../../shared/parts.js';
import type { EntityListQuery, EntityRepository } from '../../application/ports/entity-repository.js';
import { renderEntityFile, parseEntityFile } from '../../application/entity/entity-serializer.js';
import { DomainError } from '../../domain/errors.js';

type WorkspacePathProvider = string | (() => string) | (() => Promise<string>);

type StoredKind = 'skill' | 'agent' | 'instruction' | 'mcp' | 'hook';
const KINDS: StoredKind[] = ['skill', 'agent', 'instruction', 'mcp', 'hook'];
const FOLDER: Record<StoredKind, string> = {
  skill: 'skills',
  agent: 'agents',
  instruction: 'instructions',
  mcp: 'mcps',
  hook: 'hooks',
};
/** `mcp` and `hook` are one JSON file each (`mcps/<name>.json`); skill and agent are `.md`. */
const FILE_EXT: Partial<Record<StoredKind, string>> = { agent: '.md', mcp: '.json', hook: '.json' };
const PERSONAL_INSTRUCTION_NAME = 'default';
const INSTRUCTION_META_FILE = 'meta.json';

function isEnoent(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'ENOENT';
}

/**
 * One data dir's canonical entity files. Each instance holds a single scope —
 * `personal` for Global (`~/.air-ide`), `workspace` for one workspace's
 * `<root>/.air-ide` — and refuses to write any other, a guard against a
 * routing bug in `ScopedEntityRepository` landing a file in the wrong dir.
 */
export class FsEntityRepository implements EntityRepository {
  constructor(
    private readonly workspace: WorkspacePathProvider,
    readonly role: Scope,
    /** The owning workspace, for an instruction written by hand (no `meta.json`). */
    private readonly scopeId?: string,
  ) {}

  private async root(): Promise<string> {
    return typeof this.workspace === 'string' ? this.workspace : this.workspace();
  }

  /** One data dir holds one instruction: its body and its sidecar, beside the parts. */
  private async instructionPaths(): Promise<{ dir: string; body: string; meta: string }> {
    const dir = join(await this.root(), FOLDER.instruction);
    return { dir, body: join(dir, MAIN_INSTRUCTION_FILE), meta: join(dir, INSTRUCTION_META_FILE) };
  }

  private async readInstructionMeta(): Promise<string | null> {
    try {
      return await readFile((await this.instructionPaths()).meta, 'utf8');
    } catch (err) {
      if (isEnoent(err)) return null;
      throw err;
    }
  }

  /** The stored instruction's name, or `null` when the dir holds none. */
  private async instructionName(): Promise<string | null> {
    try {
      await access((await this.instructionPaths()).body);
    } catch (err) {
      if (isEnoent(err)) return null;
      throw err;
    }
    if (this.role === 'personal') return PERSONAL_INSTRUCTION_NAME;
    const named = sidecarName(await this.readInstructionMeta());
    return named ?? instructionSlug(basename(dirname(await this.root())));
  }

  private async fileFor(kind: EntityKind, name: string): Promise<string> {
    const root = await this.root();
    if (kind === 'skill') return join(root, FOLDER.skill, name, 'SKILL.md');
    if (kind === 'agent') return join(root, FOLDER.agent, `${name}.md`);
    if (kind === 'mcp' || kind === 'hook') return join(root, FOLDER[kind], `${name}.json`);
    if (kind === 'instruction') return (await this.instructionPaths()).body;
    throw new DomainError('validation', `Unsupported entity kind for storage: ${kind}`);
  }

  async list(query?: EntityListQuery): Promise<Entity[]> {
    const kinds = query?.kind ? [query.kind] : KINDS;
    const out: Entity[] = [];
    for (const kind of kinds) {
      if (!KINDS.includes(kind)) continue;
      out.push(...(await this.listByKind(kind)));
    }
    // A file of the other scope (e.g. a pre-migration leftover) is not this
    // repository's to serve — same reason `save` refuses to write one.
    return out.filter((entity) => entity.scopes[0] === this.role);
  }

  private async listByKind(kind: StoredKind): Promise<Entity[]> {
    if (kind === 'instruction') return this.listInstructions();
    const dir = join(await this.root(), FOLDER[kind]);
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (isEnoent(err)) return [];
      throw err;
    }
    const out: Entity[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      let name: string | undefined;
      if (kind === 'skill') {
        if (entry.isDirectory()) name = entry.name;
      } else {
        const ext = FILE_EXT[kind] ?? '.md';
        if (entry.isFile() && entry.name.endsWith(ext)) name = entry.name.slice(0, -ext.length);
      }
      if (name === undefined) continue;
      try {
        const raw = await readFile(await this.fileFor(kind, name), 'utf8');
        out.push(parseEntityFile({ kind, name, raw, source: WORKSPACE_SOURCE }));
      } catch {
        // A single malformed file (e.g. broken YAML frontmatter from an edit
        // made outside the app, such as a Claude session editing an entity's
        // canonical source directly) must not take down the whole list — skip
        // it, same tolerance `listInstructions` already gives a malformed
        // project instruction dir.
        continue;
      }
    }
    return out;
  }

  private async listInstructions(): Promise<Entity[]> {
    const name = await this.instructionName();
    if (name === null) return [];
    return [await this.get(`urn:instruction:${name}`)];
  }

  async get(urn: string): Promise<Entity> {
    const { kind, name } = parseUrn(urn);
    if (kind === 'instruction') return this.getInstruction(name, urn);
    const path = await this.fileFor(kind, name);
    try {
      const raw = await readFile(path, 'utf8');
      return parseEntityFile({ kind, name, raw, source: WORKSPACE_SOURCE });
    } catch (err) {
      if (isEnoent(err)) throw new DomainError('not_found', `Entity not found: ${urn}`);
      throw err;
    }
  }

  private async getInstruction(name: string, urn: string): Promise<Entity> {
    const notFound = new DomainError('not_found', `Entity not found: ${urn}`);
    let raw: string;
    try {
      raw = await readFile((await this.instructionPaths()).body, 'utf8');
    } catch (err) {
      if (isEnoent(err)) throw notFound;
      throw err;
    }
    const meta = await this.readInstructionMeta();
    const sidecar = this.role === 'personal' ? personalSidecar(meta) : this.workspaceSidecar(meta, urn);
    if ((await this.instructionName()) !== name) throw notFound;
    return parseEntityFile({ kind: 'instruction', name, raw, source: WORKSPACE_SOURCE, instructionSidecar: sidecar });
  }

  private workspaceSidecar(meta: string | null, urn: string): InstructionSidecar {
    const sidecar: InstructionSidecar =
      meta === null
        ? { description: '', version: '0.0.0', createdAt: '', updatedAt: '', scope: 'workspace' }
        : parseSidecar(meta, urn);
    return sidecar.scopeId === undefined && this.scopeId !== undefined ? { ...sidecar, scopeId: this.scopeId } : sidecar;
  }

  async save(entity: Entity): Promise<Entity> {
    if (entity.scopes[0] !== this.role) {
      throw new DomainError(
        'internal',
        `FsEntityRepository(${this.role}) refused to store ${entity.urn || entity.name} with scope '${String(entity.scopes[0])}'`,
      );
    }
    if (entity.kind === 'instruction') return this.saveInstruction(entity as Instruction);
    const path = await this.fileFor(entity.kind, entity.name);
    const dir = dirname(path);
    await mkdir(dir, { recursive: true });
    const content = renderEntityFile(entity);
    await writeFileAtomic(path, content);
    return entity;
  }

  private async saveInstruction(entity: Instruction): Promise<Instruction> {
    const stored = await this.instructionName();
    if (stored !== null && stored !== entity.name) {
      throw new DomainError('validation', `This folder already has an instruction: ${stored}`);
    }
    const paths = await this.instructionPaths();
    await mkdir(paths.dir, { recursive: true });
    await writeFileAtomic(paths.body, renderEntityFile(entity));
    if (entity.scopes[0] === 'personal') {
      // `{ "enabled": false }` while disabled; absent = enabled.
      if (entity.enabled) await rm(paths.meta, { force: true });
      else await writeFileAtomic(paths.meta, `${JSON.stringify({ enabled: false })}\n`);
      return entity;
    }
    const sidecar: InstructionSidecar = {
      name: entity.name,
      description: entity.description,
      version: entity.metadata.version,
      ...(entity.metadata.tags !== undefined ? { tags: entity.metadata.tags } : {}),
      createdAt: entity.metadata.createdAt,
      updatedAt: entity.metadata.updatedAt,
      scope: 'workspace',
      ...(entity.scopeId !== undefined ? { scopeId: entity.scopeId } : {}),
      ...(entity.enabled ? {} : { enabled: false as const }),
    };
    await writeFileAtomic(paths.meta, `${JSON.stringify(sidecar, null, 2)}\n`);
    return entity;
  }

  /** Removes the instruction with its parts; anything that is not Markdown stays. */
  private async deleteInstruction(name: string, urn: string): Promise<void> {
    if ((await this.instructionName()) !== name) throw new DomainError('not_found', `Entity not found: ${urn}`);
    const paths = await this.instructionPaths();
    for (const file of await readdir(paths.dir)) {
      if (file.endsWith('.md') || file === INSTRUCTION_META_FILE) await rm(join(paths.dir, file), { force: true });
    }
    if ((await readdir(paths.dir)).length === 0) await rmdir(paths.dir);
  }

  async delete(urn: string): Promise<void> {
    const { kind, name } = parseUrn(urn);
    const root = await this.root();
    if (kind === 'skill') {
      const dir = join(root, FOLDER.skill, name);
      try {
        await access(dir);
      } catch (err) {
        if (isEnoent(err)) throw new DomainError('not_found', `Entity not found: ${urn}`);
        throw err;
      }
      await rm(dir, { recursive: true, force: true });
      return;
    }
    if (kind === 'instruction') return this.deleteInstruction(name, urn);
    try {
      await unlink(await this.fileFor(kind, name));
    } catch (err) {
      if (isEnoent(err)) throw new DomainError('not_found', `Entity not found: ${urn}`);
      throw err;
    }
    if (kind === 'agent') await rm(join(root, FOLDER.agent, name), { recursive: true, force: true });
  }

  async assetsPath(urn: string): Promise<string | null> {
    const dir = await this.assetsDir(urn);
    if (dir === null) return null;
    try {
      await access(dir);
      return dir;
    } catch (err) {
      if (isEnoent(err)) return null;
      throw err;
    }
  }

  async copyAssets(from: string, urn: string): Promise<void> {
    const to = await this.assetsDir(urn);
    if (to === null || to === from) return;
    await cp(from, to, { recursive: true, filter: (source) => source !== join(from, 'SKILL.md') });
  }

  private async assetsDir(urn: string): Promise<string | null> {
    const { kind, name } = parseUrn(urn);
    if (kind !== 'skill' && kind !== 'agent') return null;
    return join(await this.root(), FOLDER[kind], name);
  }

  async filePath(urn: string): Promise<string> {
    const { kind, name } = parseUrn(urn);
    await this.get(urn);
    return this.fileFor(kind, name);
  }

  async exists(urn: string): Promise<boolean> {
    const { kind, name } = parseUrn(urn);
    if (kind === 'instruction') return (await this.instructionName()) === name;
    try {
      await access(await this.fileFor(kind, name));
      return true;
    } catch (err) {
      if (!isEnoent(err)) throw err;
      return false;
    }
  }
}

/** The personal sidecar only carries the disabled flag; an unreadable one means enabled. */
function personalSidecar(meta: string | null): InstructionSidecar {
  const disabled = readObject(meta)?.['enabled'] === false;
  return { description: '', version: '0.0.0', createdAt: '', updatedAt: '', ...(disabled ? { enabled: false as const } : {}) };
}

function sidecarName(meta: string | null): string | null {
  const name = readObject(meta)?.['name'];
  return typeof name === 'string' && name !== '' ? name : null;
}

function readObject(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function writeFileAtomic(path: string, content: string): Promise<void> {
  const tmp = join(dirname(path), `.${basename(path)}.${randomBytes(8).toString('hex')}.tmp`);
  await writeFile(tmp, content, 'utf8');
  try {
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

function parseSidecar(raw: string, urn: string): InstructionSidecar {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new DomainError('validation', `Invalid meta.json for ${urn}: not valid JSON`);
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new DomainError('validation', `Invalid meta.json for ${urn}: expected object`);
  }
  const obj = parsed as Record<string, unknown>;
  const str = (key: string, def = ''): string =>
    typeof obj[key] === 'string' ? (obj[key] as string) : def;
  const scopeRaw = obj['scope'];
  const sidecar: InstructionSidecar = {
    ...(typeof obj['name'] === 'string' ? { name: obj['name'] } : {}),
    description: str('description'),
    version: str('version', '0.0.0'),
    createdAt: str('createdAt'),
    updatedAt: str('updatedAt'),
    ...(Array.isArray(obj['tags']) ? { tags: obj['tags'] as string[] } : {}),
    ...(scopeRaw === 'workspace' ? { scope: scopeRaw } : {}),
    ...(typeof obj['scopeId'] === 'string' ? { scopeId: obj['scopeId'] } : {}),
    ...(obj['enabled'] === false ? { enabled: false as const } : {}),
  };
  return sidecar;
}
