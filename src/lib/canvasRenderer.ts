import {
  GRADIENT_PRESETS,
  type AspectRatioPreset,
  type BrandingSettings,
  type LyricLine,
  type LyricStanza,
  type LyricStyle,
  type OverlayTextItem,
  type SelectedElementType,
  type TrackStates,
} from "../types/karaoke";

export interface RenderContextState {
  timeMs: number;
  durationMs: number;
  stanzas: LyricStanza[];
  style: LyricStyle;
  songTitle: string;
  songArtist: string;
  backdropImage: HTMLImageElement | null;
  backdropVideo: HTMLVideoElement | null;
  logoImage?: HTMLImageElement | null;
  branding?: BrandingSettings;
  overlays?: OverlayTextItem[];
  trackStates?: TrackStates;
  spectrumData?: Uint8Array | null;
  audioEnergy?: number;
  /** True ONLY in preview canvas — never true during export */
  drawSafeGuides?: boolean;
  /** Preview-only selected element bounding box */
  selectedElement?: SelectedElementType | null;
  selectedOverlayId?: string | null;
  /** Preview-only active drag alignment guides */
  showCenterSnapX?: boolean;
  showCenterSnapY?: boolean;
}

export interface SafeZoneBox {
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  aspect: AspectRatioPreset;
}

export interface RenderedElementBounds {
  lyrics?: { x: number; y: number; w: number; h: number };
  watermark?: { x: number; y: number; w: number; h: number };
  overlays: Record<string, { x: number; y: number; w: number; h: number }>;
}

interface WrappedLine {
  text: string;
  words: Array<{
    text: string;
    startMs: number;
    endMs: number;
    xOffset: number;
    width: number;
  }>;
  totalWidth: number;
}

export interface ResolvedStanzaStyle {
  activeColor: string;
  inactiveColor: string;
  fontFamily: string;
  roleLabel: string | null;
  hasExplicitRole: boolean;
}

export function resolveStanzaStyle(
  stanza: LyricStanza,
  style: LyricStyle
): ResolvedStanzaStyle {
  const role = stanza.singerRole;
  const preset =
    role === "male" || role === "female" || role === "duet"
      ? style.singerPresets[role]
      : null;

  return {
    activeColor: stanza.activeColor || preset?.activeColor || style.activeColor,
    inactiveColor:
      stanza.inactiveColor || preset?.inactiveColor || style.inactiveColor,
    fontFamily: stanza.fontFamily || preset?.fontFamily || style.fontFamily,
    roleLabel: preset?.label ?? (role === "custom" ? "Custom" : null),
    hasExplicitRole: Boolean(
      stanza.activeColor || role === "male" || role === "female" || role === "custom"
    ),
  };
}

export function resolveLineStyle(
  stanza: LyricStanza,
  line: LyricLine,
  style: LyricStyle
): ResolvedStanzaStyle {
  const base = resolveStanzaStyle(stanza, style);
  if (!line.singerRole && !line.activeColor && !line.inactiveColor && !line.fontFamily) {
    return base;
  }
  const role = line.singerRole;
  const preset =
    role === "male" || role === "female" || role === "duet"
      ? style.singerPresets[role]
      : null;

  return {
    activeColor: line.activeColor || preset?.activeColor || base.activeColor,
    inactiveColor: line.inactiveColor || preset?.inactiveColor || base.inactiveColor,
    fontFamily: line.fontFamily || preset?.fontFamily || base.fontFamily,
    roleLabel: preset?.label ?? (role === "custom" ? "Custom" : base.roleLabel),
    hasExplicitRole: Boolean(
      line.activeColor ||
        role === "male" ||
        role === "female" ||
        role === "duet" ||
        role === "custom" ||
        base.hasExplicitRole
    ),
  };
}

/**
 * Guaranteed visible safe area for YouTube (16:9), Instagram Reels/Shorts (9:16),
 * Instagram Portrait Feed (4:5), Instagram Square (1:1), and Custom dimensions.
 */
export function getSafeZoneBox(width: number, height: number): SafeZoneBox {
  const ratio = width / Math.max(1, height);
  if (ratio < 0.72) {
    // 9:16 Vertical (Reels / Shorts) — avoids top bar, bottom caption & right action rail
    const left = width * 0.065;
    const right = width * 0.145;
    const top = height * 0.135;
    const bottom = height * 0.225;
    const boxW = width - left - right;
    const boxH = height - top - bottom;
    return {
      x: left,
      y: top,
      width: boxW,
      height: boxH,
      centerX: left + boxW / 2,
      centerY: top + boxH / 2,
      aspect: "9:16",
    };
  }
  if (ratio < 0.92) {
    // 4:5 Portrait Feed
    const padX = width * 0.075;
    const top = height * 0.09;
    const bottom = height * 0.13;
    const boxW = width - padX * 2;
    const boxH = height - top - bottom;
    return {
      x: padX,
      y: top,
      width: boxW,
      height: boxH,
      centerX: width / 2,
      centerY: top + boxH / 2,
      aspect: "4:5",
    };
  }
  if (ratio < 1.2) {
    // 1:1 Square Feed
    const padX = width * 0.08;
    const top = height * 0.1;
    const bottom = height * 0.12;
    const boxW = width - padX * 2;
    const boxH = height - top - bottom;
    return {
      x: padX,
      y: top,
      width: boxW,
      height: boxH,
      centerX: width / 2,
      centerY: top + boxH / 2,
      aspect: "1:1",
    };
  }
  // 16:9 Widescreen (YouTube) & wide custom ratios
  const padX = width * 0.085;
  const top = height * 0.095;
  const bottom = height * 0.11;
  const boxW = width - padX * 2;
  const boxH = height - top - bottom;
  return {
    x: padX,
    y: top,
    width: boxW,
    height: boxH,
    centerX: width / 2,
    centerY: top + boxH / 2,
    aspect: "16:9",
  };
}

// Deterministic particles, bokeh orbs, and film grain pattern
const PARTICLES = Array.from({ length: 48 }, (_, i) => {
  const seed = (i + 1) * 16807;
  return {
    x: ((seed * 13) % 1000) / 1000,
    y: ((seed * 29) % 1000) / 1000,
    size: 1.3 + ((seed * 7) % 100) / 36,
    speed: 0.008 + ((seed * 11) % 100) / 5200,
    drift: ((seed * 17) % 100) / 1000 - 0.05,
    alpha: 0.1 + ((seed * 23) % 100) / 340,
  };
});

const BOKEH_ORBS = Array.from({ length: 14 }, (_, i) => {
  const seed = (i + 3) * 48271;
  return {
    x: ((seed * 19) % 1000) / 1000,
    y: ((seed * 31) % 1000) / 1000,
    r: 0.055 + ((seed * 7) % 100) / 1000,
    speedX: ((seed * 11) % 100) / 14000 - 0.0035,
    speedY: ((seed * 13) % 100) / 18000 - 0.0028,
    phase: (seed % 628) / 100,
  };
});

let cachedGrainCanvas: HTMLCanvasElement | null = null;
function getGrainCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 160;
  const gctx = c.getContext("2d");
  if (!gctx) return null;
  const img = gctx.createImageData(c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(Math.random() * 255);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 28;
  }
  gctx.putImageData(img, 0, 0);
  cachedGrainCanvas = c;
  return c;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function applyEasing(t: number, mode: LyricStyle["animationEasing"]): number {
  const c = Math.max(0, Math.min(1, t));
  if (mode === "linear") return c;
  if (mode === "snappy") return easeOutCubic(c);
  return easeInOutCubic(c);
}

type LetterSpacingContext = CanvasRenderingContext2D & { letterSpacing?: string };

function supportsNativeLetterSpacing(ctx: CanvasRenderingContext2D): boolean {
  return "letterSpacing" in ctx;
}

function setCanvasLetterSpacing(ctx: CanvasRenderingContext2D, spacingPx: number): void {
  if (!supportsNativeLetterSpacing(ctx)) return;
  const val = Math.abs(spacingPx) < 0.01 ? "0px" : `${spacingPx.toFixed(2)}px`;
  (ctx as LetterSpacingContext).letterSpacing = val;
}

function splitGraphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

function measureTextFallbackWithSpacing(
  ctx: CanvasRenderingContext2D,
  text: string,
  spacingPx: number
): number {
  if (!text) return 0;
  if (Math.abs(spacingPx) < 0.05) return ctx.measureText(text).width;
  const parts = splitGraphemes(text);
  let w = 0;
  for (let i = 0; i < parts.length; i++) {
    w += ctx.measureText(parts[i]).width + (i < parts.length - 1 ? spacingPx : 0);
  }
  return w;
}

