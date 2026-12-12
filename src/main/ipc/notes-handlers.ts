import type { IpcHandlers } from './dispatcher.js';
import type { NotesService } from '../application/services/notes-service.js';
import { asObject, asString, asStringArray } from './_validators.js';
import { DomainError } from '../domain/errors.js';

/** The service is resolved per request: it is rebuilt on every Início ↔ workspace switch. */
export function buildNotesHandlers(getNotes: () => NotesService): IpcHandlers {
  return {
    'notes.list': async (params) => {
      const dir = params === undefined ? undefined : asObject(params, 'notes.list')['dir'];
      return getNotes().list(typeof dir === 'string' ? dir : '');
    },
    'notes.create': async (params) => {
      const raw = asObject(params, 'notes.create');
      const kind = raw['kind'];
      if (kind !== 'file' && kind !== 'dir') throw new DomainError('validation', "Missing or invalid 'kind'");
      await getNotes().create(asString(raw['path'], 'path'), kind);
    },
    'notes.rename': async (params) => {
      const raw = asObject(params, 'notes.rename');
      return getNotes().rename(asString(raw['path'], 'path'), asString(raw['newName'], 'newName'));
    },
    'notes.trash': async (params) => {
      const raw = asObject(params, 'notes.trash');
      return getNotes().trash(asStringArray(raw['paths'], 'paths'));
    },
    'notes.open': async (params) => {
      const raw = asObject(params, 'notes.open');
      return getNotes().open(asString(raw['path'], 'path'));
    },
  };
}
