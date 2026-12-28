import { useRef, useState } from "react";
import {
  AudioLines,
  BookmarkCheck,
  BookmarkPlus,
  Download,
  FileAudio,
  FileUp,
  FolderOpen,
  GitMerge,
  Loader2,
  PanelLeftClose,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Search,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
} from "lucide-react";
import { resolveLineStyle } from "../lib/canvasRenderer";
import { BUILT_IN_TEMPLATES } from "../lib/templates";
import { formatMs, getLineSyncStatus } from "../lib/timeFormat";
import {
  GENERATED_BACKDROPS,
  GRADIENT_PRESETS,
  LYRIC_FONTS,
  RESOLUTION_DIMENSIONS,
  SEPARATION_MODES,
  type BrandingSettings,
  type ExportSettings,
  type FiveStemMixerState,
  type LeftToolId,
  type LyricLine,
  type LyricStanza,
  type LyricStyle,
  type MixerSettings,
  type OverlayTextItem,
  type ProjectAsset,
  type SavedLyricsRecord,
  type SavedTemplate,
  type SelectedElementType,
  type SeparationMode,
  type SingerRole,
  type SyncMode,
  type SyncStatus,
} from "../types/karaoke";

interface LeftContentPanelProps {
  activeTool: LeftToolId;
  onCollapse: () => void;

  // Media
  assets: ProjectAsset[];
  onUploadAudioClick: () => void;
  onLoadDemo: () => void;
  onUploadCustomBackdrop: (file: File) => void;
  onSelectBackdropAsset: (asset: ProjectAsset) => void;
  customBackdropName: string | null;

  // Audio
  hasAudio: boolean;
  audioFileName: string | null;
  audioSampleRate: number;
  audioChannels: number;
  durationMs: number;
  separationMode: SeparationMode;
  onSelectSeparationMode: (mode: SeparationMode) => void;
  isSeparating: boolean;
  separationProgress: number;
  separationStage: string;
  monoFallback: boolean;
  mixer: MixerSettings;
  onMixerChange: (patch: Partial<MixerSettings>) => void;
  bgmName: string | null;
  onUploadBgmFile: (file: File) => void;
  onRemoveBgm: () => void;
  onCreateBedFromMp3: (mode: SeparationMode) => void;
  isCreatingBed: boolean;
  onDownloadBedWav: () => void;
  onNormalizeAudio: () => void;
  onDetectSilence: () => void;
  silenceSummary: string | null;
  onOpenStemStudio?: () => void;
  hasFiveStems?: boolean;
  fiveStemMixer?: FiveStemMixerState;

  // Lyrics
  songTitle: string;
  songArtist: string;
  onSongTitleChange: (v: string) => void;
  onSongArtistChange: (v: string) => void;
  rawLyrics: string;
  onRawLyricsChange: (v: string) => void;
  onImportLyricsFile: (file: File) => void;
  onAutoDistribute: () => void;
  savedLyrics?: SavedLyricsRecord[];
  onSaveCurrentLyrics?: (titleOverride?: string, artistOverride?: string) => void;
  onLoadSavedLyrics?: (record: SavedLyricsRecord, includeTimestamps: boolean) => void;
  onDeleteSavedLyrics?: (id: string) => void;
  onAiSyncLyrics: () => void;
  onAiTranscribe: () => void;
  isSyncing: boolean;
  isTranscribing: boolean;
  syncMode?: SyncMode;
  onSyncModeChange?: (mode: SyncMode) => void;
  preserveManualOnAi?: boolean;
  onPreserveManualOnAiChange?: (v: boolean) => void;
  stanzas: LyricStanza[];
  selectedLineId: string | null;
  onSelectLine: (id: string) => void;
  onSeekMs: (ms: number) => void;
  onUpdateLineText: (lineId: string, text: string) => void;
  onDeleteLine: (lineId: string) => void;
  onSplitLine: (lineId: string) => void;
  onMergeLineWithNext: (lineId: string) => void;
  onGlobalOffsetMs: (offsetMs: number) => void;
  onAddLineToStanza: (stanzaId: string) => void;
  onAddStanza: () => void;
  onUpdateStanzaStyle: (
    stanzaId: string,
    patch: Partial<Pick<LyricStanza, "singerRole" | "activeColor" | "inactiveColor" | "fontFamily">>,
    clearLineOverrides?: boolean
  ) => void;
  onUpdateLineStyle?: (
    lineId: string,
    patch: Partial<Pick<LyricLine, "singerRole" | "activeColor" | "inactiveColor" | "fontFamily">>
  ) => void;
  onDeleteStanza?: (stanzaId: string) => void;
  onUpdateStanzaLabel: (stanzaId: string, label: string) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;

  // Text Overlays
  overlays: OverlayTextItem[];
  selectedOverlayId: string | null;
  onAddOverlay: () => void;
  onSelectOverlay: (id: string) => void;
  onDeleteOverlay: (id: string) => void;

  // Templates
  customTemplates: SavedTemplate[];
  onApplyTemplate: (tpl: SavedTemplate) => void;
  onSaveCustomTemplate: (name: string) => void;
  onDeleteCustomTemplate: (id: string) => void;

  // Style / BG / Effects / Branding / Settings
  style: LyricStyle;
  onStyleChange: (patch: Partial<LyricStyle>) => void;
  branding: BrandingSettings;
  onBrandingChange: (patch: Partial<BrandingSettings>) => void;
  onUploadLogoFile: (file: File) => void;
  exportSettings: ExportSettings;
  onExportSettingsChange: (patch: Partial<ExportSettings>) => void;
  onSelectElement: (el: SelectedElementType) => void;
}

const TOOL_TITLES: Record<LeftToolId, string> = {
  media: "Media Library",
  audio: "Audio & Stems",
  lyrics: "Lyrics & Sync",
  text: "Text Overlays",
  templates: "Templates",
  backgrounds: "Backgrounds",
  effects: "Visual Effects",
  branding: "Branding",
  settings: "Project Settings",
};

const SYNC_STATUS_DOT: Record<SyncStatus, { dot: string; label: string }> = {
  unsynced: { dot: "bg-[#64748B]", label: "Not synced" },
  ai: { dot: "bg-[#8B5CF6]", label: "AI synced" },
  manual: { dot: "bg-[#34D399]", label: "Manual" },
  review: { dot: "bg-amber-400", label: "Needs review" },
};

