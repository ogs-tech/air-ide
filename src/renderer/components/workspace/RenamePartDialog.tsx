import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import type { PartUser } from '../../../shared/instruction-parts.js';

interface RenamePartDialogProps {
  name: string;
  newName: string;
  users: readonly PartUser[];
  /** Folders whose links could not be read, so they will not be updated. */
  unreachable: readonly string[];
  onUpdate: () => void;
  onRenameOnly: () => void;
  onCancel: () => void;
}

/** Asked before renaming a part other texts point to. */
export function RenamePartDialog({ name, newName, users, unreachable, onUpdate, onRenameOnly, onCancel }: RenamePartDialogProps): React.ReactElement {
  const pointing = users.length === 1 ? '1 instrução aponta' : `${users.length} instruções apontam`;
  return (
    <Dialog open onClose={onCancel} maxWidth="xs" fullWidth aria-labelledby="rename-part-title">
      <DialogTitle id="rename-part-title">{`Atualizar os links para ${newName}.md?`}</DialogTitle>
      <DialogContent>
        {users.length > 0 && (
          <>
            <Typography variant="body2">{`${pointing} para ${name}.md.`}</Typography>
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
        <Button onClick={onCancel}>Cancelar</Button>
        <Button onClick={onRenameOnly}>Só renomear</Button>
        <Button variant="contained" onClick={onUpdate}>
          Renomear e atualizar links
        </Button>
      </DialogActions>
    </Dialog>
  );
}
