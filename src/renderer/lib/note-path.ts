import { brand } from '../../shared/brand.js';

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// `<home>/<data dir>/notes/…` (general) or `<home>/<data dir>/workspaces/<id>/notes/…` (a workspace's).
const NOTE_PATH = new RegExp(`/${escapeRegExp(brand.workspaceDirName)}/(?:workspaces/[^/]+/)?notes/`);

/** True for a file under the app's private notes dirs — never for a real external file. */
export function isNotePath(absPath: string): boolean {
  return NOTE_PATH.test(absPath);
}
