# Notes: images and drawings — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A note can show pasted, dropped and linked images under their links, and hold hand drawings that are created, edited and reopened inside the app.

**Architecture:** `NotesService` gains binary assets and drawings (SVG with the scene embedded + PNG sidecar), always through the notes `FileBrowserService`. The note editor gains CodeMirror extensions, added only for note paths; each image widget observes a react-query entry, so saving or deleting a drawing refreshes every note showing it. Drawings open in a new `drawing` tab whose Excalidraw code is a lazy chunk.

**Tech Stack:** Electron, React, MUI, CodeMirror 6, react-query, Vitest, Playwright. One new package: `@excalidraw/excalidraw@0.18.1` (MIT, approved in the spec).

**Spec:** `docs/superpowers/specs/2026-12-18-notes-images-and-drawings-design.md`

## Global Constraints

- **Never commit.** The user reviews the working tree and makes the one commit. Work on `main`, no branch or worktree.
- UI copy pt-BR, sentence case; identifiers, comments and test names in English.
- Relative imports end in `.js`. Services depend on ports, never `node:fs`. Renderer IPC goes through `callIpc`.
- A note stays plain Markdown. Delete = undo toast, no confirm dialog.
- Excalidraw must not load before the first drawing opens: only `DrawingCanvas.tsx` may import it, and only `import()` may reach that file.
- Colors from `theme.ogs.*` / the MUI palette; must read in light and dark.
- Each task ends with `npm run typecheck && npm run lint && npx vitest run` green. Fix small bugs on the spot; list bigger ones.

## Decisions taken while planning (the user checks these)

1. Every `notes.*` path is **relative to the notes root**. The editor knows the absolute path, so `notePathOf` converts it.
2. `notes.readAsset` also loads the drawing tab's SVG; there is no separate read method.
3. `notes.saveDrawing` fails `not_found` when the SVG is gone. A late autosave can then neither bring back a deleted drawing nor write into another scope.
4. A drawing with unsaved strokes is saved silently on close, scope switch and quit. The "Salvar alterações?" dialog appears only if that save fails.
5. Autosave runs 1 s after the last change, and at most 10 s after the first unsaved one, so non-stop sketching is still saved.
6. A clipboard that also carries plain text pastes the text: Excel and Numbers put a picture of the cells next to the text.
7. While a deleted drawing waits for "Desfazer", notes already show the placeholder.
8. Renaming a drawing does not rewrite the notes that link it; they show the placeholder. Deleting a note does not delete its images from `_assets/`.
9. `http://` images render like `https://` ones.
10. Excalidraw's fonts (13 MB) are copied from `node_modules` by `scripts/postinstall.mjs` to a git-ignored folder. Without them it downloads fonts from `esm.sh`.

## Review Focus

- Copying cells from Excel/Numbers and pasting into a note: text goes in, not a picture. (Task 3)
- A note or drawing name with spaces or parentheses, `Reunião (1).md`: the inserted link still resolves. (Tasks 2, 7)
- An `.excalidraw.svg` without a readable scene: an error, never a blank canvas that autosave writes over the file. (Task 5)
- Switching scope right after a stroke: the stroke is saved in the scope it was drawn in. (Task 6)
- Renaming a drawing, or its folder, while its tab is open: the next autosave goes to the new name. (Task 6)

---

# Phase 1 — images

### Task 1: Save and read note images in main

**Files:**
- Modify: `src/shared/notes.ts`, `src/main/application/ports/file-operations-port.ts`, `src/main/infrastructure/filesystem/node-file-operations-adapter.ts`, `src/main/application/services/notes-service.ts`, `src/main/ipc/notes-handlers.ts`, `src/main/ipc/_validators.ts`, `docs/technical/architecture/reference/ipc-contract.md` (table at line 179)
- Test: `tests/shared/notes.test.ts` (new), `tests/main/infrastructure/filesystem/node-file-operations-adapter.test.ts` (new), `tests/main/application/services/notes-service.test.ts`, `tests/main/ipc/notes-handlers.test.ts`

**Interfaces — Produces:**

