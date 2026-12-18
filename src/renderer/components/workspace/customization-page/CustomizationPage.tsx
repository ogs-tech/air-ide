import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Box, TextField } from '@mui/material';
import { entityUrn, isAppSource, isWorkspaceSource, type Scope, type Agent, type Skill } from '../../../../shared/entity.js';
import { AGENT_PLUGIN_TITLE } from '../../../../shared/agent-plugin-info.js';
import type { SyncResult } from '../../../../shared/sync-result.js';
import { invalidateHealth } from '../../../hooks/use-health-report.js';
import { startAppSkill } from '../../../lib/app-skill-starter.js';
import { useRegisterSave } from '../../../hooks/use-register-save.js';
import { useUiPreferences } from '../../../hooks/use-ui-settings.js';
import { usePartLinks } from '../../../hooks/use-part-links.js';
import { PARTS_QUERY_KEY } from '../../../hooks/use-parts.js';
import { useCustomizationRelink } from '../use-customization-relink.js';
import { levelOfEntity } from '../../../lib/customization-ref.js';
import { INSTRUCTION_OWNER, levelKey, type PartOwner } from '../../../../shared/parts.js';
import { partLinkSx } from '../../../lib/part-links/styles.js';
import { frontmatterCompletions, frontmatterExtensions } from '../../../lib/customization-file/codemirror-frontmatter.js';
import { fromEditableText, toEditableText, type EditableEntity } from '../../../lib/customization-file/customization-text.js';
import { displayPath } from '../../../lib/customization-file/display-path.js';
import {
  analyzeCustomizationText,
  DESCRIPTION_MAX,
  isMissingRequired,
  NAME_PATTERN,
  nameMessage,
  serverProblems,
  summarizeProblems,
  type Problem,
} from '../../../lib/customization-file/problems.js';
import { entityBody } from '../../../lib/entity-body.js';
import { callIpc, IpcCallError } from '../../../lib/ipc.js';
import { onPartRenamed, rewriteDraft, type PartRenamedEvent } from '../../../lib/part-links/index.js';
import { describeFailure } from '../../../lib/operation-error.js';
import { MarkdownBody } from '../../ds/MarkdownBodyView.js';
import { SyncReportModal } from '../../SyncReportModal.js';
import { Toast, type ToastMessage } from '../../Toast.js';
import { useDiskFollow } from '../../../hooks/use-disk-follow.js';
import { DiskConflictNotice } from './DiskConflictNotice.js';
import { PageFooter } from './PageFooter.js';
import { PageHeader, type PageMode } from './PageHeader.js';
import { PathLine } from './PathLine.js';

export interface CustomizationPageProps {
  initial: EditableEntity;
  /** The list's entry for this tab's item, as it is now: the page follows it. */
  current?: EditableEntity | undefined;
  isCreate: boolean;
  /** The open workspace, or `null` at Início: a draft offers `Este workspace` only when there is one. */
  workspaceId: string | null;
  onSaved: (saved: EditableEntity) => void | Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  /** See `useRegisterSave`. */
  registerSave?: ((save: (() => Promise<boolean>) | null) => void) | undefined;
  active?: boolean | undefined;
}

type Kind = EditableEntity['kind'];

const COPY: Record<Kind, { label: string; draftTitle: string; create: string }> = {
  skill: { label: 'skill', draftTitle: 'Nova skill', create: 'Criar skill' },
  agent: { label: 'agente', draftTitle: 'Novo agente', create: 'Criar agente' },
  instruction: { label: 'instrução', draftTitle: 'Nova instrução', create: 'Criar instrução' },
};

const DRAFT_TEMPLATE = '---\nname: \ndescription: \n---\n\n';

/** Fields of a named (workspace) instruction: they live in its sidecar, not in the file. */
interface Fields {
  name: string;
  description: string;
}

function startingText(entity: EditableEntity, isCreate: boolean): string {
  if (entity.file) return entity.file.content;
  const blank = entity.name === '' && entity.description === '' && entityBody(entity) === '';
  return isCreate && blank && entity.kind !== 'instruction' ? DRAFT_TEMPLATE : toEditableText(entity);
}

/** The entity placed in `scope`; a folder of a multi-folder workspace applies to the workspace choice only. */
function placeIn(entity: EditableEntity, scope: Scope, workspaceId: string | null, folder: string | undefined): EditableEntity {
  const { scopeId: _scopeId, folder: _folder, ...rest } = entity;
  if (scope === 'workspace' && workspaceId !== null) {
    return { ...rest, scopes: [scope], scopeId: workspaceId, ...(folder !== undefined ? { folder } : {}) } as EditableEntity;
  }
  return { ...rest, scopes: ['personal'] } as EditableEntity;
}

