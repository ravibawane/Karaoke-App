import { useState } from "react";
import {
  Check,
  ChevronLeft,
  Download,
  Film,
  Keyboard,
  Maximize2,
  Redo2,
  Save,
  Undo2,
} from "lucide-react";
import {
  RESOLUTION_DIMENSIONS,
  type PreviewQuality,
  type ResolutionPreset,
} from "../types/karaoke";

interface TopBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  onBackToProjects: () => void;
  saveStatus: "saved" | "saving" | "unsaved";
  onSaveNow: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  resolution: ResolutionPreset;
  onResolutionChange: (preset: ResolutionPreset) => void;
  previewQuality: PreviewQuality;
  onPreviewQualityChange: (q: PreviewQuality) => void;
  onFullscreenPreview: () => void;
  onOpenShortcuts: () => void;
  onExportClick: () => void;
  isExporting: boolean;
}

const ASPECT_OPTIONS: Array<{ id: ResolutionPreset; label: string }> = [
  { id: "1080p", label: "16:9 · 1080p" },
  { id: "4k", label: "16:9 · 4K" },
  { id: "shorts", label: "9:16 · Reels" },
  { id: "instagram_portrait", label: "4:5 · Feed" },
  { id: "instagram_post", label: "1:1 · Square" },
  { id: "720p", label: "16:9 · 720p" },
  { id: "1440p", label: "16:9 · 1440p" },
  { id: "custom", label: "Custom Size" },
];

export function TopBar({
  projectName,
  onProjectNameChange,
  onBackToProjects,
  saveStatus,
  onSaveNow,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  resolution,
  onResolutionChange,
  previewQuality,
  onPreviewQualityChange,
  onFullscreenPreview,
  onOpenShortcuts,
  onExportClick,
  isExporting,
}: TopBarProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(projectName);

  const commitName = () => {
    const clean = draft.trim();
    if (clean) onProjectNameChange(clean);
    else setDraft(projectName);
    setEditing(false);
  };

  return (
    <header className="h-12 shrink-0 px-3 bg-[#191C25] border-b border-[#303442] flex items-center justify-between gap-2 select-none">
      {/* Left: Logo + Back + Editable Project Name + Autosave */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onBackToProjects}
          title="Back to projects"
          className="h-7 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center gap-1 text-xs cursor-pointer transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Projects</span>
        </button>

        <div className="flex items-center gap-1.5 pl-1 shrink-0">
          <div className="w-6 h-6 rounded bg-[#8B5CF6] flex items-center justify-center">
            <Film className="w-3.5 h-3.5 text-white" strokeWidth={2} />
          </div>
          <span className="hidden sm:inline text-xs font-semibold tracking-tight text-[#F8FAFC]">
            Cadence
          </span>
        </div>

        <span className="text-[#303442] hidden sm:inline">/</span>

        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitName();
            }}
            className="flex items-center gap-1"
          >
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitName}
              className="w-40 sm:w-52 h-7 px-2 rounded bg-[#222632] border border-[#8B5CF6] text-xs text-[#F8FAFC] focus:outline-none"
            />
          </form>
        ) : (
          <button
            type="button"
            title="Click to rename project"
            onClick={() => {
              setDraft(projectName);
              setEditing(true);
            }}
            className="max-w-[180px] sm:max-w-[220px] truncate px-2 h-7 rounded hover:bg-[#222632] text-xs font-medium text-[#F8FAFC] cursor-pointer"
          >
            {projectName || "Untitled Project"}
          </button>
        )}

        <button
          type="button"
          onClick={onSaveNow}
          title="Save project (Ctrl+S)"
          className="hidden lg:flex items-center gap-1 px-2 h-6 rounded text-[11px] text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#222632] cursor-pointer"
        >
          {saveStatus === "saved" ? (
            <Check className="w-3 h-3 text-[#34D399]" />
          ) : (
            <Save className="w-3 h-3 text-[#A78BFA]" />
          )}
          <span>
            {saveStatus === "saving"
              ? "Saving..."
              : saveStatus === "unsaved"
              ? "Unsaved"
              : "Saved"}
          </span>
        </button>
      </div>

      {/* Center: Undo/Redo + Aspect Ratio + Preview Quality */}
      <div className="flex items-center gap-1.5">
        <div className="flex items-center bg-[#222632] border border-[#303442] rounded p-0.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo (Ctrl+Z)"
            className="w-6 h-6 rounded flex items-center justify-center text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#292D3B] disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo (Ctrl+Shift+Z)"
            className="w-6 h-6 rounded flex items-center justify-center text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#292D3B] disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <select
          aria-label="Aspect ratio and resolution"
          value={resolution}
          onChange={(e) => onResolutionChange(e.target.value as ResolutionPreset)}
          title={RESOLUTION_DIMENSIONS[resolution].description}
          className="h-7 px-2 rounded bg-[#222632] border border-[#303442] text-[11px] font-medium text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6] cursor-pointer"
        >
          {ASPECT_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        <div className="hidden md:flex items-center bg-[#222632] border border-[#303442] rounded p-0.5 text-[10px] font-semibold">
          <button
            type="button"
            onClick={() => onPreviewQualityChange("draft")}
            title="Faster half-resolution canvas preview"
            className={`h-6 px-2 rounded cursor-pointer transition-colors ${
              previewQuality === "draft"
                ? "bg-[#292D3B] text-[#F8FAFC]"
                : "text-[#A1A1AA] hover:text-[#F8FAFC]"
            }`}
          >
            Draft
          </button>
          <button
            type="button"
            onClick={() => onPreviewQualityChange("hd")}
            title="Sharp full-ratio canvas preview"
            className={`h-6 px-2 rounded cursor-pointer transition-colors ${
              previewQuality === "hd"
                ? "bg-[#292D3B] text-[#A78BFA]"
                : "text-[#A1A1AA] hover:text-[#F8FAFC]"
            }`}
          >
            HD
          </button>
        </div>
      </div>

      {/* Right: Shortcuts + Fullscreen + Export CTA */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts"
          className="hidden sm:flex w-7 h-7 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] items-center justify-center text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
        >
          <Keyboard className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onFullscreenPreview}
          title="Full-screen preview"
          className="w-7 h-7 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] flex items-center justify-center text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onExportClick}
          className="h-7 px-3 rounded bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{isExporting ? "Exporting..." : "Export Video"}</span>
        </button>
      </div>
    </header>
  );
}
