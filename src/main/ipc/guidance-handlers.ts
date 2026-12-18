import type { IpcHandlers } from './dispatcher.js';
import type { GuidanceService } from '../application/services/guidance-service.js';
import type { Instruction } from '../../shared/entity.js';
import { asLevel } from './part-handlers.js';
import { asObject, asRawString, asString } from './_validators.js';

export function buildGuidanceHandlers(service: GuidanceService): IpcHandlers {
  return {
    // How the AI should use a plugin, skill or agent: a part plus one line in the level's instruction.
    'guidance.save': async (params) => {
      const raw = asObject(params, 'guidance.save');
      return service.save({
        level: asLevel(raw['level']),
        name: asString(raw['name'], 'name'),
        content: asRawString(raw['content'], 'content'),
        seed: asObject(raw['seed'], 'seed') as unknown as Instruction,
      });
    },
  };
}