function wrapLyricLine(
  ctx: CanvasRenderingContext2D,
  line: LyricLine,
  maxWidth: number,
  extraLetterSpacing: number
): WrappedLine[] {
  const tokens =
    line.words.length > 0
      ? line.words
      : line.text
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((t, i, arr) => ({
            text: t,
            startMs: line.startMs + (i / arr.length) * (line.endMs - line.startMs),
            endMs: line.startMs + ((i + 1) / arr.length) * (line.endMs - line.startMs),
          }));

  if (tokens.length === 0) return [];

  const nativeSpacing = supportsNativeLetterSpacing(ctx);
  if (nativeSpacing) {
    setCanvasLetterSpacing(ctx, extraLetterSpacing);
  }

  const measureFull = (str: string) =>
    nativeSpacing
      ? ctx.measureText(str).width
      : measureTextFallbackWithSpacing(ctx, str, extraLetterSpacing);

  // Pack tokens into wrapped rows first, then compute exact prefix-based word offsets
  // so multi-word highlighting matches browser shaping (including Devanagari & negative tracking) 1:1.
  const packedRows: Array<typeof tokens> = [];
  let curTokens: typeof tokens = [];
  let curText = "";

  for (const tok of tokens) {
    const candidateText = curTokens.length === 0 ? tok.text : `${curText} ${tok.text}`;
    const candidateW = measureFull(candidateText);
    if (curTokens.length > 0 && candidateW > maxWidth) {
      packedRows.push(curTokens);
      curTokens = [tok];
      curText = tok.text;
    } else {
      curTokens.push(tok);
      curText = candidateText;
    }
  }
  if (curTokens.length > 0) packedRows.push(curTokens);

  const rows: WrappedLine[] = packedRows.map((rowTokens) => {
    const fullText = rowTokens.map((t) => t.text).join(" ");
    const totalWidth = Math.max(0, measureFull(fullText));
    const words: WrappedLine["words"] = [];
    let prefix = "";

    for (let i = 0; i < rowTokens.length; i++) {
      const tok = rowTokens[i];
      const beforeWord = i === 0 ? "" : `${prefix} `;
      const withWord = `${beforeWord}${tok.text}`;
      const xOffset = beforeWord ? measureFull(beforeWord) : 0;
      const rightEdge = measureFull(withWord);
      const width = Math.max(1, rightEdge - xOffset);
      words.push({ ...tok, xOffset, width });
      prefix = withWord;
    }

    return { text: fullText, words, totalWidth };
  });

  if (nativeSpacing) {
    setCanvasLetterSpacing(ctx, 0);
  }

  return rows;
}

function fitStanzaToBox(
  ctx: CanvasRenderingContext2D,
  stanza: LyricStanza,
  fontFamily: string,
  fontWeight: number,
  preferredFontPx: number,
  minFontPx: number,
  maxWidth: number,
  maxHeight: number,
  lineSpacing: number,
  letterSpacingPx: number
): {
  fontSizePx: number;
  lineHeightPx: number;
  measured: Array<{ line: LyricLine; rows: WrappedLine[] }>;
  totalHeight: number;
  maxRowW: number;
} {
  let fSize = Math.max(minFontPx, preferredFontPx);

  const measureAt = (size: number) => {
    ctx.font = `${fontWeight} ${size}px "${fontFamily}", "Inter", sans-serif`;
    const measured = stanza.lines.map((line) => ({
      line,
      rows: wrapLyricLine(ctx, line, maxWidth, letterSpacingPx),
    }));
    let maxRowW = 0;
    let totalRows = 0;
    for (const item of measured) {
      totalRows += item.rows.length;
      for (const r of item.rows) {
        if (r.totalWidth > maxRowW) maxRowW = r.totalWidth;
      }
    }
    const lineHeightPx = size * lineSpacing;
    return {
      measured,
      maxRowW,
      totalHeight: totalRows * lineHeightPx,
      lineHeightPx,
    };
  };

  let result = measureAt(fSize);
  while (
    fSize > minFontPx &&
    (result.totalHeight > maxHeight || result.maxRowW > maxWidth)
  ) {
    fSize = Math.max(minFontPx, Math.round(fSize - Math.max(2, fSize * 0.06)));
    result = measureAt(fSize);
  }

  return {
    fontSizePx: fSize,
    lineHeightPx: result.lineHeightPx,
    measured: result.measured,
    totalHeight: result.totalHeight,
    maxRowW: result.maxRowW,
  };
}

function getStanzaTiming(stanza: LyricStanza): { startMs: number; endMs: number } {
  if (stanza.lines.length === 0) return { startMs: 0, endMs: 0 };
  return {
    startMs: stanza.lines[0].startMs,
    endMs: stanza.lines[stanza.lines.length - 1].endMs,
  };
}

function findActiveStanzaIndex(stanzas: LyricStanza[], timeMs: number): number {
  if (stanzas.length === 0) return -1;
  for (let i = 0; i < stanzas.length; i++) {
    const { endMs } = getStanzaTiming(stanzas[i]);
    const nextStart =
      i + 1 < stanzas.length ? getStanzaTiming(stanzas[i + 1]).startMs : Infinity;
    const gap = Math.max(0, nextStart - endMs);
    const switchAt = endMs + Math.min(gap * 0.45, 380);
    if (timeMs < switchAt) return i;
  }
  return stanzas.length - 1;
}

let cachedBlurCanvas: HTMLCanvasElement | null = null;
let cachedBlurKey = "";

function getBlurredImageCanvas(
  source: HTMLImageElement,
  srcW: number,
  srcH: number,
  blurPx: number
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const bucket = Math.round(blurPx * 2) / 2;
  const key = `${source.currentSrc || source.src}|${srcW}x${srcH}|${bucket}`;
  if (cachedBlurCanvas && cachedBlurKey === key) return cachedBlurCanvas;

  const targetW = Math.min(720, Math.max(160, Math.round(srcW * 0.5)));
  const targetH = Math.max(90, Math.round((targetW / Math.max(1, srcW)) * srcH));
  const c = cachedBlurCanvas || document.createElement("canvas");
  c.width = targetW;
  c.height = targetH;
  const gctx = c.getContext("2d");
  if (!gctx) return null;
  gctx.clearRect(0, 0, targetW, targetH);
  const scaledBlur = Math.max(0.5, bucket * (targetW / Math.max(1, srcW)) * 1.4);
  try {
    gctx.filter = `blur(${scaledBlur.toFixed(1)}px)`;
    gctx.drawImage(source, -scaledBlur * 2, -scaledBlur * 2, targetW + scaledBlur * 4, targetH + scaledBlur * 4);
    gctx.filter = "none";
  } catch {
    try {
      gctx.filter = "none";
      gctx.drawImage(source, 0, 0, targetW, targetH);
    } catch {
      return null;
    }
  }
  cachedBlurCanvas = c;
  cachedBlurKey = key;
  return c;
}

export interface ActiveSongSectionInfo {
  kind: "intro" | "stanza" | "interlude" | "outro" | "idle";
  label: string;
  roleLabel: string | null;
  accentColor: string;
  index: number;
  total: number;
  progress: number; // 0..1 within current section
  overallProgress: number; // 0..1 across song
  lineIndex: number;
  lineTotal: number;
  sections: Array<{
    id: string;
    label: string;
    startMs: number;
    endMs: number;
    accentColor: string;
    kind: "stanza" | "interlude";
  }>;
}

function getInterludeWindow(
  endA: number,
  startB: number,
  minGapMs: number,
  showCountdown: boolean,
  preferredCountdownSec: number
): { startMs: number; endMs: number; countdownMs: number } | null {
  const gap = startB - endA;
  if (gap < minGapMs) return null;
  const enterDelay = Math.min(380, Math.max(120, gap * 0.08));
  const fullCountdownMs = showCountdown
    ? Math.max(5, Math.round(preferredCountdownSec || 5)) * 1000
    : 0;
  // Reserve full 5-to-1 countdown whenever gap allows; otherwise leave at least 1.6s for the Interlude card.
  const maxCountdownForCard = Math.max(0, gap - enterDelay - 1600);
  const countdownMs = showCountdown
    ? Math.min(fullCountdownMs, maxCountdownForCard)
    : 0;
  const interludeStart = endA + enterDelay;
  const interludeEnd = startB - countdownMs;
  if (interludeEnd <= interludeStart + 400) return null;
  return { startMs: interludeStart, endMs: interludeEnd, countdownMs };
}

