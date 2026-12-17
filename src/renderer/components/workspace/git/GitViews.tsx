import { Alert, Box, Typography } from '@mui/material';
import { ExplorerToolbar } from '../ExplorerToolbar.js';
import { CommitBar } from './CommitBar.js';
import { DiscardConfirmDialog } from './DiscardConfirmDialog.js';
import { GitChangesList } from './GitChangesList.js';
import { GitErrorAlert } from './GitErrorAlert.js';
import { GitInitCard } from './GitInit.js';
import { RepoSelector } from './RepoSelector.js';
import { groupChanges } from './git-decorations.js';
import { useGitActions } from './use-git-actions.js';
import { useGitStatus } from '../../../hooks/use-git.js';
import { useRepoFocus } from '../../../hooks/use-repo-focus.js';
import type { FolderRouting } from '../../../hooks/use-folder-routing.js';
import type { GitDiffSource } from '../../../../shared/git.js';

interface GitViewProps {
  gitPolling: boolean;
  onOpenGitDiff: (args: { path: string; source: GitDiffSource }) => void;
}

interface RepoGitViewProps extends GitViewProps {
  /** The repository shown; omitted = the primary folder (single-folder workspace). */
  folder?: string;
  /** Names the repo in the branch picker of a multi-folder workspace. */
  folderLabel?: string;
  /** Scopes the init card's dismissal. */
  dismissKey: string | undefined;
  /** Folder-relative path → workspace-relative, the form diff tabs use. */
  toWorkspacePath: (path: string) => string;
  /** The repo selector, in a multi-folder workspace. */
  leading?: React.ReactNode;
}

/**
 * One repository's Git view: header (repo selector, branch, sync), the Staged and Changes sections, and one primary
 * "Commit (n)" pinned at the bottom.
 */
function RepoGitView({ folder, folderLabel, dismissKey, toWorkspacePath, leading, gitPolling, onOpenGitDiff }: RepoGitViewProps): React.ReactElement {
  const status = useGitStatus({ visible: gitPolling, ...(folder !== undefined ? { folder } : {}) });
  const actions = useGitActions(folder);
  const data = status.data;
  const repo = data?.isRepo ? data : null;
  const staged = repo ? groupChanges(repo.files).staged : [];

  return (
    <>
      <ExplorerToolbar
        status={{ isPending: status.isPending, error: status.error, data }}
        actions={actions}
        leading={leading}
        {...(folder !== undefined ? { folder } : {})}
        {...(folderLabel !== undefined ? { folderLabel } : {})}
      />
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {actions.error && <GitErrorAlert report={actions.error} onClose={actions.clearError} onPullAndRetry={actions.sync} />}
        {repo && repo.state !== 'clean' && (
          <Alert severity="warning" sx={{ mx: 1.5, mt: 1, mb: 1 }} data-testid="git-state-banner">
            Operação em andamento ({repo.state}). Resolva ou aborte pelo terminal.
          </Alert>
        )}
        {repo && (
          <GitChangesList
            files={repo.files}
            busy={actions.busy}
            onStage={(paths) => actions.stage(paths)}
            onUnstage={(paths) => actions.unstage(paths)}
            onDiscard={(files) => actions.requestDiscard(files)}
            onOpenDiff={(path, source) => onOpenGitDiff({ path: toWorkspacePath(path), source })}
          />
        )}
        {repo?.truncated && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 1.5, py: 0.5 }} data-testid="git-truncated">
            Mostrando os primeiros {repo.files.length} arquivos.
          </Typography>
        )}
        {data && !data.isRepo && dismissKey !== undefined && <GitInitCard workspaceId={dismissKey} busy={actions.busy} onInit={actions.init} />}
      </Box>
      {repo && <CommitBar stagedCount={staged.length} changedCount={repo.files.length} actions={actions} {...(folder !== undefined ? { folder } : {})} />}
      <DiscardConfirmDialog files={actions.pendingDiscard} onCancel={actions.cancelDiscard} onConfirm={actions.confirmDiscard} />
    </>
  );
}

/** The Git view of a single-folder workspace. `workspaceId` is only for the init card's dismissal. */
export function SingleRepoGitView({ workspaceId, gitPolling, onOpenGitDiff }: GitViewProps & { workspaceId: string | undefined }): React.ReactElement {
  return <RepoGitView dismissKey={workspaceId} toWorkspacePath={(path) => path} gitPolling={gitPolling} onOpenGitDiff={onOpenGitDiff} />;
}

/**
 * The Git view of a multi-folder workspace: the same view as a single folder, for the repo in focus. The selector in
 * the header switches repos and pins the choice for the workspace; the footer chip reads the same focus.
 */
export function RepositoriesView({ workspaceId, routing, gitPolling, onOpenGitDiff }: GitViewProps & { workspaceId: string | undefined; routing: FolderRouting }): React.ReactElement {
  const { queries, focus, extraDirty, setFocus } = useRepoFocus({ workspaceId, routing, gitPolling });
  // Until a status says which folder is a repo, show the first folder rather than an empty view.
  const folder = focus ?? routing.folders[0] as string;
  const alias = routing.aliases[folder] ?? folder;
  return (
    // `key`: switching repos remounts the body, so one repo's error, busy flag or discard dialog never shows on another.
    <RepoGitView
      key={folder}
      folder={folder}
      folderLabel={alias}
      dismissKey={workspaceId === undefined ? undefined : `${workspaceId}:${folder}`}
      toWorkspacePath={(path) => routing.join(folder, path)}
      leading={<RepoSelector routing={routing} queries={queries} focus={folder} extraDirty={extraDirty} onSelect={setFocus} />}
      gitPolling={gitPolling}
      onOpenGitDiff={onOpenGitDiff}
    />
  );
}