/** A skill, agent or instruction as one page: the Workbench tab is the file. Creating opens it as a draft. */
export function CustomizationPage({
  initial,
  current,
  isCreate,
  workspaceId,
  onSaved,
  onDirtyChange,
  registerSave,
  active,
}: CustomizationPageProps): React.ReactElement {
  const readOnly = !isWorkspaceSource(initial.source);
  const pluginSource = initial.source.kind === 'plugin' ? initial.source : null;
  const fromApp = isAppSource(initial.source);
  const kind = initial.kind;
  const queryClient = useQueryClient();
  const { wordWrap } = useUiPreferences();

  /** The entity as last read or saved: source of everything the file does not show. */
  const [base, setBase] = useState(initial);
  const [text, setText] = useState(() => startingText(initial, isCreate));
  const [fields, setFields] = useState<Fields>({ name: initial.name, description: initial.description });
  const [enabled, setEnabled] = useState(initial.enabled !== false);
  const [scope, setScope] = useState<Scope>(initial.scopes[0] ?? 'personal');
  const [baseline, setBaseline] = useState(() => ({
    text,
    name: initial.name,
    description: initial.description,
    enabled: initial.enabled !== false,
  }));
  const [mode, setMode] = useState<PageMode>('file');
  const [serverFound, setServerFound] = useState<Problem[]>([]);
  const [serverFields, setServerFields] = useState<Partial<Fields>>({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [syncReport, setSyncReport] = useState<SyncResult[]>([]);

  const follow = useDiskFollow({
    initial: startingText(initial, isCreate),
    disk: current && !isCreate ? startingText(current, false) : undefined,
    mine: text,
    base: baseline.text,
    take: (disk) => {
      if (!current) return;
      setBase(current);
      setText(disk);
      setFields({ name: current.name, description: current.description });
      setBaseline((b) => ({ ...b, text: disk, name: current.name, description: current.description }));
    },
    rebase: (disk) => {
      if (current) setBase(current);
      setBaseline((b) => ({ ...b, text: disk }));
    },
  });
  // Ativa is not part of the file's text, so it follows the list on its own.
  const listEnabled = current && !isCreate ? current.enabled !== false : undefined;
  const [seenEnabled, setSeenEnabled] = useState(initial.enabled !== false);
  if (listEnabled !== undefined && listEnabled !== seenEnabled) {
    setSeenEnabled(listEnabled);
    setEnabled(listEnabled);
    setBaseline((b) => ({ ...b, enabled: listEnabled }));
  }

  const named = kind === 'instruction' && base.scopes[0] === 'workspace';
  const parsed = useMemo(() => fromEditableText(base, text), [base, text]);
  const name = kind === 'instruction' ? (named ? fields.name : base.name) : parsed.entity.name;

  const problems = useMemo(
    () => (readOnly ? [] : [...analyzeCustomizationText(kind, text, parsed), ...serverFound].sort((a, b) => a.line - b.line)),
    [readOnly, kind, text, parsed, serverFound],
  );
  // A draft says what is still missing in the footer, not as an error on a line nobody typed yet.
  const shown = useMemo(() => (isCreate ? problems.filter((p) => !isMissingRequired(p)) : problems), [isCreate, problems]);
  const level =
    base.scopes[0] === 'workspace'
      ? { scope: 'workspace' as const, ...(base.folder !== undefined ? { folder: base.folder } : {}) }
      : { scope: 'personal' as const };
  const owner: PartOwner = kind === 'instruction' ? INSTRUCTION_OWNER : { kind, name: base.name };
  const [sources] = useState(() => (kind === 'instruction' ? [] : [frontmatterCompletions(kind)]));
  const links = usePartLinks({
    level,
    owner,
    // A new skill or agent has no folder for parts until it has a name.
    canCreate: kind === 'instruction' || (!readOnly && !isCreate),
    moreSources: sources,
    onError: (message) => setToast({ variant: 'error', message }),
  });
  const extensions = useMemo(
    () => {
      if (kind === 'instruction') return links.extensions;
      if (readOnly) return frontmatterExtensions({ kind, getProblems: () => shown });
      return [...frontmatterExtensions({ kind, getProblems: () => shown, completion: false }), ...links.extensions];
    },
    [kind, shown, links, readOnly],
  );

  const nameError = !named
    ? undefined
    : (serverFields.name ?? (isCreate && fields.name !== '' && !NAME_PATTERN.test(fields.name) ? nameMessage(fields.name) : undefined));
  const descriptionError = !named
    ? undefined
    : (serverFields.description ??
      (fields.description.length > DESCRIPTION_MAX ? `description passa de ${DESCRIPTION_MAX} caracteres` : undefined));
  const fieldErrors = [nameError, descriptionError].filter((e) => e !== undefined).length;

  const missing =
    isCreate &&
    (named ? fields.name.trim() === '' || fields.description.trim() === '' : problems.some(isMissingRequired));
  const blocked = missing || fieldErrors > 0 || shown.some((p) => p.severity === 'error');
  const dirty =
    !readOnly &&
    (text !== baseline.text ||
      enabled !== baseline.enabled ||
      (named && (fields.name !== baseline.name || fields.description !== baseline.description)));

  const notifyDirtyChange = useEffectEvent((next: boolean) => onDirtyChange(next));
  useEffect(() => notifyDirtyChange(dirty), [dirty]);

  // A renamed part: the open text gets the new path and keeps the person's own edits.
  const followRename = useEffectEvent((event: PartRenamedEvent) => {
    setText((current) => rewriteDraft(current, level, owner, event));
    setBaseline((current) => ({ ...current, text: rewriteDraft(current.text, level, owner, event) }));
  });
  useEffect(() => onPartRenamed((event) => followRename(event)), []);
  const { relink, dialog: relinkDialog } = useCustomizationRelink();

  const clearServerErrors = (): void => {
    if (serverFound.length > 0) setServerFound([]);
    if (serverFields.name !== undefined || serverFields.description !== undefined) setServerFields({});
  };
  const changeText = (next: string): void => {
    setText(next);
    clearServerErrors();
  };
  const changeField = (field: keyof Fields, value: string): void => {
    setFields((current) => ({ ...current, [field]: value }));
    clearServerErrors();
  };

  const save = async (): Promise<boolean> => {
    setSaving(true);
    const sent = { text, fields, enabled };
    try {
      const placed = isCreate ? placeIn(parsed.entity, scope, workspaceId, initial.folder) : parsed.entity;
      const content = { ...placed, enabled, ...(named ? fields : {}) } as EditableEntity;
      // The original urn is kept on edit so a new name is a rename, not a second file.
      const entity = { ...content, urn: base.urn || entityUrn(kind, content.name) };
      // Parts first: the text must never be saved pointing to a file that is not there.
      if (links.hasPending()) await links.savePending(sent.text);
      const result = await callIpc<Record<string, unknown>>(`${kind}.save`, { [kind]: entity, isCreate });
      let saved = result[kind] as EditableEntity;
      if (kind !== 'instruction' && base.urn !== '' && !isCreate) {
        const from = { level, kind, name: base.name };
        const to = { level: levelOfEntity(saved as Skill | Agent), kind, name: saved.name };
        if (from.name !== to.name || levelKey(from.level) !== levelKey(to.level)) {
          await relink(from, to);
          // The links inside its own text moved with it.
          saved = await callIpc<EditableEntity>(`${kind}.get`, { id: saved.name });
        }
      }
      void queryClient.invalidateQueries({ queryKey: PARTS_QUERY_KEY });
      const report = (result['syncReport'] as SyncResult[] | undefined) ?? [];
      const savedText = toEditableText(saved);
      const savedEnabled = saved.enabled !== false;

      follow.dismiss();
      setBase(saved);
      setSeenEnabled(savedEnabled);
      // Anything typed while the save was in flight stays on screen, still unsaved.
      setText((current) => (current === sent.text ? savedText : current));
      setFields((current) => (current === sent.fields ? { name: saved.name, description: saved.description } : current));
      setEnabled((current) => (current === sent.enabled ? savedEnabled : current));
      setBaseline({ text: savedText, name: saved.name, description: saved.description, enabled: savedEnabled });
      void invalidateHealth(queryClient);

      setToast({ variant: 'success', message: `${saved.name} salvo` });
      if (report.some((entry) => entry.status !== 'ok')) setSyncReport(report);
      await onSaved(saved);
      return true;
    } catch (err) {
      if (err instanceof IpcCallError && err.kind === 'validation' && Array.isArray(err.details?.errors)) {
        const errors = err.details.errors as Array<{ path: string; message: string }>;
        const onFields = named ? errors.filter((e) => e.path === 'name' || e.path === 'description') : [];
        setServerFields({
          ...(onFields.some((e) => e.path === 'name') ? { name: nameMessage(sent.fields.name) } : {}),
          ...(onFields.some((e) => e.path === 'description') ? { description: 'Valor inválido em description' } : {}),
        });
        setServerFound(serverProblems(sent.text, errors.filter((e) => !onFields.includes(e))));
      } else {
        const failure = describeFailure(err, `Não foi possível salvar ${name || 'a aba'}`);
        setToast({
          variant: 'error',
          message: failure.message,
          details: failure.details,
          action: { label: 'Tentar de novo', onClick: () => void retrySave() },
        });
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  const retrySave = useRegisterSave(registerSave, async () => {
    if (readOnly || saving || (!isCreate && !dirty)) return true;
    return blocked ? false : save();
  });

  // The AI reads the file on disk, so unsaved text is saved first; a failed save starts nothing.
  const editWithAi = async (): Promise<void> => {
    if (dirty && !(await save())) return;
    startAppSkill({ name: 'instructions', level });
  };

  const problemCount = shown.length + fieldErrors;
  const problemSummary =
    fieldErrors === 0 ? summarizeProblems(shown) : problemCount === 1 ? '1 problema' : `${problemCount} problemas`;
  const status = readOnly
    ? ''
    : missing
      ? `Preencha ${kind === 'instruction' ? 'nome e descrição' : 'name e description'} para criar`
      : (problemSummary ?? (dirty ? 'Alterações não salvas' : isCreate ? '' : 'Salvo'));

  const nameIsField = named && isCreate && !readOnly;
  const cursorLine = isCreate && !readOnly && !nameIsField ? (kind === 'instruction' ? 1 : 2) : undefined;

  return (
    <Box data-testid="editor-panel" sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <DiskConflictNotice follow={follow} />
      <Box sx={{ px: 2, pt: 1.5, pb: 1, display: 'flex', flexDirection: 'column', gap: 1, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
        <PageHeader
          title={name || COPY[kind].draftTitle}
          kindLabel={COPY[kind].label}
          nameField={nameIsField ? { value: fields.name, error: nameError, onChange: (v) => changeField('name', v) } : undefined}
          mode={mode}
          onModeChange={setMode}
          enabled={readOnly ? undefined : { value: enabled, onChange: setEnabled }}
        />
        <PathLine
          scope={scope}
          path={initial.file?.path ?? displayPath(kind, name, scope, scope === 'workspace' ? initial.folder : undefined)}
          origin={pluginSource ? `Plugin ${fromApp ? AGENT_PLUGIN_TITLE : pluginSource.pluginId}` : undefined}
          readOnly={readOnly}
          onScopeChange={isCreate && workspaceId !== null && kind !== 'instruction' ? setScope : undefined}
        />
        {named && (
          <TextField
            label="Descrição"
            size="small"
            fullWidth
            value={fields.description}
            onChange={(e) => changeField('description', e.target.value)}
            disabled={readOnly}
            error={descriptionError !== undefined}
            helperText={descriptionError}
          />
        )}
      </Box>

      <Box
        sx={(theme) => ({
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          ...partLinkSx(theme),
          '& .cm-frontmatter': { backgroundColor: theme.ogs.surfaces.rail },
          '& .cm-slash-hint': { ml: 2, color: 'text.disabled', fontStyle: 'italic' },
          '& .cm-key-info': { px: 1, py: 0.5, fontSize: '0.75rem', maxWidth: 360 },
        })}
      >
        {/* Stays mounted while previewing, so the cursor and undo history survive the toggle. */}
        <Box sx={{ display: mode === 'file' ? 'block' : 'none' }}>
          <MarkdownBody
            mode="edit"
            body={text}
            onChangeBody={changeText}
            disabled={readOnly}
            active={active}
            wordWrap={wordWrap}
            extensions={extensions}
            initialCursorLine={cursorLine}
          />
        </Box>
        {mode === 'preview' && (
          <Box sx={{ px: 2 }}>
            <MarkdownBody mode="preview" body={entityBody(parsed.entity)} onChangeBody={changeText} />
          </Box>
        )}
      </Box>

      <PageFooter
        {...(kind === 'instruction' && !isCreate && !readOnly
          ? {
              ai: {
                label: dirty ? ('Salvar e editar com IA' as const) : ('Editar com IA' as const),
                disabled: saving || (dirty && blocked),
                onClick: () => void editWithAi(),
              },
            }
          : {})}
        sync={isCreate || fromApp ? undefined : { urn: entityUrn(kind, base.name), entityEnabled: baseline.enabled }}
        status={status}
        action={
          readOnly
            ? undefined
            : {
                label: isCreate ? COPY[kind].create : 'Salvar',
                disabled: saving || blocked || (!isCreate && !dirty),
                onClick: () => void save(),
              }
        }
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
      <SyncReportModal report={syncReport} onClose={() => setSyncReport([])} />
      {relinkDialog}
    </Box>
  );
}
