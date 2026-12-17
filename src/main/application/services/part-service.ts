import { basename, dirname, join, relative } from 'node:path';
import { projectWorkspacePath, workspaceHomePath } from '../../../shared/brand-paths.js';
import type { Entity } from '../../../shared/entity.js';
import {
  findReferences,
  INSTRUCTIONS_DIR,
  isValidPartName,
  levelKey,
  linkTarget,
  MAIN_INSTRUCTION_FILE,
  OWNER_DIRS,
  ownerKey,
  partFileName,
  partId,
  resolveTarget,
  rewriteReferences,
  SKILL_FILE,
  SKILL_PARTS_DIR,
  type LinkEntry,
  type LinkKind,
  type Part,
  type PartLevel,
  type PartOwner,
  type PartUsage,
  type PartUser,
} from '../../../shared/parts.js';
import { folderAliases, workspaceFolders, type Workspace } from '../../../shared/workspace.js';
import { DomainError } from '../../domain/errors.js';
import type { PartDocument, PartStore } from '../ports/part-store.js';
import type { WorkspaceRegistry } from '../ports/workspace-registry.js';

export interface PartServiceDeps {
  store: PartStore;
  registry: Pick<WorkspaceRegistry, 'load'>;
  /** The instructions the app has loaded, to name each level's owner. */
  instructions: { list(): Promise<Array<Pick<Entity, 'urn' | 'scopes' | 'folder'>>> };
  homedir: string;
  globalDataDir: string;
  workspace: Workspace | null;
}

/** One data dir. */
interface Level {
  level: PartLevel;
  dataDir: string;
  /** The folder relative links resolve against; `null` for Global and the shared set. */
  root: string | null;
  place: string;
}

/** A level as read from disk. */
interface Scanned extends Level {
  documents: PartDocument[];
}

/** A text of some level, which may hold references. */
interface Document extends PartDocument {
  level: Scanned;
}

/** Where a part lives: the level, what owns it and its path inside that folder. */
export interface PartRef {
  level: PartLevel;
  owner: PartOwner;
  name: string;
}

/** A skill or agent by where it is stored. */
export interface CustomizationRef {
  level: PartLevel;
  kind: LinkKind;
  name: string;
}

type Instructions = Array<Pick<Entity, 'urn' | 'scopes' | 'folder'>>;

interface Change {
  path: string;
  before: string;
  after: string;
}

/**
 * Parts are plain files beside an instruction, skill or agent: not entities,
 * never synced on their own. Who uses one is read from every registered
 * workspace, since a Global file may be linked from a folder that is not open.
 */
export class PartService {
  constructor(private readonly deps: PartServiceDeps) {}

  async list(): Promise<Part[]> {
    const { scanned } = await this.scanAll();
    const instructions = await this.deps.instructions.list();
    const documents = documentsOf(scanned);
    const out: Part[] = [];
    for (const open of this.openLevels()) {
      const level = scanned.find((s) => s.dataDir === open.dataDir);
      if (level === undefined) continue;
      const parts = level.documents
        .filter((doc): doc is PartDocument & { name: string } => doc.name !== null)
        .map((doc) => this.toPart(level, doc, documents, instructions));
      // Per owner: mentioned parts in the owner's order, then the rest by name.
      out.push(
        ...parts.sort(
          (a, b) =>
            ownerKey(a.owner).localeCompare(ownerKey(b.owner)) ||
            (a.order ?? Infinity) - (b.order ?? Infinity) ||
            a.name.localeCompare(b.name),
        ),
      );
    }
    return out;
  }

  /** The skills and agents of the open levels, as link destinations. */
  async customizations(): Promise<LinkEntry[]> {
    const out: LinkEntry[] = [];
    for (const open of this.openLevels()) {
      const level = await this.scan(open).catch(() => null);
      for (const doc of level?.documents ?? []) {
        if (doc.owner.kind === 'instruction' || doc.name !== null) continue;
        out.push({
          id: `${levelKey(open.level)}:${ownerKey(doc.owner)}`,
          type: doc.owner.kind,
          level: open.level,
          name: doc.owner.name,
          content: doc.content,
          absPath: doc.absPath,
          target: linkTarget(doc.absPath, { folder: open.root, homedir: this.deps.homedir }),
        });
      }
    }
    return out;
  }

