import { useMemo } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileAudio,
  FileText,
  Film,
  Loader2,
  X,
} from "lucide-react";
import { getSupportedExportFormats } from "../lib/videoExporter";
import { formatRulerMs } from "../lib/timeFormat";
import {
  getExportDimensions,
  RESOLUTION_DIMENSIONS,
  type ExportSettings,
  type ResolutionPreset,
} from "../types/karaoke";

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  hasAudio: boolean;
  durationMs: number;
  hasBgm: boolean;
  exportSettings: ExportSettings;
  onExportSettingsChange: (patch: Partial<ExportSettings>) => void;
  isExporting: boolean;
  exportProgress: number;
  exportStage: string;
  exportError: string | null;
  exportCompleteLabel: string | null;
  onStartExport: () => void;
  onCancelExport: () => void;
  onDownloadStemWav: (which: "instrumental" | "vocal" | "mixed") => void;
  onDownloadBedWav: () => void;
  onDownloadSubtitles: (fmt: "srt" | "vtt" | "lrc") => void;
  hasLyrics: boolean;
}

const PRESET_ORDER: ResolutionPreset[] = [
  "1080p",
  "4k",
  "shorts",
  "instagram_portrait",
  "instagram_post",
  "720p",
  "1440p",
  "custom",
];

