import { useEffect, useState } from 'react';
import { Box, Button, IconButton, InputBase, Tooltip } from '@mui/material';
import { FilePlus, Folder, FolderPlus, NotebookText, Pencil, PenTool, Trash2 } from 'lucide-react';
import { SectionAction, SectionHeader } from '../ds/ContainerChrome.js';
import { EmptyState } from '../ds/EmptyState.js';
import { Icon } from '../ds/Icon.js';
import { TreeRow } from '../ds/TreeRow.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { UNDO_DELETE_WINDOW_MS, useUndoableDelete } from '../../hooks/use-undoable-delete.js';
import { DRAWING_EXTENSION, isDrawingPath } from '../../../shared/notes.js';
import { drawingKey } from './workbench-tab.js';
import { openNote, useCreateNote, useNotes, useRenameNote, useTrashNotes } from '../../hooks/use-notes.js';

const joinPath = (dir: string, name: string): string => (dir === '' ? name : `${dir}/${name}`);
const hasNoteExtension = (name: string): boolean => /\.(md|txt)$/i.test(name);
/** `plano`, `plano.svg` and `plano.excalidraw.svg` all name the same drawing. */
const withDrawingExtension = (name: string): string => `${name.replace(/(\.excalidraw)?\.svg$/i, '')}${DRAWING_EXTENSION}`;

/** What the single inline name input is doing: a new item inside `dir`, or renaming `path`. */
type Draft = { mode: 'file' | 'dir' | 'drawing'; dir: string } | { mode: 'rename'; dir: string; path: string; name: string; isDir: boolean };

function NameInput({ initial, onCommit, onCancel, pl }: { initial: string; onCommit: (name: string) => void; onCancel: () => void; pl: number }): React.ReactElement {
  return (
    <Box sx={{ pl, pr: 1, py: 0.25 }}>
      <InputBase
        autoFocus
        fullWidth
        defaultValue={initial}
        placeholder="Nome"
        inputProps={{ 'aria-label': 'Nome' }}
        onFocus={(e) => e.target.setSelectionRange(0, initial.replace(/\.(md|txt|excalidraw\.svg)$/i, '').length)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
          if (e.key === 'Enter') {
            const name = (e.target as HTMLInputElement).value.trim();
            if (name === '') onCancel();
            else onCommit(name);
          }
        }}
        onBlur={onCancel}
        sx={{ fontSize: '0.8125rem', px: 0.75, border: 1, borderColor: 'info.main', borderRadius: 0.5 }}
      />
    </Box>
  );
}

function RowAction({ label, glyph, onClick }: { label: string; glyph: typeof Pencil; onClick: () => void }): React.ReactElement {
  return (
    <Tooltip title={label}>
      <IconButton
        size="small"
        aria-label={label}
        sx={{ p: 0.25 }}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        <Icon glyph={glyph} size={12} />
      </IconButton>
    </Tooltip>
  );
}

interface LevelProps {
  dir: string;
  depth: number;
  draft: Draft | null;
  setDraft: (draft: Draft | null) => void;
  expanded: ReadonlySet<string>;
  toggle: (path: string) => void;
  pendingKeys: ReadonlySet<string>;
  onCommit: (draft: Draft, name: string) => void;
  onOpen: (path: string) => void;
  onOpenDrawing: (path: string) => void;
  onDelete: (path: string, name: string, isDir: boolean) => void;
  /** Reports whether the root has nothing to show, for the empty state. */
  onEmpty?: ((empty: boolean) => void) | undefined;
}

function NotesLevel(props: LevelProps): React.ReactElement | null {
  const { dir, depth, draft, setDraft, expanded, toggle, pendingKeys, onCommit, onOpen, onOpenDrawing, onDelete } = props;
  const { data } = useNotes(dir);
  const pl = 1 + depth * 1.5;
  const entries = (data ?? []).filter((entry) => !pendingKeys.has(joinPath(dir, entry.name)));
  const { onEmpty } = props;
  const empty = data !== undefined && entries.length === 0;
  useEffect(() => onEmpty?.(empty), [onEmpty, empty]);
  const creating = draft !== null && draft.mode !== 'rename' && draft.dir === dir;

  return (
    <>
      {creating && <NameInput pl={pl + 2} initial="" onCancel={() => setDraft(null)} onCommit={(name) => onCommit(draft, name)} />}
      {entries.map((entry) => {
        const path = joinPath(dir, entry.name);
        const isDir = entry.kind === 'dir';
        const isDrawing = !isDir && isDrawingPath(entry.name);
        if (draft?.mode === 'rename' && draft.path === path) {
          return <NameInput key={path} pl={pl + 2} initial={entry.name} onCancel={() => setDraft(null)} onCommit={(name) => onCommit(draft, name)} />;
        }
        return (
          <Box key={path}>
            <TreeRow
              testId={`note-row-${path}`}
              pl={pl}
              chevron={isDir ? (expanded.has(path) ? 'expanded' : 'collapsed') : 'spacer'}
              glyph={isDir ? Folder : isDrawing ? PenTool : NotebookText}
              primary={entry.name}
              onClick={() => (isDir ? toggle(path) : isDrawing ? onOpenDrawing(path) : onOpen(path))}
              actions={
                <>
                  {isDir && <RowAction label={`Nova nota em ${entry.name}`} glyph={FilePlus} onClick={() => { if (!expanded.has(path)) toggle(path); setDraft({ mode: 'file', dir: path }); }} />}
                  <RowAction label={`Renomear ${entry.name}`} glyph={Pencil} onClick={() => setDraft({ mode: 'rename', dir, path, name: entry.name, isDir })} />
                  <RowAction label={`Excluir ${entry.name}`} glyph={Trash2} onClick={() => onDelete(path, entry.name, isDir)} />
                </>
              }
            />
            {isDir && expanded.has(path) && <NotesLevel {...props} dir={path} depth={depth + 1} onEmpty={undefined} />}
          </Box>
        );
      })}
    </>
  );
}

