import type { IpcHandlers } from './dispatcher.js';
import type { InstructionPartService } from '../application/services/instruction-part-service.js';
import type { PartLevel } from '../../shared/instruction-parts.js';
import { DomainError } from '../domain/errors.js';
import { asBoolean, asObject, asOptString, asRawString, asString } from './_validators.js';

function asLevel(value: unknown): PartLevel {
  const raw = asObject(value, 'level');
  if (raw['scope'] === 'personal') return { scope: 'personal' };
  if (raw['scope'] !== 'workspace') throw new DomainError('validation', "Missing or invalid 'level.scope'");
  const folder = asOptString(raw['folder'], 'level.folder');
  return { scope: 'workspace', ...(folder === undefined ? {} : { folder }) };
}

/** The part every method acts on. */
function asPartRef(params: unknown, method: string): { raw: Record<string, unknown>; level: PartLevel; name: string } {
  const raw = asObject(params, method);
  return { raw, level: asLevel(raw['level']), name: asString(raw['name'], 'name') };
}

export function buildInstructionPartHandlers(service: InstructionPartService): IpcHandlers {
  return {
    'instructionPart.list': async () => service.list(),
    'instructionPart.mainPath': async (params) => ({
      absolutePath: service.mainPath(asLevel(asObject(params, 'instructionPart.mainPath')['level'])),
    }),
    'instructionPart.save': async (params) => {
      const { raw, level, name } = asPartRef(params, 'instructionPart.save');
      return service.save({
        level,
        name,
        content: asRawString(raw['content'], 'content'),
        isCreate: asBoolean(raw['isCreate'], 'isCreate'),
      });
    },
    'instructionPart.usage': async (params) => {
      const { level, name } = asPartRef(params, 'instructionPart.usage');
      return service.usage({ level, name });
    },
    'instructionPart.rename': async (params) => {
      const { raw, level, name } = asPartRef(params, 'instructionPart.rename');
      return service.rename({
        level,
        name,
        newName: asString(raw['newName'], 'newName'),
        updateLinks: asBoolean(raw['updateLinks'], 'updateLinks'),
      });
    },
    'instructionPart.delete': async (params) => {
      const { level, name } = asPartRef(params, 'instructionPart.delete');
      await service.delete({ level, name });
    },
  };
}
