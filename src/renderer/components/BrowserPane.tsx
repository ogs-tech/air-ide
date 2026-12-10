import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Box, IconButton, Stack, TextField, Tooltip } from '@mui/material';
import { Code } from 'lucide-react';
import { callIpc } from '../lib/ipc.js';
import {
  getBrowserTabsSnapshot,
  setTabProfileId,
  setTabUrl,
  subscribeBrowserTabs,
  syncBrowserTabProfiles,
} from '../lib/browser-tabs-store.js';
import { clampDevToolsWidth, getDevToolsWidth, setDevToolsWidth } from '../lib/devtools-width-store.js';
import { useProfiles } from '../hooks/use-profiles.js';
import { DEFAULT_PROFILE_ID } from '../../shared/account.js';
import { Icon } from './ds/Icon.js';
import { Toast, type ToastMessage } from './Toast.js';
import { ProfilePill } from './browser/ProfilePill.js';
import { DevToolsDock } from './browser/DevToolsDock.js';

interface BrowserPaneProps {
  tabId: string;
}

const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * The renderer half of the embedded browser: a URL bar plus the region a
 * main-process `WebContentsView` is positioned against. `WebContentsView` is
 * an Electron main-process construct layered on top of the window, invisible
 * to the renderer's own DOM — unlike an iframe, it can't be rendered here
 * directly. This region only reports its own bounds (via `ResizeObserver`,
 * the same mechanism `SessionPanel` already uses for xterm's `FitAddon`) so
 * the main process can `setBounds` the real view to match; the actual page
 * content lives entirely outside this component's DOM. Renders whichever tab
 * the `browser-tabs-store` currently has active — mounted with `key={tabId}`
 * by its callers so switching tabs remounts it fresh rather than reusing
 * stale address-bar state across tabs.
 */
export function BrowserPane({ tabId }: BrowserPaneProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const devtoolsRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [addressBarValue, setAddressBarValue] = useState('');
  const [devtoolsOpen, setDevtoolsOpen] = useState(false);
  const [storedWidth, setStoredWidth] = useState(getDevToolsWidth);
  const [bodyWidth, setBodyWidth] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const { profiles } = useProfiles();
  const tabs = useSyncExternalStore(subscribeBrowserTabs, () => getBrowserTabsSnapshot().tabs);
  const profileId = tabs.find((t) => t.tabId === tabId)?.profileId ?? DEFAULT_PROFILE_ID;
  const devtoolsWidth = bodyWidth > 0 ? clampDevToolsWidth(storedWidth, bodyWidth) : storedWidth;

  // Tabs registered without a profile (opened through "Abrir no navegador", or re-attached sessions) start on Padrão.
  useEffect(() => {
    void syncBrowserTabProfiles().catch(() => {});
  }, [tabId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const status = await callIpc<{ url: string } | null>('browser.status', { tabId });
        if (active && status) {
          setAddressBarValue(status.url);
          setTabUrl(tabId, status.url);
        }
      } catch {
        // No status yet — stays blank until the first navigate.
      }
    })();
    return () => {
      active = false;
    };
  }, [tabId]);

  const rectOf = (el: HTMLElement | null) => {
    const rect = el?.getBoundingClientRect();
    return rect
      ? { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }
      : null;
  };

  const reportBounds = useCallback((): void => {
    const page = rectOf(containerRef.current);
    if (page) void callIpc('browser.setBounds', { tabId, bounds: page });
    const body = bodyRef.current?.getBoundingClientRect();
    if (body) setBodyWidth(Math.round(body.width));
    const devtools = rectOf(devtoolsRef.current);
    if (devtools) void callIpc('browser.setDevToolsBounds', { tabId, bounds: devtools });
  }, [tabId]);

  useEffect(() => {
    reportBounds();
    window.addEventListener('resize', reportBounds);
    const resizeObserver = new ResizeObserver(reportBounds);
    if (containerRef.current) resizeObserver.observe(containerRef.current);
    if (devtoolsRef.current) resizeObserver.observe(devtoolsRef.current);
    return () => {
      window.removeEventListener('resize', reportBounds);
      resizeObserver.disconnect();
    };
  }, [reportBounds, devtoolsOpen, devtoolsWidth]);

  const toggleDevTools = useCallback(
    async (open: boolean): Promise<void> => {
      try {
        const result = await callIpc<{ open: boolean }>('browser.toggleDevTools', { tabId, open });
        setDevtoolsOpen(result.open);
        if (!result.open) {
          void callIpc('browser.setDevToolsBounds', { tabId, bounds: { x: 0, y: 0, width: 0, height: 0 } }).catch(() => {});
        }
      } catch {
        setDevtoolsOpen(false);
      }
    },
    [tabId],
  );

  // F12 and ⌘⌥I, but only while this pane is the one on screen (hidden Workbench tabs report a zero-size region).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const isShortcut = e.key === 'F12' || (e.metaKey && e.altKey && e.code === 'KeyI');
      if (!isShortcut) return;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;
      e.preventDefault();
      void toggleDevTools(!devtoolsOpen);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [devtoolsOpen, toggleDevTools]);

  const changeProfile = async (next: string): Promise<void> => {
    const previous = profileId;
    try {
      await setTabProfileId(tabId, next);
    } catch (e) {
      setToast({ variant: 'error', message: e instanceof Error ? e.message : String(e) });
      return;
    }
    // Main tears DevTools down with the old view, and the new view starts hidden until it is positioned again.
    setDevtoolsOpen(false);
    reportBounds();
    const name = profiles.find((p) => p.id === next)?.name ?? next;
    setToast({
      variant: 'success',
      message: `Aba reaberta como ${name}`,
      action: {
        label: 'Desfazer',
        onClick: () => {
          setToast(null);
          void setTabProfileId(tabId, previous).then(() => {
            setDevtoolsOpen(false);
            reportBounds();
          });
        },
      },
    });
  };

  const navigate = async (target: string): Promise<void> => {
    if (!target.trim()) return;
    const normalized = URL_SCHEME_RE.test(target) ? target : `https://${target}`;
    await callIpc('browser.navigate', { tabId, url: normalized }).catch(() => {
      // Surfaced nowhere yet — a failed navigation just leaves the address bar as typed.
    });
    setAddressBarValue(normalized);
    setTabUrl(tabId, normalized);
  };

  return (
    <Box data-testid="browser-pane" sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Stack
        direction="row"
        spacing={1}
        sx={{ px: 1, py: 0.75, alignItems: 'center', borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}
      >
        <ProfilePill profileId={profileId} onSelect={(next) => void changeProfile(next)} />
        <TextField
          size="small"
          fullWidth
          value={addressBarValue}
          onChange={(event) => setAddressBarValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void navigate(addressBarValue);
          }}
          placeholder="Digite um endereço"
          slotProps={{ htmlInput: { 'data-testid': 'browser-address-bar' } }}
        />
        <Tooltip title="DevTools (F12)">
          <IconButton
            size="small"
            data-testid="browser-devtools-toggle"
            aria-label="DevTools"
            aria-pressed={devtoolsOpen}
            color={devtoolsOpen ? 'primary' : 'default'}
            onClick={() => void toggleDevTools(!devtoolsOpen)}
          >
            <Icon glyph={Code} size={16} />
          </IconButton>
        </Tooltip>
      </Stack>
      <Box ref={bodyRef} data-testid="browser-body" sx={{ flexGrow: 1, minHeight: 0, display: 'flex' }}>
        <Box ref={containerRef} data-testid="browser-view-region" sx={{ flexGrow: 1, minWidth: 0, minHeight: 0 }} />
        {devtoolsOpen && (
          <DevToolsDock
            width={devtoolsWidth}
            regionRef={devtoolsRef}
            getContainerWidth={() => bodyRef.current?.getBoundingClientRect().width ?? 0}
            onResize={setStoredWidth}
            onCommit={(px) => {
              setStoredWidth(px);
              setDevToolsWidth(px);
            }}
          />
        )}
      </Box>
      <Toast toast={toast} onDismiss={() => setToast(null)} durationMs={6000} />
    </Box>
  );
}