```ts
// src/shared/notes.ts (no node imports: the renderer uses it too)
export const NOTE_ASSETS_DIR = '_assets';
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** image/png → png, image/jpeg → jpg, image/gif → gif, image/webp → webp */
export const IMAGE_EXTENSIONS: Readonly<Record<string, string>>;
/** pt-BR reason an image cannot be saved, or null. */
export function imageProblem(mime: string, size: number): string | null;
/** Root-relative path `src` points at from the note; null for a scheme, an absolute path, or one leaving the root. */
export function resolveNoteSrc(notePath: string, src: string): string | null;

// FileOperationsPort
readBytes(absPath: string): Promise<Uint8Array>;                        // rejects with ENOENT when missing
writeAtomic(absPath: string, data: Uint8Array | string): Promise<void>; // dot-prefixed temp in the same dir, fsync, rename

// NotesService (NotesServiceDeps gains `now?: () => Date`, default `() => new Date()`)
saveAsset(notePath: string, mime: string, bytes: Uint8Array): Promise<{ src: string }>;  // src is relative to the note
readAsset(notePath: string, src: string): Promise<{ dataUrl: string }>;

// _validators.ts
export function asBytes(value: unknown, field: string): Uint8Array;     // non-empty Uint8Array
```

IPC: `notes.saveAsset { notePath, mime, bytes }`, `notes.readAsset { notePath, src }`.

- [ ] **Step 1: Write the failing shared tests**

```ts
it.each([
  ['a.md', '_assets/x.png', '_assets/x.png'],
  ['daily/a.md', '../_assets/x.png', '_assets/x.png'],
  ['daily/a.md', './b.png', 'daily/b.png'],
  ['a.md', '../x.png', null],
  ['a.md', '/etc/x.png', null],
  ['a.md', 'file:///etc/x.png', null],
  ['a.md', '', null],
])('resolves %s + %s', (note, src, expected) => expect(resolveNoteSrc(note, src)).toBe(expected));

it('names what is wrong with an image', () => {
  expect(imageProblem('image/png', MAX_IMAGE_BYTES)).toBeNull();
  expect(imageProblem('image/png', MAX_IMAGE_BYTES + 1)).toBe('Imagem maior que 10 MB.');
  expect(imageProblem('image/tiff', 10)).toBe('Formato de imagem não suportado. Use PNG, JPG, GIF ou WebP.');
});
```

- [ ] **Step 2: Write the failing adapter and service tests**

Adapter (real temp dir): `writeAtomic` creates and replaces a file and leaves only that file in the directory; when the rename fails (target is a directory) it rejects and leaves no temp file; `readBytes` returns the bytes written.

Service (existing `build()`, with `now: () => new Date(2026, 11, 18, 10, 15, 0)`; `PNG = new Uint8Array([137, 80, 78, 71])`):

```ts
it('saves an image under _assets and returns a path relative to the note', async () => {
  const { svc } = build();
  await svc.create('daily/a.md', 'file');
  expect(await svc.saveAsset('daily/a.md', 'image/png', PNG)).toEqual({ src: '../_assets/20261218-101500-1.png' });
  expect(await svc.saveAsset('b.md', 'image/jpeg', PNG)).toEqual({ src: '_assets/20261218-101500-1.jpg' });
  expect(await svc.saveAsset('b.md', 'image/png', PNG)).toEqual({ src: '_assets/20261218-101500-2.png' });
});
it('rejects an unsupported or oversized image without writing', /* image/tiff; MAX_IMAGE_BYTES + 1 → kind 'validation'; _assets does not exist */);
it('reads an image back as a data URL', /* '../_assets/…-1.png' from daily/a.md → `data:image/png;base64,${base64}` */);
it('rejects a src outside the notes root, through .. or a symlink', /* '../../x.png'; a symlink in root to base/out.png → 'validation' */);
it('fails not_found for a missing image and validation for a non-image', /* 'gone.png' → 'not_found'; 'a.md' → 'validation' */);
it('hides _assets from the root listing only', /* root _assets absent from list(''); daily/_assets present in list('daily') */);
it('refuses to create or rename an item to _assets at the root', /* create('_assets','dir'), rename('x','_assets') → 'validation' */);
```

- [ ] **Step 3: Write the failing handler tests**

Extend `fakeService()` and the delegation test with both methods. `bytes: 'abc'`, `bytes: new Uint8Array(0)` and a missing `notePath` reject with `validation`.

- [ ] **Step 4: Run them to make sure they fail**

Run: `npx vitest run tests/shared/notes.test.ts tests/main/infrastructure/filesystem/node-file-operations-adapter.test.ts tests/main/application/services/notes-service.test.ts tests/main/ipc/notes-handlers.test.ts`
Expected: FAIL, missing exports and methods.

- [ ] **Step 5: Implement**

- File name is local time `yyyymmdd-hhmmss-<n>`. Claim the name with `fs.createFile` (exclusive; on `EEXIST` try `n + 1`), then `writeAtomic` over it, so two saves never share a name.
- Every path goes through `browser.locate`. `readAsset` resolves with `resolveNoteSrc`, maps `ENOENT` to `not_found`, and takes the mime from the extension: png, jpg, jpeg, gif, webp, svg.
- Reserved name message: `Esse nome é reservado.`

