import { Download } from "lucide-react";
import type { StudioTab } from "../types/karaoke";

interface TopBarProps {
  activeTab: StudioTab;
  onSelectTab: (tab: StudioTab) => void;
  onExportClick: () => void;
  hasAudio: boolean;
  isExporting: boolean;
}

const NAV_TABS: Array<{ id: StudioTab; label: string }> = [
  { id: "edit", label: "Edit" },
  { id: "audio", label: "Audio" },
  { id: "style", label: "Style" },
  { id: "export", label: "Export" },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onExportClick,
  hasAudio,
  isExporting,
}: TopBarProps) {
  return (
    <header className="h-14 shrink-0 px-6 flex items-center justify-between gap-8 border-b border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#0E0E11] transition-colors">
      {/* Zone 1: Single-element brand wordmark */}
      <button
        type="button"
        onClick={() => onSelectTab("edit")}
        className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
      >
        Cadence
      </button>

      {/* Zone 2: 4 concise single-line navigation tabs */}
      <nav aria-label="Studio workspace" className="flex items-center gap-6">
        {NAV_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded ${
                active
                  ? "text-zinc-950 dark:text-zinc-50"
                  : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              {tab.label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-500 rounded-full"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary CTA action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onExportClick}
          disabled={isExporting}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            hasAudio
              ? "bg-amber-500 text-zinc-950 hover:bg-amber-400"
              : "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200"
          } disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          {isExporting ? "Exporting..." : "Export Video"}
        </button>
      </div>
    </header>
  );
}