  /** Where an open level's main instruction lives, whether or not it has been written. */
  mainPath(level: PartLevel): string {
    return join(this.openLevel(level).dataDir, INSTRUCTIONS_DIR, MAIN_INSTRUCTION_FILE);
  }

  async save(input: PartRef & { content: string; isCreate: boolean }): Promise<Part> {
    const level = this.openLevel(input.level);
    const existing = await this.partDoc(level, input);
    if (input.isCreate && existing !== undefined) throw nameTaken(input.name);
    if (existing === undefined) assertValidName(input.owner, input.name);
    await this.deps.store.write(existing?.absPath ?? this.partPath(level, input.owner, input.name), input.content);
    return this.find(input);
  }

  async usage(input: PartRef): Promise<PartUsage> {
    const { scanned, unreachable } = await this.scanAll();
    const path = this.partPath(this.openLevel(input.level), input.owner, input.name);
    const users = documentsOf(scanned)
      .filter((doc) => doc.absPath !== path && this.references(doc, path))
      .map(userOf);
    return { users, unreachable };
  }

  async rename(input: PartRef & { newName: string; updateLinks: boolean }): Promise<{
    part: Part;
    updated: number;
    unreachable: string[];
  }> {
    const { owner, name, updateLinks } = input;
    const level = this.openLevel(input.level);
    const doc = await this.partDoc(level, input);
    if (doc === undefined) throw new DomainError('not_found', `Part not found: ${name}`);
    // The typed name replaces the file name; the part stays in its folder.
    const newName = name.slice(0, name.length - partFileName(name).length) + input.newName;
    if (newName === name) return { part: await this.find(input), updated: 0, unreachable: [] };
    if (!isValidPartName(input.newName)) throw invalidName(input.newName);
    const newPath = this.partPath(level, owner, newName);
    if (await this.deps.store.exists(newPath)) throw nameTaken(input.newName);

    const { scanned, unreachable } = await this.scanAll();
    let updated = 0;
    // Every new text is computed before anything on disk changes.
    const changes: Change[] = [];
    for (const other of updateLinks ? documentsOf(scanned) : []) {
      const rewritten = this.rewrite(other, (path) => (path === doc.absPath ? newPath : null), {
        oldName: partFileName(name),
        newName: input.newName,
      });
      if (rewritten === null) continue;
      updated += rewritten.count;
      const path = other.absPath === doc.absPath ? newPath : other.absPath;
      changes.push({ path, before: other.content, after: rewritten.content });
    }

    await this.deps.store.rename(doc.absPath, newPath);
    try {
      await this.apply(changes);
    } catch (err) {
      await this.deps.store.rename(newPath, doc.absPath);
      throw err;
    }
    return { part: await this.find({ level: input.level, owner, name: newName }), updated, unreachable };
  }

  async delete(input: PartRef): Promise<void> {
    const doc = await this.partDoc(this.openLevel(input.level), input);
    if (doc === undefined) throw new DomainError('not_found', `Part not found: ${input.name}`);
    await this.deps.store.remove(doc.absPath);
  }

  /** Texts, other than its own, still linking a renamed or moved skill or agent where it was. */
  async linkUsage(input: { from: CustomizationRef; to: CustomizationRef }): Promise<PartUsage> {
    const { scanned, unreachable } = await this.scanAll();
    const files = this.filesOf(input.from);
    const own = this.filesOf(input.to);
    const users = documentsOf(scanned)
      .filter((doc) => !files.owns(doc.absPath) && !own.owns(doc.absPath))
      .filter((doc) =>
        findReferences(doc.content, optionsFor(doc)).some((ref) => this.resolve(doc, ref.target).some(files.owns)),
      )
      .map(userOf);
    return { users, unreachable };
  }

  /**
   * After a skill or agent was renamed or moved: points the links at its new place.
   * Its own files always follow; other texts only with `updateLinks`.
   */
  async relink(input: { from: CustomizationRef; to: CustomizationRef; updateLinks: boolean }): Promise<{ updated: number }> {
    const { scanned } = await this.scanAll();
    const from = this.filesOf(input.from);
    const to = this.filesOf(input.to);
    let updated = 0;
    const changes: Change[] = [];
    for (const doc of documentsOf(scanned)) {
      if (!input.updateLinks && !to.owns(doc.absPath)) continue;
      const rewritten = this.rewrite(doc, (path) => (from.owns(path) ? to.at(from.within(path)) : null), {
        oldName: input.from.name,
        newName: input.to.name,
      });
      if (rewritten === null) continue;
      updated += rewritten.count;
      changes.push({ path: doc.absPath, before: doc.content, after: rewritten.content });
    }
    await this.apply(changes);
    return { updated };
  }

