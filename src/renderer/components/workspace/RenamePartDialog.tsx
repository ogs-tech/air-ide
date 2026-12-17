import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import type { PartUser } from '../../../shared/parts.js';

interface RenamePartDialogProps {
  name: string;
  newName: string;
  users: readonly PartUser[];
  /** Folders whose links could not be read, so they will not be updated. */
  unreachable: readonly string[];
  onUpdate: () => void;
  onRenameOnly: () => void;
  onCancel: () => void;
  /** `false` when the rename already happened, so there is only the links to decide. */
  cancellable?: boolean;
  /** `.md` for a part, which is named by its file; empty for a skill or agent. */
  suffix?: string;
}

/** Asked before renaming a part other texts point to. */
export function RenamePartDialog({ name, newName, users, unreachable, onUpdate, onRenameOnly, onCancel, cancellable = true, suffix = '.md' }: RenamePartDialogProps): React.ReactElement {
  const pointing = users.length === 1 ? '1 texto aponta' : `${users.length} textos apontam`;
  return (
    <Dialog open onClose={onCancel} maxWidth="xs" fullWidth aria-labelledby="rename-part-title">
      <DialogTitle id="rename-part-title">{`Atualizar os links para ${newName}${suffix}?`}</DialogTitle>
      <DialogContent>
        {users.length > 0 && (
          <>
            <Typography variant="body2">{`${pointing} para ${name}${suffix}.`}</Typography>
            <Box component="ul" sx={{ pl: 2.5, my: 1, fontSize: '0.8125rem', color: 'text.secondary' }}>
              {users.map((user, index) => (
                <li key={index}>{`${user.label} · ${user.place}`}</li>
              ))}
            </Box>
          </>
        )}
        {unreachable.length > 0 && (
          <Typography variant="body2" color="warning.main">{`Não foi possível ler: ${unreachable.join(', ')}`}</Typography>
        )}
      </DialogContent>
      <DialogActions>
        {cancellable && <Button onClick={onCancel}>Cancelar</Button>}
        <Button onClick={onRenameOnly}>Só renomear</Button>
        <Button variant="contained" onClick={onUpdate}>
          Renomear e atualizar links
        </Button>
      </DialogActions>
    </Dialog>
  );
}