export function LeftContentPanel(props: LeftContentPanelProps) {
  const { activeTool, onCollapse } = props;
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const lyricFileRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [bedMode, setBedMode] = useState<SeparationMode>("deep_karaoke");
  const [lyricsSubTab, setLyricsSubTab] = useState<"editor" | "stanzas" | "saved">("stanzas");
  const [savedLyricsSearch, setSavedLyricsSearch] = useState("");
  const [offsetInput, setOffsetInput] = useState("250");
  const [newTplName, setNewTplName] = useState("");
  const [saveTplOpen, setSaveTplOpen] = useState(false);

  const allTemplates = [...props.customTemplates, ...BUILT_IN_TEMPLATES];

  return (
    <aside className="w-72 shrink-0 bg-[#191C25] border-r border-[#303442] flex flex-col min-h-0 overflow-hidden">
      {/* Hidden File Pickers */}
      <input
        ref={bgInputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) props.onUploadCustomBackdrop(f);
          e.target.value = "";
        }}
      />
      <input
        ref={bgmInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) props.onUploadBgmFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={lyricFileRef}
        type="file"
        accept=".txt,.lrc,.srt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) props.onImportLyricsFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) props.onUploadLogoFile(f);
          e.target.value = "";
        }}
      />

      {/* Panel Header */}
      <div className="h-10 shrink-0 px-3 border-b border-[#303442] flex items-center justify-between">
        <span className="text-xs font-semibold text-[#F8FAFC] tracking-tight">
          {TOOL_TITLES[activeTool]}
        </span>
        <button
          type="button"
          onClick={onCollapse}
          title="Collapse panel"
          className="w-6 h-6 rounded hover:bg-[#292D3B] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
        >
          <PanelLeftClose className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Panel Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3.5">
        {/* === MEDIA === */}
        {activeTool === "media" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={props.onUploadAudioClick}
                className="h-9 px-2.5 rounded-md bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Audio
              </button>
              <button
                type="button"
                onClick={() => bgInputRef.current?.click()}
                className="h-9 px-2.5 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-xs font-medium text-[#F8FAFC] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Visual
              </button>
            </div>

            <button
              type="button"
              onClick={props.onLoadDemo}
              className="w-full h-8 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[11px] font-medium text-[#34D399] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <AudioLines className="w-3.5 h-3.5" />
              Load Stereo Demo Track
            </button>

            <div className="pt-2 border-t border-[#303442] space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Project Assets ({props.assets.length})
              </div>
              {props.assets.length === 0 ? (
                <div className="p-4 rounded-md bg-[#222632] border border-dashed border-[#303442] text-center text-[11px] text-[#A1A1AA]">
                  <FolderOpen className="w-4 h-4 mx-auto mb-1 opacity-60" />
                  Upload MP3, WAV, images, or looping videos.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {props.assets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => props.onSelectBackdropAsset(asset)}
                      className="w-full p-2 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-left flex items-center gap-2 cursor-pointer"
                    >
                      {asset.kind === "image" ? (
                        <img src={asset.url} alt={asset.name} className="w-8 h-8 rounded object-cover shrink-0" />
                      ) : (
                        <div className="w-8 h-8 rounded bg-[#191C25] flex items-center justify-center shrink-0">
                          <FileAudio className="w-3.5 h-3.5 text-[#34D399]" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-medium text-[#F8FAFC] truncate">{asset.name}</div>
                        <div className="text-[10px] text-[#A1A1AA] uppercase font-mono">
                          {asset.kind} · {(asset.sizeBytes / 1024 / 1024).toFixed(1)} MB
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* === AUDIO === */}
        {activeTool === "audio" && (
          <>
            <div className="p-2.5 rounded-md bg-[#222632] border border-[#303442] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#F8FAFC] truncate">
                  {props.audioFileName || "No main track loaded"}
                </span>
                <button
                  type="button"
                  onClick={props.onUploadAudioClick}
                  className="shrink-0 h-6 px-2 rounded bg-[#292D3B] hover:bg-[#303442] text-[10px] font-medium text-[#F8FAFC] cursor-pointer"
                >
                  {props.hasAudio ? "Replace" : "Upload"}
                </button>
              </div>
              {props.hasAudio && (
                <div className="text-[10px] font-mono text-[#A1A1AA] flex items-center gap-2">
                  <span>{formatMs(props.durationMs)}</span>
                  <span>·</span>
                  <span>{(props.audioSampleRate / 1000).toFixed(1)} kHz</span>
                  <span>·</span>
                  <span>{props.audioChannels}ch</span>
                </div>
              )}
            </div>

            {/* Separation Modes */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                  Vocal Removal Mode
                </span>
                <span className="text-[9px] font-bold tracking-wider px-1.5 py-0.5 rounded bg-[#141720] border border-[#303442] text-[#EAB308]">
                  5 STEMS
                </span>
              </div>

              {props.onOpenStemStudio && (
                <button
                  type="button"
                  disabled={!props.hasAudio}
                  onClick={props.onOpenStemStudio}
                  className="w-full p-2.5 rounded-lg bg-[#0D0F15] hover:bg-[#141720] border border-[#303442] hover:border-[#EAB308]/60 text-left transition-colors cursor-pointer disabled:opacity-45 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-6 h-6 rounded-md bg-gradient-to-br from-[#FACC15] via-[#22C55E] to-[#8B5CF6] flex items-center justify-center shrink-0">
                        <Sliders className="w-3.5 h-3.5 text-[#0A0C12]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#F8FAFC] truncate">
                          Open 5-Stem Vocal Studio
                        </div>
                        <div className="text-[9.5px] text-[#94A3B8] truncate">
                          {props.hasFiveStems
                            ? "Custom stem mix ready · Click to tweak"
                            : "Lead, Backing, Bass, Drums & Other"}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[
                      { label: "Lead", color: "#FACC15", val: props.fiveStemMixer?.stems.leadVocals.volume ?? 0 },
                      { label: "Back", color: "#F59E0B", val: props.fiveStemMixer?.stems.backingVocals.volume ?? 0.4 },
                      { label: "Bass", color: "#FB923C", val: props.fiveStemMixer?.stems.bass.volume ?? 1 },
                      { label: "Drums", color: "#22C55E", val: props.fiveStemMixer?.stems.drums.volume ?? 1 },
                      { label: "Other", color: "#A78BFA", val: props.fiveStemMixer?.stems.other.volume ?? 1 },
                    ].map((s) => (
                      <div key={s.label} className="space-y-1">
                        <div className="h-1 rounded-full bg-[#222632] overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, (s.val / 1.5) * 100)}%`,
                              backgroundColor: s.color,
                            }}
                          />
                        </div>
                        <div className="text-[8px] font-medium text-[#94A3B8] text-center">
                          {s.label}
                        </div>
                      </div>
                    ))}
                  </div>
                </button>
              )}

              {SEPARATION_MODES.map((mode) => {
                const active = props.separationMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    disabled={!props.hasAudio || props.isSeparating}
                    onClick={() => props.onSelectSeparationMode(mode.id)}
                    className={`w-full p-2 rounded-md border text-left transition-colors cursor-pointer disabled:opacity-45 ${
                      active
                        ? "bg-[#8B5CF6]/15 border-[#8B5CF6] text-[#F8FAFC]"
                        : "bg-[#222632] border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold">{mode.name}</span>
                      <span className="text-[9px] opacity-75">{mode.bestFor}</span>
                    </div>
                    <p className="text-[10px] opacity-80 mt-0.5 leading-snug">{mode.summary}</p>
                  </button>
                );
              })}
              {(props.isSeparating || props.isCreatingBed) && (
                <div className="p-2 rounded bg-[#222632] border border-[#8B5CF6]/40 space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="flex items-center gap-1.5 text-[#F8FAFC]">
                      <Loader2 className="w-3 h-3 animate-spin text-[#A78BFA]" />
                      {props.separationStage}
                    </span>
                    <span className="font-mono text-[#A78BFA]">{props.separationProgress}%</span>
                  </div>
                  <div className="h-1 bg-[#0D0F15] rounded-full overflow-hidden">
                    <div className="h-full bg-[#8B5CF6]" style={{ width: `${props.separationProgress}%` }} />
                  </div>
                </div>
              )}
              {props.monoFallback && (
                <p className="text-[10px] text-amber-300/90">
                  Mono source detected — spectral EQ vocal reduction applied.
                </p>
              )}
            </div>

            {/* Guide Vocal & Levels */}
            <div className="pt-2 border-t border-[#303442] space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#F8FAFC] font-medium">Guide Vocal</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[#A78BFA]">{props.mixer.guideVocalPercent}%</span>
                  <button
                    type="button"
                    onClick={() => props.onMixerChange({ vocalSolo: !props.mixer.vocalSolo })}
                    className={`h-5 px-1.5 rounded text-[9px] font-semibold cursor-pointer ${
                      props.mixer.vocalSolo
                        ? "bg-[#FB7185] text-[#0D0F15]"
                        : "bg-[#222632] text-[#A1A1AA] border border-[#303442]"
                    }`}
                  >
                    Solo
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={props.mixer.guideVocalPercent}
                onChange={(e) => props.onMixerChange({ guideVocalPercent: Number(e.target.value) })}
                className="w-full"
              />

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#A1A1AA]">Instrumental Level</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[#F8FAFC]">{Math.round(props.mixer.instrumentalVolume * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => props.onMixerChange({ instrumentalMuted: !props.mixer.instrumentalMuted })}
                      className="text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {props.mixer.instrumentalMuted ? <VolumeX className="w-3.5 h-3.5 text-[#FB7185]" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={props.mixer.instrumentalVolume}
                  onChange={(e) => props.onMixerChange({ instrumentalVolume: Number(e.target.value) })}
                  className="w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[#A1A1AA]">
                  Fade In (s)
                  <input
                    type="number"
                    min={0}
                    max={15}
                    step={0.5}
                    value={props.mixer.fadeInSec}
                    onChange={(e) => props.onMixerChange({ fadeInSec: Math.max(0, Number(e.target.value) || 0) })}
                    className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs font-mono text-[#F8FAFC]"
                  />
                </label>
                <label className="text-[10px] text-[#A1A1AA]">
                  Fade Out (s)
                  <input
                    type="number"
                    min={0}
                    max={15}
                    step={0.5}
                    value={props.mixer.fadeOutSec}
                    onChange={(e) => props.onMixerChange({ fadeOutSec: Math.max(0, Number(e.target.value) || 0) })}
                    className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs font-mono text-[#F8FAFC]"
                  />
                </label>
              </div>

              {/* Trim & Playback Speed */}
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[#A1A1AA]">
                  Trim Start (s)
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={(props.mixer.trimStartMs / 1000).toFixed(1)}
                    onChange={(e) =>
                      props.onMixerChange({
                        trimStartMs: Math.max(0, Math.round((Number(e.target.value) || 0) * 1000)),
                      })
                    }
                    className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs font-mono text-[#F8FAFC]"
                  />
                </label>
                <label className="text-[10px] text-[#A1A1AA]">
                  Trim End (s)
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={((props.mixer.trimEndMs || props.durationMs) / 1000).toFixed(1)}
                    onChange={(e) =>
                      props.onMixerChange({
                        trimEndMs: Math.max(0, Math.round((Number(e.target.value) || 0) * 1000)),
                      })
                    }
                    className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs font-mono text-[#F8FAFC]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!props.hasAudio}
                  onClick={props.onNormalizeAudio}
                  className="h-7 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[10px] font-medium text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  Normalize Volume
                </button>
                <button
                  type="button"
                  disabled={!props.hasAudio}
                  onClick={props.onDetectSilence}
                  className="h-7 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[10px] font-medium text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  Detect Silence
                </button>
              </div>
              {props.silenceSummary && (
                <p className="text-[10px] text-[#34D399] font-mono">{props.silenceSummary}</p>
              )}
            </div>

            {/* Bed Creator */}
            <div className="pt-2 border-t border-[#303442] space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Background Bed Track
              </div>
              <select
                value={bedMode}
                onChange={(e) => setBedMode(e.target.value as SeparationMode)}
                className="w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC]"
              >
                {SEPARATION_MODES.filter((m) => m.id !== "original").map((m) => (
                  <option key={m.id} value={m.id}>
                    Bed mode: {m.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!props.hasAudio || props.isCreatingBed}
                  onClick={() => props.onCreateBedFromMp3(bedMode)}
                  className="h-7 px-2 rounded bg-[#8B5CF6]/20 hover:bg-[#8B5CF6]/30 border border-[#8B5CF6]/50 text-[10px] font-semibold text-[#A78BFA] disabled:opacity-40 cursor-pointer"
                >
                  Create Bed
                </button>
                <button
                  type="button"
                  onClick={() => bgmInputRef.current?.click()}
                  className="h-7 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[10px] font-medium text-[#F8FAFC] cursor-pointer"
                >
                  Upload BGM
                </button>
              </div>
              {props.bgmName && (
                <div className="p-2 rounded bg-[#222632] border border-[#34D399]/30 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-medium text-[#34D399] truncate">{props.bgmName}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Download Bed WAV"
                        onClick={props.onDownloadBedWav}
                        className="text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Remove bed"
                        onClick={props.onRemoveBgm}
                        className="text-[#A1A1AA] hover:text-[#FB7185] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={props.mixer.bgmVolume}
                    onChange={(e) => props.onMixerChange({ bgmVolume: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>
              )}
            </div>
          </>
        )}

        {/* === LYRICS === */}
        {activeTool === "lyrics" && (
          <>
            {/* Sync Mode Selector: AI Sync vs Manual Sync */}
            {props.onSyncModeChange && (
              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                  Synchronization Mode
                </div>
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#222632] border border-[#303442]">
                  <button
                    type="button"
                    disabled={props.isSyncing}
                    onClick={() => {
                      if ((props.syncMode ?? "ai") !== "ai") {
                        props.onSyncModeChange?.("ai");
                      } else {
                        props.onAiSyncLyrics();
                      }
                    }}
                    title={
                      (props.syncMode ?? "ai") === "ai"
                        ? "Synchronize lyrics to audio with AI"
                        : "Switch to AI Sync mode"
                    }
                    className={`h-7 px-2 rounded text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-60 ${
                      (props.syncMode ?? "ai") === "ai"
                        ? "bg-[#8B5CF6] hover:bg-[#7C3AED] text-white"
                        : "text-[#A1A1AA] hover:text-[#F8FAFC]"
                    }`}
                  >
                    {props.isSyncing ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    {props.isSyncing ? "Syncing..." : "AI Sync Lyrics"}
                  </button>
                  <button
                    type="button"
                    onClick={() => props.onSyncModeChange?.("manual")}
                    className={`h-7 px-2 rounded text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      props.syncMode === "manual"
                        ? "bg-[#34D399] text-[#0D0F15]"
                        : "text-[#A1A1AA] hover:text-[#F8FAFC]"
                    }`}
                  >
                    <AudioLines className="w-3 h-3" />
                    Manual Sync
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <input
                value={props.songTitle}
                onChange={(e) => props.onSongTitleChange(e.target.value)}
                placeholder="Song title"
                className="h-7 px-2 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
              />
              <input
                value={props.songArtist}
                onChange={(e) => props.onSongArtistChange(e.target.value)}
                placeholder="Artist"
                className="h-7 px-2 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded bg-[#222632] border border-[#303442]">
              <button
                type="button"
                onClick={() => setLyricsSubTab("stanzas")}
                className={`flex-1 h-6 rounded text-[10px] font-medium cursor-pointer ${
                  lyricsSubTab === "stanzas" ? "bg-[#292D3B] text-[#F8FAFC]" : "text-[#A1A1AA]"
                }`}
              >
                Synced
              </button>
              <button
                type="button"
                onClick={() => setLyricsSubTab("editor")}
                className={`flex-1 h-6 rounded text-[10px] font-medium cursor-pointer ${
                  lyricsSubTab === "editor" ? "bg-[#292D3B] text-[#F8FAFC]" : "text-[#A1A1AA]"
                }`}
              >
                Paste / Import
              </button>
              <button
                type="button"
                onClick={() => setLyricsSubTab("saved")}
                className={`flex-1 h-6 rounded text-[10px] font-medium cursor-pointer ${
                  lyricsSubTab === "saved" ? "bg-[#292D3B] text-[#F8FAFC]" : "text-[#A1A1AA]"
                }`}
              >
                Saved ({props.savedLyrics?.length ?? 0})
              </button>
            </div>

            {lyricsSubTab === "saved" ? (
              <div className="space-y-2.5">
                {/* Save Current Song Card */}
                <div className="p-2.5 rounded-md bg-[#222632] border border-[#303442] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[#F8FAFC] truncate">
                        {props.songTitle.trim() || "Untitled Song"}
                      </div>
                      <div className="text-[10px] text-[#A1A1AA] truncate">
                        {props.songArtist.trim() || "No artist"} ·{" "}
                        {props.rawLyrics.trim()
                          ? `${props.rawLyrics.split(/\r?\n/).filter((l) => l.trim()).length} lines`
                          : props.stanzas.reduce((sum, s) => sum + s.lines.length, 0) > 0
                          ? `${props.stanzas.reduce((sum, s) => sum + s.lines.length, 0)} lines`
                          : "No lyrics yet"}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={
                        !props.onSaveCurrentLyrics ||
                        (!props.rawLyrics.trim() &&
                          props.stanzas.reduce((sum, s) => sum + s.lines.length, 0) === 0)
                      }
                      onClick={() => props.onSaveCurrentLyrics?.()}
                      className="h-7 px-2.5 rounded bg-[#34D399]/15 hover:bg-[#34D399]/25 border border-[#34D399]/50 text-[10px] font-semibold text-[#34D399] flex items-center gap-1 shrink-0 disabled:opacity-40 cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      Save
                    </button>
                  </div>
                  <p className="text-[10px] text-[#A1A1AA]/90">
                    Stores the lyrics text plus any synced timestamps and singer colors for reuse.
                  </p>
                </div>

                {/* Search Box */}
                {(props.savedLyrics?.length ?? 0) > 0 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      value={savedLyricsSearch}
                      onChange={(e) => setSavedLyricsSearch(e.target.value)}
                      placeholder="Search saved songs or lyrics..."
                      className="w-full h-7 pl-8 pr-2 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                    />
                  </div>
                )}

                {/* Saved List */}
                {(() => {
                  const all = props.savedLyrics ?? [];
                  const q = savedLyricsSearch.trim().toLowerCase();
                  const filtered = q
                    ? all.filter(
                        (item) =>
                          item.title.toLowerCase().includes(q) ||
                          item.artist.toLowerCase().includes(q) ||
                          item.rawLyrics.toLowerCase().includes(q)
                      )
                    : all;

                  if (all.length === 0) {
                    return (
                      <div className="p-4 rounded-md bg-[#222632]/60 border border-dashed border-[#303442] text-center space-y-1">
                        <BookmarkCheck className="w-5 h-5 text-[#A1A1AA]/60 mx-auto" />
                        <div className="text-[11px] font-medium text-[#F8FAFC]">
                          No saved lyrics yet
                        </div>
                        <p className="text-[10px] text-[#A1A1AA]">
                          Paste or import lyrics, then click Save to build your reusable song library.
                        </p>
                      </div>
                    );
                  }

                  if (filtered.length === 0) {
                    return (
                      <div className="p-3 rounded bg-[#222632]/60 border border-[#303442] text-[11px] text-[#A1A1AA] text-center">
                        No saved lyrics match "{savedLyricsSearch}".
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-1.5">
                      {filtered.map((item) => {
                        const firstLine =
                          item.rawLyrics
                            .split(/\r?\n/)
                            .map((l) => l.trim())
                            .find(Boolean) || "";
                        return (
                          <div
                            key={item.id}
                            className="p-2 rounded-md bg-[#222632] border border-[#303442] hover:border-[#4B5164] space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-semibold text-[#F8FAFC] truncate">
                                  {item.title}
                                </div>
                                <div className="flex items-center gap-1.5 text-[9px] text-[#A1A1AA] mt-0.5 flex-wrap">
                                  {item.artist && <span className="truncate max-w-[95px]">{item.artist}</span>}
                                  <span>{item.lineCount} lines</span>
                                  <span
                                    className={`px-1 py-0.5 rounded font-medium ${
                                      item.hasTimestamps
                                        ? "bg-[#34D399]/15 text-[#34D399]"
                                        : "bg-[#303442] text-[#A1A1AA]"
                                    }`}
                                  >
                                    {item.hasTimestamps ? "Synced" : "Text"}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                title="Delete saved lyrics"
                                onClick={() => props.onDeleteSavedLyrics?.(item.id)}
                                className="w-5 h-5 rounded hover:bg-[#FB7185]/15 text-[#A1A1AA] hover:text-[#FB7185] flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                            {firstLine && (
                              <p className="text-[10px] text-[#A1A1AA] truncate italic">
                                “{firstLine}”
                              </p>
                            )}
                            <div className="flex items-center gap-1.5 pt-0.5">
                              {item.hasTimestamps && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    props.onLoadSavedLyrics?.(item, true);
                                    setLyricsSubTab("stanzas");
                                  }}
                                  className="flex-1 h-6 rounded bg-[#8B5CF6] hover:bg-[#7C3AED] text-[10px] font-semibold text-white cursor-pointer"
                                >
                                  Load w/ Sync
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  props.onLoadSavedLyrics?.(item, false);
                                  setLyricsSubTab("editor");
                                }}
                                className={`${
                                  item.hasTimestamps ? "px-2" : "flex-1"
                                } h-6 rounded bg-[#292D3B] hover:bg-[#303442] border border-[#303442] text-[10px] font-medium text-[#F8FAFC] cursor-pointer`}
                              >
                                Load Text
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            ) : lyricsSubTab === "editor" ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => lyricFileRef.current?.click()}
                    className="h-8 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[10px] font-medium text-[#F8FAFC] flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5 text-[#A78BFA] shrink-0" />
                    Import File
                  </button>
                  <button
                    type="button"
                    disabled={
                      !props.onSaveCurrentLyrics ||
                      (!props.rawLyrics.trim() &&
                        props.stanzas.reduce((sum, s) => sum + s.lines.length, 0) === 0)
                    }
                    onClick={() => props.onSaveCurrentLyrics?.()}
                    className="h-8 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#34D399]/40 text-[10px] font-medium text-[#34D399] flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                    Save to Library
                  </button>
                </div>
                <textarea
                  value={props.rawLyrics}
                  onChange={(e) => props.onRawLyricsChange(e.target.value)}
                  rows={10}
                  placeholder="Paste lyrics separated by blank lines for stanzas..."
                  className="w-full p-2.5 rounded-md bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] leading-relaxed focus:outline-none focus:border-[#8B5CF6] resize-y"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={props.isTranscribing || !props.hasAudio}
                    onClick={props.onAiTranscribe}
                    className="h-7 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[10px] font-medium text-[#F8FAFC] flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    {props.isTranscribing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3 text-[#A78BFA]" />}
                    Transcribe
                  </button>
                  <button
                    type="button"
                    onClick={props.onAutoDistribute}
                    className="h-7 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[10px] font-medium text-[#F8FAFC] cursor-pointer"
                  >
                    Even Spacing
                  </button>
                </div>
                {props.onPreserveManualOnAiChange && (
                  <label className="flex items-center justify-between text-[10px] text-[#A1A1AA] px-0.5 cursor-pointer">
                    <span>Preserve manual timestamps</span>
                    <input
                      type="checkbox"
                      checked={props.preserveManualOnAi ?? true}
                      onChange={(e) => props.onPreserveManualOnAiChange?.(e.target.checked)}
                      className="accent-[#8B5CF6]"
                    />
                  </label>
                )}
                <button
                  type="button"
                  disabled={
                    props.isSyncing ||
                    !props.hasAudio ||
                    (!props.rawLyrics.trim() && props.stanzas.length === 0)
                  }
                  onClick={props.onAiSyncLyrics}
                  className="w-full h-8 rounded-md bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-40 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {props.isSyncing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {props.isSyncing ? "Syncing lyrics..." : "AI Sync Lyrics"}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {/* Global Timing Offset + Save / Undo / Redo */}
                <div className="flex items-center gap-1 p-1.5 rounded bg-[#222632] border border-[#303442]">
                  <span className="text-[10px] text-[#A1A1AA] pl-1 shrink-0">Shift (ms)</span>
                  <input
                    type="number"
                    value={offsetInput}
                    onChange={(e) => setOffsetInput(e.target.value)}
                    className="w-14 h-6 px-1.5 rounded bg-[#191C25] border border-[#303442] text-[10px] font-mono text-[#F8FAFC]"
                  />
                  <button
                    type="button"
                    title="Shift earlier"
                    onClick={() => props.onGlobalOffsetMs(-Math.abs(Number(offsetInput) || 250))}
                    className="flex-1 h-6 rounded bg-[#292D3B] hover:bg-[#303442] text-[10px] font-mono text-[#F8FAFC] cursor-pointer"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    title="Shift later"
                    onClick={() => props.onGlobalOffsetMs(Math.abs(Number(offsetInput) || 250))}
                    className="flex-1 h-6 rounded bg-[#292D3B] hover:bg-[#303442] text-[10px] font-mono text-[#F8FAFC] cursor-pointer"
                  >
                    +
                  </button>
                  {props.onUndo && (
                    <button
                      type="button"
                      title="Undo (Ctrl+Z)"
                      disabled={!props.canUndo}
                      onClick={props.onUndo}
                      className="w-6 h-6 rounded bg-[#191C25] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Undo2 className="w-3 h-3" />
                    </button>
                  )}
                  {props.onRedo && (
                    <button
                      type="button"
                      title="Redo (Ctrl+Shift+Z)"
                      disabled={!props.canRedo}
                      onClick={props.onRedo}
                      className="w-6 h-6 rounded bg-[#191C25] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Redo2 className="w-3 h-3" />
                    </button>
                  )}
                  {props.onSaveCurrentLyrics && (
                    <button
                      type="button"
                      title="Save lyrics & timestamps to library"
                      disabled={
                        !props.rawLyrics.trim() &&
                        props.stanzas.reduce((sum, s) => sum + s.lines.length, 0) === 0
                      }
                      onClick={() => props.onSaveCurrentLyrics?.()}
                      className="w-6 h-6 rounded bg-[#191C25] hover:bg-[#34D399]/15 border border-[#303442] text-[#34D399] disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {props.stanzas.map((stanza) => {
                  const role = stanza.singerRole || "duet";
                  const lineColors = stanza.lines.map((l) =>
                    resolveLineStyle(stanza, l, props.style).activeColor.toLowerCase()
                  );
                  const hasMixedLines = new Set(lineColors).size > 1;
                  const maleColor = props.style.singerPresets.male.activeColor;
                  const femaleColor = props.style.singerPresets.female.activeColor;
                  const duetColor = props.style.singerPresets.duet.activeColor;
                  return (
                    <div
                      key={stanza.id}
                      className="rounded-md bg-[#222632] border border-[#303442] p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <input
                          value={stanza.label}
                          onChange={(e) => props.onUpdateStanzaLabel(stanza.id, e.target.value)}
                          className="min-w-0 flex-1 bg-transparent text-[11px] font-semibold text-[#F8FAFC] focus:outline-none"
                        />
                        <select
                          aria-label="Apply singer role to entire stanza"
                          title="Sets every line in this stanza at once. Use the M / F / T buttons on each line below for individual lines."
                          value={hasMixedLines ? "mixed" : role}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "mixed") return;
                            const r = val as SingerRole;
                            props.onUpdateStanzaStyle(
                              stanza.id,
                              {
                                singerRole: r,
                                activeColor: r === "custom" ? stanza.activeColor || props.style.activeColor : undefined,
                                fontFamily: r === "custom" ? stanza.fontFamily || props.style.fontFamily : undefined,
                              },
                              true
                            );
                          }}
                          className="h-5 px-1 rounded bg-[#191C25] border border-[#303442] text-[9px] text-[#F8FAFC] cursor-pointer"
                        >
                          {hasMixedLines && <option value="mixed">Mixed</option>}
                          <option value="male">All: Male</option>
                          <option value="female">All: Female</option>
                          <option value="duet">All: Together</option>
                          <option value="custom">All: Custom</option>
                        </select>
                        {!hasMixedLines && role === "custom" && (
                          <input
                            type="color"
                            aria-label="Custom stanza color"
                            value={stanza.activeColor || props.style.activeColor}
                            onChange={(e) =>
                              props.onUpdateStanzaStyle(stanza.id, { activeColor: e.target.value }, true)
                            }
                            className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0 shrink-0"
                          />
                        )}
                        {props.onDeleteStanza && (
                          <button
                            type="button"
                            title="Delete stanza"
                            onClick={() => props.onDeleteStanza?.(stanza.id)}
                            className="w-5 h-5 rounded hover:bg-[#FB7185]/15 text-[#A1A1AA] hover:text-[#FB7185] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {stanza.lines.map((line) => {
                        const selected = props.selectedLineId === line.id;
                        const resolvedLine = resolveLineStyle(stanza, line, props.style);
                        const effectiveRole: SingerRole = line.singerRole ?? role;
                        const hasLineOverride = Boolean(
                          line.singerRole || line.activeColor || line.inactiveColor || line.fontFamily
                        );
                        return (
                          <div
                            key={line.id}
                            onClick={() => {
                              props.onSelectLine(line.id);
                              props.onSelectElement("lyrics");
                            }}
                            style={{ borderLeftColor: resolvedLine.activeColor, borderLeftWidth: 3 }}
                            className={`p-1.5 rounded border space-y-1.5 cursor-pointer ${
                              selected
                                ? "bg-[#292D3B] border-[#8B5CF6]"
                                : "bg-[#191C25]/85 border-[#303442]/70 hover:border-[#4B5164]"
                            }`}
                          >
                            <div className="flex items-center justify-between text-[9px] font-mono text-[#A1A1AA]">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  props.onSeekMs(line.startMs);
                                }}
                                className="hover:text-[#A78BFA] cursor-pointer"
                              >
                                {formatMs(line.startMs)} → {formatMs(line.endMs)}
                              </button>
                              <div className="flex items-center gap-1">
                                {(() => {
                                  const status = getLineSyncStatus(line);
                                  const meta = SYNC_STATUS_DOT[status];
                                  return (
                                    <span
                                      title={meta.label}
                                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dot}`}
                                    />
                                  );
                                })()}
                                <span
                                  className={`px-1 rounded text-[8px] uppercase ${
                                    line.timingPrecision === "word"
                                      ? "bg-[#34D399]/15 text-[#34D399]"
                                      : "bg-[#303442] text-[#A1A1AA]"
                                  }`}
                                >
                                  {line.timingPrecision === "word" ? "Word" : "Line"}
                                </span>
                                <button
                                  type="button"
                                  title="Split line"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    props.onSplitLine(line.id);
                                  }}
                                  className="hover:text-[#F8FAFC] cursor-pointer"
                                >
                                  <Scissors className="w-2.5 h-2.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Merge with next"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    props.onMergeLineWithNext(line.id);
                                  }}
                                  className="hover:text-[#F8FAFC] cursor-pointer"
                                >
                                  <GitMerge className="w-2.5 h-2.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Delete line"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    props.onDeleteLine(line.id);
                                  }}
                                  className="hover:text-[#FB7185] cursor-pointer"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              </div>
                            </div>
                            <input
                              value={line.text}
                              onChange={(e) => props.onUpdateLineText(line.id, e.target.value)}
                              className="w-full bg-transparent text-[11px] text-[#F8FAFC] focus:outline-none"
                            />
                            {props.onUpdateLineStyle && (
                              <div
                                className="flex items-center justify-between gap-1 pt-1 border-t border-[#303442]/50"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex items-center gap-1 flex-wrap">
                                  {(
                                    [
                                      { id: "male" as const, label: "Male", color: maleColor },
                                      { id: "female" as const, label: "Female", color: femaleColor },
                                      { id: "duet" as const, label: "Together", color: duetColor },
                                    ] as const
                                  ).map((opt) => {
                                    const isActive =
                                      effectiveRole === opt.id &&
                                      !line.activeColor;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        title={`Set only this line to ${opt.label}`}
                                        onClick={() =>
                                          props.onUpdateLineStyle?.(line.id, {
                                            singerRole: opt.id,
                                            activeColor: undefined,
                                            inactiveColor: undefined,
                                            fontFamily: undefined,
                                          })
                                        }
                                        style={
                                          isActive
                                            ? {
                                                borderColor: opt.color,
                                                backgroundColor: `${opt.color}24`,
                                                color: "#F8FAFC",
                                              }
                                            : undefined
                                        }
                                        className={`h-5 px-1.5 rounded border text-[9px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                                          isActive
                                            ? ""
                                            : "bg-[#222632] border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC]"
                                        }`}
                                      >
                                        <span
                                          className="w-1.5 h-1.5 rounded-full shrink-0"
                                          style={{ backgroundColor: opt.color }}
                                        />
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <input
                                    type="color"
                                    title="Pick a custom color for only this line"
                                    aria-label="Custom line color"
                                    value={resolvedLine.activeColor}
                                    onChange={(e) =>
                                      props.onUpdateLineStyle?.(line.id, {
                                        singerRole: "custom",
                                        activeColor: e.target.value,
                                      })
                                    }
                                    className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent p-0"
                                  />
                                  {hasLineOverride && (
                                    <button
                                      type="button"
                                      title="Reset line to stanza default"
                                      onClick={() =>
                                        props.onUpdateLineStyle?.(line.id, {
                                          singerRole: undefined,
                                          activeColor: undefined,
                                          inactiveColor: undefined,
                                          fontFamily: undefined,
                                        })
                                      }
                                      className="w-4 h-4 rounded text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
                                    >
                                      <RotateCcw className="w-2.5 h-2.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => props.onAddLineToStanza(stanza.id)}
                        className="w-full h-6 rounded border border-dashed border-[#303442] hover:border-[#8B5CF6] text-[10px] text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
                      >
                        + Add Line
                      </button>
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={props.onAddStanza}
                  className="w-full h-8 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-xs font-medium text-[#F8FAFC] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Stanza
                </button>
              </div>
            )}
          </>
        )}

        {/* === TEXT OVERLAYS === */}
        {activeTool === "text" && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={props.onAddOverlay}
              className="w-full h-8 rounded-md bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Text Overlay
            </button>
            <p className="text-[10px] text-[#A1A1AA]">
              Click any overlay to style its font, position, opacity, and timing in the right Inspector.
            </p>
            <div className="space-y-1.5">
              {props.overlays.map((ov) => (
                <div
                  key={ov.id}
                  onClick={() => {
                    props.onSelectOverlay(ov.id);
                    props.onSelectElement("overlay");
                  }}
                  className={`p-2 rounded-md border flex items-center justify-between gap-2 cursor-pointer ${
                    props.selectedOverlayId === ov.id
                      ? "bg-[#292D3B] border-[#8B5CF6]"
                      : "bg-[#222632] border-[#303442]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#F8FAFC] truncate">{ov.text}</div>
                    <div className="text-[10px] font-mono text-[#A1A1AA]">
                      {formatMs(ov.startMs)} – {formatMs(ov.endMs)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onDeleteOverlay(ov.id);
                    }}
                    className="text-[#A1A1AA] hover:text-[#FB7185] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* === TEMPLATES === */}
        {activeTool === "templates" && (
          <div className="space-y-3">
            {saveTplOpen ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newTplName.trim()) {
                    props.onSaveCustomTemplate(newTplName.trim());
                    setNewTplName("");
                    setSaveTplOpen(false);
                  }
                }}
                className="flex gap-1.5"
              >
                <input
                  autoFocus
                  value={newTplName}
                  onChange={(e) => setNewTplName(e.target.value)}
                  placeholder="Template name..."
                  className="flex-1 min-w-0 h-7 px-2 rounded bg-[#222632] border border-[#8B5CF6] text-xs text-[#F8FAFC] focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-7 px-2.5 rounded bg-[#8B5CF6] text-[11px] font-semibold text-white cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setSaveTplOpen(true)}
                className="w-full h-8 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-xs font-medium text-[#F8FAFC] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-[#A78BFA]" />
                Save Current Style as Template
              </button>
            )}

            <div className="grid grid-cols-1 gap-2">
              {allTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  onClick={() => props.onApplyTemplate(tpl)}
                  className="rounded-md bg-[#222632] border border-[#303442] hover:border-[#8B5CF6] overflow-hidden cursor-pointer transition-colors"
                >
                  <div
                    className="h-14 px-3 flex items-center justify-between"
                    style={{ background: tpl.bgPreview }}
                  >
                    <span
                      className="text-sm font-bold truncate"
                      style={{
                        color: tpl.accent,
                        fontFamily: `"${tpl.stylePatch.fontFamily || "Inter"}", sans-serif`,
                      }}
                    >
                      {tpl.sampleLine}
                    </span>
                    {tpl.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onDeleteCustomTemplate(tpl.id);
                        }}
                        className="text-[#A1A1AA] hover:text-[#FB7185] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#F8FAFC] truncate">{tpl.name}</span>
                    <span className="text-[9px] text-[#A1A1AA] uppercase">{tpl.isCustom ? "Saved" : tpl.category}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* === BACKGROUNDS === */}
        {activeTool === "backgrounds" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1">
              {(["preset", "gradient", "solid"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    props.onStyleChange({ backgroundType: t });
                    props.onSelectElement("background");
                  }}
                  className={`h-7 rounded text-[11px] capitalize font-medium border cursor-pointer ${
                    props.style.backgroundType === t
                      ? "bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#A78BFA]"
                      : "bg-[#222632] border-[#303442] text-[#A1A1AA]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => bgInputRef.current?.click()}
              className="w-full h-8 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[11px] font-medium text-[#F8FAFC] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {props.customBackdropName ? `Media: ${props.customBackdropName.slice(0, 18)}` : "Upload Image / Video"}
            </button>

            {props.style.backgroundType === "solid" && (
              <label className="flex items-center justify-between p-2 rounded bg-[#222632] border border-[#303442] text-xs">
                <span className="text-[#A1A1AA]">Solid Color</span>
                <input
                  type="color"
                  value={props.style.solidColor}
                  onChange={(e) => props.onStyleChange({ solidColor: e.target.value })}
                  className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                />
              </label>
            )}

            {props.style.backgroundType === "gradient" && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between p-2 rounded bg-[#222632] border border-[#303442] text-[10px] text-[#A1A1AA]">
                    From
                    <input
                      type="color"
                      value={props.style.gradientFrom}
                      onChange={(e) => props.onStyleChange({ gradientFrom: e.target.value })}
                      className="w-5 h-5 cursor-pointer bg-transparent border-0"
                    />
                  </label>
                  <label className="flex items-center justify-between p-2 rounded bg-[#222632] border border-[#303442] text-[10px] text-[#A1A1AA]">
                    To
                    <input
                      type="color"
                      value={props.style.gradientTo}
                      onChange={(e) => props.onStyleChange({ gradientTo: e.target.value })}
                      className="w-5 h-5 cursor-pointer bg-transparent border-0"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {GRADIENT_PRESETS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() =>
                        props.onStyleChange({
                          backgroundType: "gradient",
                          gradientId: g.id,
                          gradientFrom: g.from,
                          gradientTo: g.via,
                        })
                      }
                      className="h-8 rounded border border-[#303442] hover:border-[#8B5CF6] px-2.5 flex items-center justify-between text-[11px] text-[#F8FAFC] cursor-pointer"
                      style={{ background: `linear-gradient(90deg, ${g.from}, ${g.via}, ${g.to})` }}
                    >
                      <span>{g.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              {GENERATED_BACKDROPS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    props.onStyleChange({ backgroundType: "preset", backdropId: b.id });
                    props.onSelectElement("background");
                  }}
                  className={`relative h-16 rounded overflow-hidden border cursor-pointer ${
                    props.style.backgroundType === "preset" && props.style.backdropId === b.id
                      ? "border-[#8B5CF6]"
                      : "border-[#303442]"
                  }`}
                >
                  <img src={b.src} alt={b.name} className="w-full h-full object-cover" />
                  <span className="absolute bottom-0 inset-x-0 bg-black/65 px-1.5 py-0.5 text-[9px] font-medium text-[#F8FAFC] truncate text-left">
                    {b.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* === EFFECTS === */}
        {activeTool === "effects" && (
          <div className="space-y-3">
            {[
              { label: "Audio Visualizer", key: "showVisualizer" as const },
              { label: "Floating Particles", key: "showParticles" as const },
              { label: "Soft Bokeh Orbs", key: "showBokeh" as const },
              { label: "Cinematic Lighting", key: "cinematicLighting" as const },
              { label: "Slow Motion Zoom", key: "kenBurns" as const },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between px-2.5 py-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] cursor-pointer"
              >
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(props.style[item.key])}
                  onChange={(e) => props.onStyleChange({ [item.key]: e.target.checked })}
                  className="accent-[#8B5CF6]"
                />
              </label>
            ))}

            <div className="space-y-2 pt-2 border-t border-[#303442]">
              <label className="block text-[10px] text-[#A1A1AA]">
                Visualizer Intensity ({props.style.visualizerIntensity.toFixed(1)}x)
                <input
                  type="range"
                  min={0.3}
                  max={1.8}
                  step={0.1}
                  value={props.style.visualizerIntensity}
                  onChange={(e) => props.onStyleChange({ visualizerIntensity: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
              <label className="block text-[10px] text-[#A1A1AA]">
                Vignette ({Math.round(props.style.vignetteStrength * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.02}
                  value={props.style.vignetteStrength}
                  onChange={(e) => props.onStyleChange({ vignetteStrength: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
              <label className="block text-[10px] text-[#A1A1AA]">
                Film Grain ({Math.round(props.style.filmGrain * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={0.35}
                  step={0.01}
                  value={props.style.filmGrain}
                  onChange={(e) => props.onStyleChange({ filmGrain: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
              <label className="block text-[10px] text-[#A1A1AA]">
                Background Blur ({props.style.backdropBlur}px)
                <input
                  type="range"
                  min={0}
                  max={16}
                  step={0.5}
                  value={props.style.backdropBlur}
                  onChange={(e) => props.onStyleChange({ backdropBlur: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
            </div>
          </div>
        )}

        {/* === BRANDING === */}
        {activeTool === "branding" && (
          <div className="space-y-3">
            <label className="block text-[10px] text-[#A1A1AA]">
              Channel Name
              <input
                value={props.branding.channelName}
                onChange={(e) => props.onBrandingChange({ channelName: e.target.value })}
                className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              />
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="flex-1 h-7 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[11px] text-[#F8FAFC] cursor-pointer"
              >
                {props.branding.logoDataUrl ? "Replace Logo" : "Upload Logo"}
              </button>
              {props.branding.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => props.onBrandingChange({ logoDataUrl: null })}
                  className="h-7 px-2 rounded bg-[#222632] text-[#FB7185] border border-[#303442] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-[#303442] space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Watermark
              </div>
              <input
                value={props.branding.watermarkText}
                onChange={(e) => {
                  props.onBrandingChange({ watermarkText: e.target.value });
                  props.onSelectElement("watermark");
                }}
                placeholder="@yourchannel"
                className="w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              />
              <select
                value={props.branding.watermarkPosition}
                onChange={(e) =>
                  props.onBrandingChange({
                    watermarkPosition: e.target.value as BrandingSettings["watermarkPosition"],
                  })
                }
                className="w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              >
                <option value="top_left">Top Left</option>
                <option value="top_right">Top Right</option>
                <option value="bottom_left">Bottom Left</option>
                <option value="bottom_right">Bottom Right</option>
              </select>
              <label className="block text-[10px] text-[#A1A1AA]">
                Opacity ({Math.round(props.branding.watermarkOpacity * 100)}%)
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={props.branding.watermarkOpacity}
                  onChange={(e) => props.onBrandingChange({ watermarkOpacity: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
            </div>

            <div className="pt-2 border-t border-[#303442] space-y-2">
              <label className="flex items-center justify-between text-xs text-[#F8FAFC]">
                <span>Branded Intro Card</span>
                <input
                  type="checkbox"
                  checked={props.branding.introEnabled}
                  onChange={(e) => props.onBrandingChange({ introEnabled: e.target.checked })}
                  className="accent-[#8B5CF6]"
                />
              </label>
              {props.branding.introEnabled && (
                <div className="space-y-1.5 pl-2 border-l border-[#303442]">
                  <input
                    value={props.branding.introSubtitle}
                    onChange={(e) => props.onBrandingChange({ introSubtitle: e.target.value })}
                    placeholder="Official Karaoke Version"
                    className="w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC]"
                  />
                  <label className="block text-[10px] text-[#A1A1AA]">
                    Duration: {props.branding.introDurationSec.toFixed(1)}s
                    <input
                      type="range"
                      min={1.5}
                      max={7}
                      step={0.5}
                      value={props.branding.introDurationSec}
                      onChange={(e) => props.onBrandingChange({ introDurationSec: Number(e.target.value) })}
                      className="w-full mt-1"
                    />
                  </label>
                </div>
              )}

              <label className="flex items-center justify-between text-xs text-[#F8FAFC]">
                <span>Outro Credits & CTA</span>
                <input
                  type="checkbox"
                  checked={props.branding.outroEnabled}
                  onChange={(e) => props.onBrandingChange({ outroEnabled: e.target.checked })}
                  className="accent-[#8B5CF6]"
                />
              </label>
              {props.branding.outroEnabled && (
                <div className="space-y-1.5 pl-2 border-l border-[#303442]">
                  <input
                    value={props.branding.outroTitle}
                    onChange={(e) => props.onBrandingChange({ outroTitle: e.target.value })}
                    className="w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC]"
                  />
                  <input
                    value={props.branding.outroCredits}
                    onChange={(e) => props.onBrandingChange({ outroCredits: e.target.value })}
                    className="w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC]"
                  />
                  <label className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
                    <span>Subscribe button CTA</span>
                    <input
                      type="checkbox"
                      checked={props.branding.showSubscribeCta}
                      onChange={(e) => props.onBrandingChange({ showSubscribeCta: e.target.checked })}
                      className="accent-[#8B5CF6]"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        )}

        {/* === SETTINGS === */}
        {activeTool === "settings" && (
          <div className="space-y-3">
            <label className="block text-[10px] text-[#A1A1AA]">
              Output Format
              <select
                value={props.exportSettings.resolution}
                onChange={(e) => {
                  const res = e.target.value as ExportSettings["resolution"];
                  props.onExportSettingsChange({
                    resolution: res,
                    qualityMbps: RESOLUTION_DIMENSIONS[res].recommendedMbps,
                  });
                }}
                className="mt-1 w-full h-8 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              >
                {Object.entries(RESOLUTION_DIMENSIONS).map(([id, meta]) => (
                  <option key={id} value={id}>
                    {meta.label} ({meta.aspect})
                  </option>
                ))}
              </select>
            </label>

            {props.exportSettings.resolution === "custom" && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[#A1A1AA]">
                  Width
                  <input
                    type="number"
                    value={props.exportSettings.customWidth}
                    onChange={(e) =>
                      props.onExportSettingsChange({ customWidth: Number(e.target.value) || 1920 })
                    }
                    className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs font-mono text-[#F8FAFC]"
                  />
                </label>
                <label className="text-[10px] text-[#A1A1AA]">
                  Height
                  <input
                    type="number"
                    value={props.exportSettings.customHeight}
                    onChange={(e) =>
                      props.onExportSettingsChange({ customHeight: Number(e.target.value) || 1080 })
                    }
                    className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs font-mono text-[#F8FAFC]"
                  />
                </label>
              </div>
            )}

            {[
              { label: "Auto-fit lyrics in safe area", key: "autoFitSafeZone" as const },
              { label: "Show safe-area guides (preview)", key: "showSafeZoneGuides" as const },
              { label: "Show 5-to-1 countdown", key: "showCountdown" as const },
              { label: "Show interlude screen", key: "showInterlude" as const },
              { label: "Show song title header", key: "showSongHeader" as const },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between px-2.5 py-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] cursor-pointer"
              >
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(props.style[item.key])}
                  onChange={(e) => props.onStyleChange({ [item.key]: e.target.checked })}
                  className="accent-[#8B5CF6]"
                />
              </label>
            ))}

            <label className="block text-[10px] text-[#A1A1AA]">
              Interlude Threshold ({props.style.interludeThresholdSec.toFixed(1)}s)
              <input
                type="range"
                min={2}
                max={10}
                step={0.5}
                value={props.style.interludeThresholdSec}
                onChange={(e) => props.onStyleChange({ interludeThresholdSec: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>

            <label className="block text-[10px] text-[#A1A1AA]">
              Interlude Heading
              <input
                value={props.style.interludeLabel}
                onChange={(e) => props.onStyleChange({ interludeLabel: e.target.value })}
                className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              />
            </label>

            <label className="block text-[10px] text-[#A1A1AA]">
              Brand Accent Font
              <select
                value={props.branding.brandFont}
                onChange={(e) => props.onBrandingChange({ brandFont: e.target.value })}
                className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              >
                {LYRIC_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>
    </aside>
  );
}
