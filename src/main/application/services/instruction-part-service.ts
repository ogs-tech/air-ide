import { basename, dirname, join } from 'node:path';
import { projectWorkspacePath, workspaceHomePath } from '../../../shared/brand-paths.js';
import type { Entity } from '../../../shared/entity.js';
import {
  findReferences,
  INSTRUCTIONS_DIR,
  isValidPartName,
  linkTarget,
  MAIN_INSTRUCTION_FILE,
  partId,
  resolveTarget,
  rewriteReferences,
  type InstructionPart,
  type PartLevel,
  type PartUsage,
  type PartUser,
} from '../../../shared/instruction-parts.js';
import { folderAliases, workspaceFolders, type Workspace } from '../../../shared/workspace.js';
import { DomainError } from '../../domain/errors.js';
import type { InstructionPartFile, InstructionPartStore } from '../ports/instruction-part-store.js';
import type { WorkspaceRegistry } from '../ports/workspace-registry.js';

export interface InstructionPartServiceDeps {
  store: InstructionPartStore;
  registry: Pick<WorkspaceRegistry, 'load'>;
  /** The instructions the app has loaded, to name each level's owner. */
  instructions: { list(): Promise<Array<Pick<Entity, 'urn' | 'scopes' | 'folder'>>> };
  homedir: string;
  globalDataDir: string;
  workspace: Workspace | null;
}

/** One data dir with instructions. */
interface Level {
  level: PartLevel;
  dataDir: string;
  /** The folder relative links resolve against; `null` for Global and the shared set. */
  root: string | null;
  place: string;
}

/** A level as read from disk. */
interface Scanned extends Level {
  main: string | null;
  parts: InstructionPartFile[];
}

/** A main instruction or a part, as a text that may hold references. */
interface Document {
  level: Scanned;
  /** `null` for the main instruction. */
  name: string | null;
  file: string;
  absPath: string;
  content: string;
}

/**
 * Parts are plain files beside an instruction: not entities, never synced.
 * Who uses one is read from every registered workspace, since a Global part
 * may be linked from a folder that is not open.
 */
export class InstructionPartService {
  constructor(private readonly deps: InstructionPartServiceDeps) {}