- [ ] **Step 6: Run the same tests; expected PASS.** Add both methods and the hidden `_assets` folder to the `notes.*` rows of `ipc-contract.md`.

### Task 2: Show images below their links

**Files:**
- Create: `src/renderer/lib/note-editor/image-links.ts`, `src/renderer/lib/note-editor/inline-images.ts`, `src/renderer/hooks/use-note-editor.ts`
- Modify: `src/shared/parts.ts:142` (export `codeRanges`), `src/renderer/lib/note-path.ts`, `src/renderer/hooks/use-notes.ts`, `src/renderer/components/workspace/EditorPanel.tsx` (`FileSubject`)
- Test: `tests/renderer/lib/note-editor/image-links.test.ts`, `tests/renderer/lib/note-editor/inline-images.test.ts`, `tests/renderer/components/workspace/EditorPanel.test.tsx`, `tests/renderer/components/workspace/NotesPanel.test.tsx` (the `isNotePath` block)

**Interfaces:**
- Consumes: `resolveNoteSrc`, `notes.readAsset`.
- Produces:

```ts
// note-path.ts
export function notePathOf(absPath: string): string | null;   // root-relative; null when not a note

// image-links.ts
export interface ImageLink { src: string; alt: string; to: number } // src decoded; `to` = end of the link's line
export function findImageLinks(markdown: string): ImageLink[];
export function imageMarkdown(src: string): string;           // `![](…)`, escaping what would break the link

// use-notes.ts
export const noteAssetQuery: (scopeId: string | null, notePath: string, src: string) => /* queryOptions for */ { dataUrl: string };

// inline-images.ts
export interface InlineImagesContext { client: QueryClient; scopeId: string | null; notePath: string }
export function inlineImages(ctx: InlineImagesContext): Extension;

// use-note-editor.ts — array identity is stable across renders; undefined when notePath is null
export function useNoteEditor(args: { notePath: string | null; onError: (message: string) => void }): Extension[] | undefined;
```

- [ ] **Step 1: Write the failing parser tests**

```ts
it('finds each image link with its line end', () => {
  expect(findImageLinks('a\n![x](b.png) c\n')).toEqual([{ src: 'b.png', alt: 'x', to: 15 }]);
});
it.each([
  ['![](<my file.png>)', 'my file.png'],
  ['![](my%20file.png "title")', 'my file.png'],
  ['![](100%.png)', '100%.png'],
])('reads the target of %s', (md, src) => expect(findImageLinks(md)[0]?.src).toBe(src));
it('ignores plain links, inline code and fenced code', () => {
  expect(findImageLinks('[a](b.png) `![](b.png)`\n\n```\n![](b.png)\n```')).toEqual([]);
});
it.each(['Reunião (1)-1.excalidraw.svg', 'a b#c?.png', '50%.png'])('round-trips %s', (name) =>
  expect(findImageLinks(imageMarkdown(name))).toMatchObject([{ src: name }]));
```

`imageMarkdown` percent-encodes only whitespace and `( ) < > # ? %`, so accents stay readable. A malformed `%` sequence is kept as written.

- [ ] **Step 2: Write the failing widget tests** (real `EditorView`, `QueryClient`, mocked `callIpc`)

- `![](a.png)` renders `[data-testid="note-image"]` with the returned data URL; the document text is unchanged.
- `https://x.dev/a.png` sets that `src` and makes no IPC call.
- A rejected read, a null `resolveNoteSrc`, and an `error` event on the `<img>` each show `[data-testid="note-image-missing"]` with `Imagem não encontrada`.
- Typing on another line keeps the same `<img>` node (no flicker).
- `client.invalidateQueries({ queryKey: ['note-asset'] })` with a new answer updates the `src`.
- After `view.destroy()` the query has 0 observers.

- [ ] **Step 3: Write the failing panel tests**

`FileSubject` with `external` and `/home/u/.air-ide/notes/a.md` holding `![](_assets/x.png)` shows `note-image`; the same content at `/home/u/Documents/a.md` does not. `notePathOf('/home/u/.air-ide/workspaces/w1/notes/x/b.md')` is `'x/b.md'`; a non-note gives `null`.

- [ ] **Step 4: Run** `npx vitest run tests/renderer/lib/note-editor tests/renderer/components/workspace/EditorPanel.test.tsx tests/renderer/components/workspace/NotesPanel.test.tsx`. Expected: FAIL.

