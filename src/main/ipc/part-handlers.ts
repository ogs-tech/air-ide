import type { IpcHandlers } from './dispatcher.js';
import type { GuidanceService } from '../application/services/guidance-service.js';
import type { PartService } from '../application/services/part-service.js';
import { INSTRUCTION_OWNER, type PartLevel, type PartOwner } from '../../shared/parts.js';
import { DomainError } from '../domain/errors.js';
import { asBoolean, asObject, asOptString, asRawString, asString } from './_validators.js';

export function asLevel(value: unknown): PartLevel {
  const raw = asObject(value, 'level');
  if (raw['scope'] === 'personal') return { scope: 'personal' };
  if (raw['scope'] !== 'workspace') throw new DomainError('validation', "Missing or invalid 'level.scope'");
  const folder = asOptString(raw['folder'], 'level.folder');
  return { scope: 'workspace', ...(folder === undefined ? {} : { folder }) };
}

function asKind(value: unknown): 'skill' | 'agent' {
  if (value !== 'skill' && value !== 'agent') throw new DomainError('validation', "Missing or invalid 'kind'");
  return value;
}

/** A skill's or agent's name is a single path segment. */
function asSegment(value: unknown, field: string): string {
  const name = asString(value, field);
  if (/[/\\]/.test(name) || name.startsWith('.')) throw new DomainError('validation', `Invalid '${field}'`);
  return name;
}

/** Absent = the level's instruction. */
function asOwner(value: unknown): PartOwner {
  if (value === undefined) return INSTRUCTION_OWNER;
  const raw = asObject(value, 'owner');
  if (raw['kind'] === 'instruction') return INSTRUCTION_OWNER;
  return { kind: asKind(raw['kind']), name: asSegment(raw['name'], 'owner.name') };
}

/** The part every method acts on. */
function asPartRef(params: unknown, method: string) {
  const raw = asObject(params, method);
  return { raw, level: asLevel(raw['level']), owner: asOwner(raw['owner']), name: asString(raw['name'], 'name') };
}

function asCustomization(value: unknown, field: string) {
  const raw = asObject(value, field);
  return { level: asLevel(raw['level']), kind: asKind(raw['kind']), name: asSegment(raw['name'], `${field}.name`) };
}

export function buildPartHandlers(service: PartService, guidance: Pick<GuidanceService, 'delete'>): IpcHandlers {
  return {
    'part.list': async () => service.list(),
    'part.customizations': async () => service.customizations(),
    'part.linkUsage': async (params) => {
      const raw = asObject(params, 'part.linkUsage');
      return service.linkUsage({ from: asCustomization(raw['from'], 'from'), to: asCustomization(raw['to'], 'to') });
    },
    'part.relink': async (params) => {
      const raw = asObject(params, 'part.relink');
      return service.relink({
        from: asCustomization(raw['from'], 'from'),
        to: asCustomization(raw['to'], 'to'),
        updateLinks: asBoolean(raw['updateLinks'], 'updateLinks'),
      });
    },
    'part.mainPath': async (params) => ({
      absolutePath: service.mainPath(asLevel(asObject(params, 'part.mainPath')['level'])),
    }),
    'part.save': async (params) => {
      const { raw, level, owner, name } = asPartRef(params, 'part.save');
      return service.save({
        level,
        owner,
        name,
        content: asRawString(raw['content'], 'content'),
        isCreate: asBoolean(raw['isCreate'], 'isCreate'),
      });
    },
    'part.usage': async (params) => {
      const { level, owner, name } = asPartRef(params, 'part.usage');
      return service.usage({ level, owner, name });
    },
    'part.rename': async (params) => {
      const { raw, level, owner, name } = asPartRef(params, 'part.rename');
      return service.rename({
        level,
        owner,
        name,
        newName: asString(raw['newName'], 'newName'),
        updateLinks: asBoolean(raw['updateLinks'], 'updateLinks'),
      });
    },
    'part.delete': async (params) => {
      const { level, owner, name } = asPartRef(params, 'part.delete');
      // A part a guide added takes its instruction line with it.
      await guidance.delete({ level, owner, name });
    },
  };
}
