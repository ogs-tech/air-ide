import { PartRow } from './PartRow.js';
import { usePersistedFlag } from '../../lib/use-persisted-flag.js';
import type { PartRename } from './use-part-rename.js';
import { partFileName, type Part } from '../../../shared/parts.js';

export interface PartsToggle {
  count: number;
  expanded: boolean;
  onToggle: () => void;
}

interface PartGroupProps {
  parts: readonly Part[];
  /** Depth of the instruction row; its parts sit one level in. */
  depth: number;
  /** Persistence key of the open state. */
  storageKey: string;
  /** Opens the parts regardless of the stored choice (an active search or chip). */
  forceOpen: boolean;
  onOpen: (part: Part) => void;
  rename: PartRename;
  /** Renders the instruction row; `toggle` is absent when there is nothing to fold. */
  children: (toggle: PartsToggle | undefined) => React.ReactNode;
}

/** An instruction row and the parts under it. */
export function PartGroup({ parts, depth, storageKey, forceOpen, onOpen, rename, children }: PartGroupProps): React.ReactElement {
  const [stored, setStored] = usePersistedFlag(storageKey, true);
  const expanded = forceOpen || stored;
  return (
    <>
      {children(parts.length === 0 ? undefined : { count: parts.length, expanded, onToggle: () => setStored(!stored) })}
      {expanded &&
        parts.map((part) => (
          <PartRow
            key={part.id}
            part={part}
            depth={depth + 1}
            onOpen={onOpen}
            rename={rename}
            ambiguous={parts.some((other) => other !== part && partFileName(other.name) === partFileName(part.name))}
          />
        ))}
    </>
  );
}
