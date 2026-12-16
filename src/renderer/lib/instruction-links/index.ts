import { autocompletion } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import { linkCompletionSource } from './completion.js';
import { linkDecorations } from './decoration.js';
import { linkHover } from './hover.js';
import type { LinkContext } from './context.js';
import { canReference, rewriteReferences, type InstructionPart, type PartLevel } from '../../../shared/instruction-parts.js';

export interface PartRenamedEvent {
  /** Id the part had; `part` carries the new one. */
  oldId: string;
  part: InstructionPart;
  oldName: string;
  newName: string;
  /** What links to it held and now hold. */
  oldTarget: string;
  newTarget: string;
  level: PartLevel;
  /** `false` after "Só renomear": open drafts keep the old link. */
  updateLinks: boolean;
}

export type PartsRemoved = (part: InstructionPart) => boolean;

function channel<T>(): { emit: (event: T) => void; subscribe: (listener: (event: T) => void) => () => void } {
  const listeners = new Set<(event: T) => void>();
  return {
    emit: (event) => listeners.forEach((listener) => listener(event)),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const renamed = channel<PartRenamedEvent>();
const opened = channel<InstructionPart>();
const removed = channel<PartsRemoved>();

/** The list renames and deletes parts; open tabs and drafts follow through these. */
export const emitPartRenamed = renamed.emit;
export const onPartRenamed = renamed.subscribe;
export const emitPartsRemoved = removed.emit;
export const onPartsRemoved = removed.subscribe;
/** A link or a tooltip asks for a part's own tab. */
export const openPart = opened.emit;
export const onPartOpenRequest = opened.subscribe;

/** An unsaved text of level `from`, with its links following the rename. */
export function rewriteDraft(text: string, from: PartLevel, event: PartRenamedEvent): string {
  if (!event.updateLinks || !canReference(from, event.level)) return text;
  return rewriteReferences(text, {
    matches: (target) => target.replace(/^\.\//, '') === event.oldTarget,
    newTarget: event.newTarget,
    oldName: event.oldName,
    newName: event.newName,
  });
}

export type { LinkContext } from './context.js';

/** Writing, reading and repairing links to parts in a Markdown editor. */
export function instructionLinks(links: LinkContext): Extension[] {
  return [
    autocompletion({ override: [linkCompletionSource(links)], icons: false, tooltipClass: () => 'cm-instruction-completion' }),
    linkDecorations(links),
    linkHover(links),
  ];
}
