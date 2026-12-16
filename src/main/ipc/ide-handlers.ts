import type { IpcHandlers } from './dispatcher.js';
import type { ReviewService } from '../application/services/review-service.js';
import type { EditorBridgeService } from '../application/services/editor-bridge-service.js';
import type { EditorState } from '../../shared/editor-state.js';
import { DomainError } from '../domain/errors.js';
import { asBoolean, asObject, asRawString, asString } from './_validators.js';

export interface IdeHandlerDeps {
  reviews: Pick<ReviewService, 'get' | 'answer'>;
  editor: Pick<EditorBridgeService, 'setEditorState'>;
}

const invalid = (field: string) => new DomainError('validation', `Missing or invalid '${field}'`);

function fileRef(value: unknown, field: string): { path: string; external: boolean; raw: Record<string, unknown> } {
  const raw = asObject(value, field);
  return { path: asString(raw['path'], `${field}.path`), external: asBoolean(raw['external'], `${field}.external`), raw };
}

function asLine(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw invalid(field);
  return value;
}

function asEditorState(params: unknown): EditorState {
  const raw = asObject(params, 'ide.setEditorState');
  const workspaceId = raw['workspaceId'] === null ? null : asString(raw['workspaceId'], 'workspaceId');
  if (!Array.isArray(raw['openFiles'])) throw invalid('openFiles');
  const openFiles = raw['openFiles'].map((item: unknown) => {
    const { path, external, raw: file } = fileRef(item, 'openFiles');
    return { path, external, unsaved: asBoolean(file['unsaved'], 'openFiles.unsaved') };
  });
  if (raw['selection'] === null) return { workspaceId, selection: null, openFiles };
  const { path, external, raw: selection } = fileRef(raw['selection'], 'selection');
  return {
    workspaceId,
    selection: {
      path,
      external,
      startLine: asLine(selection['startLine'], 'selection.startLine'),
      endLine: asLine(selection['endLine'], 'selection.endLine'),
      text: asRawString(selection['text'], 'selection.text'),
    },
    openFiles,
  };
}

export function buildIdeHandlers({ reviews, editor }: IdeHandlerDeps): IpcHandlers {
  return {
    'ide.setEditorState': async (params) => {
      editor.setEditorState(asEditorState(params));
      return null;
    },
    'review.get': async (params) => {
      const raw = asObject(params, 'review.get');
      return reviews.get(asString(raw['reviewId'], 'reviewId'));
    },
    'review.answer': async (params) => {
      const raw = asObject(params, 'review.answer');
      const reviewId = asString(raw['reviewId'], 'reviewId');
      const decision = raw['decision'];
      if (decision !== 'accept' && decision !== 'reject') {
        throw new DomainError('validation', "Invalid 'decision': expected 'accept' | 'reject'");
      }
      await reviews.answer(reviewId, decision);
      return null;
    },
  };
}
