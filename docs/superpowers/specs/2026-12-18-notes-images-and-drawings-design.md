# Notes: images and drawings — design

Status: draft for approval (2026-12-18). Size: a project, built in two phases (images, then drawings).

## Intent

Notes (`Notas` view) are private Markdown files edited in CodeMirror. The user sometimes needs to
(1) put an image in a note — a pasted screenshot or a link — and (2) sketch an idea by hand. Today
neither is possible: `NotesService` lists only `.md`/`.txt`, and the note tab (`EditorPanel`, subject
`file`) is a plain text editor with no rendered view.

Why: capture visual thinking next to the text.

## Goals

- Paste or drop an image into a note → file saved, `![](…)` inserted, image visible right below the link, in the editor.
- A remote `https://…` image link renders the same way (it is plain Markdown; no file).
- Create, edit and reopen a hand drawing (Excalidraw) from the Notas tree; embed it in a note as an image.
- Every drawing has a **PNG next to its SVG**, so an agent can be given a raster image of it.

## Non-goals

- Editing images (crop, annotate a pasted screenshot), resizing handles, galleries.
- Collaboration, sync, cloud libraries, Excalidraw's own share/export menus.
- Images/drawings in entities (skills, agents, instructions) — notes only.
- Downloading or caching remote images.
- A rendered ("Visualizar") mode for notes, and any toolbar in the note tab.
- Handing drawings to an agent session; the PNG is just a file on disk.

## Anti-goals (failure even if it "works")

- A note stops being plain Markdown, or needs the app to be read.
- Excalidraw weight slows app startup or the first open of any non-drawing tab.
- A drawing is lost or left half-written on crash, or its SVG and PNG disagree.

## Constraints

- Notes live outside any repo: `<home>/.air-ide/notes/` or the workspace's `…/workspaces/<id>/notes/`.
  All paths go through the notes `FileBrowserService` (containment). Services depend on ports, not `node:fs`.
- Delete = undo toast; no confirm dialogs. UI copy pt-BR; code and tests English.
- Strict TS, `.js` import extensions, lint + typecheck + tests green.
- No custom Electron protocol exists today (checked `src/`), and no CSP is set; remote images load as-is.
- E2E must read well to a human (first prompt titles, focused tab) and cover tabs, scope switch, delete.

## Approaches considered

| | Trade-off |
|---|---|
| **A. Excalidraw embedded, `.excalidraw.svg` + PNG sidecar** (chosen) | Heavy dependency, but hand-drawn strokes, shapes, arrows, text are done. SVG with embedded scene is both the image in the note and the editable source. |
| B. Own minimal canvas | Light, but limited and ours to maintain. |
| C. tldraw | License needs a watermark or commercial licence. Dropped. |

Verified against Excalidraw docs: `exportToSvg` supports `embedScene`; `loadFromBlob` restores a scene
from an exported SVG/PNG; `exportToBlob({type: 'png'})` produces the PNG.
Cheaper variant noted but not chosen: a single PNG with the scene embedded (one file, editable and
visible to the agent). Chosen design keeps SVG as the source and PNG as a derived sidecar, as requested.

## User stories and chosen UI

Validated with mockups on 2026-12-18; the user took the recommended option in each.

| Story | Chosen | Rejected |
|---|---|---|
| Paste an image and see it | Image inline, below its link | Arquivo/Visualizar toggle: after a paste only the link shows |
| Write an image link and see it | Same inline image; "Imagem não encontrada" when it fails | - |
| Create a standalone drawing | Third header button, "Novo desenho" | One + button with a menu: a new note costs two clicks |
| Draw while writing | Type `/` in the note, pick "Desenhar aqui" | Fixed corner button: always over the text |
| Draw, close, continue later | Own tab, autosave, no save button | - |
| Delete and change one's mind | Undo toast, no confirmation | - |

## Design

### Phase 1 — images

- **Paste/drop** in the note's CodeMirror: for an image file (`png`, `jpg`, `gif`, `webp`; ≤ 10 MB),
  call new IPC `notes.saveAsset { notePath, mime, bytes }` → main writes
  `<notesRoot>/_assets/<yyyymmdd-hhmmss>-<n>.<ext>` and returns the path **relative to the note**
  (e.g. `../_assets/20261218-101500-1.png`). The editor inserts `![](that path)` at the cursor.
- `_assets/` is hidden from the Notas tree (`NotesService.list` filter).
- **Inline image**: a CodeMirror extension, added only for note paths (`isNotePath`), draws a block widget
  under each line holding an image link. The text stays visible and editable; the file stays plain
  Markdown. Width is capped to the note's. `https://` src is used as is.
  A relative src goes through `notes.readAsset { notePath, src }` → data URL (react-query cached).
  Containment: the resolved path must stay inside the notes root.
- Broken/missing image shows a small "Imagem não encontrada" placeholder, not a blank.

### Phase 2 — drawings

- **File**: `<name>.excalidraw.svg` (scene embedded) with sidecar `<name>.excalidraw.png` in the same folder.
- **Tree**: `.excalidraw.svg` is listed (pencil-style icon); its `.png` sidecar is hidden. Rename and
  trash move the sidecar with the SVG (`NotesService`), including the undo path.
- **Create**: Notas header action "Novo desenho" (third button, beside Nova nota and
  Nova pasta; same inline name input) and, in a note, typing `/` → "Desenhar aqui" (creates
  `<note>-<n>.excalidraw.svg` beside it, inserts `![](…svg)` and opens the drawing).
- **Tab**: new Workbench tab subject `drawing`, opened for `.excalidraw.svg` note paths. The Excalidraw
  component is lazy-loaded (`import()`), so nothing is paid until the first drawing opens. Loads via
  `loadFromBlob`; follows the app light/dark theme.
- **Save**: debounced autosave (~1 s after the last change) and on tab close → export SVG
  (`embedScene: true`) and PNG, send both through `notes.saveDrawing { path, svg, png }`; main writes
  PNG first, then SVG via temp-file + rename, so a crash never leaves an SVG without a matching PNG.
  Dirty marker on the tab until saved.
- **In a note** the SVG shows inline like any image (same resolver) and refreshes after the drawing is
  saved. If the drawing is deleted, the note shows the placeholder; undo brings the image back.

### Interfaces (new)

`notes.saveAsset`, `notes.readAsset`, `notes.saveDrawing`, `notes.create` extended with kind `'drawing'`
(writes an empty scene SVG+PNG). Documented in `ipc-contract.md`; validators in `_validators.ts`.

## Left to the builder

- Exact editor extensions for paste/drop, the inline widget and the `/` menu (reuse the customization
  editor's completion code where it fits).
- Debounce value, asset file naming details, empty-scene template.
- How the data-URL resolver caches (query key must include scope id so Início ↔ workspace never mixes).
- Bundle-size check of the lazy chunk; confirm Excalidraw's required CSS/font handling under electron-vite.

## Verification

Unit: `NotesService` (asset save/containment/size/ext, list filters, sidecar rename/trash), handlers,
resolver, drawing save ordering. E2E: paste image → it shows below the link; new drawing → draw → close → reopen
keeps strokes; PNG exists; delete + undo restores both files; scope switch shows the right assets.
Not verifiable without the running app: visual look, dark theme, fonts, real paste from the OS clipboard.
