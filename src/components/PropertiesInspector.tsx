import { RotateCcw } from "lucide-react";
import { resolveLineStyle } from "../lib/canvasRenderer";
import {
  HIGHLIGHT_PRESETS,
  LYRIC_FONTS,
  type BrandingSettings,
  type HighlightMode,
  type InspectorTabId,
  type LyricLine,
  type LyricStanza,
  type LyricStyle,
  type OverlayTextItem,
  type PositionPreset,
  type SelectedElementType,
  type SingerRole,
  type SingerStylePreset,
} from "../types/karaoke";

interface PropertiesInspectorProps {
  selectedElement: SelectedElementType;
  activeTab: InspectorTabId;
  onTabChange: (tab: InspectorTabId) => void;
  style: LyricStyle;
  onStyleChange: (patch: Partial<LyricStyle>) => void;
  onSingerPresetChange: (role: "male" | "female" | "duet", patch: Partial<SingerStylePreset>) => void;
  selectedLineContext?: { stanza: LyricStanza; line: LyricLine } | null;
  onUpdateLineStyle?: (
    lineId: string,
    patch: Partial<Pick<LyricLine, "singerRole" | "activeColor" | "inactiveColor" | "fontFamily">>
  ) => void;
  branding: BrandingSettings;
  onBrandingChange: (patch: Partial<BrandingSettings>) => void;
  selectedOverlay: OverlayTextItem | null;
  onUpdateOverlay: (id: string, patch: Partial<OverlayTextItem>) => void;
  onResetTransform: () => void;
}

const ELEMENT_LABELS: Record<SelectedElementType, string> = {
  lyrics: "Lyrics Layer",
  background: "Background",
  watermark: "Watermark / Logo",
  intro: "Intro Card",
  outro: "Outro Card",
  overlay: "Text Overlay",
  audio: "Main Audio Track",
  bgm: "Background Bed",
};

const TABS: Array<{ id: InspectorTabId; label: string }> = [
  { id: "style", label: "Style" },
  { id: "transform", label: "Transform" },
  { id: "animation", label: "Animate" },
  { id: "effects", label: "Effects" },
];

