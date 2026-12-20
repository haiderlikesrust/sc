import { useEffect, useRef, useState } from 'react';
import Editor, { type BeforeMount, type OnMount } from '@monaco-editor/react';
import { Code2, Columns2, Eye, Sparkles, X, CornerDownLeft } from 'lucide-react';
import { app, toast, useApp } from '../lib/store';
import { closeTab, openFile, writeFile } from '../lib/workspace';
import { basename, isBinary, languageOf } from '../lib/util';
import { inlineEdit } from '../lib/agent';
import { PreviewPane } from './PreviewPane';
import { Logo } from './ui';

const beforeMount: BeforeMount = (monaco) => {
  const common = {
    'editorLineNumber.foreground': '#c9c1b6',
    'editorCursor.foreground': '#e07d48',
  };
  monaco.editor.defineTheme('solcode-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: 'a89f94', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'a35fa6' },
      { token: 'string', foreground: '4f8f5f' },
      { token: 'number', foreground: 'c27a3c' },
      { token: 'type', foreground: '5f7fb4' },
      { token: 'tag', foreground: 'c0654e' },
      { token: 'attribute.name', foreground: 'b27a3a' },
    ],
    colors: {
      ...common,
      'editor.background': '#ffffff',
      'editor.foreground': '#2d2925',
      'editor.lineHighlightBackground': '#faf8f5',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.activeForeground': '#6e675e',
      'editor.selectionBackground': '#fde3cb',
      'editor.inactiveSelectionBackground': '#fbeee1',
      'editorIndentGuide.background1': '#f1eee9',
      'editorIndentGuide.activeBackground1': '#e2dbd1',
      'editorWidget.background': '#ffffff',
      'editorWidget.border': '#ebe6de',
      'editorSuggestWidget.selectedBackground': '#f3f0eb',
      'scrollbarSlider.background': '#dfd8ce80',
      'scrollbarSlider.hoverBackground': '#cfc6ba',
    },
  });
  monaco.editor.defineTheme('solcode-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6f675e', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'd39bd6' },
      { token: 'string', foreground: '9fd0a8' },
      { token: 'number', foreground: 'f0a46a' },
      { token: 'type', foreground: '9db6e0' },
      { token: 'tag', foreground: 'ef9a86' },
    ],
    colors: {
      ...common,
      'editor.background': '#1d1c1a',
      'editor.foreground': '#e8e3dc',
      'editor.lineHighlightBackground': '#232120',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': '#4d4842',
      'editorLineNumber.activeForeground': '#a39b90',
      'editor.selectionBackground': '#4a3626',
      'editorIndentGuide.background1': '#2a2825',
      'editorWidget.background': '#211f1d',
      'editorWidget.border': '#3a3733',
      'scrollbarSlider.background': '#3a373380',
    },
  });
  const ts: any = (monaco.languages as any).typescript;
  if (ts) {
    for (const d of [ts.typescriptDefaults, ts.javascriptDefaults]) {
      d.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
      d.setCompilerOptions({ target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, allowNonTsExtensions: true, allowJs: true, moduleResolution: ts.ModuleResolutionKind.NodeJs, esModuleInterop: true });
    }
  }
};

