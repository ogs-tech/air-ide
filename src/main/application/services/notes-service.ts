import { dirname, extname, join } from 'node:path';
import type { FileOperationsPort } from '../ports/file-operations-port.js';
import type { ExternalFileService } from './external-file-service.js';
import type { FileBrowserService } from './file-browser-service.js';
import type { FileOperationsService } from './file-operations-service.js';
import { DomainError } from '../../domain/errors.js';
import {
  IMAGE_EXTENSIONS,
  NOTE_ASSETS_DIR,
  drawingSidecar,
  imageProblem,
  isDrawingPath,
  resolveNoteSrc,
  type NoteEntry,
  type NoteKind,
} from '../../../shared/notes.js';
import { BLANK_DRAWING_PNG, BLANK_DRAWING_SVG } from './blank-drawing.js';
import type { TrashResult } from '../../../shared/file-ops.js';

const NOTE_EXTENSIONS: ReadonlySet<string> = new Set(['.md', '.txt']);
const IMAGE_MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

const pad = (n: number): string => String(n).padStart(2, '0');
const drawingNameError = (): DomainError =>
  new DomainError('validation', 'Um desenho precisa terminar em .excalidraw.svg.', { reason: 'drawing-name' });
const reserved = (): DomainError => new DomainError('validation', 'Esse nome é reservado.', { reason: 'reserved' });