export function PropertiesInspector({
  selectedElement,
  activeTab,
  onTabChange,
  style,
  onStyleChange,
  onSingerPresetChange,
  selectedLineContext,
  onUpdateLineStyle,
  branding,
  onBrandingChange,
  selectedOverlay,
  onUpdateOverlay,
  onResetTransform,
}: PropertiesInspectorProps) {
  return (
    <aside className="w-72 shrink-0 bg-[#191C25] border-l border-[#303442] flex flex-col min-h-0 overflow-hidden">
      {/* Header */}
      <div className="h-10 shrink-0 px-3 border-b border-[#303442] flex items-center justify-between">
        <span className="text-xs font-semibold text-[#F8FAFC] truncate">
          {ELEMENT_LABELS[selectedElement]}
        </span>
        <span className="text-[10px] font-mono text-[#A78BFA] uppercase">Inspector</span>
      </div>

      {/* Contextual Tabs */}
      <div className="grid grid-cols-4 border-b border-[#303442] shrink-0">
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`h-8 text-[11px] font-medium border-b-2 transition-colors cursor-pointer ${
                active
                  ? "border-[#8B5CF6] text-[#F8FAFC] bg-[#222632]/60"
                  : "border-transparent text-[#A1A1AA] hover:text-[#F8FAFC]"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3.5 text-xs">
        {/* OVERLAY CONTEXT */}
        {selectedElement === "overlay" && selectedOverlay ? (
          <div className="space-y-3">
            <label className="block text-[10px] text-[#A1A1AA]">
              Text Content
              <input
                value={selectedOverlay.text}
                onChange={(e) => onUpdateOverlay(selectedOverlay.id, { text: e.target.value })}
                className="mt-1 w-full h-8 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-[#A1A1AA]">
                Font
                <select
                  value={selectedOverlay.fontFamily}
                  onChange={(e) => onUpdateOverlay(selectedOverlay.id, { fontFamily: e.target.value })}
                  className="mt-1 w-full h-7 px-1.5 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC]"
                >
                  {LYRIC_FONTS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[10px] text-[#A1A1AA]">
                Size ({selectedOverlay.fontSize}px)
                <input
                  type="range"
                  min={18}
                  max={96}
                  value={selectedOverlay.fontSize}
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, { fontSize: Number(e.target.value) })
                  }
                  className="w-full mt-2.5"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center justify-between p-2 rounded bg-[#222632] border border-[#303442] text-[10px] text-[#A1A1AA]">
                Color
                <input
                  type="color"
                  value={selectedOverlay.color}
                  onChange={(e) => onUpdateOverlay(selectedOverlay.id, { color: e.target.value })}
                  className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between p-2 rounded bg-[#222632] border border-[#303442] text-[10px] text-[#A1A1AA] cursor-pointer">
                Box
                <input
                  type="checkbox"
                  checked={selectedOverlay.backgroundBox}
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, { backgroundBox: e.target.checked })
                  }
                  className="accent-[#8B5CF6]"
                />
              </label>
            </div>
            <label className="block text-[10px] text-[#A1A1AA]">
              X Position ({Math.round(selectedOverlay.xPercent)}%)
              <input
                type="range"
                min={5}
                max={95}
                value={selectedOverlay.xPercent}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, { xPercent: Number(e.target.value) })
                }
                className="w-full mt-1"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Y Position ({Math.round(selectedOverlay.yPercent)}%)
              <input
                type="range"
                min={5}
                max={95}
                value={selectedOverlay.yPercent}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, { yPercent: Number(e.target.value) })
                }
                className="w-full mt-1"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Opacity ({Math.round(selectedOverlay.opacity * 100)}%)
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={selectedOverlay.opacity}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, { opacity: Number(e.target.value) })
                }
                className="w-full mt-1"
              />
            </label>
          </div>
        ) : selectedElement === "watermark" ? (
          <div className="space-y-3">
            <label className="block text-[10px] text-[#A1A1AA]">
              Watermark Text
              <input
                value={branding.watermarkText}
                onChange={(e) => onBrandingChange({ watermarkText: e.target.value })}
                placeholder="@yourchannel"
                className="mt-1 w-full h-8 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Scale ({branding.watermarkScale.toFixed(2)}x)
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.05}
                value={branding.watermarkScale}
                onChange={(e) => onBrandingChange({ watermarkScale: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Opacity ({Math.round(branding.watermarkOpacity * 100)}%)
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={branding.watermarkOpacity}
                onChange={(e) => onBrandingChange({ watermarkOpacity: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-[#F8FAFC]">
              <span>Always visible</span>
              <input
                type="checkbox"
                checked={branding.watermarkAlwaysOn}
                onChange={(e) => onBrandingChange({ watermarkAlwaysOn: e.target.checked })}
                className="accent-[#8B5CF6]"
              />
            </label>
          </div>
        ) : activeTab === "style" ? (
          <>
            {/* Selected Line Singer (Per-line override inside its stanza) */}
            {selectedLineContext && onUpdateLineStyle && (() => {
              const { stanza, line } = selectedLineContext;
              const resolved = resolveLineStyle(stanza, line, style);
              const effectiveRole: SingerRole = line.singerRole ?? stanza.singerRole ?? "duet";
              const hasOverride = Boolean(
                line.singerRole || line.activeColor || line.inactiveColor || line.fontFamily
              );
              const opts = [
                { id: "male" as const, label: "Male", color: style.singerPresets.male.activeColor },
                { id: "female" as const, label: "Female", color: style.singerPresets.female.activeColor },
                { id: "duet" as const, label: "Together", color: style.singerPresets.duet.activeColor },
              ];
              return (
                <div
                  className="p-2.5 rounded-md bg-[#222632] border border-[#303442] space-y-2"
                  style={{ borderLeftColor: resolved.activeColor, borderLeftWidth: 3 }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                        Selected Line Singer
                      </div>
                      <div className="text-[11px] text-[#F8FAFC] truncate">
                        {line.text || "Untitled line"}
                      </div>
                      <div className="text-[9px] text-[#A1A1AA] truncate">
                        In {stanza.label} · {hasOverride ? "Line override" : "Matches stanza"}
                      </div>
                    </div>
                    {hasOverride && (
                      <button
                        type="button"
                        title="Reset line to match stanza"
                        onClick={() =>
                          onUpdateLineStyle(line.id, {
                            singerRole: undefined,
                            activeColor: undefined,
                            inactiveColor: undefined,
                            fontFamily: undefined,
                          })
                        }
                        className="shrink-0 h-5 px-1.5 rounded bg-[#191C25] border border-[#303442] text-[9px] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {opts.map((opt) => {
                      const active = effectiveRole === opt.id && !line.activeColor;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={`Mark only this line as ${opt.label}`}
                          onClick={() =>
                            onUpdateLineStyle(line.id, {
                              singerRole: opt.id,
                              activeColor: undefined,
                              inactiveColor: undefined,
                              fontFamily: undefined,
                            })
                          }
                          style={
                            active
                              ? {
                                  borderColor: opt.color,
                                  backgroundColor: `${opt.color}24`,
                                  color: "#F8FAFC",
                                }
                              : undefined
                          }
                          className={`flex-1 h-6 rounded border text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                            active
                              ? ""
                              : "bg-[#191C25] border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC]"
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
                    <input
                      type="color"
                      title="Custom color for only this line"
                      aria-label="Selected line custom color"
                      value={resolved.activeColor}
                      onChange={(e) =>
                        onUpdateLineStyle(line.id, {
                          singerRole: "custom",
                          activeColor: e.target.value,
                        })
                      }
                      className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0 shrink-0"
                    />
                  </div>
                </div>
              );
            })()}

            {/* Typography */}
            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Typography
              </div>
              <select
                value={style.fontFamily}
                onChange={(e) => onStyleChange({ fontFamily: e.target.value })}
                className="w-full h-8 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
              >
                {LYRIC_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[#A1A1AA]">
                  Size ({style.fontSize}px)
                  <input
                    type="range"
                    min={36}
                    max={110}
                    value={style.fontSize}
                    onChange={(e) => onStyleChange({ fontSize: Number(e.target.value) })}
                    className="w-full mt-1.5"
                  />
                </label>
                <label className="text-[10px] text-[#A1A1AA]">
                  Weight ({style.fontWeight})
                  <input
                    type="range"
                    min={400}
                    max={800}
                    step={100}
                    value={style.fontWeight}
                    onChange={(e) => onStyleChange({ fontWeight: Number(e.target.value) })}
                    className="w-full mt-1.5"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[#A1A1AA]">
                  Line Height ({style.lineSpacing.toFixed(2)})
                  <input
                    type="range"
                    min={1.05}
                    max={1.85}
                    step={0.02}
                    value={style.lineSpacing}
                    onChange={(e) => onStyleChange({ lineSpacing: Number(e.target.value) })}
                    className="w-full mt-1.5"
                  />
                </label>
                <label
                  className="text-[10px] text-[#A1A1AA]"
                  onDoubleClick={() => onStyleChange({ letterSpacing: 0 })}
                  title="Double-click to reset tracking to 0.0px"
                >
                  Tracking ({Number(style.letterSpacing || 0).toFixed(1)}px)
                  <input
                    type="range"
                    min={-2}
                    max={8}
                    step={0.2}
                    value={style.letterSpacing}
                    onChange={(e) => onStyleChange({ letterSpacing: Number(e.target.value) })}
                    className="w-full mt-1.5"
                  />
                </label>
              </div>
            </div>

            {/* Colors */}
            <div className="pt-2 border-t border-[#303442] space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Karaoke Colors
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { label: "Active", key: "activeColor" as const },
                  { label: "Secondary", key: "secondaryHighlightColor" as const },
                  { label: "Inactive", key: "inactiveColor" as const },
                  { label: "Completed", key: "completedColor" as const },
                  { label: "Upcoming", key: "nextStanzaColor" as const },
                  { label: "Outline", key: "outlineColor" as const },
                ].map((c) => (
                  <label
                    key={c.key}
                    className="flex items-center justify-between px-2 py-1.5 rounded bg-[#222632] border border-[#303442] text-[10px] text-[#A1A1AA]"
                  >
                    <span>{c.label}</span>
                    <input
                      type="color"
                      value={style[c.key]}
                      onChange={(e) => onStyleChange({ [c.key]: e.target.value })}
                      className="w-5 h-4 cursor-pointer bg-transparent border-0 p-0"
                    />
                  </label>
                ))}
              </div>
              <label className="flex items-center justify-between px-2 py-1.5 rounded bg-[#222632] border border-[#303442] text-[11px] text-[#F8FAFC] cursor-pointer">
                <span>Gradient Fill Text</span>
                <input
                  type="checkbox"
                  checked={style.useGradientText}
                  onChange={(e) => onStyleChange({ useGradientText: e.target.checked })}
                  className="accent-[#8B5CF6]"
                />
              </label>
            </div>

            {/* Singer Roles (Preserved Feature!) */}
            <div className="pt-2 border-t border-[#303442] space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Global Singer Colors & Fonts
              </div>
              {(["male", "female", "duet"] as const).map((role) => {
                const preset = style.singerPresets[role];
                return (
                  <div
                    key={role}
                    className="p-2 rounded bg-[#222632] border border-[#303442] flex items-center gap-2"
                  >
                    <input
                      type="color"
                      value={preset.activeColor}
                      onChange={(e) => onSingerPresetChange(role, { activeColor: e.target.value })}
                      className="w-5 h-5 cursor-pointer bg-transparent border-0 p-0 shrink-0"
                    />
                    <span className="text-[11px] font-medium text-[#F8FAFC] w-14 shrink-0">
                      {preset.label}
                    </span>
                    <select
                      value={preset.fontFamily}
                      onChange={(e) => onSingerPresetChange(role, { fontFamily: e.target.value })}
                      className="flex-1 min-w-0 h-6 px-1 rounded bg-[#191C25] border border-[#303442] text-[10px] text-[#F8FAFC]"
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

            {/* Container Card */}
            <div className="pt-2 border-t border-[#303442] space-y-2">
              <label className="flex items-center justify-between text-[11px] text-[#F8FAFC] cursor-pointer">
                <span>Lyric Backing Box</span>
                <input
                  type="checkbox"
                  checked={style.textContainerEnabled}
                  onChange={(e) => onStyleChange({ textContainerEnabled: e.target.checked })}
                  className="accent-[#8B5CF6]"
                />
              </label>
              {style.textContainerEnabled && (
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-[#A1A1AA]">
                    Box Opacity ({Math.round(style.textContainerOpacity * 100)}%)
                    <input
                      type="range"
                      min={0.1}
                      max={0.92}
                      step={0.05}
                      value={style.textContainerOpacity}
                      onChange={(e) => onStyleChange({ textContainerOpacity: Number(e.target.value) })}
                      className="w-full mt-1"
                    />
                  </label>
                  <label className="block text-[10px] text-[#A1A1AA]">
                    Corner Radius ({style.textContainerRadius}px)
                    <input
                      type="range"
                      min={0}
                      max={32}
                      value={style.textContainerRadius}
                      onChange={(e) => onStyleChange({ textContainerRadius: Number(e.target.value) })}
                      className="w-full mt-1"
                    />
                  </label>
                </div>
              )}
            </div>
          </>
        ) : activeTab === "transform" ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Position Preset
              </span>
              <button
                type="button"
                onClick={onResetTransform}
                className="text-[10px] text-[#A78BFA] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5" /> Reset
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(["top", "center", "lower_third", "bottom"] as PositionPreset[]).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => onStyleChange({ positionPreset: pos, horizontalOffset: 0, verticalOffset: 0 })}
                  className={`h-7 rounded text-[11px] capitalize border cursor-pointer ${
                    style.positionPreset === pos
                      ? "bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#A78BFA]"
                      : "bg-[#222632] border-[#303442] text-[#A1A1AA]"
                  }`}
                >
                  {pos.replace("_", " ")}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(["center", "left"] as const).map((al) => (
                <button
                  key={al}
                  type="button"
                  onClick={() => onStyleChange({ align: al })}
                  className={`h-7 rounded text-[11px] capitalize border cursor-pointer ${
                    style.align === al
                      ? "bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#A78BFA]"
                      : "bg-[#222632] border-[#303442] text-[#A1A1AA]"
                  }`}
                >
                  Align {al}
                </button>
              ))}
            </div>

            <label className="block text-[10px] text-[#A1A1AA]">
              X Offset ({style.horizontalOffset}%)
              <input
                type="range"
                min={-35}
                max={35}
                value={style.horizontalOffset}
                onChange={(e) => onStyleChange({ horizontalOffset: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Y Offset ({style.verticalOffset}%)
              <input
                type="range"
                min={-35}
                max={35}
                value={style.verticalOffset}
                onChange={(e) => onStyleChange({ verticalOffset: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Stanza Gap ({style.stanzaGap}px)
              <input
                type="range"
                min={24}
                max={140}
                value={style.stanzaGap}
                onChange={(e) => onStyleChange({ stanzaGap: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Layer Opacity ({Math.round(style.opacity * 100)}%)
              <input
                type="range"
                min={0.15}
                max={1}
                step={0.05}
                value={style.opacity}
                onChange={(e) => onStyleChange({ opacity: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
          </div>
        ) : activeTab === "animation" ? (
          <div className="space-y-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
              Karaoke Highlight Style (10)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {HIGHLIGHT_PRESETS.map((hp) => {
                const active = style.highlightMode === hp.id;
                return (
                  <button
                    key={hp.id}
                    type="button"
                    title={hp.summary}
                    onClick={() => onStyleChange({ highlightMode: hp.id as HighlightMode })}
                    className={`p-2 rounded border text-left cursor-pointer transition-colors ${
                      active
                        ? "bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]"
                        : "bg-[#222632] border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC]"
                    }`}
                  >
                    <div className="text-[10px] font-semibold truncate">{hp.label}</div>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-[#303442] space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Stanza Transition
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(["slide", "rise", "fade"] as const).map((tm) => (
                  <button
                    key={tm}
                    type="button"
                    onClick={() => onStyleChange({ transitionMode: tm })}
                    className={`h-7 rounded text-[11px] capitalize border cursor-pointer ${
                      style.transitionMode === tm
                        ? "bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#A78BFA]"
                        : "bg-[#222632] border-[#303442] text-[#A1A1AA]"
                    }`}
                  >
                    {tm}
                  </button>
                ))}
              </div>
              <label className="block text-[10px] text-[#A1A1AA]">
                Speed ({style.animationDurationMs} ms)
                <input
                  type="range"
                  min={300}
                  max={2400}
                  step={50}
                  value={style.animationDurationMs}
                  onChange={(e) => onStyleChange({ animationDurationMs: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
              <label className="block text-[10px] text-[#A1A1AA]">
                Easing
                <select
                  value={style.animationEasing}
                  onChange={(e) =>
                    onStyleChange({
                      animationEasing: e.target.value as LyricStyle["animationEasing"],
                    })
                  }
                  className="mt-1 w-full h-7 px-2 rounded bg-[#222632] border border-[#303442] text-xs text-[#F8FAFC]"
                >
                  <option value="smooth">Smooth (Ease In-Out)</option>
                  <option value="snappy">Snappy (Ease Out)</option>
                  <option value="linear">Linear</option>
                </select>
              </label>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
              Text Effects
            </div>
            <label className="block text-[10px] text-[#A1A1AA]">
              Outline Width ({style.outlineWidth.toFixed(1)}px)
              <input
                type="range"
                min={0}
                max={8}
                step={0.5}
                value={style.outlineWidth}
                onChange={(e) => onStyleChange({ outlineWidth: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Active Glow ({style.glowStrength})
              <input
                type="range"
                min={0}
                max={40}
                value={style.glowStrength}
                onChange={(e) => onStyleChange({ glowStrength: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
            <label className="block text-[10px] text-[#A1A1AA]">
              Drop Shadow Blur ({style.shadowBlur})
              <input
                type="range"
                min={0}
                max={32}
                value={style.shadowBlur}
                onChange={(e) => onStyleChange({ shadowBlur: Number(e.target.value) })}
                className="w-full mt-1"
              />
            </label>
            <div className="pt-2 border-t border-[#303442] space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Backdrop Grading
              </div>
              <label className="block text-[10px] text-[#A1A1AA]">
                Dim Overlay ({Math.round(style.backdropDim * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={0.88}
                  step={0.02}
                  value={style.backdropDim}
                  onChange={(e) => onStyleChange({ backdropDim: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
              <label className="block text-[10px] text-[#A1A1AA]">
                Backdrop Scale ({style.backdropScale.toFixed(2)}x)
                <input
                  type="range"
                  min={1}
                  max={1.4}
                  step={0.02}
                  value={style.backdropScale}
                  onChange={(e) => onStyleChange({ backdropScale: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-[#A1A1AA]">Color Tint</span>
                <input
                  type="color"
                  value={style.colorOverlay}
                  onChange={(e) => onStyleChange({ colorOverlay: e.target.value })}
                  className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                />
              </div>
              <label className="block text-[10px] text-[#A1A1AA]">
                Tint Opacity ({Math.round(style.colorOverlayOpacity * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={0.5}
                  step={0.02}
                  value={style.colorOverlayOpacity}
                  onChange={(e) => onStyleChange({ colorOverlayOpacity: Number(e.target.value) })}
                  className="w-full mt-1"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
