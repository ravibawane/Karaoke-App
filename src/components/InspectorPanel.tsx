import { useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  Download,
  FileAudio,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music2,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from "lucide-react";
import {
  GENERATED_BACKDROPS,
  GRADIENT_PRESETS,
  LYRIC_FONTS,
  RESOLUTION_DIMENSIONS,
  SEPARATION_MODES,
  type ExportSettings,
  type HighlightMode,
  type LyricStanza,
  type LyricStyle,
  type MixerSettings,
  type ResolutionPreset,
  type SeparationMode,
  type SingerRole,
  type SingerStylePreset,
  type StudioTab,
  type TransitionMode,
} from "../types/karaoke";
import { resolveStanzaStyle } from "../lib/canvasRenderer";
import { formatMs } from "../lib/timeFormat";

interface InspectorPanelProps {
  activeTab: StudioTab;
  hasAudio: boolean;
  audioFileName: string | null;
  audioSampleRate: number;
  audioChannels: number;
  durationMs: number;
  songTitle: string;
  songArtist: string;
  onSongTitleChange: (v: string) => void;
  onSongArtistChange: (v: string) => void;
  onUploadAudioClick: () => void;
  onLoadDemo: () => void;
  rawLyrics: string;
  onRawLyricsChange: (v: string) => void;
  onAutoDistribute: () => void;
  onAiSyncLyrics: () => void;
  onAiTranscribe: () => void;
  isSyncing: boolean;
  isTranscribing: boolean;
  stanzas: LyricStanza[];
  selectedLineId: string | null;
  onSelectLine: (id: string) => void;
  onSeekMs: (ms: number) => void;
  onUpdateLineText: (lineId: string, text: string) => void;
  onDeleteLine: (lineId: string) => void;
  onAddLineToStanza: (stanzaId: string) => void;
  onAddStanza: () => void;
  onUpdateStanzaLabel: (stanzaId: string, label: string) => void;
  onUpdateStanzaStyle: (
    stanzaId: string,
    patch: Partial<Pick<LyricStanza, "singerRole" | "activeColor" | "inactiveColor" | "fontFamily">>
  ) => void;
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
  onDownloadStemWav: (which: "instrumental" | "vocal" | "mixed") => void;
  style: LyricStyle;
  onStyleChange: (patch: Partial<LyricStyle>) => void;
  onSingerPresetChange: (
    role: "male" | "female" | "duet",
    patch: Partial<SingerStylePreset>
  ) => void;
  onUploadCustomBackdrop: (file: File) => void;
  customBackdropName: string | null;
  exportSettings: ExportSettings;
  onExportSettingsChange: (patch: Partial<ExportSettings>) => void;
  isExporting: boolean;
  exportProgress: number;
  exportStage: string;
  onStartExport: () => void;
  onCancelExport: () => void;
  onDownloadSubtitles: (fmt: "srt" | "vtt" | "lrc") => void;
  detectedVideoFormatLabel: string;
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
      {children}
    </h2>
  );
}

function FieldLabel({
  children,
  value,
}: {
  children: React.ReactNode;
  value?: string;
}) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-zinc-600 dark:text-zinc-400">{children}</span>
      {value !== undefined && (
        <span className="font-mono text-[11px] tabular-nums text-zinc-800 dark:text-zinc-200">
          {value}
        </span>
      )}
    </div>
  );
}

const SINGER_ROLES: Array<{ id: "male" | "female" | "duet"; short: string }> = [
  { id: "male", short: "Male" },
  { id: "female", short: "Female" },
  { id: "duet", short: "Together" },
];

