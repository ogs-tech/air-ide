import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { INSTRUCTIONS_DIR, MAIN_INSTRUCTION_FILE } from '../../../shared/instruction-parts.js';
import type { InstructionPartFile, InstructionPartStore } from '../../application/ports/instruction-part-store.js';

const isEnoent = (err: unknown): boolean => (err as { code?: string } | null)?.code === 'ENOENT';

export class FsInstructionPartStore implements InstructionPartStore {
  async list(dataDir: string): Promise<InstructionPartFile[]> {
    const dir = join(dataDir, INSTRUCTIONS_DIR);
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      await this.assertFolderExists(dataDir, err);
      return [];
    }
    const files = entries
      .filter((e) => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.') && e.name !== MAIN_INSTRUCTION_FILE)
      .map((e) => e.name)
      .sort();
    return Promise.all(
      files.map(async (file) => {
        const absPath = join(dir, file);
        return { name: file.slice(0, -'.md'.length), content: await readFile(absPath, 'utf8'), absPath };
      }),
    );
  }

  async readMain(dataDir: string): Promise<string | null> {
    try {
      return await readFile(join(dataDir, INSTRUCTIONS_DIR, MAIN_INSTRUCTION_FILE), 'utf8');
    } catch (err) {
      await this.assertFolderExists(dataDir, err);
      return null;
    }
  }

  async write(dataDir: string, file: string, content: string): Promise<void> {
    const path = join(dataDir, INSTRUCTIONS_DIR, file);
    await mkdir(dirname(path), { recursive: true });
    const tmp = join(dirname(path), `.${file}.${randomBytes(8).toString('hex')}.tmp`);
    await writeFile(tmp, content, 'utf8');
    try {
      await rename(tmp, path);
    } catch (err) {
      await unlink(tmp).catch(() => undefined);
      throw err;
    }
  }

  async rename(dataDir: string, from: string, to: string): Promise<void> {
    const dir = join(dataDir, INSTRUCTIONS_DIR);
    await rename(join(dir, `${from}.md`), join(dir, `${to}.md`));
  }

  async remove(dataDir: string, name: string): Promise<void> {
    await rm(join(dataDir, INSTRUCTIONS_DIR, `${name}.md`), { force: true });
  }

  /** A missing file is fine; a missing folder around the data dir is not. */
  private async assertFolderExists(dataDir: string, err: unknown): Promise<void> {
    if (!isEnoent(err)) throw err;
    await stat(dirname(dataDir));
  }
}
