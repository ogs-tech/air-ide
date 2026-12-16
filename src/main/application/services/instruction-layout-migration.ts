import { dirname, join, resolve } from 'node:path';
import { isValidPartName, MAIN_INSTRUCTION_FILE, partSlug } from '../../../shared/instruction-parts.js';
import { CURSOR_RULE_MDC_MARKER } from '../entity/cursor-plugin-manifest.js';
import type { ClockPort } from '../ports/clock-port.js';
import type { WritableFileSystemPort } from '../ports/writable-filesystem-port.js';

export interface LayoutMigrationResult {
  migrated: boolean;
  /** Names of the instructions that became parts. */
  demoted: string[];
}

/** An instruction body still in the old layout. `slug` is set for `project/<slug>/`. */
interface OldBody {
  path: string;
  slug?: string;
  name: string;
}

const META_FILE = 'meta.json';
const OLD_PERSONAL_FILE = 'default.md';
const OLD_PERSONAL_META = 'default.meta.json';
const OLD_BODY_FILE = 'INSTRUCTION.md';

/**
 * Moves one data dir to the flat layout: `instructions/instructions.md`, its
 * `meta.json`, and one `.md` per part. One level keeps one instruction, so any
 * other becomes a part of it. Safe to repeat: the main body moves last, and
 * while it has not, the same choices are made again.
 */
export class InstructionLayoutMigration {
  constructor(
    private readonly fs: WritableFileSystemPort,
    private readonly clock: ClockPort,
    private readonly backupRoot: string,
  ) {}

  /** `root` is the folder the level materializes into; `null` for Global. */
  async run({ dataDir, root }: { dataDir: string; root: string | null }): Promise<LayoutMigrationResult> {
    const dir = join(dataDir, 'instructions');
    const main = join(dir, MAIN_INSTRUCTION_FILE);
    const hasMain = await this.fs.pathExists(main);
    const projects = await this.listDir(join(dir, 'project'));
    const bodies = await this.oldBodies(dataDir, projects, hasMain);
    const hasOldMeta = await this.fs.pathExists(join(dir, OLD_PERSONAL_META));
    if (bodies.length === 0 && projects.length === 0 && !hasOldMeta) return { migrated: false, demoted: [] };

    await this.backup(dataDir);
    const chosen = hasMain ? undefined : await this.chooseMain(dir, root, bodies);
    if (chosen !== undefined) await this.writeMeta(dir, chosen);
    const demoted: string[] = [];
    for (const body of bodies) {
      if (body === chosen) continue;
      await this.demote(dir, body);
      demoted.push(body.name);
    }
    if (chosen !== undefined) {
      await this.fs.mkdir(dir, { recursive: true });
      await this.fs.rename(chosen.path, main);
    }
    demoted.push(...(await this.clearLeftovers(dir, demoted, chosen)));
    return { migrated: true, demoted };
  }

  /** A demoted instruction had its own Cursor rule, which no sync would remove. */
  async removeStaleCursorRules(root: string, names: readonly string[]): Promise<void> {
    for (const name of names) {
      const path = join(root, '.cursor', 'rules', `${name}.mdc`);
      if (!(await this.fs.pathExists(path))) continue;
      if ((await this.fs.readFile(path)).includes(CURSOR_RULE_MDC_MARKER)) await this.fs.remove(path);
    }
  }

  /** Once `instructions.md` exists, a `default.md` is just a part with that name. */
  private async oldBodies(dataDir: string, projects: string[], hasMain: boolean): Promise<OldBody[]> {
    const dir = join(dataDir, 'instructions');
    const out: OldBody[] = [];
    for (const slug of projects) {
      const path = join(dir, 'project', slug, OLD_BODY_FILE);
      if (await this.fs.pathExists(path)) out.push({ path, slug, name: slug });
    }
    if (hasMain) return out;
    const personal = join(dir, OLD_PERSONAL_FILE);
    const legacy = join(dataDir, 'global-instructions', OLD_PERSONAL_FILE);
    if (await this.fs.pathExists(personal)) out.push({ path: personal, name: 'default' });
    else if (await this.fs.pathExists(legacy)) out.push({ path: legacy, name: 'default' });
    return out;
  }

  private async chooseMain(dir: string, root: string | null, bodies: OldBody[]): Promise<OldBody | undefined> {
    const personal = bodies.find((b) => b.slug === undefined);
    // Global has a single personal instruction: anything else there is only text to keep.
    if (root === null) return personal;
    const projects = bodies.filter((b) => b.slug !== undefined);
    // An interrupted run already named the one it picked.
    const named = (await this.readMeta(join(dir, META_FILE)))?.['name'];
    const linked = await this.linkTargetOf(join(root, '.claude', 'CLAUDE.md'));
    return projects.find((b) => b.slug === named) ?? projects.find((b) => b.path === linked) ?? projects[0] ?? personal;
  }