- [ ] **Step 5: Implement**

- Block widgets must come from a `StateField` (CodeMirror rejects them from a `ViewPlugin`): `Decoration.widget({ widget, block: true, side: 1 })` at `to`, rebuilt on `docChanged`.
- The `WidgetType` compares `src` in `eq`, subscribes a `QueryObserver` in `toDOM`, unsubscribes in `destroy`, and calls `view.requestMeasure()` on image load.
- Query key `['note-asset', scopeId ?? 'home', resolvedPath]`, `staleTime: Infinity`, `retry: false`. `useNotesMutation` invalidates `['note-asset']` besides `['notes']`.
- `max-width: 100%`; placeholder styled as in `lib/part-links/styles.ts` (light and dark).
- Pass the extensions to both `MarkdownBody` uses in `FileSubject`; `onError` shows the panel's error toast.

- [ ] **Step 6: Run the same tests; expected PASS.**

### Task 3: Paste and drop images, with the phase 1 journey

**Files:**
- Create: `src/renderer/lib/note-editor/insert-images.ts`, `e2e/product/editor/notes-images.spec.ts`, `docs/product/editor/how-to/notes-images-and-drawings.md`
- Modify: `src/renderer/hooks/use-note-editor.ts`, `docs/product/editor/index.md`
- Test: `tests/renderer/lib/note-editor/insert-images.test.ts`

**Interfaces:**
- Consumes: `imageProblem`, `imageMarkdown`, `notes.saveAsset`.
- Produces: `insertImages(ctx: { save: (mime: string, bytes: Uint8Array) => Promise<{ src: string }>; onError: (message: string) => void }): Extension`

- [ ] **Step 1: Write the failing tests** (dispatch `paste`/`drop` events with a stub `clipboardData`/`dataTransfer`)

- Pasting a PNG saves it and inserts `![](_assets/x.png)` at the cursor.
- Two images go in as two lines, in order.
- Files **and** non-empty `text/plain`: `save` is not called and the event is not prevented. Files and only `text/html` (copy image in a browser): the image is saved.
- Pasting `image/tiff`, or an image over the limit: `onError` gets the `imageProblem` text, nothing is inserted.
- A failed `save`: `onError` gets its message, nothing is inserted.
- Dropping images inserts at the drop position and stops propagation, so the Workbench does not also open them as tabs. A drop with any other kind of file is left alone.
- A read-only editor ignores both. A view destroyed while `save` is pending gets no dispatch.

