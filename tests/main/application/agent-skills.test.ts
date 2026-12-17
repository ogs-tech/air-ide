import { describe, expect, it } from 'vitest';
import { agentSkillFile, agentSkillPrompt } from '../../../src/main/application/agent-skills.js';
import { APP_SKILL_NAMES } from '../../../src/shared/app-skills.js';

describe('agent skills', () => {
  it('names the skill per channel, so a Cursor user skill called commit cannot replace it', () => {
    expect(agentSkillFile('claude', 'commit').path).toBe('skills/commit/SKILL.md');
    expect(agentSkillFile('cursor', 'commit').path).toBe('skills/air-commit/SKILL.md');
    expect(agentSkillFile('claude', 'commit').content).toMatch(/^---\nname: commit\n/);
    expect(agentSkillFile('cursor', 'commit').content).toMatch(/^---\nname: air-commit\n/);
  });

  it.each(APP_SKILL_NAMES)('%s is explicit-only in both channels', (name) => {
    for (const channel of ['claude', 'cursor'] as const)
      expect(agentSkillFile(channel, name).content).toContain('\ndisable-model-invocation: true\n');
  });

  it('invokes the skill, with its arguments', () => {
    expect(agentSkillPrompt('claude', { name: 'commit' }, true)).toBe('/air:commit');
    expect(agentSkillPrompt('cursor', { name: 'commit' }, true)).toBe('/air-commit');
    expect(agentSkillPrompt('claude', { name: 'instructions', args: '/a b/instructions.md' }, true)).toBe(
      '/air:instructions /a b/instructions.md',
    );
  });

  it('sends the text without frontmatter when the plugin is not loaded', () => {
    const prompt = agentSkillPrompt('claude', { name: 'instructions', args: '/x/instructions.md' }, false);
    expect(prompt).not.toMatch(/^[-/]/); // neither an option nor a command
    expect(prompt).not.toContain('disable-model-invocation');
    expect(prompt.endsWith('\n\nARGUMENTS: /x/instructions.md')).toBe(true);
  });
});
