import { useState } from 'react';
import { Box, Button, Checkbox, CircularProgress, FormControlLabel, TextField } from '@mui/material';
import type { CommitDraft } from '../../../../shared/session.js';

interface CommitBoxProps {
  stagedCount: number;
  /** The repo has something to commit, staged or not — what the ✦ needs. */
  hasChanges: boolean;
  busy: boolean;
  /** Resolves on success (the box then clears), rejects on failure (the message is kept). */
  onCommit: (message: string, amend: boolean) => Promise<void>;
  /** Starts a session that proposes the message; absent = no channel can run it, so no button. */
  onCommitWithAi?: () => void;
  /** What the `commit` skill is doing for this repo, if anything. */
  draft?: CommitDraft;
  /** Opens the tab of the draft's session. */
  onOpenDraft?: () => void;
}

const aiButtonSx = { textTransform: 'none', minWidth: 0, ml: 'auto' } as const;

/** Message field + "✦ Commit com IA" (or the state of the draft it started) + "Commit" — ⌘/Ctrl+Enter submits. Amend lifts the "something staged" requirement. */
export function CommitBox({ stagedCount, hasChanges, busy, onCommit, onCommitWithAi, draft, onOpenDraft }: CommitBoxProps): React.ReactElement {
  const proposed = draft?.message;
  const [message, setMessage] = useState(proposed ?? '');
  const [seen, setSeen] = useState(proposed);
  const [amend, setAmend] = useState(false);
  const canCommit = !busy && message.trim().length > 0 && (amend || stagedCount > 0);

  // Set when a proposal arrived over text the user typed: it waits for "Usar sugestão".
  const [held, setHeld] = useState(false);

  // A new proposal fills the field, but never over the user's own text; a discarded one leaves with it.
  if (proposed !== seen) {
    setSeen(proposed);
    const untouched = message.trim() === '' || message === seen;
    if (untouched) setMessage(proposed ?? '');
    setHeld(!untouched && proposed !== undefined);
  }

  const submit = (): void => {
    if (!canCommit) return;
    onCommit(message, amend).then(
      () => {
        setMessage('');
        setAmend(false);
      },
      () => undefined, // reported by the caller; keep the message for a retry
    );
  };

  const aiButton = (): React.ReactNode => {
    if (draft?.state === 'generating') {
      return (
        <Button size="small" onClick={onOpenDraft} data-testid="git-commit-ai-generating" startIcon={<CircularProgress size={10} />} sx={aiButtonSx}>
          Gerando… · Abrir
        </Button>
      );
    }
    if (draft?.state === 'needs-you') {
      return (
        <Button size="small" color="warning" onClick={onOpenDraft} data-testid="git-commit-ai-answer" sx={aiButtonSx}>
          ● Responder
        </Button>
      );
    }
    if (held && proposed !== undefined && message !== proposed) {
      return (
        <Button
          size="small"
          onClick={() => {
            setMessage(proposed);
            setHeld(false);
          }} data-testid="git-commit-ai-use" sx={aiButtonSx}>
          ✦ Usar sugestão
        </Button>
      );
    }
    if (!onCommitWithAi) return null;
    return (
      <Button size="small" disabled={busy || !hasChanges} onClick={onCommitWithAi} data-testid="git-commit-ai" sx={aiButtonSx}>
        {draft ? '✦ Gerar de novo' : '✦ Commit com IA'}
      </Button>
    );
  };

  return (
    <Box sx={{ px: 1.5, py: 1, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <TextField
        size="small"
        multiline
        minRows={2}
        maxRows={8}
        placeholder="Mensagem do commit (⌘↵ para commitar)"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
        slotProps={{
          htmlInput: { 'data-testid': 'git-commit-message', 'aria-label': 'Mensagem do commit' },
        }}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}>
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={amend}
              onChange={(e) => setAmend(e.target.checked)}
              slotProps={{
                input: {
                  'data-testid': 'git-commit-amend',
                } as React.InputHTMLAttributes<HTMLInputElement>,
              }}
            />
          }
          label="Amend"
          slotProps={{ typography: { variant: 'caption' } }}
        />
        {aiButton()}
        <Button
          size="small"
          variant="contained"
          disabled={!canCommit}
          onClick={submit}
          data-testid="git-commit-btn"
        >
          {amend ? 'Amend' : stagedCount > 0 ? `Commit (${stagedCount})` : 'Commit'}
        </Button>
      </Box>
    </Box>
  );
}
