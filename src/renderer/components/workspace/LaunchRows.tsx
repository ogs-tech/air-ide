import { Box, Button, Typography } from '@mui/material';
import { Play } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { isRunning, LAUNCH_GROUP_MAX, type LaunchEntry } from '../../lib/launch-picker.js';
import type { TerminalSnapshot } from '../../../shared/terminal.js';

interface LaunchRowsProps {
  /** Supported configs of one folder, already ranked (running, recents, file order). */
  entries: readonly LaunchEntry[];
  /** The folder's `launch.json` could not be read. */
  hasError: boolean;
  terminals: readonly TerminalSnapshot[];
  onRun: (entry: LaunchEntry) => void;
  /** ▶ on a running config focuses its tab instead of starting a duplicate. */
  onOpenTerminal: (terminal: TerminalSnapshot) => void;
  /** "Ver todas": the workspace-wide picker. */
  onOpenLaunchPicker: () => void;
}

/** One folder's launch configs as ▶ rows (at most {@link LAUNCH_GROUP_MAX}), shown above that folder's terminals. */
export function LaunchRows({ entries, hasError, terminals, onRun, onOpenTerminal, onOpenLaunchPicker }: LaunchRowsProps): React.ReactElement | null {
  if (entries.length === 0 && !hasError) return null;
  const first = entries[0];
  // Test ids carry the folder alias in a multi-folder workspace (the same name can exist in two folders).
  const suffix = first?.folderLabel ? `-${first.folderLabel}` : '';
  return (
    <>
      {entries.slice(0, LAUNCH_GROUP_MAX).map((entry) => {
        const live = isRunning(entry, terminals);
        const id = `${entry.folderLabel ? `${entry.folderLabel}-` : ''}${entry.config.name}`;
        return (
          <Box
            key={entry.config.name}
            data-testid={`terminals-launch-row-${id}`}
            sx={{ display: 'flex', alignItems: 'center', gap: 0.75, pl: 1.5, pr: 1.5, py: 0.25, fontSize: '0.75rem' }}
          >
            <Button
              size="small"
              data-testid={`terminals-launch-run-${id}`}
              aria-label={`Executar ${entry.config.name}`}
              sx={{ minWidth: 0, p: 0.25 }}
              onClick={() => (live ? onOpenTerminal(live) : onRun(entry))}
            >
              <Icon glyph={Play} size={12} />
            </Button>
            <Typography component="span" noWrap sx={{ fontSize: 'inherit', fontFamily: (t) => t.ogs.fonts.mono }}>
              {entry.config.name}
            </Typography>
            {live && (
              <Typography component="span" data-testid={`terminals-launch-running-${id}`} sx={{ ml: 'auto', flexShrink: 0, fontSize: '0.7rem', color: 'success.main' }}>
                ● rodando
              </Typography>
            )}
          </Box>
        );
      })}
      {entries.length > LAUNCH_GROUP_MAX && (
        <Box
          component="button"
          type="button"
          data-testid={`terminals-launch-see-all${suffix}`}
          onClick={onOpenLaunchPicker}
          sx={{ display: 'block', px: 1.5, py: 0.25, border: 0, bgcolor: 'transparent', color: 'text.secondary', fontSize: '0.7rem', cursor: 'pointer', textAlign: 'left', '&:hover': { color: 'text.primary' } }}
        >
          {`Ver todas (${entries.length})…`}
        </Box>
      )}
      {hasError && (
        <Typography variant="caption" color="error" data-testid="terminals-launch-error" sx={{ display: 'block', px: 1.5, py: 0.25 }}>
          launch.json inválido
        </Typography>
      )}
    </>
  );
}