export function getActiveSongSection(
  stanzas: LyricStanza[],
  timeMs: number,
  durationMs: number,
  style: LyricStyle,
  branding?: BrandingSettings
): ActiveSongSectionInfo {
  const safeDur = Math.max(1, durationMs || 1);
  const overallProgress = Math.max(0, Math.min(1, timeMs / safeDur));
  const minGapMs = Math.max(2000, (style.interludeThresholdSec || 3.5) * 1000);

  const sections: ActiveSongSectionInfo["sections"] = [];
  for (let i = 0; i < stanzas.length; i++) {
    const s = stanzas[i];
    const t = getStanzaTiming(s);
    if (s.lines.length === 0) continue;
    const resolved = resolveStanzaStyle(s, style);
    sections.push({
      id: s.id,
      label: s.label || `Stanza ${i + 1}`,
      startMs: t.startMs,
      endMs: t.endMs,
      accentColor: resolved.activeColor,
      kind: "stanza",
    });
    if (style.showInterlude && i < stanzas.length - 1) {
      const nextT = getStanzaTiming(stanzas[i + 1]);
      if (nextT.startMs - t.endMs >= minGapMs) {
        sections.push({
          id: `interlude_${i}`,
          label: style.interludeLabel || "Interlude",
          startMs: t.endMs,
          endMs: nextT.startMs,
          accentColor: "#34D399",
          kind: "interlude",
        });
      }
    }
  }

  if (branding?.introEnabled && timeMs < Math.max(1000, branding.introDurationSec * 1000)) {
    const introDur = Math.max(1000, branding.introDurationSec * 1000);
    return {
      kind: "intro",
      label: "Intro",
      roleLabel: null,
      accentColor: branding.brandColor || style.activeColor,
      index: 0,
      total: stanzas.length,
      progress: Math.max(0, Math.min(1, timeMs / introDur)),
      overallProgress,
      lineIndex: 0,
      lineTotal: 0,
      sections,
    };
  }

  if (
    branding?.outroEnabled &&
    durationMs > 0 &&
    timeMs >= durationMs - Math.max(1000, branding.outroDurationSec * 1000)
  ) {
    const outroDur = Math.max(1000, branding.outroDurationSec * 1000);
    return {
      kind: "outro",
      label: "Outro",
      roleLabel: null,
      accentColor: branding.brandColor || style.activeColor,
      index: stanzas.length,
      total: stanzas.length,
      progress: Math.max(0, Math.min(1, (timeMs - (durationMs - outroDur)) / outroDur)),
      overallProgress,
      lineIndex: 0,
      lineTotal: 0,
      sections,
    };
  }

  if (stanzas.length === 0) {
    return {
      kind: "idle",
      label: "No sections yet",
      roleLabel: null,
      accentColor: style.activeColor,
      index: 0,
      total: 0,
      progress: overallProgress,
      overallProgress,
      lineIndex: 0,
      lineTotal: 0,
      sections,
    };
  }

  // Check active interlude (matches Timeline threshold 1:1)
  if (style.showInterlude) {
    for (let i = 0; i < stanzas.length - 1; i++) {
      const endA = getStanzaTiming(stanzas[i]).endMs;
      const startB = getStanzaTiming(stanzas[i + 1]).startMs;
      const win = getInterludeWindow(
        endA,
        startB,
        minGapMs,
        style.showCountdown,
        style.countdownSeconds
      );
      if (win && timeMs >= win.startMs && timeMs < win.endMs) {
        return {
          kind: "interlude",
          label: style.interludeLabel || "Interlude",
          roleLabel: null,
          accentColor: "#34D399",
          index: i + 1,
          total: stanzas.length,
          progress: Math.max(0, Math.min(1, (timeMs - win.startMs) / Math.max(1, startB - win.startMs))),
          overallProgress,
          lineIndex: 0,
          lineTotal: 0,
          sections,
        };
      }
    }
  }

  const idx = Math.max(0, findActiveStanzaIndex(stanzas, timeMs));
  const stanza = stanzas[idx];
  const timing = getStanzaTiming(stanza);
  const stanzaDur = Math.max(1, timing.endMs - timing.startMs);
  const sectionProg =
    timeMs < timing.startMs
      ? 0
      : timeMs > timing.endMs
      ? 1
      : Math.max(0, Math.min(1, (timeMs - timing.startMs) / stanzaDur));

  let activeLineIdx = stanza.lines.findIndex((l) => timeMs >= l.startMs && timeMs <= l.endMs);
  if (activeLineIdx < 0) {
    activeLineIdx = stanza.lines.findIndex((l) => timeMs < l.startMs);
    if (activeLineIdx < 0) activeLineIdx = Math.max(0, stanza.lines.length - 1);
  }
  const activeLine = stanza.lines[activeLineIdx];
  const resolved = activeLine
    ? resolveLineStyle(stanza, activeLine, style)
    : resolveStanzaStyle(stanza, style);

  return {
    kind: "stanza",
    label: stanza.label || `Stanza ${idx + 1}`,
    roleLabel: resolved.roleLabel,
    accentColor: resolved.activeColor,
    index: idx + 1,
    total: stanzas.length,
    progress: sectionProg,
    overallProgress,
    lineIndex: activeLineIdx + 1,
    lineTotal: stanza.lines.length,
    sections,
  };
}

function drawCoverMedia(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  destW: number,
  destH: number,
  zoom: number,
  blurPx: number,
  opacity: number
) {
  if (srcW <= 0 || srcH <= 0 || opacity <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

  let drawSource: CanvasImageSource = source;
  if (blurPx > 0.35) {
    if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
      const cached = getBlurredImageCanvas(source, srcW, srcH, blurPx);
      if (cached) {
        drawSource = cached;
      } else {
        try {
          ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
        } catch {
          // filter unsupported
        }
      }
    } else {
      try {
        ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
      } catch {
        // filter unsupported
      }
    }
  }

  const destRatio = destW / destH;
  const srcRatio = srcW / srcH;
  let drawW = destW;
  let drawH = destH;
  if (srcRatio > destRatio) {
    drawH = destH * zoom;
    drawW = drawH * srcRatio;
  } else {
    drawW = destW * zoom;
    drawH = drawW / srcRatio;
  }
  const dx = (destW - drawW) / 2;
  const dy = (destH - drawH) / 2;
  try {
    ctx.drawImage(drawSource, dx, dy, drawW, drawH);
  } catch {
    // ignore transient image/video decode glitches
  }
  ctx.restore();
}

function drawTextWithSpacing(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
  stroke: boolean
) {
  if (supportsNativeLetterSpacing(ctx)) {
    setCanvasLetterSpacing(ctx, spacing);
    if (stroke) ctx.strokeText(text, x, y);
    else ctx.fillText(text, x, y);
    return;
  }
  if (Math.abs(spacing) < 0.05) {
    if (stroke) ctx.strokeText(text, x, y);
    else ctx.fillText(text, x, y);
    return;
  }
  const parts = splitGraphemes(text);
  let cursor = x;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i];
    if (stroke) ctx.strokeText(g, cursor, y);
    else ctx.fillText(g, cursor, y);
    cursor += ctx.measureText(g).width + spacing;
  }
}