- [ ] **Step 2: Run** `npx vitest run tests/renderer/lib/note-editor/insert-images.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** with `EditorView.domEventHandlers`. Save one at a time; insert at the selection as it is when the save ends. A drop first moves the selection to `posAtCoords`.

- [ ] **Step 4: Run the same test; expected PASS.**

- [ ] **Step 5: Write the e2e journey** (seed and helpers as in `e2e/product/editor/notes.spec.ts`)

Paste with a synthetic `ClipboardEvent` in the page; never touch the system clipboard, which is the user's.

1. At Início, create `ideias`, type `Tela nova:`, paste a PNG → `note-image` visible below the link, file under `~/.air-ide/notes/_assets/`, no `_assets` row in the tree.
2. Type a link to a missing file → `Imagem não encontrada`.
3. Save, switch to `acme-api`, paste into its own note → its file is under `workspaces/acme/notes/_assets/`. Back at Início, reopening `ideias` shows the first image.

- [ ] **Step 6: Run** `npm run build && npx playwright test e2e/product/editor`. Expected: PASS.

- [ ] **Step 7: Document** pasting, dropping, linking, formats, the 10 MB limit and where files live, in the how-to; link it from the index.

**Phase 1 ends here: usable and reviewable on its own.**

---

# Phase 2 — drawings

### Task 4: Drawings in `NotesService`

**Files:**
- Create: `src/main/application/services/blank-drawing.ts`
- Modify: `src/shared/notes.ts`, `src/main/application/services/notes-service.ts`, `src/main/ipc/notes-handlers.ts`, `docs/technical/architecture/reference/ipc-contract.md`
- Test: the Task 1 service, handler and shared test files

**Interfaces — Produces:**

```ts
// src/shared/notes.ts
export type NoteKind = 'file' | 'dir' | 'drawing';             // what notes.create accepts
export const DRAWING_EXTENSION = '.excalidraw.svg';
export function isDrawingPath(path: string): boolean;          // case-insensitive
export function drawingSidecar(path: string): string;          // x.excalidraw.svg → x.excalidraw.png
// NotesService
create(path: string, kind: NoteKind): Promise<void>;
saveDrawing(path: string, svg: string, png: Uint8Array): Promise<void>;
// blank-drawing.ts
export const BLANK_DRAWING_SVG: string;
export const BLANK_DRAWING_PNG: Uint8Array;
```

IPC: `notes.saveDrawing { path, svg, png }`.

- [ ] **Step 1: Write the failing tests**

```ts
it('creates a drawing as a blank SVG with its PNG, listed as one row', async () => {
  const { svc } = build();
  await svc.create('daily/idea.excalidraw.svg', 'drawing');
  expect(await fs.readFile(join(root, 'daily/idea.excalidraw.svg'), 'utf8')).toBe(BLANK_DRAWING_SVG);
  expect(await exists(join(root, 'daily/idea.excalidraw.png'))).toBe(true);
  expect(await svc.list('daily')).toEqual([{ name: 'idea.excalidraw.svg', kind: 'file' }]);
});
it('embeds an empty scene in the blank SVG', () => {
  const payload = /<!-- payload-start -->(.+)<!-- payload-end -->/.exec(BLANK_DRAWING_SVG)![1]!;
  expect(JSON.parse(Buffer.from(payload, 'base64').toString())).toMatchObject({ type: 'excalidraw', elements: [] });
});
it('rejects a drawing without the .excalidraw.svg extension, or over an existing one');   // 'validation'
it('does not list a plain .svg');
it('writes the PNG before the SVG');            // spy on fs.writeAtomic: call order png, svg
it('keeps the old SVG when the PNG write fails');
it('refuses to save a drawing that no longer exists, and writes nothing');                // 'not_found', no PNG left
it('renames the sidecar with the drawing, replacing an orphan PNG at the target');
it('puts the SVG name back when the sidecar rename fails');
it('refuses to rename a drawing to another extension');                                   // 'validation'
it('trashes the sidecar with the drawing, and a drawing without one');                    // SVG then PNG; just the SVG
it('keeps the sidecar when the SVG could not be trashed');
```

Handlers: `notes.create` accepts `'drawing'`; `notes.saveDrawing` delegates, and rejects an empty `svg` or a non-`Uint8Array` `png`.

- [ ] **Step 2: Run** the three test files. Expected: FAIL.

- [ ] **Step 3: Implement**

`blank-drawing.ts` holds these exact values. The payload is the uncompressed form Excalidraw 0.18.1 still reads (checked in its `decodeSvgBase64Payload`):

```ts
const SCENE = Buffer.from(
  JSON.stringify({ type: 'excalidraw', version: 2, source: 'air-ide', elements: [], appState: {}, files: {} }),
).toString('base64');
export const BLANK_DRAWING_SVG =
  '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20"><metadata>' +
  '<!-- payload-type:application/vnd.excalidraw+json --><!-- payload-version:2 -->' +
  `<!-- payload-start -->${SCENE}<!-- payload-end -->` +
  '</metadata><rect width="20" height="20" fill="#ffffff"/></svg>';
