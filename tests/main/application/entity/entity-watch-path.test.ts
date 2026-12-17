import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { mapFilePathToEntity } from '../../../../src/main/application/entity/entity-watch-path.js';

const dataDir = '/home/user/.air-ide';

describe('mapFilePathToEntity', () => {
  it('maps a skill SKILL.md path', () => {
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'skills', 'demo', 'SKILL.md'))).toEqual({
      kind: 'skill',
      name: 'demo',
    });
  });

  it('maps an agent .md path', () => {
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'agents', 'rev.md'))).toEqual({
      kind: 'agent',
      name: 'rev',
    });
  });

  it('maps the main instruction, whose name is in meta.json', () => {
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'instructions', 'instructions.md'))).toEqual({
      kind: 'instruction',
      name: '',
    });
  });

  it('maps a part file', () => {
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'instructions', 'testes.md'))).toEqual({
      kind: 'part',
      name: 'testes',
    });
  });

  it('returns null for meta.json and for an atomic-write temp file', () => {
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'instructions', 'meta.json'))).toBeNull();
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'instructions', '.testes.md.ab12.tmp'))).toBeNull();
  });

  it('returns null for an unrelated path outside any watched convention', () => {
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'settings.json'))).toBeNull();
  });

  it('maps a skill’s or agent’s other Markdown to a part, and ignores other files', () => {
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'skills', 'demo', 'references', 'notes.md'))).toEqual({ kind: 'part', name: 'notes' });
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'agents', 'demo', 'notes.md'))).toEqual({ kind: 'part', name: 'notes' });
    expect(mapFilePathToEntity(dataDir, join(dataDir, 'skills', 'demo', 'run.sh'))).toBeNull();
  });
});