export function EditorPane({ view }: { view: 'code' | 'split' | 'preview' }) {
  const project = useApp((s) => s.project!);
  const theme = useApp((s) => s.settings.theme);
  const model = useApp((s) => s.settings.model);
  const errors = useApp((s) => s.logs.filter((l) => l.level === 'error').length);
  const active = project.activeFile;
  const content = active ? project.files[active] : undefined;
  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);
  const [inline, setInline] = useState<null | { top: number; busy: boolean }>(null);
  const [instr, setInstr] = useState('');
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    editor.addAction({
      id: 'solcode-inline-edit',
      label: 'Edit with AI',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK],
      contextMenuGroupId: 'navigation',
      run: () => {
        const sel = editor.getSelection();
        const pos = sel ? editor.getScrolledVisiblePosition(sel.getStartPosition()) : null;
        setInstr('');
        setInline({ top: Math.max(8, (pos?.top ?? 40) - 50), busy: false });
      },
    });
  };

  const runInline = async () => {
    const ed = editorRef.current;
    const path = app.get().project?.activeFile;
    if (!ed || !path || !instr.trim()) return;
    const m = ed.getModel();
    const sel = ed.getSelection();
    const start = m.getOffsetAt(sel.getStartPosition());
    const end = m.getOffsetAt(sel.getEndPosition());
    setInline((s) => (s ? { ...s, busy: true } : s));
    try {
      const { text, route } = await inlineEdit(path, m.getValue(), start, end, instr.trim(), model);
      if (m.isDisposed()) throw new Error('The file was closed before the edit came back');
      if (ed.getModel() === m) {
        ed.pushUndoStop();
        ed.executeEdits('solcode', [{ range: sel, text, forceMoveMarkers: true }]);
        ed.pushUndoStop();
      } else {
        // The user switched files while waiting: patch the original file, not the one now open.
        m.pushEditOperations([], [{ range: sel, text, forceMoveMarkers: true }], () => null);
        writeFile(path, m.getValue(), 'user');
      }
      toast(`Edited with ${route?.model?.split('/').pop() || 'AI'} · Ctrl+Z to undo`);
      setInline(null);
      ed.focus();
    } catch (e: any) {
      toast(e.message, 'error');
      setInline((s) => (s ? { ...s, busy: false } : s));
    }
  };

  useEffect(() => {
    setInline(null);
  }, [active]);

  return (
    <>
      <div className="panel-head" style={{ paddingLeft: 6 }}>
        <div className="tabs">
          {project.openTabs.map((t) => (
            <div key={t} className={`tab${t === active ? ' active' : ''}`} onClick={() => openFile(t)} onAuxClick={(e) => e.button === 1 && closeTab(t)} title={t}>
              <span>{basename(t)}</span>
              <span
                className="x"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(t);
                }}
              >
                <X size={12} />
              </span>
            </div>
          ))}
        </div>
        <div className="seg">
          <button className={view === 'code' ? 'on' : ''} onClick={() => app.set({ view: 'code' })} title="Code">
            <Code2 size={13} />
          </button>
          <button className={view === 'split' ? 'on' : ''} onClick={() => app.set({ view: 'split' })} title="Split">
            <Columns2 size={13} />
          </button>
          <button className={view === 'preview' ? 'on' : ''} onClick={() => app.set({ view: 'preview' })} title="Preview">
            <Eye size={13} /> {errors > 0 && <span className="badge-count">{errors}</span>}
          </button>
        </div>
      </div>
      <div className={`center-body${view === 'split' ? ' split' : ''}`}>
        {view !== 'preview' && (
          <div className="editor-wrap">
            {active && content !== undefined ? (
              isBinary(content) ? (
                <div className="img-view">
                  <img src={content} alt={active} />
                </div>
              ) : (
                <>
                  <Editor
                    // Namespace models per project: Monaco keeps one model per path, so two projects
                    // with src/App.tsx would otherwise share undo history.
                    path={`${project.id}/${active}`}
                    language={languageOf(active)}
                    value={content}
                    theme={dark ? 'solcode-dark' : 'solcode-light'}
                    beforeMount={beforeMount}
                    onMount={onMount}
                    onChange={(v) => {
                      const p = app.get().project;
                      if (p?.activeFile === active && v !== undefined && v !== p.files[active]) writeFile(active, v, 'user');
                    }}
                    loading={<div className="empty-editor muted">Loading editor…</div>}
                    options={{
                      fontFamily: "'Geist Mono', ui-monospace, Menlo, Consolas, monospace",
                      fontSize: 13,
                      lineHeight: 21,
                      fontLigatures: true,
                      minimap: { enabled: false },
                      padding: { top: 12, bottom: 12 },
                      scrollBeyondLastLine: false,
                      smoothScrolling: true,
                      cursorSmoothCaretAnimation: 'on',
                      cursorBlinking: 'smooth',
                      renderLineHighlight: 'line',
                      tabSize: 2,
                      automaticLayout: true,
                      bracketPairColorization: { enabled: true },
                      guides: { indentation: true, bracketPairs: false },
                      overviewRulerBorder: false,
                      hideCursorInOverviewRuler: true,
                      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
                      stickyScroll: { enabled: false },
                    }}
                  />
                  {inline && (
                    <div className="inline-edit" style={{ top: inline.top }}>
                      <Sparkles size={15} color="var(--sun)" />
                      <input
                        autoFocus
                        placeholder="Edit selection… e.g. “add error handling”"
                        value={instr}
                        disabled={inline.busy}
                        onChange={(e) => setInstr(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') runInline();
                          if (e.key === 'Escape') {
                            setInline(null);
                            editorRef.current?.focus();
                          }
                        }}
                      />
                      {inline.busy ? (
                        <span className="thinking">
                          <span className="sun-loader" />
                        </span>
                      ) : (
                        <button className="btn sm primary" onClick={runInline} disabled={!instr.trim()}>
                          <CornerDownLeft size={12} /> Edit
                        </button>
                      )}
                      <button className="icon-btn sm" onClick={() => setInline(null)}>
                        <X size={13} />
                      </button>
                    </div>
                  )}
                </>
              )
            ) : (
              <div className="empty-editor">
                <div>
                  <Logo size={40} text={false} />
                  <h4>A quiet place to build.</h4>
                  <p style={{ margin: 0, fontSize: 13 }}>
                    Pick a file, or describe what you want in the chat.
                    <br />
                    <span className="kbd">Ctrl K</span> edits a selection · <span className="kbd">Ctrl L</span> focuses chat · <span className="kbd">Ctrl B</span> toggles files
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
        <div className="preview-wrap" style={view === 'code' ? { display: 'none' } : undefined}>
          <PreviewPane />
        </div>
      </div>
    </>
  );
}
