/** One row of the Notas tree (`notes.list`); `name` is the bare file or folder name. */
export interface NoteEntry {
  name: string;
  kind: 'file' | 'dir';
}

/** What `notes.create` accepts: a note, a folder or a drawing. */
export type NoteKind = 'file' | 'dir' | 'drawing';

/** A drawing is an SVG with its scene embedded; a PNG with the same stem sits next to it. */
export const DRAWING_EXTENSION = '.excalidraw.svg';
const SIDECAR_EXTENSION = '.excalidraw.png';

export function isDrawingPath(path: string): boolean {
  return path.toLowerCase().endsWith(DRAWING_EXTENSION);
}

/** `x.excalidraw.svg` → `x.excalidraw.png`. */
export function drawingSidecar(path: string): string {
  return `${path.slice(0, path.length - DRAWING_EXTENSION.length)}${SIDECAR_EXTENSION}`;
}

/** Hidden folder at the notes root holding pasted and dropped images. */
export const NOTE_ASSETS_DIR = '_assets';
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** image/png → png, image/jpeg → jpg, image/gif → gif, image/webp → webp */
export const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

/** pt-BR reason an image cannot be saved, or null. */
export function imageProblem(mime: string, size: number): string | null {
  if (!Object.hasOwn(IMAGE_EXTENSIONS, mime)) return 'Formato de imagem não suportado. Use PNG, JPG, GIF ou WebP.';
  if (size > MAX_IMAGE_BYTES) return 'Imagem maior que 10 MB.';
  return null;
}

/** Root-relative path `src` points at from the note; null for a scheme, an absolute path, or one leaving the root. */
export function resolveNoteSrc(notePath: string, src: string): string | null {
  if (src === '' || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('/') || src.startsWith('\\')) return null;
  const out = notePath.split('/').filter((seg) => seg !== '');
  out.pop();
  for (const seg of src.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else {
      out.push(seg);
    }
  }
  return out.length === 0 ? null : out.join('/');
}