  /** Owner urn → names of what its text, or its parts, point to and is gone. */
  async brokenReferences(): Promise<Record<string, string[]>> {
    const instructions = await this.deps.instructions.list();
    const open = await Promise.all(this.openLevels().map((level) => this.scan(level).catch(() => null)));
    const out: Record<string, string[]> = {};
    for (const level of open) {
      if (level === null) continue;
      for (const doc of documentsOf([level])) {
        const owner = ownerUrnOf(level.level, doc.owner, instructions);
        if (owner === null) continue;
        for (const ref of findReferences(doc.content, optionsFor(doc))) {
          const paths = this.resolve(doc, ref.target);
          if (paths.length === 0 || (await this.anyExists(paths))) continue;
          const file = basename(paths[0]!);
          const missing = file === SKILL_FILE ? basename(dirname(paths[0]!)) : basename(file, '.md');
          const names = (out[owner] ??= []);
          if (!names.includes(missing)) names.push(missing);
        }
      }
    }
    return out;
  }

  private async anyExists(paths: string[]): Promise<boolean> {
    for (const path of paths) if (await this.deps.store.exists(path)) return true;
    return false;
  }

  /** Every place a link of `doc` may mean. A skill's relative link is read from its folder, then from the file's own. */
  private resolve(doc: Document, target: string): string[] {
    const ctx = { folder: doc.level.root, homedir: this.deps.homedir };
    const bases = doc.owner.kind === 'skill' ? [this.skillDir(doc), dirname(doc.absPath)] : [undefined];
    const paths = bases.map((base) => resolveTarget(target, base === undefined ? ctx : { ...ctx, base }));
    return [...new Set(paths.filter((path): path is string => path !== null))];
  }

  private skillDir(doc: Document): string {
    return join(doc.level.dataDir, OWNER_DIRS.skill, doc.owner.kind === 'skill' ? doc.owner.name : '');
  }

  private references(doc: Document, path: string): boolean {
    return findReferences(doc.content, optionsFor(doc)).some((ref) => this.resolve(doc, ref.target).includes(path));
  }

  /** `doc`'s text with every link `move` sends elsewhere rewritten, each in the style it was written; `null` if none. */
  private rewrite(
    doc: Document,
    move: (path: string) => string | null,
    names: { oldName: string; newName: string },
  ): { content: string; count: number } | null {
    const ctx = { folder: doc.level.root, homedir: this.deps.homedir };
    const destination = (target: string): string | null => {
      for (const path of this.resolve(doc, target)) {
        const moved = move(path);
        if (moved === null) continue;
        // A skill's relative link stays relative.
        return resolveTarget(target, ctx) === null && doc.owner.kind === 'skill'
          ? encodeURI(relative(this.skillDir(doc), moved))
          : linkTarget(moved, ctx);
      }
      return null;
    };
    const options = optionsFor(doc);
    const moves = new Map<string, string>();
    let count = 0;
    for (const ref of findReferences(doc.content, options)) {
      const next = destination(ref.target);
      if (next === null || next === ref.target) continue;
      moves.set(ref.target, next);
      count += 1;
    }
    if (count === 0) return null;
    let content = doc.content;
    for (const [target, newTarget] of moves) {
      content = rewriteReferences(content, { matches: (link) => link === target, newTarget, ...names }, options);
    }
    return { content, count };
  }

  private async apply(changes: Change[]): Promise<void> {
    const written: Change[] = [];
    try {
      for (const change of changes) {
        await this.deps.store.write(change.path, change.after);
        written.push(change);
      }
    } catch (err) {
      for (const change of written.reverse()) await this.deps.store.write(change.path, change.before);
      throw err;
    }
  }

