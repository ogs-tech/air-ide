import { join } from 'node:path';
import type { FileSystemPort } from '../ports/filesystem-port.js';

/** Copies a folder tree; `skip` leaves out one file of the top folder. */
export async function copyFolder(fs: FileSystemPort, from: string, to: string, skip?: string): Promise<void> {
  await fs.mkdir(to, { recursive: true });
  for (const name of await fs.readdir(from)) {
    if (name === skip) continue;
    const source = join(from, name);
    if ((await fs.lstat(source)).kind === 'directory') await copyFolder(fs, source, join(to, name));
    else await fs.copyFile(source, join(to, name));
  }
}

/** A folder with a link inside cannot be copied faithfully. */
export async function hasSymlink(fs: FileSystemPort, dir: string): Promise<boolean> {
  for (const name of await fs.readdir(dir)) {
    const path = join(dir, name);
    const { kind } = await fs.lstat(path);
    if (kind === 'symlink' || (kind === 'directory' && (await hasSymlink(fs, path)))) return true;
  }
  return false;
}