/** 20×20 white. */
export const BLANK_DRAWING_PNG = new Uint8Array(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAAAAACo4kLRAAAAEUlEQVR4nGP4jwUwjAoOJkEA7J6OgOdVB2oAAAAASUVORK5CYII=', 'base64'));
```

Rename the SVG through `ops.rename` (it checks the name), then the sidecar through `fs.rename`. A sidecar that fails to trash is reported in `failed`.

- [ ] **Step 4: Run the same tests; expected PASS.** Update `ipc-contract.md`.

### Task 5: The drawing editor

**Files:**
- Create: `src/renderer/hooks/use-autosave.ts`, `src/renderer/components/workspace/drawing/DrawingTab.tsx`, `src/renderer/components/workspace/drawing/DrawingCanvas.tsx`
- Modify: `package.json`, `package-lock.json` (both already have uncommitted edits by the user: keep them), `scripts/postinstall.mjs`, `.gitignore`, `src/renderer/hooks/use-notes.ts`
- Test: `tests/renderer/hooks/use-autosave.test.tsx`, `tests/renderer/components/workspace/drawing/DrawingTab.test.tsx`, `tests/renderer/components/workspace/drawing/DrawingCanvas.test.tsx`

**Interfaces:**
- Consumes: `notes.readAsset`, `notes.saveDrawing`.
- Produces:

```ts
// use-autosave.ts
export function useAutosave(args: {
  save: () => Promise<void>; onDirtyChange: (dirty: boolean) => void; onError: (err: unknown) => void;
  delayMs?: number /* 1000 */; maxWaitMs?: number /* 10000 */;
}): { markDirty: () => void; flush: () => Promise<boolean> };   // flush: true = nothing left unsaved

// DrawingCanvas.tsx — default export, the only importer of @excalidraw/excalidraw
export interface DrawingFiles { svg: string; png: Uint8Array }
interface DrawingCanvasProps { svg: string; theme: 'light' | 'dark'; onChange: (exportFiles: () => Promise<DrawingFiles>) => void; onLoadError: () => void }

// DrawingTab.tsx
export function DrawingTab(props: {
  path: string; onDirtyChange: (dirty: boolean) => void;
  registerSave?: (save: (() => Promise<boolean>) | null) => void;
}): React.ReactElement;

// use-notes.ts
export const useSaveDrawing: () => /* mutation of */ { path: string; svg: string; png: Uint8Array }; // invalidates ['note-asset'] only
```

- [ ] **Step 1: Install.** `npm install --save-exact @excalidraw/excalidraw@0.18.1`. Extend `postinstall.mjs` to copy `node_modules/@excalidraw/excalidraw/dist/prod/fonts` to `src/renderer/public/excalidraw/fonts`; git-ignore `src/renderer/public/excalidraw/`. Run `node scripts/postinstall.mjs` and check that `src/renderer/public/excalidraw/fonts/Excalifont` exists.

- [ ] **Step 2: Write the failing autosave tests** (fake timers)

- Saves once, 1000 ms after the last of several `markDirty` calls.
- With a `markDirty` every 500 ms, the first save happens by 10 000 ms.
- `onDirtyChange(true)` on the first change; `false` only after the save resolves.
- A change during a save leaves it dirty and causes a second save; two saves never overlap.
- `flush()` saves now and resolves `true`; with nothing dirty it resolves `true` without saving; during a running save it waits for it, then saves what is newer.
- A failed save: `onError`, still dirty, `flush()` resolves `false`, and the next change tries again.
- Unmount clears the timer and does not save (the owner flushes before closing).

- [ ] **Step 3: Write the failing component tests**

`DrawingCanvas` (mock `@excalidraw/excalidraw`):
- The first `onChange` after load is the baseline and is not reported. Later ones are reported only when elements or `viewBackgroundColor` changed, not on selection or zoom.
- `exportFiles()` calls `exportToSvg` with `appState.exportEmbedScene: true` and `exportToBlob` with `mimeType: 'image/png'`; both get `exportBackground: true`, `exportWithDarkMode: false`, the same non-deleted elements and the same `files`.
- When `loadFromBlob` rejects, `onLoadError` is called and Excalidraw is not rendered.

`DrawingTab` (mock `./DrawingCanvas.js`):
- Reads `notes.readAsset { notePath: path, src: <file name> }` and passes the decoded SVG text, accents included.
- A read error or `onLoadError` shows the `EmptyState` `Não foi possível abrir o desenho`; no `notes.saveDrawing` is ever sent.
- A change sends `notes.saveDrawing { path, svg, png }` after the delay; when `path` changes first, it goes to the new path.
- A failed save shows `Não foi possível salvar <file name>` with `Tentar de novo`.
- `registerSave` receives a function that flushes.

- [ ] **Step 4: Run** `npx vitest run tests/renderer/hooks/use-autosave.test.tsx tests/renderer/components/workspace/drawing`. Expected: FAIL.

- [ ] **Step 5: Implement**

- The `lazy()` factory sets `window.EXCALIDRAW_ASSET_PATH = new URL('./excalidraw/', document.baseURI).href` **before** `import('./DrawingCanvas.js')`.
- `DrawingCanvas` imports `@excalidraw/excalidraw/index.css`. Detect changes with `hashElementsVersion` plus the background color. Load with `loadFromBlob(new Blob([svg], { type: 'image/svg+xml' }), null, null)`.
- `langCode="pt-BR"`, `theme` from the MUI palette mode. `UIOptions.canvasActions`: `export`, `loadScene`, `saveAsImage`, `saveToActiveFile`, `toggleTheme` all `false`. Own `<MainMenu>` with only `ClearCanvas` and `ChangeCanvasBackground`, which drops the share and social links. Hide `.sidebar-trigger` (the library) with a scoped style.
- Use the 0.18.1 signatures, `exportToSvg({ elements, appState, files })`. The online docs show a newer `{ data, config }` form that 0.18.1 does not have.

- [ ] **Step 6: Run the same tests; expected PASS.**

### Task 6: Drawing tabs and the Notas tree

**Files:**
- Modify: `src/renderer/screens/workspace/open-tabs.ts`, `src/renderer/screens/workspace/WorkspaceScreen.tsx`, `src/renderer/components/workspace/workbench-tab.ts`, `src/renderer/lib/tab-tone.ts` (`'drawing'`, same tone as `'file'`), `src/renderer/lib/pending-delete-store.ts`, `src/renderer/components/workspace/NotesPanel.tsx`, `src/renderer/components/workspace/ExplorerPanelContent.tsx` (both `NotesPanel` uses), `src/renderer/hooks/use-notes.ts` (`useCreateNote` takes `NoteKind`)
- Test: `tests/renderer/components/workspace/NotesPanel.test.tsx`, `tests/renderer/screens/workspace/WorkspaceScreen.test.tsx`, `tests/renderer/lib/pending-delete-store.test.ts`

**Interfaces:**
- Consumes: `DrawingTab`, `isDrawingPath`, `DRAWING_EXTENSION`.
- Produces:

```ts
// OpenTab gains (not persisted, like notes):
| { id: string; kind: 'drawing'; path: string; dirty?: boolean }
// workbench-tab.ts — what the undoable delete calls a drawing's tab; tabIdentity() returns it for drawing tabs
export const drawingKey = (path: string): string => `drawing:${path}`;
// WorkspaceScreen
const openDrawingTab: (path: string) => void;
// NotesPanel props gain
onOpenDrawing: (path: string) => void;
onRenamed: (from: string, to: string) => void;
```

- [ ] **Step 1: Write the failing tests**

NotesPanel:
- The header shows `Nova nota`, `Nova pasta` and, third, `Novo desenho` (`testId` `notes-new-drawing`). "Novo desenho" + `ideia` sends `notes.create { path: 'ideia.excalidraw.svg', kind: 'drawing' }`, then `onOpenDrawing('ideia.excalidraw.svg')`.
- A drawing row opens through `onOpenDrawing`, never `notes.open`, and has its own icon (`PenTool`).
- Renaming a drawing preselects the name without `.excalidraw.svg`; typing `plano`, `plano.svg` or `plano.excalidraw.svg` all send `plano.excalidraw.svg`.
- A successful rename of a drawing or folder calls `onRenamed(from, to)`.

`matchesKey`: `drawing:daily/a.excalidraw.svg` matches key `drawing:daily/`, and not `drawing:dai/`.

WorkspaceScreen (mock `DrawingTab`):
- Opening the same drawing twice gives one active tab.
- After `onRenamed('daily', 'diario')`, the tab of `daily/a.excalidraw.svg` is the same mounted instance with path `diario/a.excalidraw.svg`; opening the new path focuses it.
- Closing a dirty drawing tab calls its registered save, shows no dialog, and closes. If the save returns `false`, the unsaved dialog appears with the file name.
- Switching scope with a dirty drawing: the save resolves **before** `workspace.switchTo` is sent.
- Deleting a drawing, or the folder holding it, hides its tab at once; "Desfazer" brings it back; after the window it is gone.

- [ ] **Step 2: Run** the three test files. Expected: FAIL.

- [ ] **Step 3: Implement**

- Tab ids are `drawing:#<n>` from `newTabSeq`; look tabs up by `path`. The id must survive a rename, or the canvas remounts and loses strokes.
- `settleDirtyTabs` first awaits the registered save of each dirty drawing, then asks only about what is still unsaved. It already guards closing, scope switch and quit.
- `isDirty`, `isEditableTab` and `dirtyTabName` include `drawing`. `toPersisted` returns `[]` for it.
- `matchesKey` treats a key ending in `/` as a prefix. Deletes pass `closes`: `[drawingKey(path)]` for a drawing, `[drawingKey(path) + '/']` for a folder, unchanged for a note.

- [ ] **Step 4: Run the same tests; expected PASS.**

### Task 7: "Desenhar aqui" and drawings inside notes

**Files:**
- Create: `src/renderer/lib/note-editor/draw-command.ts`
- Modify: `src/renderer/hooks/use-note-editor.ts`, `src/renderer/lib/note-editor/inline-images.ts`, `src/renderer/lib/pending-delete-store.ts`, `src/renderer/components/workspace/EditorPanel.tsx`, `src/renderer/screens/workspace/WorkspaceScreen.tsx`
- Test: `tests/renderer/lib/note-editor/draw-command.test.ts`, `tests/renderer/lib/note-editor/inline-images.test.ts`, `tests/renderer/components/workspace/EditorPanel.test.tsx`

**Interfaces:**
- Consumes: `imageMarkdown`, `drawingKey`, `matchesKey`, `openDrawingTab`, `notes.list`, `notes.create`.
- Produces:

```ts
// draw-command.ts
export function drawCommandSource(draw: (view: EditorView) => void): CompletionSource;
/** `daily/a.md` + names in `daily` → `daily/a-<n>.excalidraw.svg`, first free n from 1. */
export function nextDrawingPath(notePath: string, siblings: readonly string[]): string;
// pending-delete-store.ts, for code outside React
export function isDeletePending(id: string): boolean;
export function subscribePendingDeletes(listener: () => void): () => void;
// useNoteEditor args and EditorPanel's file subject gain
onOpenDrawing?: (path: string) => void;
```

- [ ] **Step 1: Write the failing tests**

- The source offers `Desenhar aqui` for `/`, `/des` and `texto /`; nothing for `/xyz`, `http://`, `a/b`, or inside a code fence.
- Choosing it removes the typed `/des`, then calls `draw`.
- `nextDrawingPath('daily/a.md', ['a-1.excalidraw.svg'])` is `'daily/a-2.excalidraw.svg'`; `nextDrawingPath('b.txt', [])` is `'b-1.excalidraw.svg'`.
- EditorPanel: choosing it in `Reunião (1).md` sends `notes.create { path: 'Reunião (1)-1.excalidraw.svg', kind: 'drawing' }`, inserts `![](Reunião%20%281%29-1.excalidraw.svg)`, and calls `onOpenDrawing` with the path. A failed create shows its message and inserts nothing.
- Inline image: while `markDeletePending([drawingKey('a-1.excalidraw.svg')], true)` the note shows the placeholder; with `false` the image returns. A pending key `drawing:daily/` covers the drawings inside `daily`.

- [ ] **Step 2: Run** `npx vitest run tests/renderer/lib/note-editor tests/renderer/components/workspace/EditorPanel.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement**

- Add `autocompletion({ override: [drawCommandSource(…)], icons: false })` for notes, with `filter: false` in the result as in `lib/part-links/completion.ts`. Reuse `codeRanges` for the code check.
- Insert the link before opening the tab, at the selection as it is when the create ends.
- The image widget also subscribes to `subscribePendingDeletes` and unsubscribes in `destroy`.

- [ ] **Step 4: Run the same tests; expected PASS.**

### Task 8: Drawing journey, bundle check, docs

**Files:**
- Create: `e2e/product/editor/notes-drawings.spec.ts`
- Modify: `docs/product/editor/how-to/notes-images-and-drawings.md`, `docs/technical/architecture/reference/architecture.md` (the file-operations paragraph, line 289)

- [ ] **Step 1: Write the e2e journey.** Strokes are real mouse moves on the canvas; the driven tab is always the one in front.

1. "Novo desenho" → `fluxo`; the tab opens. Draw a rectangle and the text `login`. The dirty mark clears by itself; both files exist, the PNG starts with the PNG signature, and the SVG contains `data:font/woff2`.
2. No request during step 1 went to `esm.sh` (collect `page.on('request')`).
3. Draw one more shape and close the tab at once → no dialog. Reopen and wait for the canvas: move one shape, and the saved SVG's scene still has every element.
4. In the note `ideias`, type `/`, pick "Desenhar aqui", draw, go back to the note → the drawing shows below its link.
5. Delete that drawing → no row, the note shows `Imagem não encontrada`. "Desfazer" → row and image return; both files are on disk.
6. Draw in `fluxo` and switch to `acme-api` at once → the stroke is in `~/.air-ide/notes/`, nothing was written under `workspaces/acme/notes/`, and the workspace's Notas lists no drawing.

- [ ] **Step 2: Run** `npm run build && npx playwright test e2e/product/editor`. Expected: PASS. If `data:font/woff2` is missing, the fonts did not load over `file://`: fix `EXCALIDRAW_ASSET_PATH`, not the test.

- [ ] **Step 3: Check the bundle.** `grep -rl "excalidraw" out/renderer/assets/*.js`: the entry chunk named in `out/renderer/index.html` may hold only our own strings, not the library. Report the entry chunk's size before and after phase 2, and the lazy chunk's size.

- [ ] **Step 4: Document** drawings in the how-to (create, `/`, autosave, the PNG next to the SVG, rename does not update links), and assets and drawings in the architecture paragraph.

- [ ] **Step 5: Final gate.** `npm run typecheck && npm run lint && npm test`. Expected: all green.

- [ ] **Step 6: Report what was not verified:** the look in light and dark, fonts on screen, a real paste from the macOS clipboard, and a real drop from Finder.
