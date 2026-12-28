import { useRef, useState } from 'react';
import Editor, { BeforeMount, OnMount } from '@monaco-editor/react';
import {
  AlignLeft,
  ChevronDown,
  Code2,
  Copy,
  Maximize2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import { EditorSettings, LANGUAGES, Language } from '../types';

interface EditorPaneProps {
  language: Language;
  onSelectLanguage: (lang: Language) => void;
  code: string;
  settings: EditorSettings;
  savedState: 'saved' | 'modified';
  isMaximized: boolean;
  onChange: (value: string) => void;
  onReset: () => void;
  onCopyCode: () => void;
  onToggleMaximize: () => void;
  onRunShortcut: () => void;
  onSubmitShortcut: () => void;
}

const defineAegisTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme('aegis-obsidian', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '65766B', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'B8F36B' },
      { token: 'string', foreground: 'D8E6B8' },
      { token: 'number', foreground: 'E9C46A' },
      { token: 'type', foreground: '9FB8A8' },
      { token: 'delimiter', foreground: '8B9C91' },
    ],
    colors: {
      'editor.background': '#161E1C',
      'editor.foreground': '#E9E8E1',
      'editorLineNumber.foreground': '#4B5950',
      'editorLineNumber.activeForeground': '#E9E8E1',
      'editor.lineHighlightBackground': '#1C2623',
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': '#B8F36B2E',
      'editorCursor.foreground': '#B8F36B',
      'editorIndentGuide.background1': '#24302C',
      'editorIndentGuide.activeBackground1': '#65766B',
      'editorWidget.background': '#1A2321',
      'editorWidget.border': '#2F3E39',
      'editorGutter.background': '#161E1C',
    },
  });
};

export function EditorPane({
  language,
  onSelectLanguage,
  code,
  settings,
  savedState,
  isMaximized,
  onChange,
  onReset,
  onCopyCode,
  onToggleMaximize,
  onRunShortcut,
  onSubmitShortcut,
}: EditorPaneProps) {
  const meta = LANGUAGES.find((l) => l.id === language) ?? LANGUAGES[0];
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    editor.onDidChangeCursorPosition((e) => {
      setCursor({ line: e.position.lineNumber, col: e.position.column });
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      onRunShortcut();
    });
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter,
      () => {
        onSubmitShortcut();
      },
    );
  };

  const handleFormat = () => {
    editorRef.current?.getAction('editor.action.formatDocument')?.run();
  };

  return (
    <section className="ide-pane h-full flex flex-col min-w-0 min-h-0">
      {/* Top Green-Accent `</> Code` Header Bar */}
      <div className="h-10 shrink-0 px-3 border-b border-obsidian-700/75 bg-obsidian-800/80 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ivory">
            <Code2 className="w-3.5 h-3.5 text-acid" />
            Code
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-mono text-sage-light px-1.5 py-0.5 rounded bg-obsidian-900/90 border border-obsidian-700/70">
            {meta.filename}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleMaximize}
          title={isMaximized ? 'Restore Split' : 'Expand Code Editor'}
          className="w-7 h-7 inline-flex items-center justify-center rounded-md text-sage-light hover:text-ivory hover:bg-obsidian-750 transition"
        >
          {isMaximized ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Language + Container + Utility Sub-toolbar */}
      <div className="h-9 shrink-0 px-2.5 border-b border-obsidian-700/60 bg-obsidian-875 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative flex items-center">
            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotColor} absolute left-2.5 pointer-events-none`} />
            <select
              aria-label="Select programming language"
              value={language}
              onChange={(e) => onSelectLanguage(e.target.value as Language)}
              className="appearance-none bg-transparent hover:bg-obsidian-750/70 rounded-md pl-5.5 pr-6 py-1 text-xs font-medium text-ivory-muted focus:outline-none transition cursor-pointer"
              style={{ paddingLeft: '20px' }}
            >
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id} className="bg-obsidian-850 text-ivory">
                  {l.label} {l.version}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3 h-3 text-sage-light pointer-events-none absolute right-1.5" />
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={handleFormat}
            title="Format Document"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-sage-light hover:text-ivory hover:bg-obsidian-750 transition"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onCopyCode}
            title="Copy Code"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-sage-light hover:text-ivory hover:bg-obsidian-750 transition"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onReset}
            title="Reset to Starter Code"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-sage-light hover:text-ivory hover:bg-obsidian-750 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Monaco Editor Surface */}
      <div className="flex-1 min-h-0">
        <Editor
          height="100%"
          language={meta.monacoId}
          theme="aegis-obsidian"
          value={code}
          beforeMount={defineAegisTheme}
          onChange={(v) => onChange(v ?? '')}
          onMount={handleMount}
          options={{
            fontSize: settings.fontSize,
            fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, monospace",
            fontLigatures: settings.fontLigatures,
            minimap: { enabled: settings.minimap },
            wordWrap: settings.wordWrap,
            lineNumbers: settings.lineNumbers,
            scrollBeyondLastLine: false,
            automaticLayout: true,
            smoothScrolling: true,
            cursorBlinking: 'smooth',
            cursorSmoothCaretAnimation: 'on',
            padding: { top: 12, bottom: 12 },
            tabSize: settings.tabSize,
            renderLineHighlight: 'line',
            bracketPairColorization: { enabled: true },
          }}
        />
      </div>

      {/* Bottom LeetCode Status Strip */}
      <div className="h-7 shrink-0 px-3 border-t border-obsidian-700/60 bg-obsidian-875 flex items-center justify-between text-[11px] font-mono text-sage select-none">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                savedState === 'saved' ? 'bg-acid/85' : 'bg-amber-400'
              }`}
            />
            {savedState === 'saved' ? 'Saved' : 'Unsaved'}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span className="hidden sm:inline">Spaces: {settings.tabSize}</span>
          <span className="hidden md:inline">UTF-8</span>
        </div>
      </div>
    </section>
  );
}
