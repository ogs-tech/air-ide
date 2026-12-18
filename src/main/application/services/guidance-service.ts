import type { Instruction } from '../../../shared/entity.js';
import { addGuideLine, removeGuideLine } from '../../../shared/guidance.js';
import { INSTRUCTION_OWNER, partId, type Part, type PartLevel } from '../../../shared/parts.js';
import type { PartRef, PartService } from './part-service.js';

export interface GuidanceServiceDeps {
  parts: Pick<PartService, 'save' | 'delete' | 'list'>;
  instructions: {
    list(): Promise<Instruction[]>;
    save(input: { instruction: Instruction; isCreate: boolean }): Promise<unknown>;
  };
}

/**
 * How the AI should use a plugin, skill or agent: an ordinary part of the
 * level's instruction, plus one line in that instruction that points at it.
 * The two always change together.
 */
export class GuidanceService {
  constructor(private readonly deps: GuidanceServiceDeps) {}

  /**
   * Writes the part, then the instruction line. A level with no instruction gets
   * one made from `seed`. If the instruction cannot be saved the part goes too,
   * so a failure leaves nothing behind.
   */
  async save(input: { level: PartLevel; name: string; content: string; seed: Instruction }): Promise<Part> {
    const part = await this.deps.parts.save({ level: input.level, owner: INSTRUCTION_OWNER, name: input.name, content: input.content, isCreate: true });
    try {
      const current = await this.instructionAt(input.level);
      const base = current ?? input.seed;
      const content = addGuideLine(current?.content ?? '', part.name, part.target);
      if (current === undefined || content !== current.content) {
        await this.deps.instructions.save({ instruction: { ...base, content }, isCreate: current === undefined });
      }
    } catch (err) {
      await this.deps.parts.delete({ level: input.level, owner: INSTRUCTION_OWNER, name: input.name }).catch(() => undefined);
      throw err;
    }
    return part;
  }

  /** Deletes a part; of an instruction, it takes the line the app added with it, and only that. */
  async delete(ref: PartRef): Promise<void> {
    const part =
      ref.owner.kind === 'instruction'
        ? (await this.deps.parts.list()).find((p) => p.id === partId(ref.level, ref.name, ref.owner))
        : undefined;
    await this.deps.parts.delete(ref);
    if (part === undefined) return;
    const current = await this.instructionAt(ref.level);
    if (current === undefined) return;
    const content = removeGuideLine(current.content, part.target);
    if (content !== current.content) await this.deps.instructions.save({ instruction: { ...current, content }, isCreate: false });
  }

  private async instructionAt(level: PartLevel): Promise<Instruction | undefined> {
    const folder = level.scope === 'workspace' ? (level.folder ?? null) : null;
    return (await this.deps.instructions.list()).find((i) =>
      level.scope === 'personal' ? i.scopes[0] === 'personal' : i.scopes[0] === 'workspace' && (i.folder ?? null) === folder,
    );
  }
}