export function InspectorPanel({
  activeTab,
  hasAudio,
  audioFileName,
  audioSampleRate,
  audioChannels,
  durationMs,
  songTitle,
  songArtist,
  onSongTitleChange,
  onSongArtistChange,
  onUploadAudioClick,
  onLoadDemo,
  rawLyrics,
  onRawLyricsChange,
  onAutoDistribute,
  onAiSyncLyrics,
  onAiTranscribe,
  isSyncing,
  isTranscribing,
  stanzas,
  selectedLineId,
  onSelectLine,
  onSeekMs,
  onUpdateLineText,
  onDeleteLine,
  onAddLineToStanza,
  onAddStanza,
  onUpdateStanzaLabel,
  onUpdateStanzaStyle,
  separationMode,
  onSelectSeparationMode,
  isSeparating,
  separationProgress,
  separationStage,
  monoFallback,
  mixer,
  onMixerChange,
  bgmName,
  onUploadBgmFile,
  onRemoveBgm,
  onCreateBedFromMp3,
  isCreatingBed,
  onDownloadBedWav,
  onDownloadStemWav,
  style,
  onStyleChange,
  onSingerPresetChange,
  onUploadCustomBackdrop,
  customBackdropName,
  exportSettings,
  onExportSettingsChange,
  isExporting,
  exportProgress,
  exportStage,
  onStartExport,
  onCancelExport,
  onDownloadSubtitles,
  detectedVideoFormatLabel,
}: InspectorPanelProps) {
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const bgMediaInputRef = useRef<HTMLInputElement | null>(null);
  const [expandedStanzaStyleId, setExpandedStanzaStyleId] = useState<string | null>(null);
  const [bedMode, setBedMode] = useState<SeparationMode>("deep_karaoke");

  return (
    <aside
      aria-label="Inspector controls"
      className="w-full lg:w-[392px] shrink-0 border-l border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#0E0E12] flex flex-col min-h-0 overflow-hidden transition-colors"
    >
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
        {/* ================= EDIT TAB ================= */}
        {activeTab === "edit" && (
          <>
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionHeading>Track & Metadata</SectionHeading>
                <button
                  type="button"
                  onClick={onUploadAudioClick}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {hasAudio ? "Replace Audio" : "Upload MP3"}
                </button>
              </div>

              {hasAudio ? (
                <div className="px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900/75 border border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
                  <FileAudio className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {audioFileName || "Loaded track"}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      {formatMs(durationMs)} · {(audioSampleRate / 1000).toFixed(1)} kHz ·{" "}
                      {audioChannels >= 2 ? "Stereo" : "Mono"}
                    </p>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onLoadDemo}
                  className="w-full py-2 px-3 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:border-amber-500/70 hover:text-amber-600 dark:hover:text-amber-400 transition-colors cursor-pointer"
                >
                  Or load built-in demo song (Male · Female · Duet)
                </button>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Title</span>
                  <input
                    type="text"
                    value={songTitle}
                    onChange={(e) => onSongTitleChange(e.target.value)}
                    placeholder="Song title"
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Artist</span>
                  <input
                    type="text"
                    value={songArtist}
                    onChange={(e) => onSongArtistChange(e.target.value)}
                    placeholder="Artist name"
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </label>
              </div>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <SectionHeading>Lyrics Source</SectionHeading>
                <button
                  type="button"
                  onClick={onAiTranscribe}
                  disabled={!hasAudio || isTranscribing}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer disabled:opacity-40"
                >
                  {isTranscribing ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Wand2 className="w-3 h-3" />
                  )}
                  {isTranscribing ? "Transcribing..." : "Transcribe Audio"}
                </button>
              </div>

              <textarea
                value={rawLyrics}
                onChange={(e) => onRawLyricsChange(e.target.value)}
                rows={5}
                placeholder={"Paste lyrics here...\n\nLeave a blank line between stanzas for two-stanza display and male/female coloring."}
                className="w-full px-3 py-2 text-xs leading-relaxed rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-amber-500 resize-y"
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onAiSyncLyrics}
                  disabled={!hasAudio || !rawLyrics.trim() || isSyncing}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 text-zinc-950 text-xs font-semibold hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isSyncing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {isSyncing ? "Syncing..." : "AI Sync Lyrics"}
                </button>
                <button
                  type="button"
                  onClick={onAutoDistribute}
                  disabled={!rawLyrics.trim()}
                  className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Space Evenly
                </button>
              </div>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionHeading>Stanzas & Singer Parts ({stanzas.length})</SectionHeading>
                <button
                  type="button"
                  onClick={onAddStanza}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Stanza
                </button>
              </div>

              {stanzas.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-500 py-3">
                  No synchronized stanzas yet. Paste lyrics above and click AI Sync or Space Evenly.
                </p>
              ) : (
                <div className="space-y-5">
                  {stanzas.map((stanza) => {
                    const resolved = resolveStanzaStyle(stanza, style);
                    const isCustomOpen = expandedStanzaStyleId === stanza.id;
                    const activeRole: SingerRole = stanza.singerRole || "duet";
                    const hasCustomOverride = Boolean(
                      stanza.activeColor || stanza.inactiveColor || stanza.fontFamily
                    );

                    return (
                      <div key={stanza.id} className="space-y-2 pb-3 border-b border-zinc-100 dark:border-zinc-800/60 last:border-b-0">
                        {/* Stanza Header with inline singer role switcher & font/color override toggle */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-2.5 h-2.5 rounded-sm shrink-0"
                              style={{ backgroundColor: resolved.activeColor }}
                            />
                            <input
                              type="text"
                              value={stanza.label}
                              onChange={(e) => onUpdateStanzaLabel(stanza.id, e.target.value)}
                              className="w-24 text-xs font-semibold text-zinc-800 dark:text-zinc-100 bg-transparent focus:outline-none focus:text-amber-500 truncate"
                            />
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <div className="flex items-center p-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800">
                              {SINGER_ROLES.map((r) => {
                                const isActive = activeRole === r.id;
                                const roleColor = style.singerPresets[r.id].activeColor;
                                return (
                                  <button
                                    key={r.id}
                                    type="button"
                                    onClick={() =>
                                      onUpdateStanzaStyle(stanza.id, {
                                        singerRole: r.id,
                                        activeColor: undefined,
                                        inactiveColor: undefined,
                                        fontFamily: undefined,
                                      })
                                    }
                                    title={`Assign ${r.short} style`}
                                    className={`px-1.5 py-0.5 text-[10px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                                      isActive
                                        ? "bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-sm"
                                        : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
                                    }`}
                                    style={
                                      isActive
                                        ? { boxShadow: `inset 0 -2px 0 ${roleColor}` }
                                        : undefined
                                    }
                                  >
                                    {r.short}
                                  </button>
                                );
                              })}
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedStanzaStyleId(isCustomOpen ? null : stanza.id)
                              }
                              title="Customize this stanza's font & colors"
                              aria-label="Customize stanza font and colors"
                              className={`p-1 rounded transition-colors cursor-pointer ${
                                isCustomOpen || hasCustomOverride
                                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                  : "text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                              }`}
                            >
                              <Palette className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Expandable per-stanza Font & Color override controls */}
                        {isCustomOpen && (
                          <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                                Custom stanza font & color
                              </span>
                              {hasCustomOverride && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateStanzaStyle(stanza.id, {
                                      activeColor: undefined,
                                      inactiveColor: undefined,
                                      fontFamily: undefined,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-[10px] text-zinc-500 hover:text-amber-500 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  Reset
                                </button>
                              )}
                            </div>

                            <select
                              value={stanza.fontFamily || resolved.fontFamily}
                              onChange={(e) =>
                                onUpdateStanzaStyle(stanza.id, {
                                  fontFamily: e.target.value,
                                  singerRole: "custom",
                                })
                              }
                              className="w-full px-2 py-1.5 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                            >
                              {LYRIC_FONTS.map((f) => (
                                <option key={f.value} value={f.value}>
                                  {f.label}
                                </option>
                              ))}
                            </select>

                            <div className="grid grid-cols-2 gap-2">
                              <label className="space-y-1">
                                <span className="text-[10px] text-zinc-500 block">Highlight</span>
                                <input
                                  type="color"
                                  value={resolved.activeColor}
                                  onChange={(e) =>
                                    onUpdateStanzaStyle(stanza.id, {
                                      activeColor: e.target.value,
                                      singerRole: "custom",
                                    })
                                  }
                                  className="w-full h-7 rounded border border-zinc-200 dark:border-zinc-700 bg-transparent cursor-pointer"
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-[10px] text-zinc-500 block">Unsung Text</span>
                                <input
                                  type="color"
                                  value={resolved.inactiveColor}
                                  onChange={(e) =>
                                    onUpdateStanzaStyle(stanza.id, {
                                      inactiveColor: e.target.value,
                                      singerRole: "custom",
                                    })
                                  }
                                  className="w-full h-7 rounded border border-zinc-200 dark:border-zinc-700 bg-transparent cursor-pointer"
                                />
                              </label>
                            </div>
                          </div>
                        )}

                        {/* Lines */}
                        <div className="space-y-1">
                          {stanza.lines.map((line) => {
                            const selected = line.id === selectedLineId;
                            return (
                              <div
                                key={line.id}
                                onClick={() => {
                                  onSelectLine(line.id);
                                  onSeekMs(line.startMs);
                                }}
                                style={
                                  selected
                                    ? {
                                        borderColor: resolved.activeColor,
                                        backgroundColor: `${resolved.activeColor}18`,
                                      }
                                    : undefined
                                }
                                className={`group flex items-start gap-2 px-2.5 py-2 rounded-md border transition-colors cursor-pointer ${
                                  selected
                                    ? ""
                                    : "border-zinc-200/80 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-900/70"
                                }`}
                              >
                                <div className="flex-1 min-w-0 space-y-1">
                                  <input
                                    type="text"
                                    value={line.text}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => onUpdateLineText(line.id, e.target.value)}
                                    className="w-full text-xs font-medium text-zinc-900 dark:text-zinc-100 bg-transparent focus:outline-none"
                                  />
                                  <p className="font-mono text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
                                    {formatMs(line.startMs)} → {formatMs(line.endMs)}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteLine(line.id);
                                  }}
                                  aria-label="Delete lyric line"
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-zinc-400 hover:text-rose-500 transition-opacity cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => onAddLineToStanza(stanza.id)}
                            className="text-[11px] text-zinc-500 hover:text-amber-500 pl-1 cursor-pointer"
                          >
                            + Add line to {stanza.label}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {/* ================= AUDIO TAB ================= */}
        {activeTab === "audio" && (
          <>
            <section className="space-y-3">
              <SectionHeading>Instrumental Separation</SectionHeading>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Choose how vocals are removed from your uploaded track. Stereo spectral separation keeps drums, bass punch, and ambience intact.
              </p>

              {monoFallback && hasAudio && (
                <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
                  This file is mono. Spectral formant suppression is active—stereo mixes yield cleaner separation.
                </p>
              )}

              {(isSeparating || isCreatingBed) && (
                <div className="space-y-1.5 py-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-amber-600 dark:text-amber-400 font-medium">
                      {separationStage || "Processing audio..."}
                    </span>
                    <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                      {separationProgress}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-150"
                      style={{ width: `${separationProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {SEPARATION_MODES.map((m) => {
                  const active = separationMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!hasAudio || isSeparating || isCreatingBed}
                      onClick={() => onSelectSeparationMode(m.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                        active
                          ? "border-amber-500 bg-amber-500/10"
                          : "border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {m.name}
                        </span>
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {m.bestFor}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-zinc-600 dark:text-zinc-400">
                        {m.summary}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            <section className="space-y-4">
              <SectionHeading>Stem Levels & Guide Vocal</SectionHeading>

              <div className="space-y-2">
                <FieldLabel value={`${mixer.guideVocalPercent}%`}>
                  Guide Vocal Level
                </FieldLabel>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={mixer.guideVocalPercent}
                  onChange={(e) =>
                    onMixerChange({ guideVocalPercent: Number(e.target.value), vocalSolo: false })
                  }
                  className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                />
                <div className="flex items-center gap-1.5">
                  {[
                    { label: "0% Pure", v: 0 },
                    { label: "12% Subtle", v: 12 },
                    { label: "25% Guide", v: 25 },
                    { label: "100% Full", v: 100 },
                  ].map((preset) => (
                    <button
                      key={preset.v}
                      type="button"
                      onClick={() => onMixerChange({ guideVocalPercent: preset.v, vocalSolo: false })}
                      className={`flex-1 py-1 text-[10px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                        mixer.guideVocalPercent === preset.v && !mixer.vocalSolo
                          ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          : "border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onMixerChange({ vocalSolo: !mixer.vocalSolo })}
                  disabled={!hasAudio || separationMode === "original"}
                  className={`w-full py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-40 ${
                    mixer.vocalSolo
                      ? "border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-300"
                      : "border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  }`}
                >
                  {mixer.vocalSolo ? "Listening to Extracted Vocal Solo" : "Audition Removed Vocal Stem"}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-600 dark:text-zinc-400">Instrumental Backing</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-zinc-800 dark:text-zinc-200">
                      {Math.round(mixer.instrumentalVolume * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => onMixerChange({ instrumentalMuted: !mixer.instrumentalMuted })}
                      aria-label="Toggle instrumental mute"
                      className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                    >
                      {mixer.instrumentalMuted ? (
                        <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.4}
                  step={0.02}
                  value={mixer.instrumentalVolume}
                  onChange={(e) => onMixerChange({ instrumentalVolume: Number(e.target.value) })}
                  className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                />
              </div>

              <div className="space-y-1.5">
                <FieldLabel value={`${Math.round(mixer.masterVolume * 100)}%`}>
                  Master Output
                </FieldLabel>
                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.02}
                  value={mixer.masterVolume}
                  onChange={(e) => onMixerChange({ masterVolume: Number(e.target.value) })}
                  className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                />
              </div>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            {/* Background Music Bed + Create Bed from Uploaded MP3 */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionHeading>Background Music Bed</SectionHeading>
                <button
                  type="button"
                  onClick={() => bgmInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <Music2 className="w-3.5 h-3.5" />
                  {bgmName ? "Upload File" : "Upload Bed"}
                </button>
                <input
                  ref={bgmInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onUploadBgmFile(f);
                    e.target.value = "";
                  }}
                />
              </div>

              {/* Create vocal-removed Bed directly from uploaded MP3 */}
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/75 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  <Layers className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span>Create Bed from Uploaded MP3</span>
                </div>
                <p className="text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                  Strip vocals from your track to generate a clean backing bed file you can mix underneath or download as WAV.
                </p>
                <select
                  value={bedMode}
                  onChange={(e) => setBedMode(e.target.value as SeparationMode)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                >
                  {SEPARATION_MODES.filter((m) => m.id !== "original").map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} — {m.bestFor}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!hasAudio || isCreatingBed || isSeparating}
                  onClick={() => onCreateBedFromMp3(bedMode)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-xs font-semibold hover:bg-zinc-800 dark:hover:bg-amber-400 transition-colors cursor-pointer disabled:opacity-40"
                >
                  {isCreatingBed ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Layers className="w-3.5 h-3.5" />
                  )}
                  {isCreatingBed ? "Generating bed track..." : "Remove Vocals & Create Bed"}
                </button>
              </div>

              {bgmName && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-emerald-500/30 bg-emerald-500/10">
                    <span className="text-xs font-medium text-emerald-900 dark:text-emerald-200 truncate">
                      {bgmName}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={onDownloadBedWav}
                        title="Download bed file WAV"
                        className="text-emerald-700 dark:text-emerald-300 hover:opacity-80 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onMixerChange({ bgmMuted: !mixer.bgmMuted })}
                        className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                      >
                        {mixer.bgmMuted ? (
                          <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={onRemoveBgm}
                        aria-label="Remove background music"
                        className="text-zinc-400 hover:text-rose-500 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <FieldLabel value={`${Math.round(mixer.bgmVolume * 100)}%`}>
                      Bed Track Level
                    </FieldLabel>
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.02}
                      value={mixer.bgmVolume}
                      onChange={(e) => onMixerChange({ bgmVolume: Number(e.target.value) })}
                      className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="text-[11px] text-zinc-500">Offset (ms)</span>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={mixer.bgmOffsetMs}
                        onChange={(e) =>
                          onMixerChange({ bgmOffsetMs: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="flex items-end pb-1.5 gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={mixer.bgmLoop}
                        onChange={(e) => onMixerChange({ bgmLoop: e.target.checked })}
                        className="accent-amber-500"
                      />
                      Loop Track
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <FieldLabel value={`${mixer.bgmFadeInSec.toFixed(1)}s`}>Fade In</FieldLabel>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        step={0.5}
                        value={mixer.bgmFadeInSec}
                        onChange={(e) => onMixerChange({ bgmFadeInSec: Number(e.target.value) })}
                        className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                      />
                    </div>
                    <div className="space-y-1">
                      <FieldLabel value={`${mixer.bgmFadeOutSec.toFixed(1)}s`}>Fade Out</FieldLabel>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        step={0.5}
                        value={mixer.bgmFadeOutSec}
                        onChange={(e) => onMixerChange({ bgmFadeOutSec: Number(e.target.value) })}
                        className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            <section className="space-y-2">
              <SectionHeading>Stem Downloads (WAV)</SectionHeading>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!hasAudio}
                  onClick={() => onDownloadStemWav("instrumental")}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  Instrumental
                </button>
                <button
                  type="button"
                  disabled={!hasAudio || separationMode === "original"}
                  onClick={() => onDownloadStemWav("vocal")}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  Vocal Guide
                </button>
              </div>
            </section>
          </>
        )}

        {/* ================= STYLE TAB ================= */}
        {activeTab === "style" && (
          <>
            {/* Format & Instagram Safe-Zone Auto-Fit */}
            <section className="space-y-3">
              <SectionHeading>Video Format & Safe Area</SectionHeading>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
                {(
                  [
                    { id: "1080p", label: "YouTube" },
                    { id: "shorts", label: "IG Reels" },
                    { id: "instagram_post", label: "IG Post" },
                  ] as Array<{ id: ResolutionPreset; label: string }>
                ).map((item) => {
                  const selected =
                    item.id === "1080p"
                      ? RESOLUTION_DIMENSIONS[exportSettings.resolution].platform === "YouTube"
                      : exportSettings.resolution === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        onExportSettingsChange({
                          resolution: item.id,
                          qualityMbps: RESOLUTION_DIMENSIONS[item.id].recommendedMbps,
                        })
                      }
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-sm"
                          : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2 text-xs text-zinc-700 dark:text-zinc-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={style.autoFitSafeZone}
                    onChange={(e) => onStyleChange({ autoFitSafeZone: e.target.checked })}
                    className="accent-amber-500"
                  />
                  Auto-fit font per stanza to stay inside visible area
                </label>
                {RESOLUTION_DIMENSIONS[exportSettings.resolution].platform === "Instagram" && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={style.showSafeZoneGuides}
                      onChange={(e) =>
                        onStyleChange({ showSafeZoneGuides: e.target.checked })
                      }
                      className="accent-amber-500"
                    />
                    Show safe-zone guides in preview (not exported)
                  </label>
                )}
              </div>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            {/* Singer Role Presets (Male, Female, Together) */}
            <section className="space-y-3">
              <SectionHeading>Singer Colors & Fonts</SectionHeading>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Set global colors and font families for Male, Female, and Together parts. You can also override any individual stanza in the Edit tab.
              </p>

              <div className="space-y-2.5">
                {SINGER_ROLES.map(({ id, short }) => {
                  const preset = style.singerPresets[id];
                  return (
                    <div
                      key={id}
                      className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: preset.activeColor }}
                          />
                          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {short}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="color"
                            title={`${short} highlight color`}
                            value={preset.activeColor}
                            onChange={(e) =>
                              onSingerPresetChange(id, { activeColor: e.target.value })
                            }
                            className="w-7 h-6 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent cursor-pointer"
                          />
                          <input
                            type="color"
                            title={`${short} unsung color`}
                            value={preset.inactiveColor}
                            onChange={(e) =>
                              onSingerPresetChange(id, { inactiveColor: e.target.value })
                            }
                            className="w-7 h-6 rounded border border-zinc-300 dark:border-zinc-700 bg-transparent cursor-pointer"
                          />
                        </div>
                      </div>

                      <select
                        value={preset.fontFamily}
                        onChange={(e) =>
                          onSingerPresetChange(id, { fontFamily: e.target.value })
                        }
                        className="w-full px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                      >
                        {LYRIC_FONTS.map((f) => (
                          <option key={f.value} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={style.showSingerTag}
                  onChange={(e) => onStyleChange({ showSingerTag: e.target.checked })}
                  className="accent-amber-500"
                />
                Show singer label above stanzas (e.g. Male / Female)
              </label>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            {/* 4-to-1 Countdown & Interlude */}
            <section className="space-y-3">
              <SectionHeading>Countdown (4 → 1) & Interludes</SectionHeading>

              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={style.showCountdown}
                  onChange={(e) => onStyleChange({ showCountdown: e.target.checked })}
                  className="accent-amber-500"
                />
                Enable vocal entry countdown
              </label>

              {style.showCountdown && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-zinc-600 dark:text-zinc-400">Countdown from</span>
                  <div className="flex items-center gap-1 p-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900">
                    {[4, 3, 2].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => onStyleChange({ countdownSeconds: n })}
                        className={`px-2.5 py-1 text-xs font-mono rounded cursor-pointer ${
                          style.countdownSeconds === n
                            ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 font-semibold shadow-sm"
                            : "text-zinc-500"
                        }`}
                      >
                        {n}→1
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={style.showInterlude}
                  onChange={(e) => onStyleChange({ showInterlude: e.target.checked })}
                  className="accent-amber-500"
                />
                Show interlude screen during gaps between stanzas
              </label>

              {style.showInterlude && (
                <div className="space-y-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Interlude Heading
                    </span>
                    <input
                      type="text"
                      value={style.interludeLabel}
                      onChange={(e) => onStyleChange({ interludeLabel: e.target.value })}
                      placeholder="Instrumental Interlude"
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                    />
                  </label>
                  <div className="space-y-1">
                    <FieldLabel value={`${style.interludeThresholdSec.toFixed(1)}s`}>
                      Minimum gap for interlude
                    </FieldLabel>
                    <input
                      type="range"
                      min={2}
                      max={10}
                      step={0.5}
                      value={style.interludeThresholdSec}
                      onChange={(e) =>
                        onStyleChange({ interludeThresholdSec: Number(e.target.value) })
                      }
                      className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                    />
                  </div>
                </div>
              )}
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionHeading>Background Stage</SectionHeading>
                <button
                  type="button"
                  onClick={() => bgMediaInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Upload Media
                </button>
                <input
                  ref={bgMediaInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onUploadCustomBackdrop(f);
                    e.target.value = "";
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {GENERATED_BACKDROPS.map((bp) => {
                  const selected =
                    style.backgroundType === "preset" && style.backdropId === bp.id;
                  return (
                    <button
                      key={bp.id}
                      type="button"
                      onClick={() =>
                        onStyleChange({ backgroundType: "preset", backdropId: bp.id })
                      }
                      className={`group relative rounded-lg overflow-hidden border aspect-video cursor-pointer text-left transition-all ${
                        selected
                          ? "border-amber-500 ring-1 ring-amber-500"
                          : "border-zinc-200 dark:border-zinc-800 hover:border-zinc-400"
                      }`}
                    >
                      <img
                        src={bp.src}
                        alt={bp.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex items-end p-2">
                        <span className="text-[11px] font-medium text-white truncate">
                          {bp.name}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {customBackdropName && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 truncate">
                  Active custom media: {customBackdropName}
                </p>
              )}

              <div className="flex items-center gap-1.5">
                {GRADIENT_PRESETS.map((g) => {
                  const selected =
                    style.backgroundType === "gradient" && style.gradientId === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      title={g.name}
                      onClick={() =>
                        onStyleChange({ backgroundType: "gradient", gradientId: g.id })
                      }
                      style={{
                        background: `linear-gradient(135deg, ${g.from}, ${g.via}, ${g.to})`,
                      }}
                      className={`flex-1 h-7 rounded-md border cursor-pointer ${
                        selected
                          ? "border-amber-500 ring-1 ring-amber-500"
                          : "border-zinc-300 dark:border-zinc-700"
                      }`}
                    />
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <FieldLabel value={`${Math.round(style.backdropDim * 100)}%`}>Dim</FieldLabel>
                  <input
                    type="range"
                    min={0.1}
                    max={0.85}
                    step={0.02}
                    value={style.backdropDim}
                    onChange={(e) => onStyleChange({ backdropDim: Number(e.target.value) })}
                    className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel value={`${style.backdropBlur}px`}>Blur</FieldLabel>
                  <input
                    type="range"
                    min={0}
                    max={14}
                    step={1}
                    value={style.backdropBlur}
                    onChange={(e) => onStyleChange({ backdropBlur: Number(e.target.value) })}
                    className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs text-zinc-700 dark:text-zinc-300">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={style.showVisualizer}
                    onChange={(e) => onStyleChange({ showVisualizer: e.target.checked })}
                    className="accent-amber-500"
                  />
                  Visualizer
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={style.showParticles}
                    onChange={(e) => onStyleChange({ showParticles: e.target.checked })}
                    className="accent-amber-500"
                  />
                  Particles
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={style.kenBurns}
                    onChange={(e) => onStyleChange({ kenBurns: e.target.checked })}
                    className="accent-amber-500"
                  />
                  Slow Zoom
                </label>
              </div>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            <section className="space-y-3">
              <SectionHeading>Layout & Highlighting</SectionHeading>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <FieldLabel value={`${style.fontSize}px`}>Size</FieldLabel>
                  <input
                    type="range"
                    min={36}
                    max={98}
                    step={2}
                    value={style.fontSize}
                    onChange={(e) => onStyleChange({ fontSize: Number(e.target.value) })}
                    className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel value={`${style.fontWeight}`}>Weight</FieldLabel>
                  <input
                    type="range"
                    min={400}
                    max={800}
                    step={100}
                    value={style.fontWeight}
                    onChange={(e) => onStyleChange({ fontWeight: Number(e.target.value) })}
                    className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <FieldLabel value={`${style.stanzaGap}px`}>Stanza Gap</FieldLabel>
                  <input
                    type="range"
                    min={28}
                    max={140}
                    step={4}
                    value={style.stanzaGap}
                    onChange={(e) => onStyleChange({ stanzaGap: Number(e.target.value) })}
                    className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel value={`${style.verticalOffset > 0 ? "+" : ""}${style.verticalOffset}%`}>
                    Y Position
                  </FieldLabel>
                  <input
                    type="range"
                    min={-16}
                    max={16}
                    step={1}
                    value={style.verticalOffset}
                    onChange={(e) => onStyleChange({ verticalOffset: Number(e.target.value) })}
                    className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <FieldLabel value={`${style.outlineWidth}px`}>Outline</FieldLabel>
                  <input
                    type="range"
                    min={0}
                    max={8}
                    step={0.5}
                    value={style.outlineWidth}
                    onChange={(e) => onStyleChange({ outlineWidth: Number(e.target.value) })}
                    className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel value={`${style.glowStrength}px`}>Glow</FieldLabel>
                  <input
                    type="range"
                    min={0}
                    max={36}
                    step={2}
                    value={style.glowStrength}
                    onChange={(e) => onStyleChange({ glowStrength: Number(e.target.value) })}
                    className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Highlight Mode</span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
                  {(["sweep", "word", "line"] as HighlightMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onStyleChange({ highlightMode: mode })}
                      className={`py-1.5 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer ${
                        style.highlightMode === mode
                          ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-sm"
                          : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Two-Stanza Transition</span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
                  {(["slide", "fade", "rise"] as TransitionMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onStyleChange({ transitionMode: mode })}
                      className={`py-1.5 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer ${
                        style.transitionMode === mode
                          ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 shadow-sm"
                          : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-zinc-600 dark:text-zinc-400">Alignment</span>
                <div className="flex items-center gap-1 p-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900">
                  <button
                    type="button"
                    aria-label="Align center"
                    onClick={() => onStyleChange({ align: "center" })}
                    className={`p-1.5 rounded cursor-pointer ${
                      style.align === "center"
                        ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50"
                        : "text-zinc-500"
                    }`}
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Align left"
                    onClick={() => onStyleChange({ align: "left" })}
                    className={`p-1.5 rounded cursor-pointer ${
                      style.align === "left"
                        ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50"
                        : "text-zinc-500"
                    }`}
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-600 dark:text-zinc-400">Title Overlay</span>
                <div className="flex items-center gap-1 p-0.5 rounded-md bg-zinc-100 dark:bg-zinc-900 text-[11px]">
                  {(["intro", "always", "off"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onStyleChange({ songHeaderMode: m })}
                      className={`px-2 py-1 rounded capitalize cursor-pointer ${
                        style.songHeaderMode === m
                          ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 font-medium"
                          : "text-zinc-500"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}

        {/* ================= EXPORT TAB ================= */}
        {activeTab === "export" && (
          <>
            <section className="space-y-3">
              <SectionHeading>Output Format & Quality</SectionHeading>
              <div className="space-y-2">
                {(Object.keys(RESOLUTION_DIMENSIONS) as ResolutionPreset[]).map((res) => {
                  const meta = RESOLUTION_DIMENSIONS[res];
                  const active = exportSettings.resolution === res;
                  return (
                    <button
                      key={res}
                      type="button"
                      onClick={() =>
                        onExportSettingsChange({
                          resolution: res,
                          qualityMbps: meta.recommendedMbps,
                        })
                      }
                      className={`w-full px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? "border-amber-500 bg-amber-500/10"
                          : "border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {meta.label}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                          {meta.tag} · {meta.aspect}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Frame Rate</span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
                    {([30, 60] as const).map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        onClick={() => onExportSettingsChange({ fps })}
                        className={`py-1.5 text-xs font-mono tabular-nums rounded-md cursor-pointer ${
                          exportSettings.fps === fps
                            ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 font-semibold shadow-sm"
                            : "text-zinc-500"
                        }`}
                      >
                        {fps} fps
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Container</span>
                  <div className="grid grid-cols-3 gap-0.5 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
                    {(["auto", "webm", "mp4"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => onExportSettingsChange({ preferredFormat: fmt })}
                        className={`py-1.5 text-[11px] uppercase rounded-md cursor-pointer ${
                          exportSettings.preferredFormat === fmt
                            ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50 font-semibold shadow-sm"
                            : "text-zinc-500"
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <FieldLabel value={`${exportSettings.qualityMbps} Mbps`}>
                  Video Bitrate
                </FieldLabel>
                <input
                  type="range"
                  min={8}
                  max={40}
                  step={2}
                  value={exportSettings.qualityMbps}
                  onChange={(e) =>
                    onExportSettingsChange({ qualityMbps: Number(e.target.value) })
                  }
                  className="studio-slider w-full bg-zinc-200 dark:bg-zinc-700"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Encoder output: {detectedVideoFormatLabel} · 256 kbps stereo audio
                </p>
              </div>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            <section className="space-y-3">
              {isExporting ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-amber-600 dark:text-amber-400">
                      {exportStage}
                    </span>
                    <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-200">
                      {exportProgress}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-150"
                      style={{ width: `${exportProgress}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={onCancelExport}
                    className="w-full py-2 rounded-lg border border-rose-500/50 text-rose-600 dark:text-rose-400 text-xs font-medium hover:bg-rose-500/10 cursor-pointer"
                  >
                    Cancel Render
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!hasAudio}
                  onClick={onStartExport}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-amber-500 text-zinc-950 text-sm font-semibold hover:bg-amber-400 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Download className="w-4 h-4" />
                  Render & Download Video
                </button>
              )}

              <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Renders in real time with exact canvas frames, singer colors, 4-to-1 countdown, interludes, and mixed audio stems. Keep this tab active until complete.
              </p>
            </section>

            <hr className="border-zinc-200 dark:border-zinc-800/80" />

            <section className="space-y-2.5">
              <SectionHeading>Companion Assets</SectionHeading>
              <button
                type="button"
                disabled={!hasAudio}
                onClick={() => onDownloadStemWav("mixed")}
                className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                Download Mixed Master WAV
              </button>
              <div className="grid grid-cols-3 gap-2">
                {(["srt", "vtt", "lrc"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={stanzas.length === 0}
                    onClick={() => onDownloadSubtitles(fmt)}
                    className="py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-mono uppercase text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-40"
                  >
                    .{fmt}
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