export interface NotesServiceDeps {
  /** Absolute notes directory of the active scope; created lazily. */
  rootAbs: string;
  /** Browser rooted at `rootAbs` — owns path containment (`..`, absolute, symlinks). */
  browser: FileBrowserService;
  ops: FileOperationsService;
  external: ExternalFileService;
  fs: FileOperationsPort;
  /** Clock for asset names; defaults to the real one. */
  now?: () => Date;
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
    const atRoot = dir.split('/').every((seg) => seg === '');
    return entries
      .filter((entry) => !(atRoot && entry.name === NOTE_ASSETS_DIR))
      .filter(
        (entry) =>
          entry.kind === 'dir' || NOTE_EXTENSIONS.has(extname(entry.name).toLowerCase()) || isDrawingPath(entry.name),
      )
      .map(({ name, kind }) => ({ name, kind }))
      .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1));
  }

  async create(path: string, kind: NoteKind): Promise<void> {
    const { abs, rel } = await this.deps.browser.locate(path);
    if (rel === '') throw new DomainError('validation', 'Informe um nome.', { reason: 'invalid-name' });
    if (rel === NOTE_ASSETS_DIR) throw reserved();
    if ((await this.deps.fs.stat(abs)) !== null) {
      throw new DomainError('validation', 'Já existe um item com esse nome.', { reason: 'exists' });
    }
    if (kind === 'dir') {
      await this.deps.fs.mkdir(abs, { recursive: true });
      return;
    }
    if (kind === 'drawing') {
      if (!isDrawingPath(path)) throw drawingNameError();
      await this.deps.fs.mkdir(dirname(abs), { recursive: true });
      // PNG first: an SVG is never there without its picture.
      await this.deps.fs.writeAtomic(drawingSidecar(abs), BLANK_DRAWING_PNG);
      await this.deps.fs.writeAtomic(abs, BLANK_DRAWING_SVG);
      return;
    }
    await this.deps.fs.mkdir(dirname(abs), { recursive: true });
    await this.deps.ops.createFile(path);
  }

  async rename(path: string, newName: string): Promise<{ path: string }> {
    if (newName === NOTE_ASSETS_DIR && !path.replace(/^\/+/, '').includes('/')) throw reserved();
    if (!isDrawingPath(path)) return this.deps.ops.rename(path, newName);
    if (!isDrawingPath(newName)) throw drawingNameError();
    const result = await this.deps.ops.rename(path, newName);
    if (result.path === path) return result;
    const from = drawingSidecar((await this.deps.browser.locate(path)).abs);
    const to = drawingSidecar((await this.deps.browser.locate(result.path)).abs);
    if ((await this.deps.fs.stat(from)) === null) return result;
    try {
      await this.deps.fs.rename(from, to);
    } catch (err) {
      // Back to the old name, so the drawing and its picture never part ways.
      await this.deps.fs.rename((await this.deps.browser.locate(result.path)).abs, (await this.deps.browser.locate(path)).abs);
      throw err;
    }
    return result;
  }

  /** A drawing goes with its PNG; the PNG stays if the SVG could not be trashed. */
  async trash(paths: string[]): Promise<TrashResult> {
    const failed: TrashResult['failed'] = [];
    for (const path of paths) {
      const result = await this.deps.ops.trash([path]);
      failed.push(...result.failed);
      if (result.failed.length > 0 || !isDrawingPath(path)) continue;
      const sidecar = drawingSidecar(path);
      const { abs } = await this.deps.browser.locate(sidecar);
      if ((await this.deps.fs.stat(abs)) !== null) failed.push(...(await this.deps.ops.trash([sidecar])).failed);
    }
    return { failed };
  }

  /** Writes a drawing's PNG, then its SVG; fails `not_found` when the drawing is gone, so a late autosave cannot bring it back. */
  async saveDrawing(path: string, svg: string, png: Uint8Array): Promise<void> {
    if (!isDrawingPath(path)) throw drawingNameError();
    const { abs } = await this.deps.browser.locate(path);
    if ((await this.deps.fs.stat(abs))?.kind !== 'file') throw new DomainError('not_found', 'O desenho não existe mais.');
    await this.deps.fs.writeAtomic(drawingSidecar(abs), png);
    await this.deps.fs.writeAtomic(abs, svg);
  }

  async open(path: string): Promise<{ absolutePath: string }> {
    const absolutePath = await this.deps.browser.resolveAbsolutePath(path);
    this.deps.external.grant(absolutePath);
    return { absolutePath };
  }

  /** Stores a pasted or dropped image under `_assets/`; `src` is relative to the note. */
  async saveAsset(notePath: string, mime: string, bytes: Uint8Array): Promise<{ src: string }> {
    const problem = imageProblem(mime, bytes.length);
    if (problem !== null) throw new DomainError('validation', problem, { reason: 'image' });
    await this.deps.browser.locate(notePath);
    const { abs: assetsAbs } = await this.deps.browser.locate(NOTE_ASSETS_DIR);
    await this.deps.fs.mkdir(assetsAbs, { recursive: true });
    const d = (this.deps.now ?? (() => new Date()))();
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const ext = IMAGE_EXTENSIONS[mime];
    for (let n = 1; ; n += 1) {
      const name = `${stamp}-${n}.${ext}`;
      const target = join(assetsAbs, name);
      try {
        await this.deps.fs.createFile(target);
      } catch (err) {
        if ((err as { code?: string }).code === 'EEXIST') continue;
        throw err;
      }
      await this.deps.fs.writeAtomic(target, bytes);
      const up = notePath.split('/').filter((seg) => seg !== '').length - 1;
      return { src: `${'../'.repeat(up)}${NOTE_ASSETS_DIR}/${name}` };
    }
  }

  /** An image a note points at, as a data URL; never outside the notes root. */
  async readAsset(notePath: string, src: string): Promise<{ dataUrl: string }> {
    const resolved = resolveNoteSrc(notePath, src);
    if (resolved === null) throw new DomainError('validation', 'Caminho de imagem inválido.', { reason: 'invalid-src' });
    const mime = IMAGE_MIME_BY_EXTENSION[extname(resolved).toLowerCase()];
    if (mime === undefined) throw new DomainError('validation', 'Esse arquivo não é uma imagem.', { reason: 'not-image' });
    const { abs } = await this.deps.browser.locate(resolved);
    let bytes: Uint8Array;
    try {
      bytes = await this.deps.fs.readBytes(abs);
    } catch (err) {
      if ((err as { code?: string }).code === 'ENOENT') throw new DomainError('not_found', 'Imagem não encontrada.');
      throw err;
    }
    return { dataUrl: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}` };
  }
}