  private toPart(
    level: Scanned,
    doc: PartDocument & { name: string },
    documents: Document[],
    instructions: Instructions,
  ): Part {
    const main = documents.find(
      (d) => d.level === level && d.name === null && ownerKey(d.owner) === ownerKey(doc.owner),
    );
    const mentions = main === undefined ? [] : findReferences(main.content, optionsFor(main)).map((ref) => this.resolve(main, ref.target));
    const order = mentions.findIndex((paths) => paths.includes(doc.absPath));
    const usedByOthers = documents.filter(
      (other) => other.absPath !== doc.absPath && other !== main && this.references(other, doc.absPath),
    ).length;
    return {
      id: partId(level.level, doc.name, doc.owner),
      type: 'part',
      level: level.level,
      owner: doc.owner,
      name: doc.name,
      content: doc.content,
      absPath: doc.absPath,
      // A skill links its own files relative to its folder.
      target:
        doc.owner.kind === 'skill'
          ? encodeURI(`${doc.name}.md`)
          : linkTarget(doc.absPath, { folder: level.root, homedir: this.deps.homedir }),
      ownerUrn: ownerUrnOf(level.level, doc.owner, instructions),
      order: order === -1 ? null : order,
      usedByOthers,
    };
  }

  private partPath(level: Level, owner: PartOwner, name: string): string {
    const folder =
      owner.kind === 'instruction' ? INSTRUCTIONS_DIR : join(OWNER_DIRS[owner.kind], owner.name);
    const root = join(level.dataDir, folder);
    const path = join(root, `${name}.md`);
    if (!path.startsWith(`${root}/`) || (owner.kind !== 'instruction' && basename(root) !== owner.name)) {
      throw invalidName(name);
    }
    return path;
  }

  /** The files a skill or agent is made of, whether or not they exist. */
  private filesOf(ref: CustomizationRef): {
    owns: (path: string) => boolean;
    within: (path: string) => string;
    at: (inner: string) => string;
  } {
    const dataDir = this.openLevel(ref.level).dataDir;
    const dir = join(dataDir, OWNER_DIRS[ref.kind], ref.name);
    const agentFile = ref.kind === 'agent' ? `${dir}.md` : null;
    const owns = (path: string): boolean => path === agentFile || path.startsWith(`${dir}/`);
    return {
      owns,
      within: (path) => (path === agentFile ? '' : path.slice(dir.length + 1)),
      at: (inner) => (inner === '' ? `${dir}.md` : join(dir, inner)),
    };
  }

  private async partDoc(level: Level, ref: PartRef): Promise<PartDocument | undefined> {
    const documents = await this.deps.store.list(level.dataDir);
    return documents.find((d) => d.name === ref.name && ownerKey(d.owner) === ownerKey(ref.owner));
  }

  private async find(ref: PartRef): Promise<Part> {
    const id = partId(ref.level, ref.name, ref.owner);
    const part = (await this.list()).find((p) => p.id === id);
    if (part === undefined) throw new DomainError('not_found', `Part not found: ${ref.name}`);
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
    return { ...level, documents: await this.deps.store.list(level.dataDir) };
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
  return levels.flatMap((level) => level.documents.map((doc) => ({ ...doc, level })));
}

const optionsFor = (doc: PartDocument): { relative: boolean } => ({ relative: doc.owner.kind === 'skill' });

function userOf(doc: Document): PartUser {
  const label = doc.name !== null ? partFileName(doc.name) : doc.owner.kind === 'instruction' ? 'Instruções' : doc.owner.name;
  return { label, place: doc.level.place };
}

function ownerUrnOf(level: PartLevel, owner: PartOwner, instructions: Instructions): string | null {
  if (owner.kind !== 'instruction') return `urn:${owner.kind}:${owner.name}`;
  const folder = level.scope === 'workspace' ? level.folder : undefined;
  return instructions.find((o) => o.scopes[0] === level.scope && o.folder === folder)?.urn ?? null;
}

function assertValidName(owner: PartOwner, name: string): void {
  const inner = owner.kind === 'skill' && name.startsWith(`${SKILL_PARTS_DIR}/`) ? name.slice(SKILL_PARTS_DIR.length + 1) : name;
  if (!isValidPartName(inner)) throw invalidName(name);
}

function invalidName(name: string): DomainError {
  return new DomainError('validation', `Invalid part name: ${name}`, { reason: 'invalid-name' });
}

function nameTaken(name: string): DomainError {
  return new DomainError('validation', `A part named ${name} already exists`, { reason: 'name-taken' });
}
