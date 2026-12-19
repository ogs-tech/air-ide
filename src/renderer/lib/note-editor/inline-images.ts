import { QueryObserver, type QueryClient } from '@tanstack/react-query';
import { StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { noteAssetQuery } from '../../hooks/use-notes.js';
import { isDrawingPath, resolveNoteSrc } from '../../../shared/notes.js';
import { drawingKey } from '../../components/workspace/workbench-tab.js';
import { isDeletePending, subscribePendingDeletes } from '../pending-delete-store.js';
import { findImageLinks } from './image-links.js';

export interface InlineImagesContext {
  client: QueryClient;
  /** `null` is Início. Part of the cache key so scopes never mix. */
  scopeId: string | null;
  /** Root-relative path of the note being edited. */
  notePath: string;
}

const REMOTE = /^https?:\/\//i;
const MISSING_TEXT = 'Imagem não encontrada';

type Shown = { kind: 'loading' } | { kind: 'ok'; url: string } | { kind: 'missing' };

class ImageWidget extends WidgetType {
  private static readonly teardown = new WeakMap<HTMLElement, () => void>();

  constructor(
    private readonly src: string,
    private readonly ctx: InlineImagesContext,
  ) {
    super();
  }

  override eq(other: ImageWidget): boolean {
    return this.src === other.src && this.ctx === other.ctx;
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-note-image';
    const img = document.createElement('img');
    img.dataset['testid'] = 'note-image';
    img.alt = '';
    const placeholder = document.createElement('span');
    placeholder.className = 'cm-note-image-missing';
    placeholder.dataset['testid'] = 'note-image-missing';
    placeholder.textContent = MISSING_TEXT;

    let failed = false;
    let last: Shown = { kind: 'loading' };
    const resolved = resolveNoteSrc(this.ctx.notePath, this.src);
    // A drawing waiting out its undo window is as good as gone; Desfazer brings the image back.
    const pendingDelete = (): boolean => resolved !== null && isDrawingPath(resolved) && isDeletePending(drawingKey(resolved));
    const paint = (): void => {
      if (last.kind === 'missing' || failed || pendingDelete()) {
        wrap.replaceChildren(placeholder);
      } else if (last.kind === 'ok') {
        if (img.getAttribute('src') !== last.url) img.src = last.url;
        wrap.replaceChildren(img);
      } else {
        wrap.replaceChildren();
      }
      view.requestMeasure();
    };
    const show = (shown: Shown): void => {
      last = shown;
      paint();
    };
    img.addEventListener('load', () => view.requestMeasure());
    img.addEventListener('error', () => {
      failed = true;
      paint();
    });
    const stopWatching = subscribePendingDeletes(paint);

    if (REMOTE.test(this.src)) {
      ImageWidget.teardown.set(wrap, stopWatching);
      show({ kind: 'ok', url: this.src });
      return wrap;
    }
    if (resolved === null) {
      ImageWidget.teardown.set(wrap, stopWatching);
      show({ kind: 'missing' });
      return wrap;
    }
    const observer = new QueryObserver(this.ctx.client, noteAssetQuery(this.ctx.scopeId, this.ctx.notePath, this.src));
    const render = (result: ReturnType<QueryObserver['getCurrentResult']>): void => {
      const data = result.data as { dataUrl: string } | undefined;
      if (result.isError) show({ kind: 'missing' });
      else if (data) {
        failed = false;
        show({ kind: 'ok', url: data.dataUrl });
      } else show({ kind: 'loading' });
    };
    const unsubscribe = observer.subscribe(render);
    render(observer.getCurrentResult());
    ImageWidget.teardown.set(wrap, () => {
      unsubscribe();
      stopWatching();
    });
    return wrap;
  }

  override destroy(dom: HTMLElement): void {
    ImageWidget.teardown.get(dom)?.();
    ImageWidget.teardown.delete(dom);
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** Block widgets cannot come from a ViewPlugin, so the decorations live in a StateField. */
export function inlineImages(ctx: InlineImagesContext): Extension {
  const build = (state: EditorState): DecorationSet =>
    Decoration.set(
      findImageLinks(state.doc.toString()).map((link) =>
        Decoration.widget({ widget: new ImageWidget(link.src, ctx), block: true, side: 1 }).range(link.to),
      ),
      true,
    );
  return StateField.define<DecorationSet>({
    create: build,
    update: (value, tr) => (tr.docChanged ? build(tr.state) : value),
    provide: (field) => EditorView.decorations.from(field),
  });
}