/**
 * The Notas view: the active scope's private Markdown notes (Início = general,
 * a workspace = its own). A note opens through `onOpenNote` as an editor tab;
 * deleting hides the row and commits after an undo window.
 */
export function NotesPanel({
  onOpenNote,
  onOpenDrawing,
  onRenamed,
}: {
  onOpenNote: (absolutePath: string) => void;
  /** A drawing row was opened, or a new one just created; `path` is relative to the notes root. */
  onOpenDrawing: (path: string) => void;
  /** A drawing or folder was renamed: tabs open under the old path follow it. */
  onRenamed: (from: string, to: string) => void;
}): React.ReactElement {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [rootEmpty, setRootEmpty] = useState(false);
  const [error, setError] = useState<ToastMessage | null>(null);
  const create = useCreateNote();
  const rename = useRenameNote();
  const trash = useTrashNotes();
  const undo = useUndoableDelete();

  const fail = (err: unknown): void => setError({ variant: 'error', message: err instanceof Error ? err.message : String(err) });
  const toggle = (path: string): void =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  const open = (path: string): void => void openNote(path).then(({ absolutePath }) => onOpenNote(absolutePath), fail);

  const commit = (current: Draft, name: string): void => {
    setDraft(null);
    if (current.mode === 'rename') {
      const drawing = isDrawingPath(current.path);
      const newName = drawing ? withDrawingExtension(name) : !current.isDir && !hasNoteExtension(name) ? `${name}.md` : name;
      rename.mutate(
        { path: current.path, newName },
        { onSuccess: (result) => (drawing || current.isDir ? onRenamed(current.path, result.path) : undefined), onError: fail },
      );
      return;
    }
    const finalName = current.mode === 'drawing' ? withDrawingExtension(name) : current.mode === 'file' && !hasNoteExtension(name) ? `${name}.md` : name;
    const path = joinPath(current.dir, finalName);
    if (current.dir !== '') setExpanded((prev) => new Set(prev).add(current.dir));
    create.mutate(
      { path, kind: current.mode },
      { onSuccess: () => (current.mode === 'file' ? open(path) : current.mode === 'drawing' ? onOpenDrawing(path) : undefined), onError: fail },
    );
  };

  const startDraft = (mode: 'file' | 'dir' | 'drawing'): void => setDraft({ mode, dir: '' });

  return (
    <Box data-testid="notes-panel" sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <SectionHeader
        level="view"
        title="Notas"
        testId="explorer-notes-header"
        actions={
          <>
            <SectionAction label="Nova nota" testId="notes-new-note" glyph={FilePlus} onClick={() => startDraft('file')} />
            <SectionAction label="Nova pasta" testId="notes-new-folder" glyph={FolderPlus} onClick={() => startDraft('dir')} />
            <SectionAction label="Novo desenho" testId="notes-new-drawing" glyph={PenTool} onClick={() => startDraft('drawing')} />
          </>
        }
      />
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', py: 0.5 }}>
        <NotesLevel
          dir=""
          depth={0}
          draft={draft}
          setDraft={setDraft}
          expanded={expanded}
          toggle={toggle}
          pendingKeys={undo.pendingKeys}
          onCommit={commit}
          onOpen={open}
          onOpenDrawing={onOpenDrawing}
          onDelete={(path, name, isDir) =>
            undo.requestDelete({
              key: path,
              message: `"${name}" excluída`,
              // A drawing's tab hides with it; so do the drawings inside a folder.
              ...(isDrawingPath(path) ? { closes: [drawingKey(path)] } : isDir ? { closes: [`${drawingKey(path)}/`] } : {}),
              commit: async () => {
                const { failed } = await trash.mutateAsync([path]);
                if (failed.length > 0) throw new Error(failed[0]?.message ?? 'falha ao mover para a lixeira');
              },
            })
          }
          onEmpty={setRootEmpty}
        />
        {rootEmpty && draft === null && (
          <Box sx={{ p: 1.5 }}>
            <EmptyState
              testId="notes"
              glyph={NotebookText}
              title="Nenhuma nota ainda"
              description="Notas são arquivos Markdown privados — ficam fora do repositório."
              cta={<Button size="small" variant="outlined" onClick={() => startDraft('file')}>Nova nota</Button>}
            />
          </Box>
        )}
      </Box>
      <Toast toast={undo.toast ?? error} durationMs={undo.toast ? UNDO_DELETE_WINDOW_MS : 4000} onDismiss={undo.toast ? undo.dismissToast : () => setError(null)} />
    </Box>
  );
}
