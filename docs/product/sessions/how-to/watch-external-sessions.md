---
title: Watch sessions running outside the app
description: See Claude and Cursor sessions started in other terminals, observe them read-only, or take them over inside the app.
---

## Watch sessions running outside the app

Claude and Cursor sessions you started in another terminal appear in the **Sessões** list, in the same
order as the app's own, marked **externa** after the title. One that is idle and has no title yet — a CLI just
opened, with no prompt sent — is not listed. The first time, a banner asks how to detect them:

- **Ver o estado exato** — installs small hooks in `~/.claude/settings.json` and `~/.cursor/hooks.json`.
  Only entries the app owns are added; your other keys are not touched. Cursor sessions opened before the
  install report their state only after Cursor reloads.
- **Só estimado** — changes nothing. The state is inferred from the transcript and running processes, and
  is drawn with a dashed indicator.

Change the choice, or remove the hooks, in **Settings → Sessões**.

On an external row:

- **Click it** to observe: a read-only live view of the transcript.
- **⋯ → Assumir aqui** — resumes the conversation inside the app. Enabled only when the external session is
  idle; the external process is never killed. The same menu says which terminal and folder it runs in.

Once an external session ends it is listed only through its transcript, like any past conversation: under the
**Fechado** state of the scope that owns its folder, and clicking it resumes it in the app. With no transcript,
no known folder, or a transcript with neither a prompt nor a reply, it is not listed.
