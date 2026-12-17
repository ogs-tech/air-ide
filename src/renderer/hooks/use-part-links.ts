import { useEffect, useState } from 'react';
import type { CompletionSource } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import { useLinkedCustomizations, useParts } from './use-parts.js';
import { useInvalidateInstructions } from './use-instructions.js';
import { useActiveWorkspace } from './use-workspaces.js';
import { folderRoutingFor } from './use-folder-routing.js';
import { callIpc } from '../lib/ipc.js';
import { openCustomization, openPart, partLinks, type LinkContext } from '../lib/part-links/index.js';
import { extractPart } from '../lib/part-links/extract.js';
import {
  canReference,
  findReferences,
  levelKey,
  ownerKey,
  partFileName,
  partId,
  SKILL_PARTS_DIR,
  type LinkEntry,
  type Part,
  type PartLevel,
  type PartOwner,
} from '../../shared/parts.js';
import type { Workspace } from '../../shared/workspace.js';

interface Options {
  /** Level of the text being edited. */
  level: PartLevel;
  /** What it belongs to. */
  owner: PartOwner;
  /** The part being edited, which cannot link itself. */
  selfId?: string;
  /** An owner's own text only: a part created here is written when it is saved. */
  canCreate: boolean;
  /** Other completion sources of the same editor. */
  moreSources?: CompletionSource[];
  onError: (message: string) => void;
}

export interface PartLinks {
  /** Stable for the life of the page. */
  extensions: Extension[];
  /** Writes the parts created here that `text` still links to; throws when one cannot be written. */
  savePending(text: string): Promise<void>;
  /** Whether a part created here is still waiting, so a save without one stays in the same tick. */
  hasPending(): boolean;
}

