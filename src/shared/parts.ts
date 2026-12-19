import { brand } from './brand.js';

export const MAIN_INSTRUCTION_FILE = 'instructions.md';
export const INSTRUCTIONS_DIR = 'instructions';

export type PartLevel =
  | { scope: 'personal' }
  /** No `folder` = the workspace's own level. */
  | { scope: 'workspace'; folder?: string };

/** What a part belongs to. A level has one instruction, so it needs no name. */
export type PartOwner = { kind: 'instruction' } | { kind: LinkKind; name: string };
/** The customizations a text can link to, and that hold parts of their own. */
export type LinkKind = 'skill' | 'agent';

export const INSTRUCTION_OWNER: PartOwner = { kind: 'instruction' };
export const SKILL_FILE = 'SKILL.md';
/** Where the app creates a skill's parts, as the Agent Skills layout does. */
export const SKILL_PARTS_DIR = 'references';
export const OWNER_DIRS: Record<LinkKind, string> = { skill: 'skills', agent: 'agents' };

/** Anything a link can point to: a part, or a skill or agent itself. */
export interface LinkEntry {
  id: string;
  type: 'part' | LinkKind;
  level: PartLevel;
  name: string;
  content: string;
  absPath: string;
  /** What a link to it holds. */
  target: string;
}

export interface Part extends LinkEntry {
  type: 'part';
  owner: PartOwner;
  /** Path inside the owner's folder, without `.md`; only a skill's can have `/`. */
  name: string;
  /** The instruction, skill or agent it belongs to. */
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
  /** A skill's folder, for texts inside one: their relative links start there. */
  base?: string;
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_NAME = 64;

export function levelKey(level: PartLevel): string {
  if (level.scope === 'personal') return 'personal';
  return level.folder === undefined ? 'workspace' : `workspace:${level.folder}`;
}

export function ownerKey(owner: PartOwner): string {
  return owner.kind === 'instruction' ? 'instruction' : `${owner.kind}/${owner.name}`;
}

export function partId(level: PartLevel, name: string, owner: PartOwner = INSTRUCTION_OWNER): string {
  const prefix = owner.kind === 'instruction' ? levelKey(level) : `${levelKey(level)}:${ownerKey(owner)}`;
  return `${prefix}:${name}`;
}

/** A part's file name, without its folder. */
export function partFileName(name: string): string {
  return name.slice(name.lastIndexOf('/') + 1);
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
const LINKABLE = [
  `${INSTRUCTIONS_DIR}/[^/]+`,
  'agents/[^/]+(?:/[^/]+)?',
  'skills/[^/]+/.+',
].join('|');
const APP_PATH = new RegExp(`(^|/)${dir}/(?:${LINKABLE})\\.md$`);
const SHARED_APP_PATH = new RegExp(`^~/${dir}/workspaces/[^/]+/data/(?:${LINKABLE})\\.md$`);

/** The file a link target points to, or `null` when it is not a reference to a part, skill or agent. */
export function resolveTarget(target: string, { folder, homedir, base }: TargetContext): string | null {
  let path: string;
  try {
    path = decodeURIComponent(target);
  } catch {
    return null;
  }
  if (path.includes('://') || path.split('/').includes('..')) return null;
  if (APP_PATH.test(path) || SHARED_APP_PATH.test(path)) {
    if (path.endsWith(`/${INSTRUCTIONS_DIR}/${MAIN_INSTRUCTION_FILE}`)) return null;
    if (path.startsWith('~/')) return `${homedir}${path.slice(1)}`;
    if (path.startsWith('/')) return path;
    return folder === null ? null : `${folder}/${path.replace(/^\.\//, '')}`;
  }
  // A skill's own files are linked relative to its folder.
  if (base === undefined || !path.endsWith('.md') || /^[~/#]|^[a-z]+:/i.test(path)) return null;
  return `${base}/${path.replace(/^\.\//, '')}`;
}

export function partLink(name: string, target: string): string {
  return `[${name}](${target})`;
}

/** Fenced blocks and inline code spans, where a link is only an example. */
export function codeRanges(markdown: string): Array<[number, number]> {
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

export interface ReferenceOptions {
  /** The text sits inside a skill, where relative `.md` links are references too. */
  relative?: boolean;
}

export function findReferences(markdown: string, { relative = false }: ReferenceOptions = {}): PartReference[] {
  const context = relative ? { ...ANY_CONTEXT, base: '/skill' } : ANY_CONTEXT;
  const code = codeRanges(markdown);
  const references: PartReference[] = [];
  for (const match of markdown.matchAll(LINK)) {
    const [whole, label = '', target = ''] = match;
    const from = match.index;
    if (markdown[from - 1] === '!' || code.some(([a, b]) => from >= a && from < b)) continue;
    if (resolveTarget(target, context) === null) continue;
    references.push({ label, target, from, to: from + whole.length });
  }
  return references;
}

export function rewriteReferences(
  markdown: string,
  args: { matches: (target: string) => boolean; newTarget: string; oldName: string; newName: string },
  options?: ReferenceOptions,
): string {
  let result = markdown;
  // Back to front, so earlier offsets stay valid.
  for (const ref of findReferences(markdown, options).reverse()) {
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
  /** `Instruções` for a main instruction; the skill's, agent's or part's name otherwise. */
  label: string;
  place: string;
}

export interface PartUsage {
  users: PartUser[];
  /** Folders that could not be read. */
  unreachable: string[];
}
