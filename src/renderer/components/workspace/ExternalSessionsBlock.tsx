import { useState } from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { IpcCallError } from '../../lib/ipc.js';
import { useSetExternalConsent } from '../../hooks/use-external-sessions.js';
import type { SessionRowState } from '../../lib/session-attention.js';
import type { ExternalSession } from '../../../shared/external-session.js';

export function externalStateOf(session: ExternalSession): SessionRowState {
  return session.closed ? 'exited' : (session.activity ?? 'idle');
}

/** The conversation can be taken over once nothing is typing into it (idle or closed) and its folder is known. */
export function canAssumeExternal(session: ExternalSession): boolean {
  const state = externalStateOf(session);
  return session.cwd !== null && (state === 'idle' || state === 'exited');
}

/** One-time consent: exact state needs hooks in the harnesses' own config; "Só estimado" touches nothing. */
export function ExternalConsentBanner(): React.ReactElement {
  const setConsent = useSetExternalConsent();
  const [error, setError] = useState<string | null>(null);
  const choose = (mode: 'exact' | 'estimated'): void => {
    setError(null);
    setConsent(mode).catch((err: unknown) => setError(err instanceof IpcCallError ? err.message : String(err)));
  };
  return (
    <Alert
      severity="info"
      data-testid="external-consent-banner"
      sx={{ mx: 0.75, mb: 0.75, alignItems: 'flex-start', '& .MuiAlert-message': { minWidth: 0, flex: 1 } }}
    >
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        Ver o estado exato de sessões fora do app
      </Typography>
      {/* A path has no spaces to wrap at: let it break anywhere rather than run past the panel's edge. */}
      <Typography variant="caption" sx={{ display: 'block', '& code': { overflowWrap: 'anywhere' } }}>
        Adiciona hooks de estado a <code>~/.claude/settings.json</code> e <code>~/.cursor/hooks.json</code> (só as entradas do app; removível em Configurações).
      </Typography>
      {/* Below the text, not in the Alert's `action` slot: that slot sits beside the message and squeezes it to one word per line in a narrow panel. */}
      <Stack direction="row" spacing={0.5} useFlexGap sx={{ mt: 0.75, flexWrap: 'wrap' }}>
        <Button size="small" color="inherit" onClick={() => choose('estimated')} data-testid="external-consent-estimated">
          Só estimado
        </Button>
        <Button size="small" variant="outlined" color="inherit" onClick={() => choose('exact')} data-testid="external-consent-exact">
          Ativar
        </Button>
      </Stack>
      {error && (
        <Typography variant="caption" color="error" role="alert">
          {error}
        </Typography>
      )}
    </Alert>
  );
}