  private async linkTargetOf(path: string): Promise<string | null> {
    if ((await this.fs.lstat(path)).kind !== 'symlink') return null;
    return resolve(dirname(path), await this.fs.readlink(path));
  }

  private async writeMeta(dir: string, chosen: OldBody): Promise<void> {
    const meta = join(dir, META_FILE);
    const oldPersonal = join(dir, OLD_PERSONAL_META);
    if (chosen.slug === undefined) {
      if (await this.fs.pathExists(oldPersonal)) await this.fs.rename(oldPersonal, meta);
      return;
    }
    const sidecar = (await this.readMeta(join(dir, 'project', chosen.slug, META_FILE))) ?? {};
    const tmp = join(dir, `.${META_FILE}.tmp`);
    await this.fs.mkdir(dir, { recursive: true });
    await this.fs.writeFile(tmp, `${JSON.stringify({ name: chosen.slug, ...sidecar }, null, 2)}\n`);
    await this.fs.rename(tmp, meta);
  }

  private async demote(dir: string, body: OldBody): Promise<void> {
    const base = partSlug(body.name) || 'parte';
    for (let n = 1; ; n++) {
      const candidate = n === 1 ? base : `${base}-${n}`;
      if (!isValidPartName(candidate)) continue;
      const destination = join(dir, `${candidate}.md`);
      if (destination === body.path) return;
      if (!(await this.fs.pathExists(destination))) {
        await this.fs.rename(body.path, destination);
        return;
      }
      if ((await this.fs.readFile(destination)) === (await this.fs.readFile(body.path))) {
        await this.fs.remove(body.path);
        return;
      }
    }
  }

  /** Removes what is left of the old layout; returns the names an interrupted run had already demoted. */
  private async clearLeftovers(dir: string, demoted: string[], chosen: OldBody | undefined): Promise<string[]> {
    const mainName = (await this.readMeta(join(dir, META_FILE)))?.['name'] ?? chosen?.name;
    const earlier: string[] = [];
    const projectRoot = join(dir, 'project');
    for (const slug of await this.listDir(projectRoot)) {
      const folder = join(projectRoot, slug);
      if (await this.fs.pathExists(join(folder, OLD_BODY_FILE))) continue;
      if (slug !== mainName && !demoted.includes(slug)) earlier.push(slug);
      await this.fs.remove(join(folder, META_FILE));
      if ((await this.listDir(folder)).length === 0) await this.fs.remove(folder);
    }
    if ((await this.fs.pathExists(projectRoot)) && (await this.listDir(projectRoot)).length === 0) {
      await this.fs.remove(projectRoot);
    }
    const oldMeta = join(dir, OLD_PERSONAL_META);
    if (await this.fs.pathExists(oldMeta)) {
      const meta = join(dir, META_FILE);
      if (await this.fs.pathExists(meta)) await this.fs.remove(oldMeta);
      else await this.fs.rename(oldMeta, meta);
    }
    return earlier;
  }

  private async backup(dataDir: string): Promise<void> {
    const stamp = this.clock.now().toISOString().replace(/[:.]/g, '-');
    const level = dataDir.replace(/^\/+/, '').replace(/[^A-Za-z0-9._-]+/g, '_');
    const target = join(this.backupRoot, `instructions-layout-${stamp}`, level);
    for (const sub of ['instructions', 'global-instructions']) {
      const source = join(dataDir, sub);
      if (await this.fs.pathExists(source)) await this.copyTree(source, join(target, sub));
    }
  }

  private async copyTree(source: string, destination: string): Promise<void> {
    if ((await this.fs.lstat(source)).kind !== 'directory') {
      await this.fs.mkdir(dirname(destination), { recursive: true });
      await this.fs.copyFile(source, destination);
      return;
    }
    await this.fs.mkdir(destination, { recursive: true });
    for (const name of await this.fs.readdir(source)) await this.copyTree(join(source, name), join(destination, name));
  }

  private async listDir(path: string): Promise<string[]> {
    if (!(await this.fs.pathExists(path))) return [];
    return (await this.fs.readdir(path)).filter((name) => !name.startsWith('.')).sort();
  }

  private async readMeta(path: string): Promise<Record<string, unknown> | null> {
    if (!(await this.fs.pathExists(path))) return null;
    try {
      const parsed: unknown = JSON.parse(await this.fs.readFile(path));
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
    } catch (err) {
      if (err instanceof SyntaxError) return null;
      throw err;
    }
  }
}
