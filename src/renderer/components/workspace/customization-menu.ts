import { ArrowDownToLine, Copy, Download, Power, ScrollText, SquareTerminal, Trash2, Undo2, type LucideIcon } from 'lucide-react';
import { itemVerbs, toggleLabel, VERB_LABEL } from '../../../shared/customization-kind.js';
import type { Entity } from '../../../shared/entity.js';
import type { RowContextMenuAction } from './RowContextMenu.js';

export interface MenuContext {
  entity: Pick<Entity, 'kind' | 'name' | 'scopes'>;
  enabled: boolean;
  /** `plugin`: shipped by a plugin, opens read-only. `app`: shipped with the app's own plugin. */
  readOnly: false | 'plugin' | 'app';
  /** Found in a channel's own files, not yet the app's. */
  detected: boolean;
  /** A file the app doesn't own sits where the item goes. */
  canInstallOver: boolean;
  hasUndo: boolean;
  /** The row can start a session about the item. */
  newAction: boolean;
  /** The row can carry instructions on how the AI should use it: none yet (`add`) or already written (`open`). */
  instructions?: 'add' | 'open' | undefined;
}

export type MenuActionKey = 'toggle' | 'delete' | 'import' | 'installOver' | 'undo' | 'new-action' | 'copy' | 'instructions';

export interface MenuAction {
  key: MenuActionKey;
  label: string;
  /** Resolves what the row's signal says (Importar, Instalar por cima, Ativar): drawn first and set apart. */
  primary?: boolean;
}

/**
 * The one menu every customization row shows, from the kind registry: no row decides by itself which verbs exist.
 * Opening is the row's click, so the menu only holds what a click does not do. Fixed order — the action that resolves
 * the row's signal, Nova sessão, instructions, Desativar, Excluir last. A verb the item can't do is left out, never
 * disabled.
 */
export function customizationMenu(ctx: MenuContext): MenuAction[] {
  if (ctx.detected) return [{ key: 'import', label: VERB_LABEL.import, primary: true }];

  const newSession: MenuAction = { key: 'new-action', label: ctx.entity.kind === 'skill' ? 'Nova sessão com esta skill' : 'Nova sessão' };
  const newAction = ctx.newAction ? [newSession] : [];
  const guide: MenuAction[] =
    ctx.instructions === undefined ? [] : [{ key: 'instructions', label: ctx.instructions === 'add' ? 'Adicionar instruções' : 'Abrir instruções' }];
  if (ctx.readOnly !== false) {
    const copy: MenuAction[] = ctx.readOnly === 'plugin' && ctx.entity.kind === 'skill' ? [{ key: 'copy', label: 'Copiar para editar' }] : [];
    return [...copy, ...newAction, ...guide];
  }

  const verbs = new Set(itemVerbs(ctx.entity));
  const out: MenuAction[] = [];
  const installable = verbs.has('installOver') && ctx.canInstallOver;
  if (installable) {
    out.push({ key: 'installOver', label: VERB_LABEL.installOver, primary: true });
    if (ctx.hasUndo) out.push({ key: 'undo', label: 'Desfazer' });
  } else if (verbs.has('toggle') && !ctx.enabled) {
    out.push({ key: 'toggle', label: toggleLabel(false), primary: true });
  }
  // A disabled item loads nowhere, so there is no session to start with it.
  if (ctx.enabled) out.push(...newAction);
  out.push(...guide);
  if (verbs.has('toggle') && ctx.enabled) out.push({ key: 'toggle', label: toggleLabel(true) });
  if (verbs.has('delete')) out.push({ key: 'delete', label: VERB_LABEL.delete });
  return out;
}

const GLYPH: Record<MenuActionKey, LucideIcon> = {
  toggle: Power,
  delete: Trash2,
  import: Download,
  installOver: ArrowDownToLine,
  undo: Undo2,
  'new-action': SquareTerminal,
  copy: Copy,
  instructions: ScrollText,
};

/**
 * Turns the menu into the row's context-menu actions. A verb the row has no handler for is left out (the rule is
 * "omit, never disable"); the primary action is emphasized with a divider after it, and Excluir is drawn as
 * destructive.
 */
export function toRowActions(menu: readonly MenuAction[], handlers: Partial<Record<MenuActionKey, () => void>>): RowContextMenuAction[] {
  const out: RowContextMenuAction[] = [];
  let afterPrimary = false;
  for (const { key, label, primary } of menu) {
    const onSelect = handlers[key];
    if (onSelect === undefined) continue;
    out.push({
      key,
      label,
      glyph: GLYPH[key],
      onSelect,
      ...(primary === true ? { emphasis: true } : {}),
      ...(afterPrimary && primary !== true && key !== 'undo' ? { separatorBefore: true } : {}),
      ...(key === 'delete' ? { danger: true } : {}),
    });
    if (primary === true) afterPrimary = true;
    else if (key !== 'undo') afterPrimary = false;
  }
  return out;
}
