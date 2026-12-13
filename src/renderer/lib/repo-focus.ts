import type { GitStatus } from '../../shared/git.js';

export interface RepoFocus {
  /** Folder of the repo in focus, or null when nothing is pinned and no folder is (yet) a repo. */
  focus: string | null;
  /** Repos with local changes other than `focus`. */
  extraDirty: number;
}

type RepoStatus = Extract<GitStatus, { isRepo: true }>;

const asRepo = (s: GitStatus | undefined): RepoStatus | undefined => (s?.isRepo === true ? s : undefined);
const isDirty = (s: RepoStatus): boolean => s.files.length > 0;

/**
 * Decides which repo the Git view and the footer show: the folder the user pinned, else the first dirty repo,
 * else the first repo. A pin on a folder that left the workspace is ignored. `statuses[i]` belongs to `folders[i]`.
 */
export function pickFocusRepo(input: {
  folders: string[];
  statuses: Array<GitStatus | undefined>;
  pinned: string | null;
}): RepoFocus {
  const { folders, statuses, pinned } = input;
  const repos = folders.flatMap((folder, i) => {
    const status = asRepo(statuses[i]);
    return status === undefined ? [] : [{ folder, dirty: isDirty(status) }];
  });
  const dirty = repos.filter((r) => r.dirty);
  const focus = pinned !== null && folders.includes(pinned) ? pinned : (dirty[0] ?? repos[0])?.folder ?? null;
  return { focus, extraDirty: dirty.filter((r) => r.folder !== focus).length };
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
