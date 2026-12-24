import Editor, { BeforeMount } from '@monaco-editor/react';
import { Code2, Container } from 'lucide-react';
import { LANGUAGES, Language } from '../types';

interface EditorPaneProps {
  language: Language;
  code: string;
  onChange: (value: string) => void;
  onRunShortcut: () => void;
  onSubmitShortcut: () => void;
}

const defineAegisTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme('aegis-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
      { token: 'keyword', foreground: '38bdf8' },
      { token: 'string', foreground: '34d399' },
      { token: 'number', foreground: 'fbbf24' },
      { token: 'type', foreground: 'c084fc' },
    ],
    colors: {
      'editor.background': '#0a0e14',
      'editor.foreground': '#e2e8f0',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#94a3b8',
      'editor.lineHighlightBackground': '#111827',
      'editor.selectionBackground': '#0891b244',
      'editorCursor.foreground': '#22d3ee',
      'editorIndentGuide.background1': '#1e293b',
      'editorIndentGuide.activeBackground1': '#334155',
      'editorWidget.background': '#0f172a',
      'editorWidget.border': '#1e293b',
    },
  });
};

export function EditorPane({
  language,
  code,
  onChange,
  onRunShortcut,
  onSubmitShortcut,
}: EditorPaneProps) {
  const meta = LANGUAGES.find((l) => l.id === language) ?? LANGUAGES[0];

  return (
    <section className="h-full flex flex-col bg-[#0a0e14] min-w-0 min-h-0">
      {/* Editor Tab Bar */}
      <div className="h-10 shrink-0 px-3 border-b border-obsidian-700/80 bg-obsidian-900 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <div className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md bg-[#0a0e14] border border-obsidian-700/90 text-xs font-mono text-slate-200">
            <Code2 className="w-3.5 h-3.5 text-cyan-400" />
            <span>{meta.filename}</span>
          </div>
          <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 truncate">
            <Container className="w-3 h-3 text-slate-500 shrink-0" />
            {meta.image}
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-2 text-[10px] font-mono text-slate-500">
          <span className="px-1.5 py-0.5 rounded bg-obsidian-850 border border-obsidian-700/70">
            Ctrl+Enter Run
          </span>
          <span className="px-1.5 py-0.5 rounded bg-obsidian-850 border border-obsidian-700/70">
            Ctrl+Shift+Enter Submit
          </span>
        </div>
      </div>

      {/* Monaco Editor Surface */}
      <div className="flex-1 min-h-0">
        <Editor
          height="100%"
          language={meta.monacoId}
          theme="aegis-dark"
          value={code}
          beforeMount={defineAegisTheme}
          onChange={(v) => onChange(v ?? '')}
          onMount={(editor, monaco) => {
            editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
              onRunShortcut();
            });
            editor.addCommand(
              monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter,
              () => {
                onSubmitShortcut();
              },
            );
          }}
          options={{
            fontSize: 13.5,
            fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, monospace",
            fontLigatures: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            smoothScrolling: true,
            cursorBlinking: 'smooth',
            cursorSmoothCaretAnimation: 'on',
            padding: { top: 14, bottom: 14 },
            tabSize: language === 'python' || language === 'java' ? 4 : language === 'go' ? 4 : 2,
            renderLineHighlight: 'line',
            bracketPairColorization: { enabled: true },
          }}
        />
      </div>
    </section>
  );
}

