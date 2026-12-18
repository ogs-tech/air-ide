import { describe, expect, it } from 'vitest';
import { detectedTabId, entityTabId, mcpTabId, partTabId } from '../../../src/renderer/lib/customization-identity.js';
import type { Skill } from '../../../src/shared/entity.js';

const skill = (patch: Partial<Skill> = {}): Pick<Skill, 'urn' | 'source' | 'scopes' | 'folder'> => ({
  urn: 'urn:skill:brainstorming',
  source: { kind: 'workspace' },
  scopes: ['personal'],
  ...patch,
});
const from = (pluginId: string) => ({ kind: 'plugin', pluginId, provenance: 'workspace-managed' }) as const;

describe('entityTabId', () => {
  it('keeps a plugin, an own and another plugin skill of one name apart', () => {
    const ids = [skill(), skill({ source: from('a') }), skill({ source: from('b') })].map(entityTabId);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual([
      'entity:personal:urn:skill:brainstorming',
      'entity:plugin:a:urn:skill:brainstorming',
      'entity:plugin:b:urn:skill:brainstorming',
    ]);
  });

  it('keeps same-named skills of two folders apart', () => {
    const at = (folder: string) => entityTabId(skill({ scopes: ['workspace'], folder }));
    expect(at('/r/api')).not.toBe(at('/r/web'));
    expect(entityTabId(skill({ scopes: ['workspace'] }))).toBe('entity:workspace:urn:skill:brainstorming');
  });

  it('prefixes the other tab kinds', () => {
    expect([partTabId({ id: 'personal:tone' }), mcpTabId('s1'), detectedTabId('d1')]).toEqual(['part:personal:tone', 'mcp:s1', 'detected:d1']);
  });
});