export function ExportModal({
  open,
  onClose,
  hasAudio,
  durationMs,
  hasBgm,
  exportSettings,
  onExportSettingsChange,
  isExporting,
  exportProgress,
  exportStage,
  exportError,
  exportCompleteLabel,
  onStartExport,
  onCancelExport,
  onDownloadStemWav,
  onDownloadBedWav,
  onDownloadSubtitles,
  hasLyrics,
}: ExportModalProps) {
  const supportedFormats = useMemo(() => getSupportedExportFormats(), []);
  const dims = useMemo(() => getExportDimensions(exportSettings), [exportSettings]);

  const effectiveMbps = useMemo(
    () => Math.max(4, Math.min(24, exportSettings.qualityMbps || 12)),
    [exportSettings.qualityMbps]
  );

  const estimatedMb = useMemo(() => {
    const durSec = Math.max(1, durationMs / 1000);
    const totalMbps = effectiveMbps + exportSettings.audioKbps / 1000;
    return ((totalMbps * durSec) / 8).toFixed(1);
  }, [durationMs, effectiveMbps, exportSettings.audioKbps]);

  if (!open) return null;

  const hasMp4 = supportedFormats.some((f) => f.extension === "mp4");
  const hasWebm = supportedFormats.some((f) => f.extension === "webm");

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      onClick={() => {
        if (!isExporting) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] rounded-lg bg-[#191C25] border border-[#303442] overflow-hidden flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#303442] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-[#8B5CF6]/20 border border-[#8B5CF6]/40 flex items-center justify-center">
              <Film className="w-4 h-4 text-[#A78BFA]" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">Export Karaoke Video</h2>
              <p className="text-[11px] text-[#A1A1AA]">
                {dims.tag} ({dims.aspect}) · {exportSettings.fps} fps · Est. {estimatedMb} MB
              </p>
            </div>
          </div>
          {!isExporting && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close export modal"
              className="w-7 h-7 rounded hover:bg-[#292D3B] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Filename */}
          <div>
            <label className="block text-[11px] font-medium text-[#A1A1AA] mb-1.5">
              Output Filename
            </label>
            <input
              type="text"
              value={exportSettings.filename}
              disabled={isExporting}
              onChange={(e) => onExportSettingsChange({ filename: e.target.value })}
              placeholder="my-karaoke-video"
              className="w-full h-8 px-3 rounded-md bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6] disabled:opacity-60"
            />
          </div>

          {/* Format Presets */}
          <div>
            <label className="block text-[11px] font-medium text-[#A1A1AA] mb-1.5">
              Platform Preset
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PRESET_ORDER.map((presetId) => {
                const meta = RESOLUTION_DIMENSIONS[presetId];
                const active = exportSettings.resolution === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    disabled={isExporting}
                    onClick={() =>
                      onExportSettingsChange({
                        resolution: presetId,
                        qualityMbps: meta.recommendedMbps,
                      })
                    }
                    className={`p-2 rounded-md border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? "bg-[#8B5CF6]/15 border-[#8B5CF6] text-[#F8FAFC]"
                        : "bg-[#222632] border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC] hover:border-[#4B5164]"
                    }`}
                  >
                    <div className="text-[11px] font-semibold truncate">{meta.label}</div>
                    <div className="text-[10px] font-mono opacity-80 mt-0.5">
                      {presetId === "custom" ? "W × H" : `${meta.aspect} · ${meta.tag}`}
                    </div>
                  </button>
                );
              })}
            </div>

            {exportSettings.resolution === "custom" && (
              <div className="mt-2.5 grid grid-cols-2 gap-3 p-3 rounded-md bg-[#222632] border border-[#303442]">
                <div>
                  <label className="block text-[10px] text-[#A1A1AA] mb-1">Width (px)</label>
                  <input
                    type="number"
                    min={480}
                    max={3840}
                    step={2}
                    value={exportSettings.customWidth}
                    onChange={(e) =>
                      onExportSettingsChange({ customWidth: Number(e.target.value) || 1920 })
                    }
                    className="w-full h-8 px-2.5 rounded bg-[#191C25] border border-[#303442] text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#A1A1AA] mb-1">Height (px)</label>
                  <input
                    type="number"
                    min={480}
                    max={3840}
                    step={2}
                    value={exportSettings.customHeight}
                    onChange={(e) =>
                      onExportSettingsChange({ customHeight: Number(e.target.value) || 1080 })
                    }
                    className="w-full h-8 px-2.5 rounded bg-[#191C25] border border-[#303442] text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Encoding Options */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-[#A1A1AA] mb-1">Frame Rate</label>
              <select
                value={exportSettings.fps}
                disabled={isExporting}
                onChange={(e) =>
                  onExportSettingsChange({ fps: Number(e.target.value) === 60 ? 60 : 30 })
                }
                className="w-full h-8 px-2 rounded-md bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
              >
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#A1A1AA] mb-1">Container</label>
              <select
                value={exportSettings.preferredFormat}
                disabled={isExporting}
                onChange={(e) =>
                  onExportSettingsChange({
                    preferredFormat: e.target.value as ExportSettings["preferredFormat"],
                  })
                }
                className="w-full h-8 px-2 rounded-md bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
              >
                <option value="auto">Auto ({supportedFormats[0].extension.toUpperCase()})</option>
                {hasWebm && <option value="webm">WebM</option>}
                {hasMp4 && <option value="mp4">MP4</option>}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#A1A1AA] mb-1">Audio Quality</label>
              <select
                value={exportSettings.audioKbps}
                disabled={isExporting}
                onChange={(e) =>
                  onExportSettingsChange({
                    audioKbps: Number(e.target.value) as ExportSettings["audioKbps"],
                  })
                }
                className="w-full h-8 px-2 rounded-md bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
              >
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps</option>
                <option value={256}>256 kbps</option>
                <option value={320}>320 kbps</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#A1A1AA] mb-1">
                Video Bitrate <span className="font-mono text-[#F8FAFC]">{effectiveMbps}M</span>
              </label>
              <input
                type="range"
                min={4}
                max={24}
                step={2}
                disabled={isExporting}
                value={effectiveMbps}
                onChange={(e) =>
                  onExportSettingsChange({ qualityMbps: Number(e.target.value) })
                }
                className="w-full mt-2"
              />
            </div>
          </div>

          <div className="text-[11px] text-[#A1A1AA] bg-[#222632] border border-[#303442] rounded-md px-3 py-2 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Export engine:{" "}
                <strong className="text-[#F8FAFC] font-medium">
                  {supportedFormats.map((f) => f.label).join(" · ")}
                </strong>
              </span>
              <span className="font-mono text-[10px]">
                Duration: {formatRulerMs(durationMs)} (constant frame rate)
              </span>
            </div>
            <p className="text-[10px] text-[#A1A1AA]/90">
              Renders every frame offline with 1-second keyframes and fast-start MP4 indexing so videos play smoothly without freezing.
            </p>
          </div>

          {/* Export Status Feedback */}
          {isExporting && (
            <div className="p-3.5 rounded-md bg-[#222632] border border-[#8B5CF6]/50 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-[#F8FAFC] font-medium">
                  <Loader2 className="w-3.5 h-3.5 text-[#A78BFA] animate-spin" />
                  {exportStage || "Rendering video..."}
                </span>
                <span className="font-mono text-[#A78BFA]">{exportProgress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#0D0F15] overflow-hidden">
                <div
                  className="h-full bg-[#8B5CF6] transition-all duration-200"
                  style={{ width: `${exportProgress}%` }}
                />
              </div>
              <p className="text-[10px] text-[#A1A1AA]">
                Keep this tab open until finalization completes. Every frame is rendered at exact timing.
              </p>
            </div>
          )}

          {exportError && !isExporting && (
            <div className="p-3 rounded-md bg-[#FB7185]/10 border border-[#FB7185]/40 text-xs text-[#FB7185] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          {exportCompleteLabel && !isExporting && !exportError && (
            <div className="p-3 rounded-md bg-[#34D399]/10 border border-[#34D399]/40 text-xs text-[#34D399] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{exportCompleteLabel}</span>
            </div>
          )}

          {/* Audio Stems & Subtitles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#303442]">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#A1A1AA] mb-2">
                <FileAudio className="w-3.5 h-3.5 text-[#34D399]" />
                Audio Stems (WAV)
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={!hasAudio || isExporting}
                  onClick={() => onDownloadStemWav("instrumental")}
                  className="h-7 px-2.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[11px] text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  Instrumental
                </button>
                <button
                  type="button"
                  disabled={!hasAudio || isExporting}
                  onClick={() => onDownloadStemWav("vocal")}
                  className="h-7 px-2.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[11px] text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  Guide Vocal
                </button>
                <button
                  type="button"
                  disabled={!hasAudio || isExporting}
                  onClick={() => onDownloadStemWav("mixed")}
                  className="h-7 px-2.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[11px] text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  Master Mix
                </button>
                {hasBgm && (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={onDownloadBedWav}
                    className="h-7 px-2.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#34D399]/40 text-[11px] text-[#34D399] disabled:opacity-40 cursor-pointer"
                  >
                    Bed Track
                  </button>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#A1A1AA] mb-2">
                <FileText className="w-3.5 h-3.5 text-[#A78BFA]" />
                Lyric Subtitles
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(["srt", "vtt", "lrc"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={!hasLyrics || isExporting}
                    onClick={() => onDownloadSubtitles(fmt)}
                    className="h-7 px-2.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[11px] uppercase font-mono text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                  >
                    .{fmt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#303442] bg-[#141720] flex items-center justify-between">
          <span className="text-[11px] text-[#A1A1AA]">
            Safe-zone guides & bounding boxes are excluded from export.
          </span>
          <div className="flex items-center gap-2">
            {isExporting ? (
              <button
                type="button"
                onClick={onCancelExport}
                className="h-8 px-3.5 rounded-md bg-[#FB7185]/20 hover:bg-[#FB7185]/30 border border-[#FB7185]/50 text-xs font-semibold text-[#FB7185] cursor-pointer"
              >
                Cancel Export
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3 rounded-md bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-xs font-medium text-[#F8FAFC] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={!hasAudio}
                  onClick={onStartExport}
                  className="h-8 px-4 rounded-md bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Video
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
