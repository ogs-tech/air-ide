import { dirname, extname } from 'node:path';
import type { FileOperationsPort } from '../ports/file-operations-port.js';
import type { ExternalFileService } from './external-file-service.js';
import type { FileBrowserService } from './file-browser-service.js';
import type { FileOperationsService } from './file-operations-service.js';
import { DomainError } from '../../domain/errors.js';
import type { NoteEntry } from '../../../shared/notes.js';
import type { TrashResult } from '../../../shared/file-ops.js';

const NOTE_EXTENSIONS: ReadonlySet<string> = new Set(['.md', '.txt']);

export interface NotesServiceDeps {
  /** Absolute notes directory of the active scope; created lazily. */
  rootAbs: string;
  /** Browser rooted at `rootAbs` — owns path containment (`..`, absolute, symlinks). */
  browser: FileBrowserService;
  ops: FileOperationsService;
  external: ExternalFileService;
  fs: FileOperationsPort;
}

/**
 * Private Markdown notes of one scope (Início or a workspace), kept outside any
 * repo. A thin layer over the file services rooted at the notes dir: paths are
 * root-relative and `''` is the root. Opening a note grants its absolute path
 * so the renderer can edit it as an external file tab.
 */
export class NotesService {
  constructor(private readonly deps: NotesServiceDeps) {}

  async list(dir: string): Promise<NoteEntry[]> {
    await this.deps.fs.mkdir(this.deps.rootAbs, { recursive: true });
    const entries = await this.deps.browser.listDir(dir);
    return entries
      .filter((entry) => entry.kind === 'dir' || NOTE_EXTENSIONS.has(extname(entry.name).toLowerCase()))
      .map(({ name, kind }) => ({ name, kind }))
      .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1));
  }

  async create(path: string, kind: 'file' | 'dir'): Promise<void> {
    const { abs, rel } = await this.deps.browser.locate(path);
    if (rel === '') throw new DomainError('validation', 'Informe um nome.', { reason: 'invalid-name' });
    if ((await this.deps.fs.stat(abs)) !== null) {
      throw new DomainError('validation', 'Já existe um item com esse nome.', { reason: 'exists' });
    }
    if (kind === 'dir') {
      await this.deps.fs.mkdir(abs, { recursive: true });
      return;
    }
    await this.deps.fs.mkdir(dirname(abs), { recursive: true });
    await this.deps.ops.createFile(path);
  }

  rename(path: string, newName: string): Promise<{ path: string }> {
    return this.deps.ops.rename(path, newName);
  }

  trash(paths: string[]): Promise<TrashResult> {
    return this.deps.ops.trash(paths);
  }

  async open(path: string): Promise<{ absolutePath: string }> {
    const absolutePath = await this.deps.browser.resolveAbsolutePath(path);
    this.deps.external.grant(absolutePath);
    return { absolutePath };
  }
}
