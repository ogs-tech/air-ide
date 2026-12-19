// What `notes.create` writes for a new drawing. The payload is the uncompressed form
// Excalidraw 0.18.1 still reads (its `decodeSvgBase64Payload`), so the file opens as an empty scene.
const SCENE = Buffer.from(
  JSON.stringify({ type: 'excalidraw', version: 2, source: 'air-ide', elements: [], appState: {}, files: {} }),
).toString('base64');

export const BLANK_DRAWING_SVG =
  '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20"><metadata>' +
  '<!-- payload-type:application/vnd.excalidraw+json --><!-- payload-version:2 -->' +
  `<!-- payload-start -->${SCENE}<!-- payload-end -->` +
  '</metadata><rect width="20" height="20" fill="#ffffff"/></svg>';

/** 20×20 white. */
export const BLANK_DRAWING_PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAAAAACo4kLRAAAAEUlEQVR4nGP4jwUwjAoOJkEA7J6OgOdVB2oAAAAASUVORK5CYII=',
    'base64',
  ),
);
