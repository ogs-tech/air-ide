---
title: Create a shortcut for the app
description: Open AIR IDE with a double click on macOS or Windows.
---

# Create a shortcut for the app

> **Audience:** developer who already runs the app with `npm run dev`.
> **Outcome:** a double click opens AIR IDE, with its logs in a terminal window.

The app has no installer yet: the shortcut runs your checkout in development mode. Finish
[Getting started](../tutorials/getting-started.md) first, and recreate the shortcut if you move or
rename the project folder.

## macOS

In a terminal, from the repository root:

```bash
npm run install:shortcut
```

This writes **AIR IDE.command** on the Desktop. Run it again to refresh the path after moving the
project, or `npm run uninstall:shortcut` to remove it. It never overwrites a file of the same name
that it did not create.

Double-click **AIR IDE.command** on the Desktop. Terminal opens with the logs and the app window
follows. `scripts/dev-app.sh` loads Homebrew, nvm or fnm, so it finds `npm` even from Finder.

Optional:

- **Dock:** drag the file to the right side of the Dock, next to the Trash. macOS does not accept
  `.command` files on the applications side.
- **Icon:** open `resources/icon.png` in Preview, press ⌘A then ⌘C. In Finder, select the shortcut,
  press ⌘I, click the small icon at the top of the panel and press ⌘V.
- **Terminal only:** add an alias to `~/.zshrc` instead of the file:

  ```bash
  alias air-ide='bash /path/to/air-ide/scripts/dev-app.sh'
  ```

## Windows

> Windows is **not supported yet** and these steps have not been verified. The app is developed and
> tested on macOS only, and some features (such as the `.numbers` preview) do not work elsewhere.

Besides Node.js 22+ and Git, `npm run dev` compiles the `node-pty` native module, which needs
Python 3 and Visual Studio Build Tools with **Desktop development with C++** plus the
**MSVC Spectre-mitigated libs** component.

1. In Notepad, create a file with this content, replacing the path with your repository folder:

   ```bat
   @echo off
   cd /d "C:\path\to\air-ide"
   call npm run dev
   pause
   ```

2. Save it on the Desktop as `AIR IDE.cmd` (**Save as type:** All files).
3. Double-click it. `pause` keeps the window open so you can read an error.

To pin it to the taskbar, create a shortcut (**New → Shortcut**) with the target
`cmd.exe /c "C:\Users\you\Desktop\AIR IDE.cmd"`, then right-click it → **Pin to taskbar**.

## Stop the app

Close the app window, or press Ctrl+C in the terminal. Open the shortcut only once: a second run
fails because port 47173 is already in use.

## Remove the old Dock app

Earlier versions installed **AIR IDE Dev.app** and an `air-ide-dev` command through
`npm run install:dev-shortcut`. Both stopped working; remove them once (macOS):

```bash
rm -rf "/Applications/AIR IDE Dev.app" ~/Applications/"AIR IDE Dev.app"
npm uninstall -g air-ide
```