const normalize = (target: string): string => target.replace(/^\.\//, '');

function targetFor(level: PartLevel, owner: PartOwner, name: string, sharedWorkspaceId: string | undefined): string {
  if (owner.kind === 'skill') return `${name}.md`;
  const folder = owner.kind === 'agent' ? `agents/${owner.name}` : 'instructions';
  if (level.scope === 'personal') return `~/.air-ide/${folder}/${name}.md`;
  if (level.folder === undefined && sharedWorkspaceId !== undefined) {
    return `~/.air-ide/workspaces/${sharedWorkspaceId}/data/${folder}/${name}.md`;
  }
  return `.air-ide/${folder}/${name}.md`;
}

/** Where a broken instruction link says its part was. */
function levelOf(target: string, current: PartLevel): PartLevel {
  if (target.startsWith('~/.air-ide/instructions/')) return { scope: 'personal' };
  if (target.startsWith('~/')) return { scope: 'workspace' };
  return current;
}

const CUSTOMIZATION_TARGET = /\.air-ide\/(?:.*\/data\/)?(?:skills\/[^/]+\/SKILL\.md|agents\/[^/]+\.md)$/;

interface Inputs {
  options: Options;
  parts: Part[] | undefined;
  customizations: LinkEntry[] | undefined;
  workspace: Workspace | null | undefined;
  invalidate: () => Promise<void>;
}

/** What one editor knows about the parts, and the parts created in it that are not on disk yet. */
class LinkStore implements LinkContext {
  readonly api: PartLinks;
  private inputs: Inputs;
  private readonly pending = new Map<string, Part>();
  private readonly listeners = new Set<() => void>();

  constructor(inputs: Inputs) {
    this.inputs = inputs;
    const sources = inputs.options.moreSources ?? [];
    // Parts have no parts: only an owner's own text can move text out of itself.
    const extensions =
      inputs.options.selfId === undefined ? [...partLinks(this, sources), extractPart(this)] : partLinks(this, sources);
    this.api = { extensions, savePending: (text) => this.savePending(text), hasPending: () => this.pending.size > 0 };
  }

  update(next: Inputs): void {
    const changed = next.parts !== this.inputs.parts || next.customizations !== this.inputs.customizations;
    this.inputs = next;
    if (changed) this.listeners.forEach((listener) => listener());
  }

  get relative(): boolean {
    return this.inputs.options.owner.kind === 'skill';
  }

  /** Its own parts, then the skills and agents it can point to. */
  parts(): LinkEntry[] {
    const { options, parts, customizations } = this.inputs;
    const owner = ownerKey(options.owner);
    const own = [...(parts ?? []), ...this.pending.values()].filter(
      (part) =>
        part.id !== options.selfId &&
        ownerKey(part.owner) === owner &&
        (options.owner.kind === 'instruction'
          ? canReference(options.level, part.level)
          : levelKey(part.level) === levelKey(options.level)),
    );
    const others = (customizations ?? []).filter(
      (entry) =>
        canReference(options.level, entry.level) &&
        !(`${entry.type}/${entry.name}` === owner && levelKey(entry.level) === levelKey(options.level)),
    );
    return [...own, ...others].sort((a, b) => Number(a.level.scope === 'personal') - Number(b.level.scope === 'personal'));
  }

  private find(target: string): LinkEntry | undefined {
    const wanted = normalize(target);
    const entries = this.parts();
    const found = entries.find((entry) => entry.target === wanted);
    if (found !== undefined || !this.relative) return found;
    // Inside a subfolder of a skill, a sibling may be linked by its bare name.
    const self = this.inputs.parts?.find((part) => part.id === this.inputs.options.selfId);
    const dir = self?.name.slice(0, self.name.length - partFileName(self.name).length) ?? '';
    return entries.find((entry) => entry.target === `${dir}${wanted}`);
  }

  /** Until the parts are read, nothing is called broken. */
  exists(target: string): boolean {
    const loading = this.inputs.parts === undefined || this.inputs.customizations === undefined;
    return loading || this.find(target) !== undefined;
  }

  isPending(target: string): boolean {
    return this.pending.has(this.find(target)?.id ?? '');
  }

  open(target: string): void {
    const entry = this.find(target);
    if (entry === undefined) return;
    if (entry.type === 'part') openPart(entry as Part);
    else openCustomization(entry);
  }

  canExtract(): boolean {
    return this.inputs.options.canCreate;
  }

  private inOwner(name: string): string {
    return this.inputs.options.owner.kind === 'skill' ? `${SKILL_PARTS_DIR}/${name}` : name;
  }

  canCreate(name: string): boolean {
    const { canCreate, level, owner } = this.inputs.options;
    const id = partId(level, this.inOwner(name), owner);
    return canCreate && !this.parts().some((part) => part.id === id);
  }

  canRecreate(target: string): boolean {
    return !CUSTOMIZATION_TARGET.test(target);
  }

  create(typed: string): Part {
    const name = this.inOwner(typed);
    const { options, workspace } = this.inputs;
    const shared = workspace && folderRoutingFor(workspace).multi ? workspace.id : undefined;
    const part: Part = {
      id: partId(options.level, name, options.owner),
      type: 'part',
      level: options.level,
      owner: options.owner,
      name,
      content: '',
      absPath: '',
      target: targetFor(options.level, options.owner, name, shared),
      ownerUrn: null,
      order: null,
      usedByOthers: 0,
    };
    this.pending.set(part.id, part);
    return part;
  }

  extract(name: string, content: string): Part {
    const part = { ...this.create(name), content };
    this.pending.set(part.id, part);
    return part;
  }

  recreate(target: string): void {
    const { options } = this.inputs;
    const path = decodeURIComponent(normalize(target)).replace(/\.md$/, '');
    // A skill's part keeps its subfolder; elsewhere parts sit flat.
    const name = options.owner.kind === 'skill' ? path : path.split('/').pop()!;
    void (async () => {
      try {
        const saved = await callIpc<Part>('part.save', {
          level: options.owner.kind === 'instruction' ? levelOf(target, options.level) : options.level,
          owner: options.owner,
          name,
          content: '',
          isCreate: true,
        });
        await this.inputs.invalidate();
        openPart(saved);
      } catch (err) {
        options.onError(err instanceof Error ? err.message : String(err));
      }
    })();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private async savePending(text: string): Promise<void> {
    const linked = new Set(findReferences(text, { relative: this.relative }).map((ref) => normalize(ref.target)));
    let written = false;
    for (const part of [...this.pending.values()]) {
      if (!linked.has(part.target)) continue;
      await callIpc('part.save', {
        level: part.level,
        owner: part.owner,
        name: part.name,
        content: part.content,
        isCreate: true,
      });
      this.pending.delete(part.id);
      written = true;
    }
    if (written) await this.inputs.invalidate();
  }
}

/** The link extensions of one editor, fed by the parts query and the parts still waiting to be saved. */
export function usePartLinks(options: Options): PartLinks {
  const parts = useParts().data;
  const customizations = useLinkedCustomizations().data;
  const workspace = useActiveWorkspace().data;
  const invalidate = useInvalidateInstructions();
  // A plain object, not refs: the extensions are built once and read it whenever they need to.
  const [store] = useState(() => new LinkStore({ options, parts, customizations, workspace, invalidate }));
  useEffect(() => store.update({ options, parts, customizations, workspace, invalidate }));
  return store.api;
}
