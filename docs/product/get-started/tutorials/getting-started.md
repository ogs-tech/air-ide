---
title: Getting started
description: Run air-ide locally from a fresh clone in under 5 minutes.
---

# Getting started

> **Audience:** first-time user with Node.js and Git installed.
> **Outcome:** the app is running on your machine with its default workspace set up.

## Prerequisites

- macOS (macOS-only today — the `.numbers` preview drives Numbers.app over Apple events).
- Node.js 22+ and npm.
- Git.
- The [`claude` CLI](https://docs.claude.com/en/docs/claude-code), installed and signed in — needed for sessions and history, not for managing customizations.

## 1. Clone and install

```bash
git clone https://github.com/ogs-tech/air-ide.git
cd air-ide
npm install
```

## 2. Run in development

```bash
npm run dev
```

`electron-vite` boots the main and preload bundles, starts Vite for the renderer, and opens an Electron window.

To open the app with a double click instead, see
[Create a shortcut for the app](../how-to/create-app-shortcut.md).

## 3. First launch

There is no setup wizard. On first launch the app:

1. Creates its data dir, `~/.air-ide/` (renaming a legacy `~/.superset-ai-app/` if one exists).
2. Writes default settings: Claude Code sync **on**, Cursor sync **off**.
3. Registers the official plugin marketplace.

It then opens on **Início** — the Global context. Início is not a workspace: it shows your personal
customizations, health and recent workspaces, and has no file tree or Git.

![Início on first launch](../../../assets/screenshots/getting-started/01-home.png)

## 4. Open a folder

Click **Abrir pasta…** (or press **⌘O**) and pick a project folder. It becomes a **workspace**: the app
creates `<folder>/.air-ide/` inside it and switches to it.

![The Abrir pasta… button](../../../assets/screenshots/getting-started/02-open-folder.png)

You now see the folder's file tree with Git status on the left, the workspace overview in the middle and
your sessions and customizations on the right.

![A freshly opened workspace](../../../assets/screenshots/getting-started/03-workspace-opened.png)

## 5. Verify

You're ready when:

- The context switcher in the status bar shows the folder's name, and the **Visão geral** tab lists **Git**,
  **Sessões** and **Instruction do workspace** cards.
- **Configurações** (⌘, or the left rail) → **Adapters** shows Claude switched on.

  ![Settings → Adapters](../../../assets/screenshots/settings/01-settings.png)

- `ls ~/.air-ide` lists `settings.json` and `workspaces.json`; skills and agents appear under
  `skills/` and `agents/` once you create a personal one.

## What's next

- Follow [Your first skill, end to end](first-skill-end-to-end.md) — create a skill, see it land in
  `~/.claude/`, and use it from a session.
- Browse the [how-to guides](../../../index.md#how-to--task-oriented) for specific tasks.
- Read the [architecture reference](../../../technical/architecture/reference/architecture.md) to understand the layers underneath.

## Troubleshooting

- **Window doesn't open** — check that no other process is holding port **47173** (dev renderer; see `electron.vite.config.ts`) and rerun `npm run dev`.
- **I/O error screen** — the app could not create or read `~/.air-ide/` (permissions, a file in its place, …). Fix the cause, then use the screen's retry button.
- **`npm test` fails to load `node-pty` after running the app** — `npm run dev`/`npm run build` rebuild `node-pty` for Electron's Node ABI. Run `npm install` (or `npm rebuild node-pty`) to restore the host build before testing.
- **Stale build artifacts** — delete `out/` and rerun.