function drawCountdown(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  baseY: number,
  msUntilStart: number,
  totalCountdownSec: number,
  scale: number,
  align: "center" | "left",
  accentColor: string,
  inactiveColor: string
) {
  const count = Math.max(2, Math.min(5, Math.round(totalCountdownSec)));
  const countMs = count * 1000;
  if (msUntilStart <= 0 || msUntilStart > countMs) return;

  const currentBeat = Math.min(count, Math.ceil(msUntilStart / 1000));
  const beatFraction = 1 - (msUntilStart % 1000) / 1000;
  const popScale = 1 + 0.22 * (1 - easeOutCubic(Math.min(1, beatFraction * 2.4)));
  const fadeAlpha =
    msUntilStart < 200
      ? msUntilStart / 200
      : Math.min(1, (countMs - msUntilStart + 250) / 250);

  ctx.save();
  ctx.globalAlpha = Math.max(0.15, Math.min(1, fadeAlpha));

  const dotGap = 24 * scale;
  const dotsTotalW = (count - 1) * dotGap;
  const dotsCenterX =
    align === "center" ? anchorX + 18 * scale : anchorX + 42 * scale + dotsTotalW / 2;
  const numberX = dotsCenterX - dotsTotalW / 2 - 44 * scale;
  const dotY = baseY - 24 * scale;

  ctx.save();
  ctx.translate(numberX, dotY);
  ctx.scale(popScale, popScale);
  ctx.font = `800 ${Math.round(38 * scale)}px "Outfit", "Inter", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = accentColor;
  ctx.shadowBlur = 18 * scale;
  ctx.fillStyle = accentColor;
  ctx.fillText(String(currentBeat), 0, 1 * scale);
  ctx.restore();

  for (let d = 0; d < count; d++) {
    const dx = dotsCenterX - dotsTotalW / 2 + d * dotGap;
    const isLit = d < currentBeat;
    const isActiveBeat = d === currentBeat - 1;
    ctx.save();
    ctx.globalAlpha = isLit ? (isActiveBeat ? 1 : 0.72) : 0.2;
    ctx.fillStyle = isLit ? accentColor : inactiveColor;
    if (isActiveBeat) {
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = 12 * scale;
    }
    ctx.beginPath();
    ctx.arc(dx, dotY, (isActiveBeat ? 8 : isLit ? 6 : 4.5) * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

export function renderKaraokeFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: RenderContextState
): RenderedElementBounds {
  const {
    timeMs,
    durationMs,
    stanzas,
    style,
    songTitle,
    songArtist,
    backdropImage,
    backdropVideo,
    logoImage,
    branding,
    overlays = [],
    trackStates,
    spectrumData,
    audioEnergy = 0,
    drawSafeGuides = false,
    selectedElement = null,
    selectedOverlayId = null,
    showCenterSnapX = false,
    showCenterSnapY = false,
  } = state;

  const bounds: RenderedElementBounds = { overlays: {} };
  const safe = getSafeZoneBox(width, height);
  const isVertical = safe.aspect === "9:16";
  const isPortrait = safe.aspect === "4:5";
  const isSquare = safe.aspect === "1:1";
  const scale = isVertical || isPortrait ? width / 1080 : height / 1080;
  const tSec = timeMs / 1000;

  const showBg = trackStates ? trackStates.background.visible : true;
  const showLyrics = trackStates ? trackStates.lyrics.visible : true;
  const showOverlays = trackStates ? trackStates.overlay.visible : true;
  const showWatermark = trackStates ? trackStates.watermark.visible : true;
  const showIntroOutro = trackStates ? trackStates.intro.visible : true;

  let ambientAccent = style.activeColor;
  let activeIdx = -1;
  if (stanzas.length > 0) {
    activeIdx = findActiveStanzaIndex(stanzas, timeMs);
    if (activeIdx >= 0) {
      ambientAccent = resolveStanzaStyle(stanzas[activeIdx], style).activeColor;
    }
  }

  // 1. BACKGROUND LAYER
  ctx.save();
  ctx.fillStyle = "#0D0F15";
  ctx.fillRect(0, 0, width, height);

  if (showBg) {
    const baseScale = Math.max(1, style.backdropScale || 1);
    const zoom = style.kenBurns
      ? baseScale * (1.03 + 0.045 * Math.sin(tSec * 0.14) + audioEnergy * 0.015)
      : baseScale;
    const blurScaled = style.backdropBlur * scale * 1.4;
    const bgOpacity = Math.max(0, Math.min(1, style.backdropOpacity ?? 1));

    if (style.backgroundType === "solid") {
      ctx.save();
      ctx.globalAlpha = bgOpacity;
      ctx.fillStyle = style.solidColor || "#0D0F15";
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    } else if (
      style.backgroundType === "custom_video" &&
      backdropVideo &&
      backdropVideo.readyState >= 2
    ) {
      drawCoverMedia(
        ctx,
        backdropVideo,
        backdropVideo.videoWidth,
        backdropVideo.videoHeight,
        width,
        height,
        zoom,
        blurScaled,
        bgOpacity
      );
    } else if (
      (style.backgroundType === "preset" || style.backgroundType === "custom_image") &&
      backdropImage &&
      backdropImage.complete &&
      backdropImage.naturalWidth > 0
    ) {
      drawCoverMedia(
        ctx,
        backdropImage,
        backdropImage.naturalWidth,
        backdropImage.naturalHeight,
        width,
        height,
        zoom,
        blurScaled,
        bgOpacity
      );
    } else {
      const gradPreset =
        GRADIENT_PRESETS.find((g) => g.id === style.gradientId) ?? GRADIENT_PRESETS[0];
      const fromCol = style.gradientFrom || gradPreset.from;
      const toCol = style.gradientTo || gradPreset.to;
      ctx.save();
      ctx.globalAlpha = bgOpacity;
      const bgGrad = ctx.createLinearGradient(0, 0, width * 0.85, height);
      bgGrad.addColorStop(0, fromCol);
      bgGrad.addColorStop(0.55, style.backgroundType === "gradient" && style.gradientFrom ? toCol : gradPreset.via);
      bgGrad.addColorStop(1, fromCol);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();

      const radial = ctx.createRadialGradient(
        safe.centerX,
        safe.centerY,
        width * 0.04,
        safe.centerX,
        safe.centerY,
        width * 0.62
      );
      radial.addColorStop(0, `${ambientAccent}24`);
      radial.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = radial;
      ctx.fillRect(0, 0, width, height);
    }

    // Color overlay tint
    if (style.colorOverlayOpacity > 0.005) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.65, style.colorOverlayOpacity);
      ctx.fillStyle = style.colorOverlay || "#8B5CF6";
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // Cinematic lighting beam
    if (style.cinematicLighting) {
      const beam = ctx.createRadialGradient(
        width * (0.28 + 0.06 * Math.sin(tSec * 0.25)),
        height * 0.14,
        0,
        width * 0.5,
        height * 0.45,
        Math.max(width, height) * 0.65
      );
      beam.addColorStop(0, `${ambientAccent}22`);
      beam.addColorStop(0.45, "rgba(139, 92, 246, 0.04)");
      beam.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = beam;
      ctx.fillRect(0, 0, width, height);
    }

    // Contrast dim scrim
    ctx.fillStyle = `rgba(5, 6, 10, ${Math.max(0, Math.min(0.92, style.backdropDim))})`;
    ctx.fillRect(0, 0, width, height);

    // Vignette
    const vig = Math.max(0, Math.min(0.9, style.vignetteStrength ?? 0.48));
    if (vig > 0.01) {
      const vignette = ctx.createRadialGradient(
        safe.centerX,
        safe.centerY,
        Math.min(width, height) * 0.24,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.8
      );
      vignette.addColorStop(0, "rgba(0,0,0,0)");
      vignette.addColorStop(1, `rgba(0,0,0,${vig.toFixed(3)})`);
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
    }
  }

  // 2. Bokeh Light Orbs
  if (style.showBokeh && (style.bokehIntensity ?? 0.45) > 0.02) {
    ctx.save();
    const bi = style.bokehIntensity ?? 0.45;
    for (const orb of BOKEH_ORBS) {
      const ox = ((orb.x + tSec * orb.speedX + 10) % 1) * width;
      const oy = ((orb.y + tSec * orb.speedY + 10) % 1) * height;
      const rad = orb.r * Math.min(width, height) * (0.85 + 0.15 * Math.sin(tSec * 0.9 + orb.phase));
      const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, rad);
      g.addColorStop(0, `${ambientAccent}${Math.round(bi * 38).toString(16).padStart(2, "0")}`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Ambient Particles
  if (style.showParticles) {
    const pIntensity = Math.max(0.2, Math.min(1.6, style.particleIntensity ?? 0.9));
    const pSpeed = Math.max(0.3, Math.min(2, style.particleSpeed ?? 1));
    const pCount = Math.min(PARTICLES.length, Math.round(PARTICLES.length * Math.min(1, pIntensity * 0.78)));
    ctx.save();
    for (let i = 0; i < pCount; i++) {
      const p = PARTICLES[i];
      const px = ((p.x + tSec * p.drift * pSpeed + 10) % 1) * width;
      const py = ((p.y - tSec * p.speed * pSpeed + 10) % 1) * height;
      const pulse = 0.75 + 0.25 * Math.sin(tSec * 1.4 + p.x * 20);
      ctx.fillStyle = `rgba(255, 244, 224, ${(p.alpha * pulse * pIntensity).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, p.size * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. Audio Visualizer (kept inside social safe zone)
  const vizReservedH = style.showVisualizer ? (isVertical ? 96 * scale : 74 * scale) : 0;
  if (style.showVisualizer) {
    const vIntensity = Math.max(0.3, Math.min(1.8, style.visualizerIntensity ?? 1));
    const barCount = isVertical ? 28 : isPortrait || isSquare ? 36 : 56;
    const barAreaW = Math.min(safe.width * 0.92, 1220 * scale);
    const startX = safe.centerX - barAreaW / 2;
    const stepX = barAreaW / barCount;
    const baseY =
      isVertical || isPortrait
        ? safe.y + safe.height - 8 * scale
        : height - (isSquare ? 52 * scale : 58 * scale);

    ctx.save();
    for (let i = 0; i < barCount; i++) {
      const distFromCenter = Math.abs(i - (barCount - 1) / 2) / ((barCount - 1) / 2);
      const binIdx = Math.min(
        spectrumData ? spectrumData.length - 1 : 0,
        Math.floor(distFromCenter * (spectrumData ? spectrumData.length * 0.55 : 0))
      );
      let norm = 0.08 + 0.05 * Math.sin(tSec * 3.2 + i * 0.45);
      if (spectrumData && spectrumData.length > 0) {
        norm = Math.max(0.06, spectrumData[binIdx] / 255);
      }
      const envelope = 1 - distFromCenter * 0.52;
      const h = Math.max(3 * scale, norm * envelope * 52 * scale * vIntensity);
      const x = startX + i * stepX + stepX * 0.22;
      const bw = Math.max(2 * scale, stepX * 0.56);

      ctx.fillStyle = style.useGradientText
        ? i % 2 === 0
          ? ambientAccent
          : style.secondaryHighlightColor || "#34D399"
        : ambientAccent;
      ctx.globalAlpha = 0.28 + norm * 0.5;
      ctx.beginPath();
      if (style.visualizerStyle === "bars") {
        ctx.roundRect(x, baseY - h, bw, h, bw / 2);
      } else {
        ctx.roundRect(x, baseY - h / 2, bw, h, bw / 2);
      }
      ctx.fill();
    }
    ctx.restore();
  }

  // Determine Intro / Outro card windows (do NOT shift song lyric timestamps)
  const introDurMs =
    showIntroOutro && branding?.introEnabled ? Math.max(1000, branding.introDurationSec * 1000) : 0;
  const outroDurMs =
    showIntroOutro && branding?.outroEnabled && durationMs > 0
      ? Math.max(1000, branding.outroDurationSec * 1000)
      : 0;
  const inIntroCard = introDurMs > 0 && timeMs < introDurMs;
  const inOutroCard = outroDurMs > 0 && durationMs > 0 && timeMs >= durationMs - outroDurMs;

  // 5. Song Title & Artist Header (only when not showing branded intro/outro card)
  if (
    !inIntroCard &&
    !inOutroCard &&
    style.showSongHeader &&
    style.songHeaderMode !== "off" &&
    (songTitle || songArtist)
  ) {
    let headerAlpha = 0;
    if (style.songHeaderMode === "always") {
      headerAlpha = 0.88;
    } else if (style.songHeaderMode === "intro") {
      const firstVocalMs =
        stanzas.length > 0 && stanzas[0].lines.length > 0 ? stanzas[0].lines[0].startMs : 6000;
      const hideAt = Math.min(Math.max(4600, firstVocalMs - 300), 8500);
      if (timeMs < hideAt) {
        const fadeIn = Math.min(1, timeMs / 500);
        const fadeOut = timeMs > hideAt - 900 ? Math.max(0, (hideAt - timeMs) / 900) : 1;
        headerAlpha = fadeIn * fadeOut;
      }
    }

    if (headerAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = headerAlpha;
      const topY = isVertical || isPortrait ? safe.y + 8 * scale : Math.max(40 * scale, safe.y * 0.62);
      ctx.textBaseline = "top";
      if (style.songHeaderMode === "intro") {
        ctx.textAlign = "center";
        ctx.font = `700 ${Math.round(30 * scale)}px "${style.fontFamily}", "Inter", sans-serif`;
        ctx.fillStyle = "#F8FAFC";
        ctx.fillText(songTitle || "Untitled Track", safe.centerX, topY, safe.width);
        if (songArtist) {
          ctx.font = `500 ${Math.round(19 * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = ambientAccent;
          ctx.fillText(songArtist, safe.centerX, topY + 40 * scale, safe.width);
        }
      } else {
        ctx.textAlign = "left";
        ctx.font = `600 ${Math.round(24 * scale)}px "${style.fontFamily}", "Inter", sans-serif`;
        ctx.fillStyle = "rgba(248,250,252,0.92)";
        ctx.fillText(songTitle || "Untitled Track", safe.x, topY, safe.width);
        if (songArtist) {
          ctx.font = `400 ${Math.round(16 * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = "rgba(161,161,170,0.9)";
          ctx.fillText(songArtist, safe.x, topY + 32 * scale, safe.width);
        }
      }
      ctx.restore();
    }
  }

  // 6. BRANDED INTRO CARD
  if (inIntroCard && branding) {
    const p = timeMs / introDurMs;
    const fadeIn = Math.min(1, p * 4.5);
    const fadeOut = p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1;
    const alpha = fadeIn * fadeOut;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(13, 15, 21, 0.72)";
    ctx.fillRect(0, 0, width, height);

    let yCursor = safe.centerY - (logoImage ? 68 : 26) * scale;
    if (logoImage && logoImage.complete && logoImage.naturalWidth > 0) {
      const lSize = 84 * scale;
      ctx.drawImage(logoImage, safe.centerX - lSize / 2, yCursor - lSize / 2, lSize, lSize);
      yCursor += 74 * scale;
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.round(58 * scale)}px "${branding.brandFont || style.fontFamily}", "Inter", sans-serif`;
    ctx.fillStyle = "#F8FAFC";
    ctx.fillText(
      branding.introTitle || songTitle || "Untitled Track",
      safe.centerX,
      yCursor,
      safe.width * 0.94
    );
    yCursor += 56 * scale;

    if (songArtist) {
      ctx.font = `500 ${Math.round(28 * scale)}px "Inter", sans-serif`;
      ctx.fillStyle = branding.brandColor || ambientAccent;
      ctx.fillText(songArtist, safe.centerX, yCursor, safe.width * 0.9);
      yCursor += 44 * scale;
    }

    ctx.font = `500 ${Math.round(20 * scale)}px "Inter", sans-serif`;
    ctx.fillStyle = "rgba(161, 161, 170, 0.95)";
    ctx.fillText(
      branding.introSubtitle || branding.channelName || "Official Karaoke Version",
      safe.centerX,
      yCursor,
      safe.width * 0.9
    );
    ctx.restore();
  }

  // 7. BRANDED OUTRO CARD (Credits + Subscribe CTA)
  if (inOutroCard && branding) {
    const outroStart = durationMs - outroDurMs;
    const p = (timeMs - outroStart) / outroDurMs;
    const fadeIn = Math.min(1, p * 4);
    ctx.save();
    ctx.globalAlpha = fadeIn;
    ctx.fillStyle = "rgba(13, 15, 21, 0.78)";
    ctx.fillRect(0, 0, width, height);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let yCursor = safe.centerY - 46 * scale;

    ctx.font = `700 ${Math.round(48 * scale)}px "${branding.brandFont || style.fontFamily}", "Inter", sans-serif`;
    ctx.fillStyle = "#F8FAFC";
    ctx.fillText(
      branding.outroTitle || "Thanks for singing along",
      safe.centerX,
      yCursor,
      safe.width * 0.92
    );
    yCursor += 52 * scale;

    if (branding.outroCredits) {
      ctx.font = `400 ${Math.round(22 * scale)}px "Inter", sans-serif`;
      ctx.fillStyle = "#A1A1AA";
      ctx.fillText(branding.outroCredits, safe.centerX, yCursor, safe.width * 0.9);
      yCursor += 60 * scale;
    }

    if (branding.showSubscribeCta) {
      const pulse = 1 + 0.04 * Math.sin(tSec * 5.2);
      const pillW = Math.min(safe.width * 0.72, 290 * scale);
      const pillH = 54 * scale;
      ctx.save();
      ctx.translate(safe.centerX, yCursor);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = branding.brandColor || "#8B5CF6";
      ctx.beginPath();
      ctx.roundRect(-pillW / 2, -pillH / 2, pillW, pillH, 12 * scale);
      ctx.fill();
      ctx.font = `700 ${Math.round(20 * scale)}px "Inter", sans-serif`;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(`Subscribe · ${branding.channelName || "Channel"}`, 0, 1 * scale, pillW - 24 * scale);
      ctx.restore();
    }
    ctx.restore();
  }

  // 8. INTERLUDE & LYRICS (hidden during intro/outro cards or muted lyrics track)
  if (!inIntroCard && !inOutroCard && showLyrics) {
    const minGapMs = Math.max(2000, style.interludeThresholdSec * 1000);
    const effectiveCountdownSec = Math.max(5, Math.round(style.countdownSeconds || 5));
    const countdownWindowMs = style.showCountdown ? effectiveCountdownSec * 1000 : 0;
    let activeInterlude: {
      startMs: number;
      endMs: number;
      exitMs: number;
      nextStanza: LyricStanza | null;
    } | null = null;

    if (style.showInterlude && stanzas.length > 0) {
      for (let i = 0; i < stanzas.length - 1; i++) {
        const endA = getStanzaTiming(stanzas[i]).endMs;
        const startB = getStanzaTiming(stanzas[i + 1]).startMs;
        const win = getInterludeWindow(
          endA,
          startB,
          minGapMs,
          style.showCountdown,
          effectiveCountdownSec
        );
        if (win && timeMs >= win.startMs && timeMs < win.endMs) {
          activeInterlude = {
            startMs: win.startMs,
            endMs: startB,
            exitMs: win.endMs,
            nextStanza: stanzas[i + 1],
          };
          break;
        }
      }
    }

    if (activeInterlude) {
      const { startMs, endMs, exitMs, nextStanza } = activeInterlude;
      const totalGap = Math.max(1000, endMs - startMs);
      const progress = Math.max(0, Math.min(1, (timeMs - startMs) / totalGap));
      const remainingSec = Math.max(0, (endMs - timeMs) / 1000);
      const fadeIn = Math.min(1, (timeMs - startMs) / 420);
      const fadeOutDur = Math.min(550, Math.max(220, (exitMs - startMs) * 0.25));
      const fadeOutStart = exitMs - fadeOutDur;
      const fadeOut =
        timeMs > fadeOutStart
          ? Math.max(0, (exitMs - timeMs) / fadeOutDur)
          : 1;
      const alpha = Math.max(0, Math.min(1, fadeIn * fadeOut));
      const nextResolved = nextStanza ? resolveStanzaStyle(nextStanza, style) : null;
      const interludeAccent = nextResolved?.activeColor || ambientAccent;
      const centerY = safe.centerY - vizReservedH * 0.25;

      ctx.save();
      ctx.globalAlpha = alpha;

      const pulseBars = 9;
      const barGap = 14 * scale;
      const barsStartX = safe.centerX - ((pulseBars - 1) * barGap) / 2;
      for (let i = 0; i < pulseBars; i++) {
        const wave = 0.45 + 0.55 * Math.sin(tSec * 5.2 - i * 0.65);
        const bh = (12 + wave * 34 + audioEnergy * 24) * scale;
        ctx.fillStyle = interludeAccent;
        ctx.globalAlpha = alpha * (0.48 + wave * 0.5);
        ctx.beginPath();
        ctx.roundRect(
          barsStartX + i * barGap - 3 * scale,
          centerY - 68 * scale - bh / 2,
          6 * scale,
          bh,
          3 * scale
        );
        ctx.fill();
      }

      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 ${Math.round((isVertical ? 34 : 38) * scale)}px "Outfit", "Inter", sans-serif`;
      ctx.fillStyle = "#F8FAFC";
      ctx.fillText(
        style.interludeLabel || "Instrumental Interlude",
        safe.centerX,
        centerY - 8 * scale,
        safe.width * 0.94
      );

      const barW = Math.min(safe.width * 0.68, 520 * scale);
      const barH = 6 * scale;
      const barX = safe.centerX - barW / 2;
      const barY = centerY + 34 * scale;
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, barH, barH / 2);
      ctx.fill();
      ctx.fillStyle = interludeAccent;
      ctx.beginPath();
      ctx.roundRect(barX, barY, Math.max(barH, barW * progress), barH, barH / 2);
      ctx.fill();

      ctx.font = `500 ${Math.round(20 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = interludeAccent;
      ctx.fillText(`Next entry in ${remainingSec.toFixed(1)}s`, safe.centerX, barY + 36 * scale);

      if (nextStanza && nextStanza.lines[0]) {
        const nextHint = nextStanza.lines[0].text;
        ctx.font = `500 ${Math.round(24 * scale)}px "${nextResolved?.fontFamily || style.fontFamily}", "Inter", sans-serif`;
        ctx.fillStyle = "rgba(248,250,252,0.72)";
        ctx.fillText(nextHint, safe.centerX, barY + 84 * scale, safe.width * 0.92);
      }
      ctx.restore();
    } else if (stanzas.length > 0) {
      // Split stanzas into interlude-bounded continuous scrolling segments.
      // Within a segment, EVERY line flows continuously upward on one smooth reel.
      const segments: Array<{
        stanzas: Array<{ stanza: LyricStanza; stanzaIdx: number }>;
        startMs: number;
        endMs: number;
        gapBeforeMs: number;
        hasInterludeBefore: boolean;
      }> = [];

      for (let i = 0; i < stanzas.length; i++) {
        const s = stanzas[i];
        if (!s || s.lines.length === 0) continue;
        const st = getStanzaTiming(s);
        const prevSeg = segments[segments.length - 1];
        if (!prevSeg) {
          segments.push({
            stanzas: [{ stanza: s, stanzaIdx: i }],
            startMs: st.startMs,
            endMs: st.endMs,
            gapBeforeMs: st.startMs,
            hasInterludeBefore: false,
          });
        } else {
          const gap = Math.max(0, st.startMs - prevSeg.endMs);
          if (style.showInterlude && gap >= minGapMs) {
            segments.push({
              stanzas: [{ stanza: s, stanzaIdx: i }],
              startMs: st.startMs,
              endMs: st.endMs,
              gapBeforeMs: gap,
              hasInterludeBefore: true,
            });
          } else {
            prevSeg.stanzas.push({ stanza: s, stanzaIdx: i });
            prevSeg.endMs = Math.max(prevSeg.endMs, st.endMs);
          }
        }
      }

      if (segments.length > 0) {
        // Choose the active continuous segment for current playback time
        let segIdx = segments.length - 1;
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          const nextSeg = segments[i + 1];
          if (!nextSeg) {
            segIdx = i;
            break;
          }
          const switchToNextAt = nextSeg.startMs - countdownWindowMs;
          if (timeMs < switchToNextAt) {
            segIdx = i;
            break;
          }
        }
        const activeSeg = segments[segIdx];

        const topReserve = (style.showCountdown ? 96 : 46) * scale;
        const bottomReserve = vizReservedH + 24 * scale;
        const maxBlockW = safe.width * 0.94;
        const availableH = Math.max(240 * scale, safe.height - topReserve - bottomReserve);
        const letterSpacingPx = (style.letterSpacing || 0) * scale;

        const preferredFontPx = Math.round(
          style.fontSize * scale * (isVertical ? 0.88 : isPortrait ? 0.84 : isSquare ? 0.82 : 0.94)
        );
        const minReadablePx = Math.round(28 * scale);
        const useAutoFit = style.autoFitSafeZone || isVertical || isPortrait || isSquare;

        // Pick a uniform font size so every line in this segment stays steady as it scrolls
        let baseFontPx = Math.max(minReadablePx, preferredFontPx);
        const buildReel = (fontPx: number) => {
          const lineH = fontPx * style.lineSpacing;
          const stanzaGapPx = Math.min(
            Math.max(fontPx * 0.42, (style.stanzaGap || 48) * scale * 0.65),
            lineH * 0.95
          );
          const entries: Array<{
            stanza: LyricStanza;
            stanzaIdx: number;
            line: LyricLine;
            resolved: ResolvedStanzaStyle;
            rows: WrappedLine[];
            height: number;
            reelY: number;
            centerY: number;
          }> = [];
          let cursorY = 0;
          let maxW = 0;

          for (let si = 0; si < activeSeg.stanzas.length; si++) {
            const { stanza, stanzaIdx } = activeSeg.stanzas[si];
            if (si > 0) cursorY += stanzaGapPx;
            for (const line of stanza.lines) {
              const resolved = resolveLineStyle(stanza, line, style);
              ctx.font = `${style.fontWeight} ${fontPx}px "${resolved.fontFamily}", "Inter", sans-serif`;
              const rows = wrapLyricLine(ctx, line, maxBlockW, letterSpacingPx);
              for (const r of rows) {
                if (r.totalWidth > maxW) maxW = r.totalWidth;
              }
              const h = Math.max(1, rows.length) * lineH;
              entries.push({
                stanza,
                stanzaIdx,
                line,
                resolved,
                rows,
                height: h,
                reelY: cursorY,
                centerY: cursorY + h / 2,
              });
              cursorY += h;
            }
          }
          return { entries, lineH, stanzaGapPx, maxW, totalH: cursorY };
        };

        let reel = buildReel(baseFontPx);
        if (useAutoFit) {
          while (baseFontPx > minReadablePx && (reel.maxW > maxBlockW || reel.lineH * 3.4 > availableH)) {
            baseFontPx = Math.max(minReadablePx, Math.round(baseFontPx - Math.max(2, baseFontPx * 0.06)));
            reel = buildReel(baseFontPx);
          }
        }

        if (reel.entries.length > 0) {
          const baseAnchorX =
            style.align === "center" ? safe.centerX : safe.x + safe.width * 0.03;
          const anchorX = Math.max(
            safe.x + (style.align === "center" ? reel.maxW * 0.15 : 0),
            Math.min(
              safe.x + safe.width - (style.align === "center" ? reel.maxW * 0.15 : 40 * scale),
              baseAnchorX + ((style.horizontalOffset || 0) / 100) * safe.width
            )
          );

          const safeMinTop = safe.y + topReserve;
          const safeMaxBottom = safe.y + safe.height - bottomReserve;

          // Position the active singing line slightly above vertical center
          // so 1-2 sung lines drift up above and 3-4 upcoming lines glide up from below
          let baseAnchorY = safeMinTop + availableH * 0.36;
          if (style.positionPreset === "top") {
            baseAnchorY = safeMinTop + reel.lineH * 1.15;
          } else if (style.positionPreset === "bottom") {
            baseAnchorY = safeMaxBottom - reel.lineH * 1.65;
          } else if (style.positionPreset === "lower_third") {
            baseAnchorY = safe.y + safe.height * 0.66;
          }
          const readingAnchorY = Math.max(
            safeMinTop + reel.lineH * 0.55,
            Math.min(
              safeMaxBottom - reel.lineH * 0.65,
              baseAnchorY + (style.verticalOffset / 100) * (safe.height * 0.38)
            )
          );

          // Continuous upward scroll position (smooth steady drift + soft ease across every line)
          const firstEntry = reel.entries[0];
          const lastEntry = reel.entries[reel.entries.length - 1];
          let scrollReelY = firstEntry.centerY;

          if (timeMs < firstEntry.line.startMs) {
            // Gently glide in during the lead-in countdown
            const leadWindow = Math.max(1000, countdownWindowMs);
            const preT = Math.max(0, Math.min(1, (firstEntry.line.startMs - timeMs) / leadWindow));
            scrollReelY = firstEntry.centerY - preT * reel.lineH * 0.25;
          } else if (timeMs >= lastEntry.line.startMs) {
            // Keep drifting smoothly upward after the final line finishes so it fades out naturally
            const sinceLastStart = timeMs - lastEntry.line.startMs;
            const lastDur = Math.max(800, lastEntry.line.endMs - lastEntry.line.startMs);
            const tailSec = Math.max(0, (timeMs - lastEntry.line.endMs) / 1000);
            const withinDrift = Math.min(1, sinceLastStart / lastDur) * reel.lineH * 0.45;
            const afterDrift = Math.min(2.6, tailSec * 0.52) * reel.lineH;
            scrollReelY = lastEntry.centerY + withinDrift + afterDrift;
          } else {
            // Find the current line spanning timeMs
            let currIdx = 0;
            for (let i = 0; i < reel.entries.length - 1; i++) {
              if (timeMs >= reel.entries[i].line.startMs && timeMs < reel.entries[i + 1].line.startMs) {
                currIdx = i;
                break;
              }
            }
            const curr = reel.entries[currIdx];
            const next = reel.entries[currIdx + 1];
            const span = Math.max(1, next.line.startMs - curr.line.startMs);
            const rawT = Math.max(0, Math.min(1, (timeMs - curr.line.startMs) / span));
            // Blend steady linear drift with gentle ease-in-out so text keeps flowing upward continuously
            const smoothT = rawT * 0.68 + easeInOutCubic(rawT) * 0.32;
            scrollReelY = curr.centerY + (next.centerY - curr.centerY) * smoothT;
          }

          // Fade in the whole segment gently when appearing after an interlude or intro
          const segFadeInStart = activeSeg.hasInterludeBefore
            ? activeSeg.startMs - countdownWindowMs
            : Math.max(0, activeSeg.startMs - countdownWindowMs - 500);
          const segEnterAlpha =
            timeMs < activeSeg.startMs
              ? Math.max(0, Math.min(1, (timeMs - segFadeInStart) / 650))
              : 1;

          // Record editor bounding box around visible scrolling area
          const boxPadX = 28 * scale;
          const boxPadY = 18 * scale;
          const boxX =
            style.align === "center"
              ? anchorX - reel.maxW / 2 - boxPadX
              : anchorX - boxPadX;
          const boxW = reel.maxW + boxPadX * 2;
          bounds.lyrics = {
            x: Math.max(safe.x - 24 * scale, boxX),
            y: safeMinTop - boxPadY * 0.5,
            w: Math.min(safe.width + 48 * scale, boxW),
            h: Math.max(reel.lineH * 3, safeMaxBottom - safeMinTop) + boxPadY,
          };

          // Optional dark container behind scrolling lyrics
          if (style.textContainerEnabled && bounds.lyrics) {
            ctx.save();
            ctx.globalAlpha = Math.max(0.08, Math.min(0.95, style.textContainerOpacity ?? 0.55));
            ctx.fillStyle = style.textContainerColor || "#0D0F15";
            ctx.beginPath();
            ctx.roundRect(
              bounds.lyrics.x,
              bounds.lyrics.y,
              bounds.lyrics.w,
              bounds.lyrics.h,
              (style.textContainerRadius ?? 16) * scale
            );
            ctx.fill();
            ctx.restore();
          }

          // 5-to-1 Countdown before first line of the song or right after an interlude
          if (style.showCountdown) {
            const msUntilStart = activeSeg.startMs - timeMs;
            const maxCountdownMs =
              segIdx > 0
                ? Math.min(countdownWindowMs, Math.max(0, activeSeg.gapBeforeMs - 200))
                : Math.min(countdownWindowMs, activeSeg.startMs);
            if (activeSeg.gapBeforeMs >= 2400 && msUntilStart > 0 && msUntilStart <= maxCountdownMs) {
              const firstTopScreenY = readingAnchorY + (firstEntry.reelY - scrollReelY);
              drawCountdown(
                ctx,
                anchorX,
                Math.max(safe.y + 44 * scale, firstTopScreenY - 34 * scale),
                msUntilStart,
                Math.min(effectiveCountdownSec, Math.ceil(maxCountdownMs / 1000)),
                scale,
                style.align,
                firstEntry.resolved.activeColor,
                firstEntry.resolved.inactiveColor
              );
            }
          }

          // Determine which entry is actively singing or immediately next
          const activeEntryIdx = reel.entries.findIndex(
            (e) => timeMs >= e.line.startMs && timeMs <= e.line.endMs
          );
          const nextEntryIdx = reel.entries.findIndex((e) => timeMs < e.line.startMs);

          const drawReelRow = (
            row: WrappedLine,
            line: LyricLine,
            xAnchor: number,
            yTop: number,
            fSize: number,
            alpha: number,
            isActiveLine: boolean,
            isSungLine: boolean,
            isNextLine: boolean,
            resolved: ResolvedStanzaStyle
          ) => {
            if (alpha <= 0.015) return;
            ctx.save();
            ctx.globalAlpha = alpha * Math.max(0.05, Math.min(1, style.opacity ?? 1));
            const weight = isActiveLine
              ? style.fontWeight
              : Math.max(400, style.fontWeight - (isNextLine || isSungLine ? 0 : 100));
            ctx.font = `${weight} ${fSize}px "${resolved.fontFamily}", "Inter", sans-serif`;
            setCanvasLetterSpacing(ctx, letterSpacingPx);
            ctx.textBaseline = "middle";
            ctx.textAlign = "left";

            const drawX =
              style.align === "center" ? xAnchor - row.totalWidth / 2 : xAnchor;
            const drawY = yTop + (fSize * style.lineSpacing) / 2;

            const strokeW = Math.max(
              0,
              style.outlineWidth * scale * (isActiveLine ? 1 : isSungLine || isNextLine ? 0.85 : 0.65)
            );

            ctx.shadowColor = style.shadowColor || "rgba(0,0,0,0.68)";
            ctx.shadowBlur = Math.max(0, (style.shadowBlur ?? 14) * scale * (isActiveLine ? 1 : 0.7));
            ctx.shadowOffsetY = (style.shadowOffsetY ?? 3) * scale;

            if (strokeW > 0.2) {
              ctx.lineJoin = "round";
              ctx.miterLimit = 2;
              ctx.lineWidth = strokeW * 2;
              ctx.strokeStyle = style.outlineColor;
              drawTextWithSpacing(ctx, row.text, drawX, drawY, letterSpacingPx, true);
            }

            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;

            const makeHighlightFill = () => {
              if (style.highlightMode === "gradient" || style.useGradientText) {
                const g = ctx.createLinearGradient(
                  drawX,
                  drawY,
                  drawX + Math.max(10, row.totalWidth),
                  drawY
                );
                g.addColorStop(0, resolved.activeColor);
                g.addColorStop(1, style.secondaryHighlightColor || "#34D399");
                return g;
              }
              return resolved.activeColor;
            };

            const completedCol = resolved.hasExplicitRole
              ? resolved.activeColor
              : style.completedColor || resolved.activeColor;

            // Unsung lines clearly show singer color when assigned, keeping the singer prepared
            const upcomingFill = resolved.hasExplicitRole
              ? resolved.activeColor
              : isNextLine
              ? resolved.inactiveColor
              : style.nextStanzaColor || resolved.inactiveColor;

            if (isSungLine) {
              ctx.fillStyle = completedCol;
              drawTextWithSpacing(ctx, row.text, drawX, drawY, letterSpacingPx, false);
            } else if (isActiveLine) {
              ctx.fillStyle = resolved.inactiveColor;
              drawTextWithSpacing(ctx, row.text, drawX, drawY, letterSpacingPx, false);
            } else {
              ctx.fillStyle = upcomingFill;
              drawTextWithSpacing(ctx, row.text, drawX, drawY, letterSpacingPx, false);
            }

            if (isActiveLine && !isSungLine) {
              let clipW = 0;
              let activeWord: WrappedLine["words"][number] | null = null;
              let activeWordProgress = 0;
              for (const w of row.words) {
                if (timeMs >= w.endMs) {
                  clipW = w.xOffset + w.width;
                } else if (timeMs > w.startMs) {
                  const p = (timeMs - w.startMs) / Math.max(1, w.endMs - w.startMs);
                  clipW = w.xOffset + w.width * p;
                  activeWord = w;
                  activeWordProgress = p;
                  break;
                } else {
                  break;
                }
              }

              if (style.highlightMode === "line" || style.highlightMode === "dual") {
                ctx.save();
                if (style.glowStrength > 0) {
                  ctx.shadowColor = resolved.activeColor;
                  ctx.shadowBlur = style.glowStrength * scale;
                }
                ctx.fillStyle = makeHighlightFill();
                drawTextWithSpacing(ctx, row.text, drawX, drawY, letterSpacingPx, false);
                ctx.restore();
              } else if (style.highlightMode === "word") {
                ctx.save();
                if (style.glowStrength > 0) {
                  ctx.shadowColor = resolved.activeColor;
                  ctx.shadowBlur = style.glowStrength * scale;
                }
                ctx.fillStyle = makeHighlightFill();
                for (const w of row.words) {
                  if (timeMs >= w.startMs) {
                    drawTextWithSpacing(
                      ctx,
                      w.text,
                      drawX + w.xOffset,
                      drawY,
                      letterSpacingPx,
                      false
                    );
                  }
                }
                ctx.restore();
              } else if (style.highlightMode === "scale") {
                ctx.save();
                for (const w of row.words) {
                  if (timeMs >= w.endMs) {
                    ctx.fillStyle = makeHighlightFill();
                    drawTextWithSpacing(
                      ctx,
                      w.text,
                      drawX + w.xOffset,
                      drawY,
                      letterSpacingPx,
                      false
                    );
                  } else if (timeMs >= w.startMs) {
                    const p = (timeMs - w.startMs) / Math.max(1, w.endMs - w.startMs);
                    const pop = 1 + 0.14 * Math.sin(Math.min(1, p) * Math.PI);
                    const wx = drawX + w.xOffset + w.width / 2;
                    ctx.save();
                    ctx.translate(wx, drawY);
                    ctx.scale(pop, pop);
                    if (style.glowStrength > 0) {
                      ctx.shadowColor = resolved.activeColor;
                      ctx.shadowBlur = style.glowStrength * scale;
                    }
                    ctx.fillStyle = makeHighlightFill();
                    drawTextWithSpacing(ctx, w.text, -w.width / 2, 0, letterSpacingPx, false);
                    ctx.restore();
                  }
                }
                ctx.restore();
              } else if (style.highlightMode === "fade") {
                ctx.save();
                for (const w of row.words) {
                  if (timeMs >= w.startMs) {
                    const p = Math.min(
                      1,
                      (timeMs - w.startMs) / Math.max(120, (w.endMs - w.startMs) * 0.85)
                    );
                    ctx.globalAlpha = alpha * Math.max(0.05, style.opacity) * p;
                    ctx.fillStyle = makeHighlightFill();
                    drawTextWithSpacing(
                      ctx,
                      w.text,
                      drawX + w.xOffset,
                      drawY,
                      letterSpacingPx,
                      false
                    );
                  }
                }
                ctx.restore();
              } else {
                // sweep, bounce, underline, gradient, neon
                if (clipW > 0.5) {
                  ctx.save();
                  ctx.beginPath();
                  ctx.rect(
                    drawX - 12 * scale,
                    yTop - 16 * scale,
                    clipW + 12 * scale,
                    fSize * style.lineSpacing + 32 * scale
                  );
                  ctx.clip();
                  if (style.highlightMode === "neon" || style.glowStrength > 0) {
                    ctx.shadowColor = resolved.activeColor;
                    ctx.shadowBlur =
                      (style.highlightMode === "neon"
                        ? Math.max(24, style.glowStrength * 1.6)
                        : style.glowStrength) * scale;
                  }
                  ctx.fillStyle = makeHighlightFill();
                  drawTextWithSpacing(ctx, row.text, drawX, drawY, letterSpacingPx, false);
                  ctx.restore();
                }

                if (style.highlightMode === "underline") {
                  const uY = drawY + fSize * 0.56;
                  ctx.save();
                  ctx.fillStyle = "rgba(255,255,255,0.18)";
                  ctx.beginPath();
                  ctx.roundRect(drawX, uY, row.totalWidth, 4 * scale, 2 * scale);
                  ctx.fill();
                  ctx.fillStyle = makeHighlightFill();
                  ctx.beginPath();
                  ctx.roundRect(drawX, uY, Math.max(4 * scale, clipW), 4 * scale, 2 * scale);
                  ctx.fill();
                  ctx.restore();
                }

                if (style.highlightMode === "bounce" && activeWord) {
                  const bx = drawX + activeWord.xOffset + activeWord.width * activeWordProgress;
                  const bounceH = Math.sin(activeWordProgress * Math.PI) * 18 * scale;
                  const by = drawY - fSize * 0.62 - bounceH;
                  ctx.save();
                  ctx.fillStyle = resolved.activeColor;
                  ctx.shadowColor = resolved.activeColor;
                  ctx.shadowBlur = 12 * scale;
                  ctx.beginPath();
                  ctx.arc(bx, by, 6.5 * scale, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.restore();
                }
              }
            }
            ctx.restore();
          };

          // Spatial fade bands keep top & bottom exits buttery smooth
          const topHardY = safe.y - reel.lineH * 0.25;
          const topFadeEndY = safe.y + Math.max(120 * scale, reel.lineH * 1.9);
          const bottomFadeStartY = safeMaxBottom - Math.max(100 * scale, reel.lineH * 1.4);
          const bottomHardY = safeMaxBottom + reel.lineH * 0.35;

          for (let ei = 0; ei < reel.entries.length; ei++) {
            const entry = reel.entries[ei];
            const entryTopY = readingAnchorY + (entry.reelY - scrollReelY);
            const entryBottomY = entryTopY + entry.height;

            // Skip lines fully outside visible viewport
            if (entryBottomY < topHardY || entryTopY > bottomHardY) continue;

            const isActiveLine = ei === activeEntryIdx;
            const isSungLine = timeMs > entry.line.endMs;
            const isNextLine =
              activeEntryIdx >= 0
                ? ei === activeEntryIdx + 1
                : ei === nextEntryIdx;

            let timeAlpha = 1;
            if (isActiveLine) {
              timeAlpha = 1;
            } else if (isSungLine) {
              // Stay clearly visible for ~1.4s after finishing, then slowly dissolve over the next ~3.6s
              const secSinceEnd = (timeMs - entry.line.endMs) / 1000;
              if (secSinceEnd <= 1.4) {
                timeAlpha = 0.88 - (secSinceEnd / 1.4) * 0.14;
              } else {
                const fadeT = Math.min(1, (secSinceEnd - 1.4) / 3.6);
                timeAlpha = 0.74 * (1 - Math.pow(fadeT, 1.3));
              }
            } else {
              // Upcoming lines gently increase brightness as they climb toward the reading spot
              const distBelow = Math.max(0, entryTopY + entry.height / 2 - readingAnchorY);
              const proximity = Math.max(0, 1 - distBelow / (availableH * 0.82));
              timeAlpha = isNextLine
                ? Math.max(0.76, 0.56 + proximity * 0.3)
                : Math.max(0.24, 0.32 + proximity * 0.42);
            }

            let yRow = entryTopY;
            for (const r of entry.rows) {
              const rowCenterY = yRow + reel.lineH / 2;
              let spatialAlpha = 1;
              if (rowCenterY < topFadeEndY) {
                spatialAlpha = Math.max(
                  0,
                  Math.min(1, (rowCenterY - topHardY) / Math.max(1, topFadeEndY - topHardY))
                );
              } else if (rowCenterY > bottomFadeStartY) {
                spatialAlpha = Math.max(
                  0,
                  Math.min(
                    1,
                    (bottomHardY - rowCenterY) / Math.max(1, bottomHardY - bottomFadeStartY)
                  )
                );
              }

              const finalAlpha = segEnterAlpha * timeAlpha * spatialAlpha;
              if (finalAlpha > 0.015) {
                drawReelRow(
                  r,
                  entry.line,
                  anchorX,
                  yRow,
                  baseFontPx,
                  finalAlpha,
                  isActiveLine,
                  isSungLine,
                  isNextLine,
                  entry.resolved
                );
              }
              yRow += reel.lineH;
            }
          }
        }
      }
    }
  }

  // 9. CUSTOM TEXT OVERLAYS
  if (showOverlays && overlays.length > 0) {
    for (const ov of overlays) {
      if (timeMs < ov.startMs || timeMs > ov.endMs) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, ov.opacity));
      const fSize = Math.round(ov.fontSize * scale);
      ctx.font = `${ov.fontWeight} ${fSize}px "${ov.fontFamily}", "Inter", sans-serif`;
      const cx = (ov.xPercent / 100) * width;
      const cy = (ov.yPercent / 100) * height;
      const textW = ctx.measureText(ov.text).width;
      const padX = 16 * scale;
      const padY = 10 * scale;
      const box = {
        x: cx - textW / 2 - padX,
        y: cy - fSize * 0.65 - padY,
        w: textW + padX * 2,
        h: fSize * 1.3 + padY * 2,
      };
      bounds.overlays[ov.id] = box;

      if (ov.backgroundBox) {
        ctx.fillStyle = ov.boxColor || "rgba(13,15,21,0.75)";
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, box.w, box.h, 8 * scale);
        ctx.fill();
      }
      ctx.fillStyle = ov.color || "#F8FAFC";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ov.text, cx, cy);
      ctx.restore();
    }
  }

  // 10. BRANDING WATERMARK / LOGO
  if (showWatermark && branding && (branding.watermarkText || (logoImage && logoImage.complete && logoImage.naturalWidth > 0))) {
    const showNow =
      branding.watermarkAlwaysOn ||
      (timeMs > 2000 && (durationMs === 0 || timeMs < durationMs - 2000));
    if (showNow) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, branding.watermarkOpacity ?? 0.72));
      const wScale = (branding.watermarkScale ?? 1) * scale;
      const padX = Math.max(24 * scale, width * 0.035);
      const padY = Math.max(22 * scale, height * 0.035);
      const text = branding.watermarkText || "";
      ctx.font = `600 ${Math.round(18 * wScale)}px "Inter", sans-serif`;
      const textW = text ? ctx.measureText(text).width : 0;
      const hasLogo = Boolean(logoImage && logoImage.complete && logoImage.naturalWidth > 0);
      const logoSize = hasLogo ? 28 * wScale : 0;
      const gap = hasLogo && text ? 8 * wScale : 0;
      const totalW = logoSize + gap + textW;
      const totalH = Math.max(logoSize, 24 * wScale);

      const pos = branding.watermarkPosition;
      const x = pos.includes("right") ? width - padX - totalW : padX;
      const y = pos.includes("bottom") ? height - padY - totalH : padY;
      bounds.watermark = { x: x - 6 * scale, y: y - 4 * scale, w: totalW + 12 * scale, h: totalH + 8 * scale };

      if (hasLogo && logoImage) {
        ctx.drawImage(logoImage, x, y + (totalH - logoSize) / 2, logoSize, logoSize);
      }
      if (text) {
        ctx.fillStyle = "#F8FAFC";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(text, x + logoSize + gap, y + totalH / 2);
      }
      ctx.restore();
    }
  }

  // 11. Subtle Film Grain Overlay
  if ((style.filmGrain ?? 0) > 0.01) {
    const gc = getGrainCanvas();
    if (gc) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.45, style.filmGrain);
      const pat = ctx.createPattern(gc, "repeat");
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }
  }

  // 12. Subtle bottom progress hairline
  if (durationMs > 0) {
    const progress = Math.max(0, Math.min(1, timeMs / durationMs));
    const barH = Math.max(2, Math.round(4 * scale));
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(0, height - barH, width, barH);
    ctx.fillStyle = ambientAccent;
    ctx.fillRect(0, height - barH, width * progress, barH);
  }

  // 13. PREVIEW-ONLY OVERLAYS (Safe-area guides, alignment guides, bounding boxes)
  if (drawSafeGuides && (isVertical || isPortrait || isSquare)) {
    ctx.save();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.55)";
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.setLineDash([8 * scale, 6 * scale]);
    ctx.strokeRect(safe.x, safe.y, safe.width, safe.height);
    ctx.setLineDash([]);

    ctx.font = `500 ${Math.round(13 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = "rgba(251, 191, 36, 0.88)";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    const lbl = isVertical
      ? "Reels / Shorts Safe Area"
      : isPortrait
      ? "Portrait 4:5 Safe Area"
      : "Square 1:1 Safe Area";
    ctx.fillText(lbl, safe.x + 6 * scale, safe.y - 6 * scale);
    ctx.restore();
  }

  if (showCenterSnapX) {
    ctx.save();
    ctx.strokeStyle = "rgba(167, 139, 250, 0.8)";
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.setLineDash([6 * scale, 5 * scale]);
    ctx.beginPath();
    ctx.moveTo(safe.centerX, 0);
    ctx.lineTo(safe.centerX, height);
    ctx.stroke();
    ctx.restore();
  }

  if (showCenterSnapY) {
    ctx.save();
    ctx.strokeStyle = "rgba(167, 139, 250, 0.8)";
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.setLineDash([6 * scale, 5 * scale]);
    ctx.beginPath();
    ctx.moveTo(0, safe.centerY);
    ctx.lineTo(width, safe.centerY);
    ctx.stroke();
    ctx.restore();
  }

  if (selectedElement && (drawSafeGuides || showCenterSnapX || showCenterSnapY)) {
    const activeBox =
      selectedElement === "lyrics"
        ? bounds.lyrics
        : selectedElement === "watermark"
        ? bounds.watermark
        : selectedElement === "overlay" && selectedOverlayId
        ? bounds.overlays[selectedOverlayId]
        : null;

    if (activeBox) {
      ctx.save();
      ctx.strokeStyle = "#A78BFA";
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.strokeRect(activeBox.x, activeBox.y, activeBox.w, activeBox.h);
      const hs = 7 * scale;
      ctx.fillStyle = "#F8FAFC";
      ctx.strokeStyle = "#8B5CF6";
      const corners = [
        [activeBox.x, activeBox.y],
        [activeBox.x + activeBox.w, activeBox.y],
        [activeBox.x, activeBox.y + activeBox.h],
        [activeBox.x + activeBox.w, activeBox.y + activeBox.h],
      ];
      for (const [cx, cy] of corners) {
        ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
        ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
      }
      ctx.restore();
    }
  }

  ctx.restore();
  return bounds;
}
