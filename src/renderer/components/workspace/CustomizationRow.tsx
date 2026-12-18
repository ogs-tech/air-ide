import { createContext, useContext } from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import { Play, Sparkles, type LucideIcon } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { TreeRow } from '../ds/TreeRow.js';
import { RowContextMenu, useRowContextMenu, type RowContextMenuAction } from './RowContextMenu.js';
import { RowMenuButton } from './RowMenuButton.js';
import { treeIndent } from './TreeGroup.js';
import { rowTestId } from './RowBadgeSlot.js';
import { itemIdentity } from '../../lib/customization-identity.js';
import { isDisabled, type TreeItem } from '../../lib/customization-tree.js';

/** The identity of the item on screen in the Workbench (its tab id), so its row can say "this one". */
export const ActiveRowContext = createContext<string | null>(null);

export interface CustomizationRowProps {
  /** Absent only where a row stands for no tree item (a lone instruction row); then `testId` names it. */
  item?: TreeItem | undefined;
  /** What the row stands for, when there is no `item` to derive it from. */
  identity?: string | undefined;
  depth: number;
  label?: React.ReactNode;
  /** Shown with the name in the row's tooltip. */
  description?: string | undefined;
  onOpen?: (() => void) | undefined;
  quickAction?: { kind: 'new-session' | 'ai'; label: string; testId: string; onClick: () => void } | undefined;
  /** Shown instead of `quickAction` while the item is disabled. */
  onActivate?: (() => void) | undefined;
  /** Empty → no ⋯. */
  menu: () => RowContextMenuAction[];
  badge?: React.ReactNode;
  chevron?: 'expanded' | 'collapsed' | 'spacer' | undefined;
  onChevronClick?: (() => void) | undefined;
  chevronLabel?: string | undefined;
  testId?: string | undefined;
  glyph?: LucideIcon | undefined;
  /** Dimmed. Defaults to "the item is disabled"; an instruction level with nothing is the one other case. */
  muted?: boolean | undefined;
}

/** A button inside a row: its click is its own, never the row's. */
const own = (run: () => void) => (e: React.MouseEvent) => {
  e.stopPropagation();
  run();
};

/**
 * The one row of the Customizações tree: a name on one line and at most a signal. The active tab's row is highlighted,
 * a disabled one is dimmed, and hover or focus reveal the quick action (▷, ✦ or Ativar) and the menu.
 */
export function CustomizationRow({
  item,
  identity = item ? itemIdentity(item) : undefined,
  depth,
  label,
  description,
  onOpen,
  quickAction,
  onActivate,
  menu,
  badge,
  chevron,
  onChevronClick,
  chevronLabel,
  testId = item ? rowTestId(item) : '',
  glyph,
  muted,
}: CustomizationRowProps): React.ReactElement {
  const active = useContext(ActiveRowContext);
  const rowMenu = useRowContextMenu<true>();
  const disabled = item !== undefined && isDisabled(item);
  const name = label ?? item?.name;
  const selected = identity !== undefined && active === identity;
  const actions = menu();
  const openMenu = (e: React.MouseEvent): void => {
    if (actions.length > 0) rowMenu.openMenu(e, true);
    else e.preventDefault();
  };
  const activate = disabled && onActivate !== undefined;
  const quick = disabled ? undefined : quickAction;

  const row = (
    <TreeRow
      testId={testId}
      pl={treeIndent(depth)}
      primary={name}
      badge={badge}
      glyph={glyph}
      density="comfortable"
      labelVariant="item"
      mutedStyle="quiet"
      muted={muted ?? disabled}
      selected={selected}
      {...(chevron ? { chevron } : {})}
      {...(onChevronClick ? { onChevronClick } : {})}
      {...(chevronLabel ? { chevronLabel } : {})}
      rowProps={{
        ...(disabled ? { 'aria-label': `${item.name}, desativado` } : {}),
        ...(selected ? { 'aria-current': 'true' as const } : {}),
      }}
      {...(onOpen ? { onClick: onOpen } : {})}
      onContextMenu={openMenu}
      {...(activate || quick || actions.length > 0
        ? {
            actions: (
              // Hovering the buttons shows their own tooltip, not the row's.
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }} onMouseOver={(e) => e.stopPropagation()}>
                {activate && (
                  <Button size="small" data-testid={`row-activate-${testId}`} onClick={own(onActivate)} sx={{ minWidth: 0, py: 0, px: 0.75, fontSize: '0.6875rem' }}>
                    Ativar
                  </Button>
                )}
                {quick && (
                  <Tooltip title={quick.label}>
                    <IconButton size="small" data-testid={quick.testId} aria-label={quick.label} onClick={own(quick.onClick)} sx={{ p: 0.25 }}>
                      <Icon glyph={quick.kind === 'ai' ? Sparkles : Play} size={14} />
                    </IconButton>
                  </Tooltip>
                )}
                {actions.length > 0 && <RowMenuButton testId={`row-actions-${testId}-btn`} label="Ações" onOpen={openMenu} />}
              </Box>
            ),
          }
        : {})}
    />
  );

  return (
    <>
      {description ? (
        <Tooltip
          describeChild
          disableInteractive
          placement="left"
          enterDelay={400}
          title={
            <>
              <Typography variant="inherit" component="div" sx={{ fontWeight: 600 }}>
                {item?.name ?? name}
              </Typography>
              {description}
            </>
          }
        >
          <div>{row}</div>
        </Tooltip>
      ) : (
        row
      )}
      <RowContextMenu state={rowMenu.state} onClose={rowMenu.closeMenu} actions={rowMenu.state ? actions : []} />
    </>
  );
}
