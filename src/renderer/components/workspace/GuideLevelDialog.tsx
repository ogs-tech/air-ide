import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';

interface GuideLevelDialogProps {
  /** What the instructions are for. */
  name: string;
  onPick: (level: 'workspace' | 'personal') => void;
  onCancel: () => void;
}

/** Where the instructions apply: this workspace's instruction or Global's. Not asked at Início, which has only Global. */
export function GuideLevelDialog({ name, onPick, onCancel }: GuideLevelDialogProps): React.ReactElement {
  return (
    <Dialog open onClose={onCancel} maxWidth="xs" fullWidth aria-labelledby="guide-level-title" data-testid="guide-level-dialog">
      <DialogTitle id="guide-level-title">Onde vale?</DialogTitle>
      <DialogContent>
        <DialogContentText>Em que instrução escrever como usar <strong>{name}</strong>.</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancelar</Button>
        <Button variant="outlined" onClick={() => onPick('personal')}>Global</Button>
        <Button variant="contained" onClick={() => onPick('workspace')}>Neste workspace</Button>
      </DialogActions>
    </Dialog>
  );
}

interface GuideImportDialogProps {
  /** The file of a channel found at the level, which the app has not imported. */
  file: string;
  onImport: () => void;
  onCancel: () => void;
}

/** Creating the level's instruction would replace the file a channel keeps there, so the file is imported first. */
export function GuideImportDialog({ file, onImport, onCancel }: GuideImportDialogProps): React.ReactElement {
  return (
    <Dialog open onClose={onCancel} maxWidth="xs" fullWidth aria-labelledby="guide-import-title" data-testid="guide-import-dialog">
      <DialogTitle id="guide-import-title">Importar {file} antes?</DialogTitle>
      <DialogContent>
        <DialogContentText>
          Este nível já tem <strong>{file}</strong>, que o app ainda não importou. Criar as instruções agora o substituiria.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancelar</Button>
        <Button variant="contained" onClick={onImport}>Importar e continuar</Button>
      </DialogActions>
    </Dialog>
  );
}
