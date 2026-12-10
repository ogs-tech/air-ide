/**
 * The branch held by strictly more than half of a workspace's git repos, else `undefined`.
 * One entry per repo (callers drop non-repos; detached HEAD is passed as `'HEAD'`).
 * `undefined` entries count toward the total but never toward a branch.
 */
export function sharedBranch(branches: ReadonlyArray<string | undefined>): string | undefined {
  const counts = new Map<string, number>();
  for (const branch of branches) {
    if (branch !== undefined) counts.set(branch, (counts.get(branch) ?? 0) + 1);
  }
  for (const [branch, count] of counts) {
    if (count * 2 > branches.length) return branch;
  }
  return undefined;
}
