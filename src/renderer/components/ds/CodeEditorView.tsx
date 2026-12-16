import CodeMirror from '@uiw/react-codemirror';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { useTheme } from '@mui/material/styles';
import { useEffect, useState } from 'react';
import { registerEditorView, setActiveEditorPath } from '../../lib/editor-navigation.js';
import { fonts } from '../../tokens.js';
import { publishShellStatus } from '../../lib/shell-status-store.js';
import type { CodeLanguage } from '../../lib/code-language.js';
import { noteEditorSelection } from '../../lib/editor-state-reporter.js';
import { MAX_SELECTION_CHARS } from '../../../shared/editor-state.js';

const LANGUAGE_EXTENSIONS: Partial<Record<CodeLanguage, Extension>> = {
  markdown: markdown(),
  javascript: javascript({ typescript: true }),
  json: json(),
  css: css(),
  html: html(),
};

/** The focused editor tells the status bar where its cursor is; unfocused (hidden-tab) editors stay silent. */
function publishCursor(update: ViewUpdate, path: string | undefined): void {
  if (!update.view.hasFocus || !(update.selectionSet || update.focusChanged)) return;
  const { head, from, to } = update.state.selection.main;
  if (path !== undefined) {
    noteEditorSelection(path, {
      startLine: update.state.doc.lineAt(from).number,
      endLine: update.state.doc.lineAt(to).number,
      text: update.state.sliceDoc(from, Math.min(to, from + MAX_SELECTION_CHARS + 1)),
    });
  }
  const line = update.state.doc.lineAt(head);
  publishShellStatus({ cursor: { line: line.number, column: head - line.from + 1 } });
}

const fontTheme = EditorView.theme({
  '&': { fontSize: '0.85rem' },
  '.cm-content, .cm-gutters': { fontFamily: fonts.mono },
});

interface CodeEditorViewProps {
  value: string;
  onChange: (value: string) => void;
  /** Defaults to 'markdown' — the shape every entity body (skill/agent/instruction) needs. */
  language?: CodeLanguage;
  readOnly?: boolean | undefined;
  testId?: string;
  /** The file this surface edits — lets "go to line" and search hits find it. Omitted for entity bodies. */
  path?: string | undefined;
  /** Whether this editor's tab is the one in front. */
  active?: boolean | undefined;
  /** Soft-wrap long lines (the global word-wrap setting). Defaults on. */
  wordWrap?: boolean | undefined;
  /** Appended after the built-ins. Keep the array stable across renders. */
  extensions?: Extension[] | undefined;
  /** Focuses the editor with the cursor at the end of this line, once, when it mounts (a new draft). */
  initialCursorLine?: number | undefined;
}

/** Controlled CodeMirror 6 surface — the raw-editing half of every open tab's body, plain-file or entity. */
export function CodeEditorView({
  value,
  onChange,
  language = 'markdown',
  readOnly = false,
  testId = 'code-editor-view',
  path,
  active = true,
  wordWrap = true,
  extensions: extra,
  initialCursorLine,
}: CodeEditorViewProps): React.ReactElement {
  const { palette } = useTheme();
  const langExtension = LANGUAGE_EXTENSIONS[language];
  const extensions: Extension[] = [fontTheme, ...(wordWrap ? [EditorView.lineWrapping] : []), ...(langExtension ? [langExtension] : []), ...(extra ?? [])];
  const [view, setView] = useState<EditorView | null>(null);
  const [cursorLine] = useState(initialCursorLine);

  useEffect(() => {
    if (!view || cursorLine === undefined) return;
    view.dispatch({ selection: { anchor: view.state.doc.line(Math.min(cursorLine, view.state.doc.lines)).to } });
    view.focus();
  }, [view, cursorLine]);

  useEffect(() => (path !== undefined && view ? registerEditorView(path, view) : undefined), [path, view]);
  useEffect(() => {
    if (path === undefined || !active) return undefined;
    setActiveEditorPath(path);
    return () => setActiveEditorPath(null);
  }, [path, active]);

  return (
    <div data-testid={testId}>
      <CodeMirror
        value={value}
        onChange={onChange}
        theme={palette.mode}
        editable={!readOnly}
        readOnly={readOnly}
        extensions={extensions}
        onUpdate={(update) => publishCursor(update, path)}
        onCreateEditor={setView}
        minHeight="240px"
        basicSetup={{ foldGutter: false }}
      />
    </div>
  );
}
