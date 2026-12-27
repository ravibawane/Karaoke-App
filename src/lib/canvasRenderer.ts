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

  const measureToken = (str: string) =>
    ctx.measureText(str).width + Math.max(0, str.length - 1) * extraLetterSpacing;
  const spaceW = ctx.measureText(" ").width + extraLetterSpacing;

  const rows: WrappedLine[] = [];
  let current: WrappedLine = { text: "", words: [], totalWidth: 0 };

  for (const tok of tokens) {
    const w = measureToken(tok.text);
    const candidateW = current.words.length === 0 ? w : current.totalWidth + spaceW + w;
    if (current.words.length > 0 && candidateW > maxWidth) {
      rows.push(current);
      current = {
        text: tok.text,
        words: [{ ...tok, xOffset: 0, width: w }],
        totalWidth: w,
      };
    } else {
      const xOffset = current.words.length === 0 ? 0 : current.totalWidth + spaceW;
      current.words.push({ ...tok, xOffset, width: w });
      current.totalWidth = xOffset + w;
      current.text = current.words.map((x) => x.text).join(" ");
    }
  }
  if (current.words.length > 0) rows.push(current);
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
  if (blurPx > 0.2) {
    ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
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
  ctx.drawImage(source, dx, dy, drawW, drawH);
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
  if (Math.abs(spacing) < 0.05) {
    if (stroke) ctx.strokeText(text, x, y);
    else ctx.fillText(text, x, y);
    return;
  }
  let cursor = x;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (stroke) ctx.strokeText(ch, cursor, y);
    else ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + spacing;
  }
}

