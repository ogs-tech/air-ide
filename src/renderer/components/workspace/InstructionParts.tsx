import { InstructionPartRow } from './InstructionPartRow.js';
import { usePersistedFlag } from '../../lib/use-persisted-flag.js';
import type { PartRename } from './use-part-rename.js';
import type { InstructionPart } from '../../../shared/instruction-parts.js';

export interface PartsToggle {
  count: number;
  expanded: boolean;
  onToggle: () => void;
}

interface InstructionPartsProps {
  parts: readonly InstructionPart[];
  /** Depth of the instruction row; its parts sit one level in. */
  depth: number;
  /** Persistence key of the open state. */
  storageKey: string;
  /** Opens the parts regardless of the stored choice (an active search or chip). */
  forceOpen: boolean;
  onOpen: (part: InstructionPart) => void;
  rename: PartRename;
  /** Renders the instruction row; `toggle` is absent when there is nothing to fold. */
  children: (toggle: PartsToggle | undefined) => React.ReactNode;
}

/** An instruction row and the parts under it. */
export function InstructionParts({ parts, depth, storageKey, forceOpen, onOpen, rename, children }: InstructionPartsProps): React.ReactElement {
  const [stored, setStored] = usePersistedFlag(storageKey, true);
  const expanded = forceOpen || stored;
  return (
    <>
      {children(parts.length === 0 ? undefined : { count: parts.length, expanded, onToggle: () => setStored(!stored) })}
      {expanded && parts.map((part) => <InstructionPartRow key={part.id} part={part} depth={depth + 1} onOpen={onOpen} rename={rename} />)}
    </>
  );
}
