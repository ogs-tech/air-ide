import { describe, expect, it, vi } from 'vitest';
import { appSkillAnchor, registerAppSkillStarter, startAppSkill, type AppSkillRequest } from '../../../src/renderer/lib/app-skill-starter.js';

const open = { workspaceId: 'w', folders: ['/a', '/b'] };
const workspace = { kind: 'workspace', workspaceId: 'w' };

describe('appSkillAnchor', () => {
  it.each<[string, AppSkillRequest, typeof open | null, unknown]>([
    ['commit in a folder', { name: 'commit', folder: '/b' }, open, { ...workspace, folders: ['/b'] }],
    ['commit with no folder', { name: 'commit' }, open, workspace],
    ['Global instructions from inside a workspace', { name: 'instructions', level: { scope: 'personal' } }, open, { kind: 'personal' }],
    ['one folder’s instructions', { name: 'instructions', level: { scope: 'workspace', folder: '/b' } }, open, { ...workspace, folders: ['/b'] }],
    ['the shared instructions of a multi-folder workspace', { name: 'instructions', level: { scope: 'workspace' } }, open, { ...workspace, folders: ['/a', '/b'] }],
    ['a single-folder workspace’s instructions', { name: 'instructions', level: { scope: 'workspace' } }, { workspaceId: 'w', folders: ['/a'] }, workspace],
    ['commit at Início', { name: 'commit' }, null, { kind: 'personal' }],
  ])('%s', (_what, request, opened, anchor) => {
    expect(appSkillAnchor(request, opened)).toEqual(anchor);
  });
});

describe('startAppSkill', () => {
  it('asks the registered starter, and does nothing without one', () => {
    const starter = vi.fn();
    registerAppSkillStarter(starter);
    startAppSkill({ name: 'commit' });
    registerAppSkillStarter(null);
    startAppSkill({ name: 'commit' });
    expect(starter).toHaveBeenCalledExactlyOnceWith({ name: 'commit' });
  });
});
