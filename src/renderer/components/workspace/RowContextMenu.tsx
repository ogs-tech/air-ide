import { useState } from 'react';
import { Divider, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem, Typography } from '@mui/material';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { Icon } from '../ds/Icon.js';

interface RowContextMenuState<T> {
  mouseX: number;
  mouseY: number;
  target: T;
}

/**
 * Tracks which row (if any) was right-clicked and where, so a tree row only
 * needs to wire its own `onContextMenu` through `openMenu` — the anchor
 * position and the "which row" bookkeeping live here, shared by every tree
 * (FolderTree, EntityTreeRow, InstructionTreeRow) that offers a row-level
 * right-click menu.
 */
export function useRowContextMenu<T>(): {
  state: RowContextMenuState<T> | null;
  openMenu: (e: React.MouseEvent, target: T) => void;
  closeMenu: () => void;
} {
  const [state, setState] = useState<RowContextMenuState<T> | null>(null);
  return {
    state,
    openMenu: (e, target) => {
      e.preventDefault();
      e.stopPropagation();
      // Enter or Space on a button is a click with no pointer: anchor to the button instead of 0,0.
      if (e.type === 'click' && e.detail === 0) {
        const { left, bottom } = e.currentTarget.getBoundingClientRect();
        setState({ mouseX: left, mouseY: bottom, target });
        return;
      }
      setState({ mouseX: e.clientX, mouseY: e.clientY, target });
    },
    closeMenu: () => setState(null),
  };
}

export interface RowContextMenuAction {
  key: string;
  label: string;
  glyph: LucideIcon;
  /**
   * Receives the clicked item's own DOM node, so an action whose result is
   * another menu can anchor it to itself. Actions that don't need it can keep
   * a zero-argument callback.
   */
  onSelect: (anchor: HTMLElement) => void;
  /**
   * Leaves this menu open. For an action that opens a submenu anchored to its
   * own row — closing here would take the anchor down with it.
   */
  keepOpen?: boolean;
  /** Draws the affordance that says "this opens another menu". */
  hasSubmenu?: boolean;
  /** Shortcut hint drawn at the right edge, e.g. `F2`. Display only — the key is handled elsewhere. */
  shortcut?: string;
  /** Draws a divider above this item. */
  separatorBefore?: boolean;
  disabled?: boolean;
  /** A destructive action — drawn in the error color and set apart from the others by a divider. */
  danger?: boolean;
  /** The action that resolves the row's signal: drawn bold. */
  emphasis?: boolean;
}

interface RowContextMenuProps {
  state: { mouseX: number; mouseY: number } | null;
  onClose: () => void;
  /** One entry per action a row offers — e.g. Preview, Properties. Empty/omitted rows simply don't call `openMenu` in the first place. */
  actions: readonly RowContextMenuAction[];
  /** Read-only lines above the actions: what the row itself has no room for. */
  details?: readonly string[];
  /** For a menu whose action moves focus into the row: closing must not take it back. */
  disableRestoreFocus?: boolean;
}

/** The menu itself, opened at the cursor position from a tree row's right-click. */
export function RowContextMenu({ state, onClose, actions, details = [], disableRestoreFocus = false }: RowContextMenuProps): React.ReactElement {
  return (
    <Menu
      open={state !== null}
      onClose={onClose}
      disableRestoreFocus={disableRestoreFocus}
      anchorReference="anchorPosition"
      anchorPosition={state ? { top: state.mouseY, left: state.mouseX } : undefined}
    >
      {details.length > 0 && (
        <ListSubheader
          disableSticky
          data-testid="row-context-menu-details"
          sx={{ fontSize: '0.6875rem', lineHeight: 1.7, py: 0.5, bgcolor: 'transparent', maxWidth: 300 }}
        >
          {details.map((line) => (
            <span key={line} style={{ display: 'block' }}>
              {line}
            </span>
          ))}
        </ListSubheader>
      )}
      {details.length > 0 && actions.length > 0 && <Divider />}
      {actions.flatMap((action, i) => [
        ...((action.danger === true || action.separatorBefore === true) && i > 0 ? [<Divider key={`${action.key}-divider`} />] : []),
        <MenuItem
          key={action.key}
          data-testid={`row-context-menu-${action.key}`}
          disabled={action.disabled === true}
          {...(action.danger === true ? { sx: { color: 'error.main' } } : {})}
          onClick={(event) => {
            const anchor = event.currentTarget;
            if (action.keepOpen !== true) onClose();
            action.onSelect(anchor);
          }}
        >
          <ListItemIcon sx={action.danger === true ? { color: 'inherit' } : {}}><Icon glyph={action.glyph} size={16} /></ListItemIcon>
          <ListItemText {...(action.emphasis === true ? { slotProps: { primary: { sx: { fontWeight: 600 } } } } : {})}>{action.label}</ListItemText>
          {action.shortcut !== undefined && (
            <Typography variant="caption" sx={{ ml: 3, color: 'text.secondary' }}>{action.shortcut}</Typography>
          )}
          {action.hasSubmenu === true && <Icon glyph={ChevronRight} size={14} />}
        </MenuItem>,
      ])}
    </Menu>
  );
}
