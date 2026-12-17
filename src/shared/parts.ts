import { brand } from './brand.js';

export const MAIN_INSTRUCTION_FILE = 'instructions.md';
export const INSTRUCTIONS_DIR = 'instructions';

export type PartLevel =
  | { scope: 'personal' }
  /** No `folder` = the workspace's own level. */
  | { scope: 'workspace'; folder?: string };

export interface InstructionPart {
  id: string;
  level: PartLevel;
  /** File name without `.md`. */
  name: string;
  content: string;
  absPath: string;
  /** What a link to it holds. */
  target: string;
  /** The main instruction of its level. */
  ownerUrn: string | null;
  /** Position in the owner's text; `null` = not mentioned. */
  order: number | null;
  /** Instructions and parts that point to it, owner excluded. */
  usedByOthers: number;
}

export interface PartReference {
  label: string;
  target: string;
  /** Offsets of the whole link. */
  from: number;
  to: number;
}

export interface TargetContext {
  folder: string | null;
  homedir: string;
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_NAME = 64;

export function partId(level: PartLevel, name: string): string {
  if (level.scope === 'personal') return `personal:${name}`;
  return level.folder === undefined ? `workspace:${name}` : `workspace:${level.folder}:${name}`;
}

/** `''` when nothing usable is left. */
export function partSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, MAX_NAME)
    .replace(/-+$/, '');
}

export function isValidPartName(name: string): boolean {
  return name.length <= MAX_NAME && name !== INSTRUCTIONS_DIR && NAME_PATTERN.test(name);
}

const encodePath = (path: string): string => encodeURI(path).replace(/\(/g, '%28').replace(/\)/g, '%29');

export function linkTarget(absPath: string, { folder, homedir }: TargetContext): string {
  if (folder !== null && absPath.startsWith(`${folder}/`)) return encodePath(absPath.slice(folder.length + 1));
  if (absPath.startsWith(`${homedir}/`)) return encodePath(`~${absPath.slice(homedir.length)}`);
  return encodePath(absPath);
}

const dir = brand.workspaceDirName.replace(/\./g, '\\.');
const PART_PATH = new RegExp(`(^|/)${dir}/${INSTRUCTIONS_DIR}/[^/]+\\.md$`);
const SHARED_PART_PATH = new RegExp(`^~/${dir}/workspaces/[^/]+/data/${INSTRUCTIONS_DIR}/[^/]+\\.md$`);

/** The part file a link target points to, or `null` when it is not a reference to a part. */
export function resolveTarget(target: string, { folder, homedir }: TargetContext): string | null {
  let path: string;
  try {
    path = decodeURIComponent(target);
  } catch {
    return null;
  }
  if (path.includes('://') || path.split('/').includes('..')) return null;
  if (!PART_PATH.test(path) && !SHARED_PART_PATH.test(path)) return null;
  if (path.endsWith(`/${MAIN_INSTRUCTION_FILE}`)) return null;
  if (path.startsWith('~/')) return `${homedir}${path.slice(1)}`;
  if (path.startsWith('/')) return path;
  return folder === null ? null : `${folder}/${path.replace(/^\.\//, '')}`;
}

export function partLink(name: string, target: string): string {
  return `[${name}](${target})`;
}

/** Fenced blocks and inline code spans, where a link is only an example. */
function codeRanges(markdown: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let fence: { marker: string; from: number } | null = null;
  let paragraph = 0;
  let offset = 0;
  const inlineSpans = (from: number, to: number): void => {
    const runs = [...markdown.slice(from, to).matchAll(/`+/g)];
    for (let open = 0; open < runs.length; open++) {
      const start = runs[open]!;
      const close = runs.findIndex((run, i) => i > open && run[0].length === start[0].length);
      if (close === -1) continue;
      ranges.push([from + start.index, from + runs[close]!.index + start[0].length]);
      open = close;
    }
  };
  for (const line of markdown.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence.marker) && line.trim() === marker) {
        ranges.push([fence.from, offset + line.length]);
        fence = null;
        paragraph = offset + line.length;
      }
    } else if (marker) {
      inlineSpans(paragraph, offset);
      fence = { marker, from: offset };
    } else if (line.trim() === '') {
      inlineSpans(paragraph, offset);
      paragraph = offset;
    }
    offset += line.length + 1;
  }
  if (fence) ranges.push([fence.from, markdown.length]);
  else inlineSpans(paragraph, markdown.length);
  return ranges;
}

const LINK = /\[((?:\\.|[^\]\\\n])*)\]\(([^()\s]*)\)/g;
// Any context works here: the question is only whether the target names a part.
const ANY_CONTEXT: TargetContext = { folder: '/folder', homedir: '/home' };

export function findReferences(markdown: string): PartReference[] {
  const code = codeRanges(markdown);
  const references: PartReference[] = [];
  for (const match of markdown.matchAll(LINK)) {
    const [whole, label = '', target = ''] = match;
    const from = match.index;
    if (markdown[from - 1] === '!' || code.some(([a, b]) => from >= a && from < b)) continue;
    if (resolveTarget(target, ANY_CONTEXT) === null) continue;
    references.push({ label, target, from, to: from + whole.length });
  }
  return references;
}

export function rewriteReferences(
  markdown: string,
  args: { matches: (target: string) => boolean; newTarget: string; oldName: string; newName: string },
): string {
  let result = markdown;
  // Back to front, so earlier offsets stay valid.
  for (const ref of findReferences(markdown).reverse()) {
    if (!args.matches(ref.target)) continue;
    const label = ref.label === args.oldName ? args.newName : ref.label;
    result = result.slice(0, ref.from) + partLink(label, args.newTarget) + result.slice(ref.to);
  }
  return result;
}

/** A part can be referenced from its own level or a level below it: folder → workspace → Global. */
export function canReference(from: PartLevel, to: PartLevel): boolean {
  if (to.scope === 'personal') return true;
  if (from.scope === 'personal') return false;
  return to.folder === undefined || to.folder === from.folder;
}

export interface PartUser {
  /** `Instruções` for a main instruction, the part's name otherwise. */
  label: string;
  place: string;
}

export interface PartUsage {
  users: PartUser[];
  /** Folders that could not be read. */
  unreachable: string[];
}
