import { brand } from '../../shared/brand.js';

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// `<home>/<data dir>/notes/…` (general) or `<home>/<data dir>/workspaces/<id>/notes/…` (a workspace's).
const NOTE_PATH = new RegExp(`/${escapeRegExp(brand.workspaceDirName)}/(?:workspaces/[^/]+/)?notes/(.+)$`);

/** True for a file under the app's private notes dirs — never for a real external file. */
export function isNotePath(absPath: string): boolean {
  return NOTE_PATH.test(absPath);
}

/** The path `notes.*` speaks (relative to the notes root) for a note's absolute path; null when it is not a note. */
export function notePathOf(absPath: string): string | null {
  return NOTE_PATH.exec(absPath)?.[1] ?? null;
}
