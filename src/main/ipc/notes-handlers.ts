import type { IpcHandlers } from './dispatcher.js';
import type { NotesService } from '../application/services/notes-service.js';
import { asBytes, asObject, asString, asStringArray } from './_validators.js';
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
      if (kind !== 'file' && kind !== 'dir' && kind !== 'drawing') throw new DomainError('validation', "Missing or invalid 'kind'");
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
    'notes.saveDrawing': async (params) => {
      const raw = asObject(params, 'notes.saveDrawing');
      await getNotes().saveDrawing(asString(raw['path'], 'path'), asString(raw['svg'], 'svg'), asBytes(raw['png'], 'png'));
    },
    'notes.saveAsset': async (params) => {
      const raw = asObject(params, 'notes.saveAsset');
      return getNotes().saveAsset(asString(raw['notePath'], 'notePath'), asString(raw['mime'], 'mime'), asBytes(raw['bytes'], 'bytes'));
    },
    'notes.readAsset': async (params) => {
      const raw = asObject(params, 'notes.readAsset');
      return getNotes().readAsset(asString(raw['notePath'], 'notePath'), asString(raw['src'], 'src'));
    },
  };
}
