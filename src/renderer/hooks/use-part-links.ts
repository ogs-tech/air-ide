import { useEffect, useState } from 'react';
import type { Extension } from '@codemirror/state';
import { useInstructionParts } from './use-instruction-parts.js';
import { useInvalidateInstructions } from './use-instructions.js';
import { useActiveWorkspace } from './use-workspaces.js';
import { folderRoutingFor } from './use-folder-routing.js';
import { callIpc } from '../lib/ipc.js';
import { instructionLinks, openPart, type LinkContext } from '../lib/instruction-links/index.js';
import { extractPart } from '../lib/instruction-links/extract.js';
import {
  canReference,
  findReferences,
  partId,
  type InstructionPart,
  type PartLevel,
} from '../../shared/instruction-parts.js';
import type { Workspace } from '../../shared/workspace.js';

interface Options {
  /** Level of the text being edited. */
  level: PartLevel;
  /** The part being edited, which cannot link itself. */
  selfId?: string;
  /** Main instructions only: a part created here is written when the instruction is saved. */
  canCreate: boolean;
  onError: (message: string) => void;
}

export interface InstructionLinks {
  /** Stable for the life of the page. */
  extensions: Extension[];
  /** Writes the parts created here that `text` still links to; throws when one cannot be written. */
  savePending(text: string): Promise<void>;
}

const normalize = (target: string): string => target.replace(/^\.\//, '');

function targetFor(level: PartLevel, name: string, sharedWorkspaceId: string | undefined): string {
  if (level.scope === 'personal') return `~/.air-ide/instructions/${name}.md`;
  if (level.folder === undefined && sharedWorkspaceId !== undefined) {
    return `~/.air-ide/workspaces/${sharedWorkspaceId}/data/instructions/${name}.md`;
  }
  return `.air-ide/instructions/${name}.md`;
}

function levelOf(target: string, current: PartLevel): PartLevel {
  if (target.startsWith('~/.air-ide/instructions/')) return { scope: 'personal' };
  if (target.startsWith('~/')) return { scope: 'workspace' };
  return current;
}

interface Inputs {
  options: Options;
  parts: InstructionPart[] | undefined;
  workspace: Workspace | null | undefined;
  invalidate: () => Promise<void>;
}

/** What one editor knows about the parts, and the parts created in it that are not on disk yet. */
class LinkStore implements LinkContext {
  readonly api: InstructionLinks;
  private inputs: Inputs;
  private readonly pending = new Map<string, InstructionPart>();
  private readonly listeners = new Set<() => void>();

  constructor(inputs: Inputs) {
    this.inputs = inputs;
    // Parts have no parts: only a main instruction can move text out of itself.
    const extensions = inputs.options.canCreate
      ? [...instructionLinks(this), extractPart(this)]
      : instructionLinks(this);
    this.api = { extensions, savePending: (text) => this.savePending(text) };
  }

  update(next: Inputs): void {
    const changed = next.parts !== this.inputs.parts;
    this.inputs = next;
    if (changed) this.listeners.forEach((listener) => listener());
  }

  parts(): InstructionPart[] {
    const { options, parts } = this.inputs;
    return [...(parts ?? []), ...this.pending.values()]
      .filter((part) => part.id !== options.selfId && canReference(options.level, part.level))
      .sort((a, b) => Number(a.level.scope === 'personal') - Number(b.level.scope === 'personal'));
  }

  private find(target: string): InstructionPart | undefined {
    return this.parts().find((part) => part.target === normalize(target));
  }

  /** Until the parts are read, nothing is called broken. */
  exists(target: string): boolean {
    return this.inputs.parts === undefined || this.find(target) !== undefined;
  }

  isPending(target: string): boolean {
    return this.pending.has(this.find(target)?.id ?? '');
  }

  open(target: string): void {
    const part = this.find(target);
    if (part !== undefined) openPart(part);
  }

  canCreate(name: string): boolean {
    const { canCreate, level } = this.inputs.options;
    const id = partId(level, name);
    return canCreate && !this.parts().some((part) => part.id === id);
  }

  create(name: string): InstructionPart {
    const { options, workspace } = this.inputs;
    const shared = workspace && folderRoutingFor(workspace).multi ? workspace.id : undefined;
    const part: InstructionPart = {
      id: partId(options.level, name),
      level: options.level,
      name,
      content: '',
      absPath: '',
      target: targetFor(options.level, name, shared),
      ownerUrn: null,
      order: null,
      usedByOthers: 0,
    };
    this.pending.set(part.id, part);
    return part;
  }

  extract(name: string, content: string): InstructionPart {
    const part = { ...this.create(name), content };
    this.pending.set(part.id, part);
    return part;
  }

  recreate(target: string): void {
    const { options } = this.inputs;
    const name = decodeURIComponent(normalize(target).split('/').pop()!).replace(/\.md$/, '');
    void (async () => {
      try {
        const saved = await callIpc<InstructionPart>('instructionPart.save', {
          level: levelOf(target, options.level),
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
    const linked = new Set(findReferences(text).map((ref) => normalize(ref.target)));
    let written = false;
    for (const part of [...this.pending.values()]) {
      if (!linked.has(part.target)) continue;
      await callIpc('instructionPart.save', {
        level: part.level,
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
export function useInstructionLinks(options: Options): InstructionLinks {
  const parts = useInstructionParts().data;
  const workspace = useActiveWorkspace().data;
  const invalidate = useInvalidateInstructions();
  // A plain object, not refs: the extensions are built once and read it whenever they need to.
  const [store] = useState(() => new LinkStore({ options, parts, workspace, invalidate }));
  useEffect(() => store.update({ options, parts, workspace, invalidate }));
  return store.api;
}
