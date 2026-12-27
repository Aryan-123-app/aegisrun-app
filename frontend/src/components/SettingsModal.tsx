import { useEffect } from 'react';
import { Keyboard, Settings, X } from 'lucide-react';
import { EditorSettings } from '../types';

interface SettingsModalProps {
  open: boolean;
  mode: 'settings' | 'shortcuts';
  settings: EditorSettings;
  onChangeMode: (mode: 'settings' | 'shortcuts') => void;
  onChangeSettings: (next: EditorSettings) => void;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: 'Ctrl + Enter', desc: 'Run sample or active custom testcase' },
  { keys: 'Ctrl + Shift + Enter', desc: 'Submit solution' },
  { keys: 'Ctrl + K', desc: 'Open Quick Search / Command Palette' },
  { keys: 'Ctrl + Shift + F', desc: 'Toggle Fullscreen Mode' },
  { keys: 'Esc', desc: 'Exit fullscreen or close modal' },
];

export function SettingsModal({
  open,
  mode,
  settings,
  onChangeMode,
  onChangeSettings,
  onClose,
}: SettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-xl border border-obsidian-700 bg-obsidian-850 shadow-2xl overflow-hidden animate-fade-up">
        <div className="px-4 py-3 border-b border-obsidian-700/80 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChangeMode('settings')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                mode === 'settings'
                  ? 'bg-obsidian-750 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Settings className="w-3.5 h-3.5 text-cyan-400" />
              Editor
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('shortcuts')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                mode === 'shortcuts'
                  ? 'bg-obsidian-750 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5 text-amber-400" />
              Shortcuts
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-obsidian-750 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          {mode === 'settings' ? (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-slate-100">Font Size</div>
                  <div className="text-[11px] text-slate-500">Monaco editor font size (px)</div>
                </div>
                <select
                  value={settings.fontSize}
                  onChange={(e) =>
                    onChangeSettings({ ...settings, fontSize: Number(e.target.value) })
                  }
                  className="bg-obsidian-900 border border-obsidian-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-cyan-500/60"
                >
                  {[12, 13, 13.5, 14, 15, 16, 18].map((s) => (
                    <option key={s} value={s}>
                      {s}px
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-slate-100">Tab Size</div>
                  <div className="text-[11px] text-slate-500">Spaces per indentation level</div>
                </div>
                <div className="flex items-center bg-obsidian-900 border border-obsidian-700 rounded-md p-0.5">
                  {[2, 4].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => onChangeSettings({ ...settings, tabSize: t })}
                      className={`px-3 py-1 rounded text-xs font-mono transition ${
                        settings.tabSize === t
                          ? 'bg-cyan-500/20 text-cyan-300'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {(
                [
                  {
                    key: 'wordWrap',
                    title: 'Word Wrap',
                    desc: 'Wrap long lines inside editor viewport',
                    checked: settings.wordWrap === 'on',
                    toggle: () =>
                      onChangeSettings({
                        ...settings,
                        wordWrap: settings.wordWrap === 'on' ? 'off' : 'on',
                      }),
                  },
                  {
                    key: 'minimap',
                    title: 'Show Minimap',
                    desc: 'Display code overview scrollbar',
                    checked: settings.minimap,
                    toggle: () =>
                      onChangeSettings({ ...settings, minimap: !settings.minimap }),
                  },
                  {
                    key: 'lineNumbers',
                    title: 'Line Numbers',
                    desc: 'Display gutter line indices',
                    checked: settings.lineNumbers === 'on',
                    toggle: () =>
                      onChangeSettings({
                        ...settings,
                        lineNumbers: settings.lineNumbers === 'on' ? 'off' : 'on',
                      }),
                  },
                  {
                    key: 'fontLigatures',
                    title: 'Font Ligatures',
                    desc: 'Render programming ligatures (=>, !=, <=)',
                    checked: settings.fontLigatures,
                    toggle: () =>
                      onChangeSettings({
                        ...settings,
                        fontLigatures: !settings.fontLigatures,
                      }),
                  },
                  {
                    key: 'snowfall',
                    title: 'Winter Snowfall Overlay',
                    desc: 'Subtle ambient bokeh snowfall across the IDE',
                    checked: settings.snowfall,
                    toggle: () =>
                      onChangeSettings({
                        ...settings,
                        snowfall: !settings.snowfall,
                      }),
                  },
                ] as const
              ).map((item) => (
                <div key={item.key} className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-slate-100">{item.title}</div>
                    <div className="text-[11px] text-slate-500">{item.desc}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.checked}
                    onClick={item.toggle}
                    className={`w-9 h-5 rounded-full transition relative ${
                      item.checked ? 'bg-cyan-500' : 'bg-obsidian-700'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-full bg-white absolute top-0.5 transition-all ${
                        item.checked ? 'left-[19px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </>
          ) : (
            <div className="space-y-2.5">
              {SHORTCUTS.map((s) => (
                <div
                  key={s.keys}
                  className="flex items-center justify-between gap-3 py-1.5 border-b border-obsidian-700/50 last:border-none"
                >
                  <span className="text-slate-300">{s.desc}</span>
                  <kbd className="shrink-0 px-2 py-1 rounded bg-obsidian-900 border border-obsidian-700 font-mono text-[11px] text-cyan-300">
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

