import { autocompletion } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import { linkCompletionSource } from './completion.js';
import { linkDecorations } from './decoration.js';
import { linkHover } from './hover.js';
import type { LinkContext } from './context.js';
import {
  canReference,
  ownerKey,
  rewriteReferences,
  type LinkEntry,
  type Part,
  type PartLevel,
  type PartOwner,
} from '../../../shared/parts.js';
import type { CompletionSource } from '@codemirror/autocomplete';

export interface PartRenamedEvent {
  /** Id the part had; `part` carries the new one. */
  oldId: string;
  part: Part;
  oldName: string;
  newName: string;
  /** What links to it held and now hold. */
  oldTarget: string;
  newTarget: string;
  level: PartLevel;
  /** `false` after "Só renomear": open drafts keep the old link. */
  updateLinks: boolean;
}

export type PartsRemoved = (part: Part) => boolean;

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
const opened = channel<Part>();
const removed = channel<PartsRemoved>();
const customizationOpened = channel<LinkEntry>();

/** The list renames and deletes parts; open tabs and drafts follow through these. */
export const emitPartRenamed = renamed.emit;
export const onPartRenamed = renamed.subscribe;
export const emitPartsRemoved = removed.emit;
export const onPartsRemoved = removed.subscribe;
/** A link or a tooltip asks for a part's own tab. */
export const openPart = opened.emit;
export const onPartOpenRequest = opened.subscribe;
/** A link to a skill or agent asks for its page. */
export const openCustomization = customizationOpened.emit;
export const onCustomizationOpenRequest = customizationOpened.subscribe;

/** An unsaved text of level `from`, owned by `owner`, with its links following the rename. */
export function rewriteDraft(text: string, from: PartLevel, owner: PartOwner, event: PartRenamedEvent): string {
  if (!event.updateLinks || !canReference(from, event.level)) return text;
  // A skill's or agent's part is linked only by its own texts.
  if (event.part.owner.kind !== 'instruction' && ownerKey(event.part.owner) !== ownerKey(owner)) return text;
  return rewriteReferences(
    text,
    {
      matches: (target) => target.replace(/^\.\//, '') === event.oldTarget,
      newTarget: event.newTarget,
      oldName: event.oldName,
      newName: event.newName,
    },
    { relative: owner.kind === 'skill' },
  );
}

export type { LinkContext } from './context.js';

/** Writing, reading and repairing links to parts in a Markdown editor. */
export function partLinks(links: LinkContext, moreSources: CompletionSource[] = []): Extension[] {
  return [
    // One autocompletion config per editor, so another source of the same text joins this one.
    autocompletion({
      override: [linkCompletionSource(links), ...moreSources],
      icons: false,
      tooltipClass: () => 'cm-instruction-completion',
    }),
    linkDecorations(links),
    linkHover(links),
  ];
}
