import type { GitBranch } from '../../../../shared/git.js';

/** Case-insensitive substring match on the branch name, split into the picker's two sections. */
export function filterBranches(
  branches: GitBranch[],
  query: string,
): { local: GitBranch[]; remote: GitBranch[] } {
  const needle = query.trim().toLowerCase();
  const hits = branches.filter((b) => needle === '' || b.name.toLowerCase().includes(needle));
  return {
    local: hits.filter((b) => b.kind === 'local'),
    remote: hits.filter((b) => b.kind === 'remote'),
  };
}

/** The search text can become a new branch: non-empty and not already a local branch. */
export function canCreateFrom(query: string, branches: GitBranch[]): boolean {
  const name = query.trim();
  return name !== '' && !branches.some((b) => b.kind === 'local' && b.name === name);
}

/** What to hand `git switch`: a remote row `origin/x` is switched to as `x` (git creates the tracking branch). */
export function switchTarget(branch: GitBranch): string {
  return branch.kind === 'remote' ? branch.name.slice(branch.name.indexOf('/') + 1) : branch.name;
}

/** Compact pt-BR "há 3 dias" for the tip commit's date; `''` when unknown. */
export function relativeTime(iso: string | null, now: number = Date.now()): string {
  if (iso === null) return '';
  const seconds = Math.max(0, Math.floor((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return 'agora';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
  const months = Math.floor(days / 30);
  if (months < 12) return `há ${months} ${months === 1 ? 'mês' : 'meses'}`;
  const years = Math.floor(months / 12);
  return `há ${years} ${years === 1 ? 'ano' : 'anos'}`;
}
