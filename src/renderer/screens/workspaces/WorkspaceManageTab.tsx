import { useState } from 'react';
import { Alert, Box, Button, ButtonBase, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import { Folder, FolderPlus, TriangleAlert, X } from 'lucide-react';
import { Icon } from '../../components/ds/Icon.js';
import {
  useActiveWorkspace,
  useAddWorkspaceFolder,
  useDeleteWorkspace,
  useRelocateWorkspaceFolder,
  useRemoveWorkspaceFolder,
  useRenameWorkspace,
  useWorkspaces,
} from '../../hooks/use-workspaces.js';
import { useSessions } from '../../hooks/use-sessions.js';
import { useTerminals } from '../../hooks/use-terminals.js';
import { callIpc } from '../../lib/ipc.js';
import { endingSummary } from '../../lib/workspace-ending.js';
import { clearWorkspaceUndo, offerWorkspaceUndo } from '../../lib/workspace-undo-store.js';
import { confirmDiscardUnsavedTabs, confirmQuit } from '../../lib/workspace-tabs-guard.js';
import { openWorkspaceManage } from '../../lib/workspace-area-store.js';
import { folderAliases, workspaceFolders, type Workspace, type WorkspaceListing } from '../../../shared/workspace.js';

/** A change that ends the workspace's sessions, waiting on the answer to the question in its row. */
interface Question {
  /** The row asking: a folder path, `'add'` or `'remove'`. */
  at: string;
  title: string;
  summary: string;
  confirmLabel: string;
  run: () => Promise<unknown>;
}

const baseName = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

const pickFolder = async (): Promise<string | null> => {
  const picked = await callIpc<{ canceled: boolean; path?: string }>('dialog.selectFolder', {});
  return picked.canceled || !picked.path ? null : picked.path;
};

/** The one place a workspace is managed, open or closed. */
export function WorkspaceManageTab({ workspaceId }: { workspaceId: string }): React.ReactElement | null {
  const { data: workspaces } = useWorkspaces();
  const workspace = workspaces?.find((w) => w.id === workspaceId);
  if (workspace === undefined) return null;
  return (
    <Box data-testid="workspace-manage" sx={{ maxWidth: 640, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
      <NameField workspace={workspace} />
      <Manage workspace={workspace} />
    </Box>
  );
}

function Manage({ workspace }: { workspace: WorkspaceListing }): React.ReactElement {
  const { data: activeWorkspace } = useActiveWorkspace();
  const isOpen = activeWorkspace?.id === workspace.id;
  const { data: sessions } = useSessions();
  // Terminals only exist in the open workspace.
  const { data: terminals } = useTerminals(activeWorkspace != null);
  const addFolder = useAddWorkspaceFolder();
  const removeFolder = useRemoveWorkspaceFolder();
  const relocateFolder = useRelocateWorkspaceFolder();
  const deleteWorkspace = useDeleteWorkspace();
  const [question, setQuestion] = useState<Question | null>(null);
  const [error, setError] = useState<string | null>(null);

  const folders = workspaceFolders(workspace);
  const aliases = folderAliases(workspace);
  const { missingFolders, ...record } = workspace;
  const before: Workspace = record;

  const summary = (): string | null =>
    endingSummary(
      (sessions ?? []).filter((s) => s.scopeId === workspace.id && s.status === 'running').length,
      isOpen ? (terminals ?? []).filter((t) => t.workspaceId === workspace.id && t.status === 'running').length : 0,
    );

  const attempt = (action: () => Promise<unknown>): void => {
    setError(null);
    action().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  };

  /** Asks first when something is running; otherwise does it at once and offers `undo`. */
  const change = async (ask: Omit<Question, 'summary' | 'run'>, run: () => Promise<unknown>, undo?: () => void): Promise<void> => {
    clearWorkspaceUndo();
    const ending = summary();
    if (ending !== null) {
      setQuestion({ ...ask, summary: ending, run });
      return;
    }
    // `false`: the user backed out at the unsaved-changes dialog, so there is nothing to undo.
    if ((await run()) !== false) undo?.();
  };

  /** A folder edit of the open workspace rebuilds it: unsaved edits are settled first. */
  const editFolders = async (nextFolders: string[], edit: () => Promise<unknown>): Promise<boolean> => {
    if (!isOpen) {
      await edit();
      return true;
    }
    // Left with a missing folder, main goes to Início: the tabs have to go with the workspace.
    const goesHome = nextFolders.some((f) => missingFolders.includes(f));
    if (!(await (goesHome ? confirmDiscardUnsavedTabs({ terminalsConfirmed: true }) : confirmQuit()))) return false;
    await edit();
    if (goesHome) openWorkspaceManage(workspace.id);
    return true;
  };

  const askRemoveFolder = (folder: string): void => {
    const name = aliases[folder]!;
    attempt(() =>
      change(
        { at: folder, title: `Remover ${name} do workspace?`, confirmLabel: 'Encerrar e remover' },
        () =>
          editFolders(
            folders.filter((f) => f !== folder),
            () => removeFolder.mutateAsync({ id: workspace.id, path: folder }),
          ),
        () =>
          offerWorkspaceUndo({
            message: `Pasta ${name} removida do workspace`,
            before,
            reopen: false,
            leavesMissing: missingFolders.length > 0,
          }),
      ),
    );
  };

  const askAddFolder = (): void => {
    attempt(async () => {
      const path = await pickFolder();
      if (path === null) return;
      await change({ at: 'add', title: `Adicionar ${baseName(path)}?`, confirmLabel: 'Encerrar e adicionar' }, () =>
        editFolders([...folders, path], () => addFolder.mutateAsync({ id: workspace.id, path })),
      );
    });
  };

  const askRelocate = (from: string): void => {
    attempt(async () => {
      const to = await pickFolder();
      if (to === null) return;
      await change({ at: from, title: `Localizar ${aliases[from]!}?`, confirmLabel: 'Encerrar e localizar' }, () =>
        editFolders(
          folders.map((f) => (f === from ? to : f)),
          () => relocateFolder.mutateAsync({ id: workspace.id, from, to }),
        ),
      );
    });
  };

  const askRemoveWorkspace = (): void => {
    attempt(() =>
      change(
        { at: 'remove', title: `Remover ${workspace.name}?`, confirmLabel: 'Encerrar e remover' },
        async () => {
          // Main goes home first for the open one, so its tabs go too. Terminals were asked about above.
          if (isOpen && !(await confirmDiscardUnsavedTabs({ terminalsConfirmed: true }))) return;
          await deleteWorkspace.mutateAsync(workspace.id);
          if (summary() === null) {
            const leavesMissing = missingFolders.length > 0;
            offerWorkspaceUndo({ message: `${workspace.name} removido`, before, reopen: isOpen && !leavesMissing, leavesMissing });
          }
        },
      ),
    );
  };

  const asking = (at: string): React.ReactElement | null =>
    question?.at !== at ? null : (
      <QuestionRow
        question={question}
        onCancel={() => setQuestion(null)}
        onConfirm={() => {
          setQuestion(null);
          attempt(question.run);
        }}
      />
    );

  return (
    <>
      <Box>
        <Typography variant="subtitle2" component="h2" sx={{ mb: 1 }}>
          Pastas
        </Typography>
        {folders.map((folder) => {
          const name = aliases[folder]!;
          const missing = missingFolders.includes(folder);
          return (
            asking(folder) ?? (
              <Box
                key={folder}
                data-testid={`workspace-folder-${name}`}
                sx={(theme) => ({
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  minHeight: 40,
                  px: 1,
                  borderRadius: 1,
                  ...(missing ? { bgcolor: `${theme.palette.warning.main}1a` } : {}),
                })}
              >
                <Box component="span" sx={{ display: 'inline-flex', color: missing ? 'warning.main' : 'text.secondary' }}>
                  <Icon glyph={missing ? TriangleAlert : Folder} size={14} />
                </Box>
                <Typography variant="body2" noWrap>
                  {name}
                </Typography>
                <Typography variant="caption" noWrap color="text.secondary" sx={{ flex: 1, minWidth: 0 }}>
                  {folder}
                </Typography>
                {missing && (
                  <>
                    <Typography variant="caption" color="warning.main" sx={{ whiteSpace: 'nowrap' }}>
                      não encontrada
                    </Typography>
                    <Button size="small" data-testid={`workspace-folder-relocate-${name}`} onClick={() => askRelocate(folder)}>
                      Localizar…
                    </Button>
                  </>
                )}
                {folders.length > 1 && (
                  <Tooltip title="Remover do workspace">
                    <IconButton
                      size="small"
                      data-testid={`workspace-folder-remove-${name}`}
                      aria-label={`Remover pasta ${name} do workspace`}
                      onClick={() => askRemoveFolder(folder)}
                    >
                      <Icon glyph={X} size={14} />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            )
          );
        })}
        {folders.length > 1 && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            Hooks, MCP e plugins valem só para a primeira pasta.
          </Typography>
        )}
        {asking('add') ?? (
          <Button
            size="small"
            data-testid="workspace-add-folder"
            startIcon={<Icon glyph={FolderPlus} size={14} />}
            onClick={askAddFolder}
            sx={{ mt: 1 }}
          >
            Adicionar pasta…
          </Button>
        )}
      </Box>
      {error !== null && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      <Box>
        <Typography variant="subtitle2" component="h2" sx={{ mb: 1 }}>
          Remover workspace
        </Typography>
        {asking('remove') ?? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
              Sai da lista do app. As pastas e os arquivos continuam no disco.
            </Typography>
            <Button size="small" color="error" variant="outlined" data-testid="workspace-remove" onClick={askRemoveWorkspace}>
              Remover
            </Button>
          </Box>
        )}
      </Box>
    </>
  );
}

/** Cancelar sits last, where the × just was, and has focus: a double click or a stray Enter ends nothing. */
function QuestionRow({
  question,
  onCancel,
  onConfirm,
}: {
  question: Question;
  onCancel: () => void;
  onConfirm: () => void;
}): React.ReactElement {
  const button = { px: 1.25, py: 0.5, borderRadius: 0.75, fontSize: '0.75rem', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } };
  return (
    <Box
      data-testid="workspace-question"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
      sx={(theme) => ({
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        minHeight: 40,
        px: 1,
        borderRadius: 1,
        bgcolor: `${theme.palette.error.main}0d`,
        boxShadow: `inset 2px 0 0 ${theme.palette.error.main}`,
      })}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2">{question.title}</Typography>
        <Typography variant="caption" color="text.secondary">
          {question.summary}
        </Typography>
      </Box>
      <ButtonBase data-testid="workspace-question-confirm" onClick={onConfirm} sx={{ ...button, fontWeight: 600, color: 'error.main' }}>
        {question.confirmLabel}
      </ButtonBase>
      <ButtonBase data-testid="workspace-question-cancel" autoFocus onClick={onCancel} sx={{ ...button, color: 'text.secondary' }}>
        Cancelar
      </ButtonBase>
    </Box>
  );
}

function NameField({ workspace }: { workspace: WorkspaceListing }): React.ReactElement {
  const rename = useRenameWorkspace();
  // `null`: showing the saved name; a string: what is being typed, or waiting to be saved.
  const [draft, setDraft] = useState<string | null>(null);
  const empty = draft !== null && draft.trim() === '';

  const commit = (): void => {
    const name = draft?.trim() ?? '';
    if (name === '' || name === workspace.name) {
      setDraft(null);
      return;
    }
    // An earlier removal's undo would bring the old name back with it.
    clearWorkspaceUndo();
    rename.mutate({ id: workspace.id, name }, { onSettled: () => setDraft(null) });
  };

  return (
    <Box>
      <Typography variant="subtitle2" component="h2" sx={{ mb: 1 }}>
        Nome
      </Typography>
      <TextField
        fullWidth
        size="small"
        value={draft ?? workspace.name}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          // Enter saves through the blur, so there is a single way to save.
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(null);
        }}
        error={empty || rename.isError}
        helperText={
          empty
            ? 'O workspace precisa de um nome. O anterior será mantido.'
            : rename.isError
              ? rename.error.message
              : 'Só muda como ele aparece no app. A pasta no disco mantém o nome.'
        }
        slotProps={{ htmlInput: { 'data-testid': 'workspace-manage-name', 'aria-label': 'Nome do workspace' } }}
      />
    </Box>
  );
}
