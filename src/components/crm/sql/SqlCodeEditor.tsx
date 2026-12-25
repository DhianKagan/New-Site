import { useEffect, useRef } from 'react';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { PostgreSQL, sql } from '@codemirror/lang-sql';
import { bracketMatching, defaultHighlightStyle, foldGutter, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { formatSqlBasic } from './sqlUtils.ts';

interface SqlCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  onRun: (selectedOrFullSql: string) => void;
  schema: Record<string, string[]>;
  dark?: boolean;
  placeholder?: string;
  minHeight?: number;
  /** Allows parent to insert text (e.g. clicked column/table name) at current cursor. */
  editorRef?: React.MutableRefObject<{ insertAtCursor: (text: string) => void; getSelectionOrAll: () => string } | null>;
}

const baseLayoutTheme = EditorView.theme({
  '&': {
    fontSize: '13.5px',
    fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  },
  '.cm-content': {
    padding: '12px 4px',
  },
  '.cm-gutters': {
    borderRight: '1px solid rgba(148, 163, 184, 0.2)',
  },
  '.cm-scroller': {
    overflow: 'auto',
    lineHeight: '1.6',
  },
  '&.cm-focused': {
    outline: 'none',
  },
});

const lightTheme = EditorView.theme({
  '&': {
    backgroundColor: '#f8fafc',
    color: '#0d1f33',
  },
  '.cm-gutters': {
    backgroundColor: '#f1f5f9',
    color: '#64748b',
  },
  '.cm-activeLine': {
    backgroundColor: 'rgba(23, 105, 170, 0.06)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'rgba(23, 105, 170, 0.1)',
    color: '#0d1f33',
  },
});

export function SqlCodeEditor({
  value,
  onChange,
  onRun,
  schema,
  dark = true,
  placeholder = 'SELECT * FROM deals LIMIT 25;',
  minHeight = 190,
  editorRef,
}: SqlCodeEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onRunRef = useRef(onRun);
  const themeCompRef = useRef(new Compartment());
  const sqlCompRef = useRef(new Compartment());
  const placeholderCompRef = useRef(new Compartment());

  onChangeRef.current = onChange;
  onRunRef.current = onRun;

  useEffect(() => {
    if (!hostRef.current) return;

    const getSelectionOrAll = (view: EditorView) => {
      const sel = view.state.selection.main;
      if (!sel.empty) {
        return view.state.sliceDoc(sel.from, sel.to);
      }
      return view.state.doc.toString();
    };

    const runBinding = () => {
      const view = viewRef.current;
      if (!view) return false;
      onRunRef.current(getSelectionOrAll(view));
      return true;
    };

    const formatBinding = () => {
      const view = viewRef.current;
      if (!view) return false;
      const formatted = formatSqlBasic(view.state.doc.toString());
      if (formatted && formatted !== view.state.doc.toString()) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: formatted },
        });
      }
      return true;
    };

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        foldGutter(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        highlightActiveLine(),
        history(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        baseLayoutTheme,
        EditorView.theme({
          '.cm-scroller': { minHeight: `${minHeight}px`, maxHeight: '420px' },
        }),
        themeCompRef.current.of(dark ? oneDark : lightTheme),
        sqlCompRef.current.of(
          sql({
            dialect: PostgreSQL,
            schema,
            upperCaseKeywords: true,
          }),
        ),
        placeholderCompRef.current.of(cmPlaceholder(placeholder)),
        keymap.of([
          { key: 'Mod-Enter', run: runBinding },
          { key: 'Mod-Shift-f', run: formatBinding },
          indentWithTab,
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...completionKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    if (editorRef) {
      editorRef.current = {
        insertAtCursor: (text: string) => {
          const current = viewRef.current;
          if (!current) return;
          const { from, to } = current.state.selection.main;
          current.dispatch({
            changes: { from, to, insert: text },
            selection: { anchor: from + text.length },
          });
          current.focus();
        },
        getSelectionOrAll: () => {
          const current = viewRef.current;
          return current ? getSelectionOrAll(current) : '';
        },
      };
    }

    return () => {
      if (editorRef) editorRef.current = null;
      view.destroy();
      viewRef.current = null;
    };
    // Mount editor once; reactive updates go through compartments / dispatch below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes (switching tabs, clicking templates/history) without breaking typing cursor
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== value) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
      });
    }
  }, [value]);

  // Reconfigure theme compartment
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompRef.current.reconfigure(dark ? oneDark : lightTheme),
    });
  }, [dark]);

  // Reconfigure live Postgres schema autocomplete when DB overview loads
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: sqlCompRef.current.reconfigure(
        sql({
          dialect: PostgreSQL,
          schema,
          upperCaseKeywords: true,
        }),
      ),
    });
  }, [schema]);

  // Reconfigure placeholder
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: placeholderCompRef.current.reconfigure(cmPlaceholder(placeholder)),
    });
  }, [placeholder]);

  return (
    <div
      ref={hostRef}
      className={`rounded-xl overflow-hidden border ${
        dark ? 'border-slate-700 bg-[#282c34]' : 'border-slate-300 bg-slate-50'
      } focus-within:ring-2 focus-within:ring-[#1769aa]/40 focus-within:border-[#1769aa] transition-shadow`}
    />
  );
}