function drawCountdown4to1(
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
  const count = Math.max(2, Math.min(4, Math.round(totalCountdownSec)));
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
    const countdownWindowMs = Math.max(2000, (style.countdownSeconds || 4) * 1000);
    let activeInterlude: {
      startMs: number;
      endMs: number;
      nextStanza: LyricStanza | null;
    } | null = null;

    if (style.showInterlude && stanzas.length > 0) {
      for (let i = 0; i < stanzas.length - 1; i++) {
        const endA = getStanzaTiming(stanzas[i]).endMs;
        const startB = getStanzaTiming(stanzas[i + 1]).startMs;
        const gap = startB - endA;
        if (gap >= minGapMs && timeMs >= endA + 420 && timeMs < startB - 2800) {
          activeInterlude = { startMs: endA + 420, endMs: startB, nextStanza: stanzas[i + 1] };
          break;
        }
      }
    }

    if (activeInterlude) {
      const { startMs, endMs, nextStanza } = activeInterlude;
      const totalGap = Math.max(1000, endMs - startMs);
      const progress = Math.max(0, Math.min(1, (timeMs - startMs) / totalGap));
      const remainingSec = Math.max(0, (endMs - timeMs) / 1000);
      const fadeIn = Math.min(1, (timeMs - startMs) / 480);
      const fadeOut = timeMs > endMs - 3400 ? Math.max(0, (endMs - 2800 - timeMs) / 600) : 1;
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
        const nextHint = `${nextResolved?.roleLabel ? `${nextResolved.roleLabel} · ` : ""}${nextStanza.lines[0].text}`;
        ctx.font = `500 ${Math.round(24 * scale)}px "${nextResolved?.fontFamily || style.fontFamily}", "Inter", sans-serif`;
        ctx.fillStyle = "rgba(248,250,252,0.72)";
        ctx.fillText(nextHint, safe.centerX, barY + 84 * scale, safe.width * 0.92);
      }
      ctx.restore();
    } else if (stanzas.length > 0 && activeIdx >= 0) {
      const primaryStanza = stanzas[activeIdx];
      const secondaryStanza = activeIdx + 1 < stanzas.length ? stanzas[activeIdx + 1] : null;
      const prevStanza = activeIdx > 0 ? stanzas[activeIdx - 1] : null;

      const primaryStyle = resolveStanzaStyle(primaryStanza, style);
      const secondaryStyle = secondaryStanza
        ? resolveStanzaStyle(secondaryStanza, style)
        : null;

      const pTiming = getStanzaTiming(primaryStanza);
      const transitionMs = Math.max(180, style.animationDurationMs || 520);
      const timeSinceStart = timeMs - pTiming.startMs;

      let entryProgress = 1;
      if (prevStanza) {
        const prevEnd = getStanzaTiming(prevStanza).endMs;
        const gap = Math.max(0, pTiming.startMs - prevEnd);
        const switchAt = prevEnd + Math.min(gap * 0.45, 380);
        entryProgress = Math.max(0, Math.min(1, (timeMs - switchAt) / transitionMs));
      } else if (timeSinceStart < 0) {
        entryProgress = Math.max(
          0,
          Math.min(1, (timeMs - Math.max(0, pTiming.startMs - countdownWindowMs - 600)) / 800)
        );
      }
      const easedEntry = applyEasing(entryProgress, style.animationEasing);

      const topReserve = (style.showCountdown ? 92 : 44) * scale;
      const bottomReserve = vizReservedH + 22 * scale;
      const maxBlockW = safe.width * 0.94;
      const availableH = Math.max(220 * scale, safe.height - topReserve - bottomReserve);
      const stanzaGapPx = Math.min(
        style.stanzaGap * scale,
        availableH * (secondaryStanza ? 0.14 : 0)
      );

      const letterSpacingPx = (style.letterSpacing || 0) * scale;
      const preferredPrimaryPx = Math.round(
        style.fontSize * scale * (isVertical ? 0.92 : isPortrait ? 0.88 : isSquare ? 0.86 : 1)
      );
      const preferredSecondaryPx = Math.round(preferredPrimaryPx * (style.highlightMode === "dual" ? 0.84 : 0.72));
      const minReadablePrimaryPx = Math.round(28 * scale);
      const minReadableSecondaryPx = Math.round(22 * scale);

      const useAutoFit = style.autoFitSafeZone || isVertical || isPortrait || isSquare;
      const primaryMaxH = secondaryStanza
        ? availableH * 0.54 - stanzaGapPx * 0.5
        : availableH * 0.92;
      const secondaryMaxH = availableH * 0.36 - stanzaGapPx * 0.5;

      const primaryFit = fitStanzaToBox(
        ctx,
        primaryStanza,
        primaryStyle.fontFamily,
        style.fontWeight,
        preferredPrimaryPx,
        useAutoFit ? minReadablePrimaryPx : preferredPrimaryPx,
        maxBlockW,
        useAutoFit ? Math.max(90 * scale, primaryMaxH) : availableH * 2,
        style.lineSpacing,
        letterSpacingPx
      );

      const secondaryFit =
        secondaryStanza && secondaryStyle
          ? fitStanzaToBox(
              ctx,
              secondaryStanza,
              secondaryStyle.fontFamily,
              Math.max(400, style.fontWeight - 100),
              useAutoFit
                ? Math.min(preferredSecondaryPx, Math.round(primaryFit.fontSizePx * (style.highlightMode === "dual" ? 0.92 : 0.82)))
                : preferredSecondaryPx,
              useAutoFit ? minReadableSecondaryPx : preferredSecondaryPx,
              maxBlockW,
              useAutoFit ? Math.max(70 * scale, secondaryMaxH) : availableH * 2,
              style.lineSpacing,
              letterSpacingPx
            )
          : null;

      const totalBlockH =
        primaryFit.totalHeight +
        (secondaryFit ? stanzaGapPx + secondaryFit.totalHeight : 0);

      const blockMaxW = Math.max(primaryFit.maxRowW, secondaryFit?.maxRowW ?? 0);
      const baseAnchorX =
        style.align === "center" ? safe.centerX : safe.x + safe.width * 0.03;
      const anchorX = Math.max(
        safe.x + (style.align === "center" ? blockMaxW * 0.15 : 0),
        Math.min(
          safe.x + safe.width - (style.align === "center" ? blockMaxW * 0.15 : 40 * scale),
          baseAnchorX + ((style.horizontalOffset || 0) / 100) * safe.width
        )
      );

      const safeMinTop = safe.y + topReserve;
      const safeMaxBottom = safe.y + safe.height - bottomReserve;
      let presetBaseY = safe.y + topReserve + (safe.height - topReserve - bottomReserve) / 2;
      if (style.positionPreset === "top") {
        presetBaseY = safeMinTop + totalBlockH / 2 + 12 * scale;
      } else if (style.positionPreset === "bottom") {
        presetBaseY = safeMaxBottom - totalBlockH / 2 - 12 * scale;
      } else if (style.positionPreset === "lower_third") {
        presetBaseY = safe.y + safe.height * 0.72;
      }

      const idealCenterY =
        presetBaseY + (style.verticalOffset / 100) * (safe.height * 0.48);
      const unclampedTop = idealCenterY - totalBlockH / 2;
      const primaryBaseTop = Math.max(
        safeMinTop,
        Math.min(safeMaxBottom - totalBlockH, unclampedTop)
      );
      const secondaryBaseTop = primaryBaseTop + primaryFit.totalHeight + stanzaGapPx;

      // Record bounding box for editor selection overlay
      const boxPadX = 28 * scale;
      const boxPadY = 20 * scale;
      const boxX =
        style.align === "center"
          ? anchorX - blockMaxW / 2 - boxPadX
          : anchorX - boxPadX;
      const boxW = blockMaxW + boxPadX * 2;
      bounds.lyrics = {
        x: Math.max(safe.x - 24 * scale, boxX),
        y: primaryBaseTop - boxPadY,
        w: Math.min(safe.width + 48 * scale, boxW),
        h: totalBlockH + boxPadY * 2,
      };

      // Optional text container backdrop card behind both stanzas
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

      const slideAmt =
        style.transitionMode === "slide"
          ? (1 - easedEntry) * (primaryFit.lineHeightPx * 0.8)
          : style.transitionMode === "rise"
          ? (1 - easedEntry) * 24 * scale
          : 0;

      // 4-to-1 Countdown
      if (style.showCountdown) {
        const gapBefore = prevStanza
          ? pTiming.startMs - getStanzaTiming(prevStanza).endMs
          : pTiming.startMs;
        const msUntilStart = pTiming.startMs - timeMs;
        if (gapBefore >= 2400 && msUntilStart > 0 && msUntilStart <= countdownWindowMs) {
          drawCountdown4to1(
            ctx,
            anchorX,
            Math.max(safe.y + 42 * scale, primaryBaseTop - 36 * scale + slideAmt),
            msUntilStart,
            style.countdownSeconds || 4,
            scale,
            style.align,
            primaryStyle.activeColor,
            primaryStyle.inactiveColor
          );
        }
      }

      const drawLineRow = (
        row: WrappedLine,
        line: LyricLine,
        xAnchor: number,
        yTop: number,
        fSize: number,
        alpha: number,
        isPrimary: boolean,
        resolved: ResolvedStanzaStyle
      ) => {
        if (alpha <= 0.01) return;
        ctx.save();
        ctx.globalAlpha = alpha * Math.max(0.05, Math.min(1, style.opacity ?? 1));
        ctx.font = `${isPrimary ? style.fontWeight : Math.max(400, style.fontWeight - 100)} ${fSize}px "${resolved.fontFamily}", "Inter", sans-serif`;
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";

        const drawX =
          style.align === "center" ? xAnchor - row.totalWidth / 2 : xAnchor;
        const drawY = yTop + (fSize * style.lineSpacing) / 2;

        const isLineActive = timeMs >= line.startMs && timeMs <= line.endMs;
        const isLineSung = timeMs > line.endMs;
        const strokeW = Math.max(0, style.outlineWidth * scale * (isPrimary ? 1 : 0.7));

        ctx.shadowColor = style.shadowColor || "rgba(0,0,0,0.68)";
        ctx.shadowBlur = Math.max(0, (style.shadowBlur ?? 14) * scale);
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

        // Helper for solid or gradient fill
        const makeHighlightFill = () => {
          if (style.highlightMode === "gradient" || style.useGradientText) {
            const g = ctx.createLinearGradient(drawX, drawY, drawX + Math.max(10, row.totalWidth), drawY);
            g.addColorStop(0, resolved.activeColor);
            g.addColorStop(1, style.secondaryHighlightColor || "#34D399");
            return g;
          }
          return resolved.activeColor;
        };

        const completedCol = isPrimary
          ? style.completedColor || resolved.activeColor
          : style.nextStanzaColor;

        ctx.fillStyle = isPrimary
          ? isLineSung
            ? completedCol
            : resolved.inactiveColor
          : style.nextStanzaColor;
        drawTextWithSpacing(ctx, row.text, drawX, drawY, letterSpacingPx, false);

        if (isPrimary && isLineActive && !isLineSung) {
          // Compute clip width across words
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
                drawTextWithSpacing(ctx, w.text, drawX + w.xOffset, drawY, letterSpacingPx, false);
              }
            }
            ctx.restore();
          } else if (style.highlightMode === "scale") {
            ctx.save();
            for (const w of row.words) {
              if (timeMs >= w.endMs) {
                ctx.fillStyle = makeHighlightFill();
                drawTextWithSpacing(ctx, w.text, drawX + w.xOffset, drawY, letterSpacingPx, false);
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
                const p = Math.min(1, (timeMs - w.startMs) / Math.max(120, (w.endMs - w.startMs) * 0.85));
                ctx.globalAlpha = alpha * Math.max(0.05, style.opacity) * p;
                ctx.fillStyle = makeHighlightFill();
                drawTextWithSpacing(ctx, w.text, drawX + w.xOffset, drawY, letterSpacingPx, false);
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

      // Outgoing stanza glide
      if (prevStanza && entryProgress < 1 && style.transitionMode !== "fade") {
        const prevStyle = resolveStanzaStyle(prevStanza, style);
        const prevFit = fitStanzaToBox(
          ctx,
          prevStanza,
          prevStyle.fontFamily,
          style.fontWeight,
          primaryFit.fontSizePx,
          minReadablePrimaryPx,
          maxBlockW,
          primaryMaxH,
          style.lineSpacing,
          letterSpacingPx
        );
        const outAlpha = (1 - easeOutCubic(entryProgress)) * 0.7;
        const outOffset = -easeOutCubic(entryProgress) * prevFit.lineHeightPx * 1.05;
        let y = primaryBaseTop + outOffset;
        for (const item of prevFit.measured) {
          for (const r of item.rows) {
            drawLineRow(r, item.line, anchorX, y, prevFit.fontSizePx, outAlpha, true, prevStyle);
            y += prevFit.lineHeightPx;
          }
        }
      }

      // Stanza eyebrow + singer role label
      const primaryEyebrowParts = [
        primaryStanza.label,
        style.showSingerTag ? primaryStyle.roleLabel : null,
      ].filter(Boolean);
      if (
        primaryEyebrowParts.length > 0 &&
        primaryStanza.lines.length > 0 &&
        timeMs >= pTiming.startMs - countdownWindowMs - 600
      ) {
        ctx.save();
        ctx.globalAlpha = 0.85 * easedEntry;
        ctx.font = `600 ${Math.round(16 * scale)}px "Inter", sans-serif`;
        ctx.fillStyle = primaryStyle.activeColor;
        ctx.textAlign = style.align;
        ctx.textBaseline = "bottom";
        ctx.fillText(
          primaryEyebrowParts.join(" · "),
          anchorX,
          primaryBaseTop - 10 * scale + slideAmt
        );
        ctx.restore();
      }

      // Primary Stanza
      let yPrimary = primaryBaseTop + slideAmt;
      for (const item of primaryFit.measured) {
        for (const r of item.rows) {
          drawLineRow(
            r,
            item.line,
            anchorX,
            yPrimary,
            primaryFit.fontSizePx,
            prevStanza ? Math.max(0.25, easedEntry) : easedEntry,
            true,
            primaryStyle
          );
          yPrimary += primaryFit.lineHeightPx;
        }
      }

      // Secondary (Upcoming) Stanza
      if (secondaryFit && secondaryStanza && secondaryStyle) {
        const secBaseAlpha = style.highlightMode === "dual" ? 0.78 : 0.56;
        const secAlpha = secBaseAlpha * (prevStanza ? 0.35 + 0.65 * easedEntry : easedEntry);
        const secEyebrowParts = [
          secondaryStanza.label,
          style.showSingerTag ? secondaryStyle.roleLabel : null,
        ].filter(Boolean);

        if (secEyebrowParts.length > 0) {
          ctx.save();
          ctx.globalAlpha = secAlpha * 0.92;
          ctx.font = `500 ${Math.round(14 * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = secondaryStyle.activeColor;
          ctx.textAlign = style.align;
          ctx.textBaseline = "bottom";
          ctx.fillText(
            secEyebrowParts.join(" · "),
            anchorX,
            secondaryBaseTop - 8 * scale + slideAmt
          );
          ctx.restore();
        }

        let ySecondary = secondaryBaseTop + slideAmt;
        for (const item of secondaryFit.measured) {
          for (const r of item.rows) {
            drawLineRow(
              r,
              item.line,
              anchorX,
              ySecondary,
              secondaryFit.fontSizePx,
              secAlpha,
              false,
              secondaryStyle
            );
            ySecondary += secondaryFit.lineHeightPx;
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
