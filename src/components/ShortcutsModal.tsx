import { useMemo, useState } from "react";
import { Keyboard, Search, X } from "lucide-react";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { group: "Playback", key: "Space", desc: "Play / Pause preview" },
  { group: "Playback", key: "Home", desc: "Go to start of song (00:00.000)" },
  { group: "Playback", key: "← / →", desc: "Seek ±1s (Manual Sync) or ±500 ms" },
  { group: "Playback", key: "Shift + ← / →", desc: "Seek ±5s (Manual Sync) or ±50 ms" },
  { group: "Playback", key: "F", desc: "Toggle full-screen preview" },
  { group: "Manual Sync", key: "Enter", desc: "Capture timestamp for active lyric or word" },
  { group: "Manual Sync", key: "↑ / ↓", desc: "Select previous / next lyric line" },
  { group: "Sync", key: "S", desc: "Stamp active lyric line during Tap-to-Sync" },
  { group: "Editing", key: "Ctrl / ⌘ + Z", desc: "Undo last edit" },
  { group: "Editing", key: "Ctrl / ⌘ + Shift + Z", desc: "Redo last edit" },
  { group: "Editing", key: "Delete", desc: "Delete selected lyric line or overlay" },
  { group: "Editing", key: "Ctrl / ⌘ + D", desc: "Duplicate selected lyric line" },
  { group: "Project", key: "Ctrl / ⌘ + S", desc: "Save project immediately" },
  { group: "Project", key: "Ctrl / ⌘ + E", desc: "Open Export Video dialog" },
  { group: "General", key: "Escape", desc: "Exit full-screen, A–B loop, modal, or Tap-to-Sync" },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    if (!query.trim()) return SHORTCUTS;
    const q = query.toLowerCase();
    return SHORTCUTS.filter(
      (s) =>
        s.desc.toLowerCase().includes(q) ||
        s.key.toLowerCase().includes(q) ||
        s.group.toLowerCase().includes(q)
    );
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-lg bg-[#191C25] border border-[#303442] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[#303442] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <Keyboard className="w-4 h-4 text-[#A78BFA]" />
            Keyboard Shortcuts
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="w-7 h-7 rounded hover:bg-[#292D3B] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 border-b border-[#303442]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter shortcuts..."
              className="w-full h-8 pl-8 pr-3 rounded-md bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
            />
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-[#303442]/70">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#A1A1AA]">
              No matching shortcuts.
            </div>
          ) : (
            filtered.map((s) => (
              <div key={s.key + s.desc} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-[#F8FAFC]">{s.desc}</div>
                  <div className="text-[10px] text-[#A1A1AA]">{s.group}</div>
                </div>
                <kbd className="shrink-0 px-2 py-1 rounded bg-[#222632] border border-[#303442] text-[10px] font-mono text-[#A78BFA]">
                  {s.key}
                </kbd>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