  async list(): Promise<InstructionPart[]> {
    const { scanned } = await this.scanAll();
    const owners = await this.deps.instructions.list();
    const documents = documentsOf(scanned);
    const out: InstructionPart[] = [];
    for (const open of this.openLevels()) {
      const level = scanned.find((s) => s.dataDir === open.dataDir);
      if (level === undefined) continue;
      const parts = level.parts.map((file) => this.toPart(level, file, documents, owners));
      // Mentioned parts in the owner's order, then the rest by name.
      out.push(...parts.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.name.localeCompare(b.name)));
    }
    return out;
  }

  /** Where an open level's main instruction lives, whether or not it has been written. */
  mainPath(level: PartLevel): string {
    return join(this.openLevel(level).dataDir, INSTRUCTIONS_DIR, MAIN_INSTRUCTION_FILE);
  }

  async save(input: { level: PartLevel; name: string; content: string; isCreate: boolean }): Promise<InstructionPart> {
    const level = this.openLevel(input.level);
    const existing = (await this.deps.store.list(level.dataDir)).some((p) => p.name === input.name);
    if (input.isCreate || !existing) assertValidName(input.name);
    if (input.isCreate && existing) throw nameTaken(input.name);
    await this.deps.store.write(level.dataDir, `${input.name}.md`, input.content);
    return this.find(input.level, input.name);
  }

  async usage(input: { level: PartLevel; name: string }): Promise<PartUsage> {
    const { scanned, unreachable } = await this.scanAll();
    const part = join(this.openLevel(input.level).dataDir, INSTRUCTIONS_DIR, `${input.name}.md`);
    const users: PartUser[] = documentsOf(scanned)
      .filter((doc) => doc.absPath !== part && this.references(doc, part))
      .map((doc) => ({ label: doc.name ?? 'Instruções', place: doc.level.place }));
    return { users, unreachable };
  }

  async rename(input: { level: PartLevel; name: string; newName: string; updateLinks: boolean }): Promise<{
    part: InstructionPart;
    updated: number;
    unreachable: string[];
  }> {
    const { level: target, name, newName, updateLinks } = input;
    const level = this.openLevel(target);
    const parts = await this.deps.store.list(level.dataDir);
    const part = parts.find((p) => p.name === name);
    if (part === undefined) throw new DomainError('not_found', `Part not found: ${name}`);
    if (newName === name) return { part: await this.find(target, name), updated: 0, unreachable: [] };
    assertValidName(newName);
    if (parts.some((p) => p.name === newName)) throw nameTaken(newName);

    const { scanned, unreachable } = await this.scanAll();
    const newPath = join(level.dataDir, INSTRUCTIONS_DIR, `${newName}.md`);
    let updated = 0;
    // Every new text is computed before anything on disk changes.
    const changes = (updateLinks ? documentsOf(scanned) : []).flatMap((doc) => {
      const ctx = { folder: doc.level.root, homedir: this.deps.homedir };
      const matches = (link: string): boolean => resolveTarget(link, ctx) === part.absPath;
      const count = findReferences(doc.content).filter((ref) => matches(ref.target)).length;
      if (count === 0) return [];
      updated += count;
      const content = rewriteReferences(doc.content, { matches, newTarget: linkTarget(newPath, ctx), oldName: name, newName });
      return [{ doc, file: doc.absPath === part.absPath ? `${newName}.md` : doc.file, content }];
    });

    await this.deps.store.rename(level.dataDir, name, newName);
    const written: typeof changes = [];
    try {
      for (const change of changes) {
        await this.deps.store.write(change.doc.level.dataDir, change.file, change.content);
        written.push(change);
      }
    } catch (err) {
      for (const change of written.reverse()) {
        await this.deps.store.write(change.doc.level.dataDir, change.file, change.doc.content);
      }
      await this.deps.store.rename(level.dataDir, newName, name);
      throw err;
    }
    return { part: await this.find(target, newName), updated, unreachable };
  }

  async delete(input: { level: PartLevel; name: string }): Promise<void> {
    const level = this.openLevel(input.level);
    const existing = (await this.deps.store.list(level.dataDir)).some((p) => p.name === input.name);
    if (!existing) throw new DomainError('not_found', `Part not found: ${input.name}`);
    await this.deps.store.remove(level.dataDir, input.name);
  }

  /** Owner urn → names of the parts its instruction, or its own parts, point to and that are gone. */
  async brokenReferences(): Promise<Record<string, string[]>> {
    const owners = await this.deps.instructions.list();
    const open = await Promise.all(this.openLevels().map((level) => this.scan(level).catch(() => null)));
    const present = new Map<string, Promise<Set<string>>>();
    const exists = async (path: string): Promise<boolean> => {
      const dataDir = dirname(dirname(path));
      let files = present.get(dataDir);
      if (files === undefined) {
        files = this.deps.store.list(dataDir).then(
          (parts) => new Set(parts.map((p) => p.absPath)),
          () => new Set<string>(),
        );
        present.set(dataDir, files);
      }
      return (await files).has(path);
    };
    const out: Record<string, string[]> = {};
    for (const level of open) {
      if (level === null) continue;
      const owner = ownerOf(level.level, owners);
      if (owner === null) continue;
      for (const doc of documentsOf([level])) {
        for (const ref of findReferences(doc.content)) {
          const path = resolveTarget(ref.target, { folder: level.root, homedir: this.deps.homedir });
          if (path === null || (await exists(path))) continue;
          const missing = basename(path, '.md');
          const names = (out[owner] ??= []);
          if (!names.includes(missing)) names.push(missing);
        }
      }
    }
    return out;
  }

  private toPart(
    level: Scanned,
    file: InstructionPartFile,
    documents: Document[],
    owners: Array<Pick<Entity, 'urn' | 'scopes' | 'folder'>>,
  ): InstructionPart {
    const ctx = { folder: level.root, homedir: this.deps.homedir };
    const mentions = findReferences(level.main ?? '').map((ref) => resolveTarget(ref.target, ctx));
    const order = mentions.indexOf(file.absPath);
    const usedByOthers = documents.filter(
      (doc) =>
        doc.absPath !== file.absPath &&
        !(doc.name === null && doc.level.dataDir === level.dataDir) &&
        this.references(doc, file.absPath),
    ).length;
    return {
      id: partId(level.level, file.name),
      level: level.level,
      name: file.name,
      content: file.content,
      absPath: file.absPath,
      target: linkTarget(file.absPath, ctx),
      ownerUrn: ownerOf(level.level, owners),
      order: order === -1 ? null : order,
      usedByOthers,
    };
  }

  private references(doc: Document, path: string): boolean {
    const ctx = { folder: doc.level.root, homedir: this.deps.homedir };
    return findReferences(doc.content).some((ref) => resolveTarget(ref.target, ctx) === path);
  }

  private async find(level: PartLevel, name: string): Promise<InstructionPart> {
    const id = partId(level, name);
    const part = (await this.list()).find((p) => p.id === id);
    if (part === undefined) throw new DomainError('not_found', `Part not found: ${name}`);
    return part;
  }

  private openLevels(): Level[] {
    const { globalDataDir, workspace } = this.deps;
    const global: Level = { level: { scope: 'personal' }, dataDir: globalDataDir, root: null, place: 'Global' };
    return workspace === null ? [global] : [global, ...this.levelsOf(workspace)];
  }

  private openLevel(wanted: PartLevel): Level {
    const id = partId(wanted, '');
    const level = this.openLevels().find((l) => partId(l.level, '') === id);
    if (level === undefined) throw new DomainError('validation', 'That level is not open');
    return level;
  }

  private levelsOf(workspace: Workspace): Level[] {
    const folders = workspaceFolders(workspace);
    const aliases = folderAliases(workspace);
    const folderLevel = (folder: string): Level => ({
      level: { scope: 'workspace', ...(folders.length > 1 ? { folder } : {}) },
      dataDir: projectWorkspacePath(folder),
      root: folder,
      place: aliases[folder] ?? basename(folder),
    });
    const levels = folders.map(folderLevel);
    if (folders.length === 1) return levels;
    const shared: Level = {
      level: { scope: 'workspace' },
      dataDir: join(workspaceHomePath(this.deps.homedir, workspace.id), 'data'),
      root: null,
      place: workspace.name,
    };
    return [...levels, shared];
  }

  private async scan(level: Level): Promise<Scanned> {
    const [main, parts] = await Promise.all([this.deps.store.readMain(level.dataDir), this.deps.store.list(level.dataDir)]);
    return { ...level, main, parts };
  }

  /** Global, the open workspace and every registered one, each data dir once. */
  private async scanAll(): Promise<{ scanned: Scanned[]; unreachable: string[] }> {
    const registry = await this.deps.registry.load();
    const levels = new Map<string, Level>();
    const all = [...this.openLevels(), ...(registry?.workspaces ?? []).flatMap((w) => this.levelsOf(w))];
    for (const level of all) if (!levels.has(level.dataDir)) levels.set(level.dataDir, level);
    const unreachable: string[] = [];
    const scanned = await Promise.all(
      [...levels.values()].map((level) =>
        this.scan(level).catch(() => {
          unreachable.push(level.root ?? level.dataDir);
          return null;
        }),
      ),
    );
    return { scanned: scanned.filter((s): s is Scanned => s !== null), unreachable };
  }
}

function documentsOf(levels: Scanned[]): Document[] {
  return levels.flatMap((level) => [
    ...(level.main === null
      ? []
      : [
          {
            level,
            name: null,
            file: MAIN_INSTRUCTION_FILE,
            absPath: join(level.dataDir, INSTRUCTIONS_DIR, MAIN_INSTRUCTION_FILE),
            content: level.main,
          },
        ]),
    ...level.parts.map((p) => ({ level, name: p.name, file: `${p.name}.md`, absPath: p.absPath, content: p.content })),
  ]);
}

function ownerOf(level: PartLevel, owners: Array<Pick<Entity, 'urn' | 'scopes' | 'folder'>>): string | null {
  const folder = level.scope === 'workspace' ? level.folder : undefined;
  return owners.find((o) => o.scopes[0] === level.scope && o.folder === folder)?.urn ?? null;
}

function assertValidName(name: string): void {
  if (!isValidPartName(name)) {
    throw new DomainError('validation', `Invalid part name: ${name}`, { reason: 'invalid-name' });
  }
}

function nameTaken(name: string): DomainError {
  return new DomainError('validation', `A part named ${name} already exists`, { reason: 'name-taken' });
}
