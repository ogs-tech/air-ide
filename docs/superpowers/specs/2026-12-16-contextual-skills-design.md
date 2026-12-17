# Contextual skills: commit and instructions — design

Status: awaiting the author's review. Date: 2026-12-16.
Mockup: `.superpowers/brainstorm/74186-1797453458/content/01-skill-contextual.html`, column C. Listing mockup:
`2026-12-16-contextual-skills-mockup.html`, option A.

**(author)** marks the author's decisions; **(proposed)** marks calls made while writing, open to correction.

## Change of 2026-12-17 (author)

The commit ✦ no longer opens a tab: the session runs in the background, the skill hands the message over with
`propose_commit`, and the app commits from the commit box. This replaces "always opens a session" and the
in-terminal yes for the commit; instructions are unchanged.

## Intent

A **contextual skill** ships with the app and is tied to a place on screen: a ✦ button there starts a session with
the skill already invoked **(author)**. It fills the missing "skill" item of the `air` plugin. The first two are
**commit** and **instructions** **(author)**.

## Goals and limits

- One mechanism for every ✦: open a session, invoke the skill. A third skill adds a file and a button.
- The same skills can be typed in any Claude or Cursor session of the app.
- Not now: skills, agents, MCP servers and hooks guided by AI. They are the second stage, with an MCP tool that
  saves through the app's validator **(author)**. Also not now: choosing which skill a button runs.
- Not now: modifying an AIR skill. It gets its own spec, around an overwrite mechanism **(author)**. The plugin folder is
  deleted and rewritten at every start, so an overwrite has to live outside it.
- Must never happen: a commit the user did not approve; a write to `~/.claude` or `~/.cursor` for this feature;
  a prompt answering a CLI startup dialog.

## Approaches

1. **Skills inside the `air` plugin (chosen by the author).** Updated with the app, usable in any session, nothing
   written to the user's folders. Their text cannot be edited in the app.
2. **The button sends the whole prompt.** No plugin needed, but it is not a skill and works only from the button.
3. **Ordinary Global skills.** Editable and listed, but app updates would compete with the user's edits.

For the UX, the author chose "always opens a session" over a button that answers in place and an in-app chat.

## Design

### Plugin

`agentPluginFiles` (`src/main/application/agent-plugin.ts`) also returns `skills/commit/SKILL.md` and
`skills/instructions/SKILL.md` for both channels. Both are explicit-only (`disable-model-invocation: true`), so they
never start on their own **(proposed)**. Skill text is in English; the agent answers in the user's language.

### Listing the plugin

- AIR is a row of the **Plugins** group in Customizações, tagged **Do app** **(author)**. At Início it is in the main
  list; inside a workspace, in the Global section. This replaces "does not appear in the Plugins list" in
  `2026-12-16-air-plugin-mcp-design.md`.
- It expands like any plugin, to everything it ships: the two skills, the MCP server `ide` and the review hook. Each
  item is listed once, not once per channel **(proposed)**.
- Its items are read-only. A skill opens in the customization page, with **Visualizar** and **Nova sessão** in its
  menu. The notice reads "Esta skill vem com o app e é somente leitura.", since the current one suggests editing or
  unlinking the plugin.
- The AIR row has no menu: it cannot be turned off, removed, updated or published **(proposed)**. Main refuses those
  operations too.
- AIR comes from the app, not from a plugin registry. It must not reach what reads installed plugins: marketplaces,
  starter pack, publishing, Claude's settings.
- A user's own skill may be called `commit` or `instructions`. Today `SkillService` hides a plugin skill whose name
  matches a user's and refuses to save a user's skill whose name matches a plugin's. Neither may apply to AIR: both
  are listed, and the user's can be saved and deleted.
- The `ide` server runs only inside a session, so it must not be reported as an error outside one.

### Starting the session

- A new session each time, in the first available channel among Claude and Cursor **(proposed)**. With neither, the
  ✦ is hidden: LM Studio takes no plugin.
- The invocation is passed as the CLI's initial prompt argument, not typed into the terminal **(proposed)**. Typed
  text plus Enter could answer the folder trust dialog.
- If the channel cannot load plugin skills, the skill's text is sent as the initial prompt instead.

### Commit

- Button **✦ Commit com IA** replaces **✦ Gerar** in `CommitBox` (footer popover and Explorer Git view). The message
  field, Amend and Commit stay for manual commits. It is enabled when the repo has changes **(proposed)**.
- The session is anchored to the repo's folder.
- The skill reads the staged diff, the project's commit convention (contributing guide, agent instructions,
  commitlint, commit template) and recent subjects; proposes a message; commits only after an explicit yes. With
  nothing staged, it asks what to include. It adds no co-author or "Generated with" trailer and never pushes.
- Removed: `git.generateCommitMessage`, `CommitMessageService`, its ports, adapters, prompt and convention
  detection, and their tests. The docs and `CLAUDE.md` stop describing `claude -p` as the app's AI path.

### Instructions

- A ✦ on each **Instruções** row (Global, workspace, folder), including one not created yet **(proposed)**. The row
  knows its level, so the button passes that level's file path to the skill.
- The skill asks what should change, reads that file and its linked parts, and edits the original under
  `.air-ide/instructions/`, never the `CLAUDE.md` / `AGENTS.md` the app links to it. It keeps the file short, moves
  long topics into parts, and links them in the form the app recognizes.
- Edits go through the existing Aceitar / Recusar diff while review is on. `EntityWatchService` then syncs the file.
- Typed without a path, the skill asks which level to change.

## To verify first in the plan

- Cursor loads `skills/` from `--plugin-dir`, and the exact command name in each channel (`/air:commit` expected in
  Claude).
- Both CLIs run a skill given as the initial prompt argument, and still show the trust dialog first.
- A first instruction file written by the agent, with no `meta.json`, appears in the list and syncs.

## Testing

- Unit: AIR listed once with its items and refused by every plugin operation; a user's own `commit` skill beside AIR's;
  plugin files per channel, channel choice, initial prompt and its fallback, button states.
- E2E: AIR expands at Início and in a workspace, and its skill opens read-only.
- E2E with the CLI stubs: both buttons open a focused, titled session in the right folder; a commit happens only
  after the yes; an accepted instruction edit shows up in the list. Cover `/clear`, Encerrar and scope switch.

## Left to the builder

The wording of both skills, and where the initial prompt enters the spawn path.
