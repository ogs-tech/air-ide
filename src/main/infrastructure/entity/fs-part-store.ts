import { randomBytes } from 'node:crypto';
import { access, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  INSTRUCTION_OWNER,
  INSTRUCTIONS_DIR,
  MAIN_INSTRUCTION_FILE,
  OWNER_DIRS,
  SKILL_FILE,
  type PartOwner,
} from '../../../shared/parts.js';
import type { PartDocument, PartStore } from '../../application/ports/part-store.js';

const isEnoent = (err: unknown): boolean => (err as { code?: string } | null)?.code === 'ENOENT';

interface Found {
  owner: PartOwner;
  name: string | null;
  absPath: string;
}

export class FsPartStore implements PartStore {
  async list(dataDir: string): Promise<PartDocument[]> {
    const found = [
      ...(await this.instruction(dataDir)),
      ...(await this.skills(dataDir)),
      ...(await this.agents(dataDir)),
    ];
    found.sort((a, b) => Number(a.name !== null) - Number(b.name !== null));
    return Promise.all(found.map(async (doc) => ({ ...doc, content: await readFile(doc.absPath, 'utf8') })));
  }

  async exists(path: string): Promise<boolean> {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  }

  async write(path: string, content: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const tmp = join(dirname(path), `.${basename(path)}.${randomBytes(8).toString('hex')}.tmp`);
    await writeFile(tmp, content, 'utf8');
    try {
      await rename(tmp, path);
    } catch (err) {
      await unlink(tmp).catch(() => undefined);
      throw err;
    }
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(from, to);
  }

  async remove(path: string): Promise<void> {
    await rm(path, { force: true });
  }

  private async instruction(dataDir: string): Promise<Found[]> {
    const dir = join(dataDir, INSTRUCTIONS_DIR);
    return (await this.markdownIn(dataDir, dir)).map((file) => ({
      owner: INSTRUCTION_OWNER,
      name: file === MAIN_INSTRUCTION_FILE ? null : file.slice(0, -'.md'.length),
      absPath: join(dir, file),
    }));
  }

  private async skills(dataDir: string): Promise<Found[]> {
    const root = join(dataDir, OWNER_DIRS.skill);
    const out: Found[] = [];
    for (const entry of await this.entries(dataDir, root)) {
      if (!entry.isDirectory()) continue;
      const dir = join(root, entry.name);
      const owner: PartOwner = { kind: 'skill', name: entry.name };
      for (const file of await this.markdownUnder(dataDir, dir, '')) {
        out.push({ owner, name: file === SKILL_FILE ? null : file.slice(0, -'.md'.length), absPath: join(dir, file) });
      }
    }
    return out;
  }

  private async agents(dataDir: string): Promise<Found[]> {
    const root = join(dataDir, OWNER_DIRS.agent);
    const out: Found[] = [];
    for (const entry of await this.entries(dataDir, root)) {
      if (entry.isDirectory()) {
        const dir = join(root, entry.name);
        for (const file of await this.markdownIn(dataDir, dir)) {
          out.push({ owner: { kind: 'agent', name: entry.name }, name: file.slice(0, -'.md'.length), absPath: join(dir, file) });
        }
      } else if (entry.name.endsWith('.md')) {
        out.push({ owner: { kind: 'agent', name: entry.name.slice(0, -'.md'.length) }, name: null, absPath: join(root, entry.name) });
      }
    }
    return out;
  }

  /** Visible entries of `dir`, sorted; none when it does not exist. */
  private async entries(dataDir: string, dir: string): Promise<import('node:fs').Dirent[]> {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      return entries
        .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
        .sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch (err) {
      await this.assertFolderExists(dataDir, err);
      return [];
    }
  }

  private async markdownIn(dataDir: string, dir: string): Promise<string[]> {
    return (await this.entries(dataDir, dir)).filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => e.name);
  }

  /** Paths relative to `dir`, subfolders included. */
  private async markdownUnder(dataDir: string, dir: string, prefix: string): Promise<string[]> {
    const out: string[] = [];
    for (const entry of await this.entries(dataDir, join(dir, prefix))) {
      const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) out.push(...(await this.markdownUnder(dataDir, dir, path)));
      else if (entry.isFile() && entry.name.endsWith('.md')) out.push(path);
    }
    return out;
  }

  /** A missing file is fine; a missing folder around the data dir is not. */
  private async assertFolderExists(dataDir: string, err: unknown): Promise<void> {
    if (!isEnoent(err)) throw err;
    await stat(dirname(dataDir));
  }
}
