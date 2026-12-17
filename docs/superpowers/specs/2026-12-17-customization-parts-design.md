# Parts and links for every text customization — design

Status: approved by the author. Date: 2026-12-17. Extends `2026-12-15-instruction-parts-and-links-design.md`.

## Intent

Parts exist only for instructions. Skills and agents get the same organization, and any text can link to a skill or
an agent.

## Decisions (all by the author)

- One generic model: a part has an **owner** (instruction, skill or agent). MCP servers and hooks are JSON: no parts.
- A skill or agent links only to **its own** parts.
- Any instruction, skill, agent or part can link to a **skill or agent**, at its own level or above
  (folder → workspace → Global), with the same Markdown as a part: `Read [name](path)`.
- The list shows a part by file name; the path shows on hover, and the folder shows only to tell two apart.
- The list shows `.md` files only. New skill parts are created in `references/`.
- A detected skill with extra files can be imported: the whole folder is copied.

## Where parts live

| Owner | File | Link in the owner's text |
|---|---|---|
| Instruction | `<data>/instructions/x.md` | `.air-ide/instructions/x.md` or `~/…` |
| Skill | `<data>/skills/<skill>/**/*.md` except `SKILL.md` | relative to the skill folder: `references/x.md` |
| Agent | `<data>/agents/<agent>/x.md` | `.air-ide/agents/<agent>/x.md` or `~/…` |

No adapter changes: a skill reaches the channel through its folder symlink; an agent's parts are read by path. They
stay out of `.claude/agents` and `.cursor/agents`, which are scanned recursively.

A link to a customization points at `<data>/skills/<name>/SKILL.md` or `<data>/agents/<name>.md`.
Plugin and detected items have no such file and cannot be linked.

## Behaviour

- Renaming or moving a skill or agent keeps its folder (today a skill rename deletes every file but `SKILL.md`).
  Links to it, and an agent's links to its own parts, are offered for update.
- Deleting a skill or agent deletes its parts, under the same undo toast.
- A link to a missing part or customization is red, and the owner counts as "com erro".

## Known limits

- A skill that links to another customization is not self-contained: published in a plugin, that link does not
  resolve for whoever installs it.
- A Global agent's parts sit outside the project, so Claude asks before reading them.
