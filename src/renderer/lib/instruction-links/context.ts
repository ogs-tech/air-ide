import type { InstructionPart } from '../../../shared/instruction-parts.js';

/** What the editor extensions know about the parts. Read on demand, so the extension array stays stable. */
export interface LinkContext {
  /** Referenceable from this text, pending ones included. */
  parts(): readonly InstructionPart[];
  /** Whether a link target has a part behind it. */
  exists(target: string): boolean;
  open(target: string): void;
  /** Whether "Criar parte" may be offered for this name. */
  canCreate(name: string): boolean;
  /** Registers a part on this level, written when the instruction is saved. */
  create(name: string): InstructionPart;
  /** Registers a part holding text moved out of this one. */
  extract(name: string, content: string): InstructionPart;
  /** A broken link: a new empty part at that path. */
  recreate(target: string): void;
  /** Whether the part is still waiting for the instruction to be saved. */
  isPending?(target: string): boolean;
  /** Called when the parts change, so the links are drawn again. */
  onChange?(listener: () => void): () => void;
}
