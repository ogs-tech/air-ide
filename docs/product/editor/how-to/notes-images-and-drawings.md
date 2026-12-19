---
title: Images and drawings in notes
description: Paste, drop or link images in a note, and draw by hand in a note.
---

# Images and drawings in notes

Notas are private Markdown files: a general set at Início and one set per workspace, never inside a repository. An image in a note is a plain Markdown link, `![](…)`, so the note stays readable anywhere. Method-level details: [IPC contract](../../../technical/architecture/reference/ipc-contract.md).

## Add an image

1. Open a note in **Notas**.
2. **Paste** a screenshot or a copied image (`⌘V`), or **drop** image files from Finder onto the note.
3. The file is saved and a `![](…)` link is written at the cursor (or where you dropped). The image appears right below the link; the link text stays editable.

Several images pasted or dropped together go in as one line each, in order.

- **Formats:** PNG, JPG, GIF and WebP, up to 10 MB each. Anything else shows the reason and inserts nothing.
- **Text wins:** copying cells from Excel or Numbers puts a picture next to the text; the note gets the text.
- **Where the files live:** in an `_assets` folder at the root of the scope's notes, `~/.air-ide/notes/_assets/` at Início or `~/.air-ide/workspaces/<id>/notes/_assets/` in a workspace, named `yyyymmdd-hhmmss-<n>.<ext>`. The folder is hidden from the Notas tree.
- **Deleting a note does not delete its images** from `_assets`.

## Show a remote image

Write the link yourself: `![](https://example.com/screenshot.png)` (`http://` works too). The image is loaded from the web as is; nothing is downloaded or cached.

## When an image cannot be shown

The note shows **Imagem não encontrada** under the link when the file is missing, the link points outside the notes folder, or the remote image fails to load. Fix the link or restore the file and the image returns.

## Add a drawing

A drawing is a hand sketch (Excalidraw) kept as a file next to your notes.

1. In **Notas**, click **Novo desenho** and name it. It opens in its own tab.
2. Or, inside a note, type `/` and pick **Desenhar aqui**: a drawing is created beside the note, linked at the cursor, and opened.
3. Draw. There is no Save button: the drawing saves about a second after you stop, and the tab's dot goes away when it is saved. Closing the tab or switching workspace saves first.
4. Go back to the note: the drawing shows under its link like any other image, and updates when you edit it.

- **Two files:** `name.excalidraw.svg` is the drawing (it keeps the editable scene inside), and `name.excalidraw.png` sits beside it so other tools can show it. Only the SVG appears in the tree; rename, delete and undo move both.
- **Offline:** the editor and its fonts ship with the app; nothing is fetched from the web.
- **Rename:** renaming a drawing does not update links to it in notes. Edit the link by hand.
- **A file that cannot be read** shows **Não foi possível abrir o desenho** and is left untouched.
