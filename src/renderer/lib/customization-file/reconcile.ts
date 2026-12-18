/** Whose text wins when the file behind an open page changes on disk. */
export type Reconciled = { kind: 'unchanged' } | { kind: 'reload'; text: string } | { kind: 'conflict'; disk: string };

export interface ReconcileInput {
  /** The editor's text. */
  mine: string;
  /** Last loaded or saved. */
  base: string;
  /** The last disk text received from the list. */
  seen: string;
  disk: string;
}

export function reconcileWithDisk({ mine, base, seen, disk }: ReconcileInput): Reconciled {
  // Nothing new: the list has not moved, or has just caught up with what this page saved.
  if (disk === seen || disk === base) return { kind: 'unchanged' };
  // Nothing to lose.
  if (mine === base || mine === disk) return { kind: 'reload', text: disk };
  return { kind: 'conflict', disk };
}
