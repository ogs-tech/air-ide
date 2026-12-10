import type { GitStatus } from '../../shared/git.js';

export interface RepoFocus {
  /** Folder of the repo the footer shows, or null when no folder is a repo. */
  focus: string | null;
  /** Dirty repos beyond `focus`; only counted when the active file did not decide the focus. */
  extraDirty: number;
}

type RepoStatus = Extract<GitStatus, { isRepo: true }>;

const asRepo = (s: GitStatus | undefined): RepoStatus | undefined => (s?.isRepo === true ? s : undefined);
const isDirty = (s: RepoStatus): boolean => s.files.length > 0;

/** Decides which repo the footer shows: the active file's repo, else the first dirty one, else the first repo. `statuses[i]` belongs to `folders[i]`. */
export function pickFocusRepo(input: {
  folders: string[];
  statuses: Array<GitStatus | undefined>;
  activeFolder: string | undefined;
}): RepoFocus {
  const { folders, statuses, activeFolder } = input;
  const repos = folders.flatMap((folder, i) => {
    const status = asRepo(statuses[i]);
    return status === undefined ? [] : [{ folder, dirty: isDirty(status) }];
  });
  if (activeFolder !== undefined && repos.some((r) => r.folder === activeFolder)) {
    return { focus: activeFolder, extraDirty: 0 };
  }
  const dirty = repos.filter((r) => r.dirty);
  const first = dirty[0] ?? repos[0];
  if (first === undefined) return { focus: null, extraDirty: 0 };
  return { focus: first.folder, extraDirty: Math.max(0, dirty.length - (first.dirty ? 1 : 0)) };
}

/** Stable: dirty repos first; everything else (clean, non-repo, pending) keeps its original order. */
export function sortDirtyFirst(folders: string[], statuses: Array<GitStatus | undefined>): string[] {
  const rank = (i: number): number => {
    const s = asRepo(statuses[i]);
    return s !== undefined && isDirty(s) ? 0 : 1;
  };
  return folders
    .map((folder, i) => ({ folder, i }))
    .sort((a, b) => rank(a.i) - rank(b.i) || a.i - b.i)
    .map((x) => x.folder);
}
