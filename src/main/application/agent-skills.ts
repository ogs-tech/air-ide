/**
 * The contextual skills of the `air` plugin: one text for both channels, and how a session is told to run one.
 */
import type { AppSkillName, SessionSkill } from '../../shared/app-skills.js';
import type { BridgeChannel } from '../../shared/ide-bridge.js';
import { AGENT_PLUGIN_NAME } from '../../shared/ide-bridge.js';

const SKILLS: Record<AppSkillName, { description: string; body: string }> = {
  commit: {
    description: 'Propose a commit message for this repository; you approve it and commit',
    body: `Prepare one commit in the Git repository of the current folder. Answer in the language the user writes in; until they write, use the language of the project's commit history.

1. Run \`git status\` and read the staged diff (\`git diff --staged\`). If this is not a Git repository or there are no changes, say so and stop.
2. If nothing is staged, list the changed files and ask which to include. Stage only what the user names. If something is staged, leave the rest alone.
3. Find the project's commit convention: the contributing guide, agent instructions (\`AGENTS.md\`, \`CLAUDE.md\`), commitlint config, \`git config commit.template\`, and the last 30 commit subjects. With none of them, use Conventional Commits.
4. Call the \`propose_commit\` tool with the message. AIR IDE shows it in its commit box, and the user commits from there: do not run \`git commit\`. Then say in one or two lines that the message is ready, and mention anything in the diff that should not be committed, such as a secret or debug code. If the user asks for a change, call the tool again with the new message.
5. Only if there is no \`propose_commit\` tool: show the files and the message, ask whether to commit, and commit after the user clearly says yes to that message.

Never push, amend, or skip hooks. Use exactly the proposed message: no co-author line and no "Generated with" line, even if your defaults add one.`,
  },
  instructions: {
    description: 'Create or change the instructions your agents read, at one level',
    body: `Help the user change the instructions their agents read. Answer in the language the user writes in.

The request may come with the path of the file to change. Without one, ask which level to change:
- Global, for every project: \`~/.air-ide/instructions/instructions.md\`
- This project: \`.air-ide/instructions/instructions.md\` in the project folder

1. Read that file and the parts it links to. If it does not exist yet, say you will create it.
2. Ask what the agents should do differently, unless the user already said it.
3. Edit the file. Change only what the request needs.

Rules:
- Edit only files in that \`instructions\` folder. \`CLAUDE.md\`, \`AGENTS.md\` and Cursor rules are produced from it by AIR IDE: never edit them.
- The main file is plain Markdown without frontmatter. Do not create \`meta.json\`.
- Keep the main file short: every session reads all of it. Write direct, checkable rules and remove what they replace.
- Move a long topic to a part: a file beside it, named in lowercase letters, digits and hyphens (\`testing.md\`).
- Link a part as \`[testing](.air-ide/instructions/testing.md)\`, relative to the project folder. When the instructions folder is under the home folder and not in a project, use the path from home: \`[testing](~/.air-ide/instructions/testing.md)\`. Say when to read it: "Before writing tests, read [testing](…)".
- The user may review each edit as a diff. If one is refused, ask what to change instead of trying again.`,
  },
};

/** Cursor has no plugin namespace and lets a user's own skill win, so the prefix goes into the name there. */
const skillName = (channel: BridgeChannel, name: AppSkillName): string =>
  channel === 'cursor' ? `${AGENT_PLUGIN_NAME}-${name}` : name;

export function agentSkillFile(channel: BridgeChannel, name: AppSkillName): { path: string; content: string } {
  const id = skillName(channel, name);
  const { description, body } = SKILLS[name];
  return {
    path: `skills/${id}/SKILL.md`,
    content: `---\nname: ${id}\ndescription: ${description}\ndisable-model-invocation: true\n---\n\n${body}\n`,
  };
}

/** The initial prompt: the skill's command, or its text when the CLI cannot load the plugin. */
export function agentSkillPrompt(channel: BridgeChannel, skill: SessionSkill, pluginLoaded: boolean): string {
  if (!pluginLoaded) {
    const { body } = SKILLS[skill.name];
    return skill.args === undefined ? body : `${body}\n\nARGUMENTS: ${skill.args}`;
  }
  const command = channel === 'claude' ? `/${AGENT_PLUGIN_NAME}:${skill.name}` : `/${skillName(channel, skill.name)}`;
  return skill.args === undefined ? command : `${command} ${skill.args}`;
}
