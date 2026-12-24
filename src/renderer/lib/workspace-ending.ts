const counted = (n: number, one: string, many: string): string[] => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);

/** What a change to a workspace's folders would end, or `null` when nothing is running. */
export function endingSummary(sessions: number, terminals: number): string | null {
  const parts = [...counted(sessions, 'sessão', 'sessões'), ...counted(terminals, 'terminal', 'terminais')];
  return parts.length === 0 ? null : `Encerra ${parts.join(' e ')} em execução.`;
}
