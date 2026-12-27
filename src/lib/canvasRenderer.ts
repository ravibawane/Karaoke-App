import {
  GRADIENT_PRESETS,
  type AspectRatioPreset,
  type LyricLine,
  type LyricStanza,
  type LyricStyle,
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
  spectrumData?: Uint8Array | null;
  audioEnergy?: number;
  /** True ONLY in preview canvas when user enables safe-zone overlay — never true during export */
  drawSafeGuides?: boolean;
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
 * Computes the guaranteed visible safe area for YouTube (16:9),
 * Instagram Reels/Stories (9:16 — clears top header, bottom caption/audio bar,
 * and right-side Like/Comment/Share icon rail), and Instagram Post (1:1).
 */
export function getSafeZoneBox(width: number, height: number): SafeZoneBox {
  const ratio = width / Math.max(1, height);
  if (ratio < 0.72) {
    // Instagram Reels / Stories (9:16)
    const left = width * 0.065;
    const right = width * 0.145; // Keeps clear of IG Like/Comment/Share rail!
    const top = height * 0.14; // Keeps clear of Reels top UI
    const bottom = height * 0.23; // Keeps clear of IG caption & audio ticker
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
  if (ratio < 1.2) {
    // Instagram Square Post (1:1)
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
  // YouTube Widescreen (16:9)
  const padX = width * 0.09;
  const top = height * 0.1;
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

// Deterministic floating dust/bokeh particles so exports are crisp and flicker-free
const PARTICLES = Array.from({ length: 34 }, (_, i) => {
  const seed = (i + 1) * 16807;
  return {
    x: ((seed * 13) % 1000) / 1000,
    y: ((seed * 29) % 1000) / 1000,
    size: 1.4 + ((seed * 7) % 100) / 38,
    speed: 0.008 + ((seed * 11) % 100) / 5500,
    drift: ((seed * 17) % 100) / 1000 - 0.05,
    alpha: 0.1 + ((seed * 23) % 100) / 380,
  };
});

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function wrapLyricLine(
  ctx: CanvasRenderingContext2D,
  line: LyricLine,
  maxWidth: number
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
  const spaceW = ctx.measureText(" ").width;

  const rows: WrappedLine[] = [];
  let current: WrappedLine = { text: "", words: [], totalWidth: 0 };

  for (const tok of tokens) {
    const w = ctx.measureText(tok.text).width;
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

/**
 * Dynamically fits a specific stanza's font size so every wrapped line and the stanza's
 * total height stay strictly inside its allocated visible safe-zone budget.
 */
function fitStanzaToBox(
  ctx: CanvasRenderingContext2D,
  stanza: LyricStanza,
  fontFamily: string,
  fontWeight: number,
  preferredFontPx: number,
  minFontPx: number,
  maxWidth: number,
  maxHeight: number,
  lineSpacing: number
): {
  fontSizePx: number;
  lineHeightPx: number;
  measured: Array<{ line: LyricLine; rows: WrappedLine[] }>;
  totalHeight: number;
} {
  let fSize = Math.max(minFontPx, preferredFontPx);

  const measureAt = (size: number) => {
    ctx.font = `${fontWeight} ${size}px "${fontFamily}", sans-serif`;
    const measured = stanza.lines.map((line) => ({
      line,
      rows: wrapLyricLine(ctx, line, maxWidth),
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
  // Step down smoothly until every word fits horizontally AND the stanza fits vertically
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
  blurPx: number
) {
  if (srcW <= 0 || srcH <= 0) return;
  ctx.save();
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
  const dotsCenterX = align === "center" ? anchorX + 18 * scale : anchorX + 42 * scale + dotsTotalW / 2;
  const numberX = dotsCenterX - dotsTotalW / 2 - 44 * scale;
  const dotY = baseY - 24 * scale;

  ctx.save();
  ctx.translate(numberX, dotY);
  ctx.scale(popScale, popScale);
  ctx.font = `800 ${Math.round(38 * scale)}px "Outfit", sans-serif`;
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
): void {
  const {
    timeMs,
    durationMs,
    stanzas,
    style,
    songTitle,
    songArtist,
    backdropImage,
    backdropVideo,
    spectrumData,
    audioEnergy = 0,
    drawSafeGuides = false,
  } = state;

  const safe = getSafeZoneBox(width, height);
  const isVertical = safe.aspect === "9:16";
  const isSquare = safe.aspect === "1:1";
  const scale = isVertical ? width / 1080 : height / 1080;
  const tSec = timeMs / 1000;

  let ambientAccent = style.activeColor;
  let activeIdx = -1;
  if (stanzas.length > 0) {
    activeIdx = findActiveStanzaIndex(stanzas, timeMs);
    if (activeIdx >= 0) {
      ambientAccent = resolveStanzaStyle(stanzas[activeIdx], style).activeColor;
    }
  }

  // 1. Background Layer
  ctx.save();
  ctx.fillStyle = "#09090b";
  ctx.fillRect(0, 0, width, height);

  const zoom = style.kenBurns
    ? 1.04 + 0.05 * Math.sin(tSec * 0.14) + audioEnergy * 0.015
    : 1.02;
  const blurScaled = style.backdropBlur * scale * 1.4;

  if (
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
      blurScaled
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
      blurScaled
    );
  } else {
    const gradPreset =
      GRADIENT_PRESETS.find((g) => g.id === style.gradientId) ?? GRADIENT_PRESETS[0];
    const bgGrad = ctx.createLinearGradient(0, 0, width * 0.8, height);
    bgGrad.addColorStop(0, gradPreset.from);
    bgGrad.addColorStop(0.5, gradPreset.via);
    bgGrad.addColorStop(1, gradPreset.to);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const radial = ctx.createRadialGradient(
      safe.centerX,
      safe.centerY,
      width * 0.04,
      safe.centerX,
      safe.centerY,
      width * 0.58
    );
    radial.addColorStop(0, `${ambientAccent}1e`);
    radial.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);
  }

  // Contrast scrim + vignette
  ctx.fillStyle = `rgba(5, 5, 8, ${Math.max(0, Math.min(0.9, style.backdropDim))})`;
  ctx.fillRect(0, 0, width, height);

  const vignette = ctx.createRadialGradient(
    safe.centerX,
    safe.centerY,
    Math.min(width, height) * 0.25,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.48)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  // 2. Ambient particles
  if (style.showParticles) {
    ctx.save();
    for (const p of PARTICLES) {
      const px = ((p.x + tSec * p.drift + 10) % 1) * width;
      const py = ((p.y - tSec * p.speed + 10) % 1) * height;
      const pulse = 0.75 + 0.25 * Math.sin(tSec * 1.4 + p.x * 20);
      ctx.fillStyle = `rgba(255, 240, 210, ${(p.alpha * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, p.size * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Subtle Bottom Audio Visualizer (stays cleanly inside Instagram safe zone!)
  const vizReservedH = style.showVisualizer ? (isVertical ? 96 * scale : 74 * scale) : 0;
  if (style.showVisualizer) {
    const barCount = isVertical ? 28 : isSquare ? 36 : 54;
    const barAreaW = Math.min(safe.width * 0.92, 1180 * scale);
    const startX = safe.centerX - barAreaW / 2;
    const stepX = barAreaW / barCount;
    const baseY = isVertical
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
      const h = Math.max(3 * scale, norm * envelope * 50 * scale);
      const x = startX + i * stepX + stepX * 0.22;
      const bw = Math.max(2 * scale, stepX * 0.56);

      ctx.fillStyle = ambientAccent;
      ctx.globalAlpha = 0.26 + norm * 0.48;
      if (style.visualizerStyle === "bars") {
        ctx.beginPath();
        ctx.roundRect(x, baseY - h, bw, h, bw / 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.roundRect(x, baseY - h / 2, bw, h, bw / 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 4. Song Title & Artist Header (anchored inside safe zone!)
  if (style.showSongHeader && style.songHeaderMode !== "off" && (songTitle || songArtist)) {
    let headerAlpha = 0;
    if (style.songHeaderMode === "always") {
      headerAlpha = 0.85;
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
      const topY = isVertical ? safe.y + 8 * scale : Math.max(44 * scale, safe.y * 0.65);
      ctx.textBaseline = "top";
      if (style.songHeaderMode === "intro") {
        ctx.textAlign = "center";
        ctx.font = `700 ${Math.round(30 * scale)}px "${style.fontFamily}", sans-serif`;
        ctx.fillStyle = "#ffffff";
        ctx.fillText(songTitle || "Untitled Track", safe.centerX, topY, safe.width);
        if (songArtist) {
          ctx.font = `500 ${Math.round(19 * scale)}px "DM Sans", sans-serif`;
          ctx.fillStyle = ambientAccent;
          ctx.fillText(songArtist, safe.centerX, topY + 40 * scale, safe.width);
        }
      } else {
        ctx.textAlign = "left";
        ctx.font = `600 ${Math.round(24 * scale)}px "${style.fontFamily}", sans-serif`;
        ctx.fillStyle = "rgba(255,255,255,0.9)";
        ctx.fillText(songTitle || "Untitled Track", safe.x, topY, safe.width);
        if (songArtist) {
          ctx.font = `400 ${Math.round(16 * scale)}px "DM Sans", sans-serif`;
          ctx.fillStyle = "rgba(255,255,255,0.6)";
          ctx.fillText(songArtist, safe.x, topY + 32 * scale, safe.width);
        }
      }
      ctx.restore();
    }
  }

  // 5. Interlude Detection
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
    const headingSize = isVertical ? 34 * scale : 38 * scale;
    ctx.font = `700 ${Math.round(headingSize)}px "Outfit", sans-serif`;
    ctx.fillStyle = "#ffffff";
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
      ctx.font = `500 ${Math.round(24 * scale)}px "${nextResolved?.fontFamily || style.fontFamily}", sans-serif`;
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillText(nextHint, safe.centerX, barY + 84 * scale, safe.width * 0.92);
    }

    ctx.restore();
  } else if (stanzas.length > 0 && activeIdx >= 0) {
    // 6. Two-Stanza Synchronized Karaoke Rendering with Per-Stanza Safe-Zone Auto-Fit
    const primaryStanza = stanzas[activeIdx];
    const secondaryStanza = activeIdx + 1 < stanzas.length ? stanzas[activeIdx + 1] : null;
    const prevStanza = activeIdx > 0 ? stanzas[activeIdx - 1] : null;

    const primaryStyle = resolveStanzaStyle(primaryStanza, style);
    const secondaryStyle = secondaryStanza
      ? resolveStanzaStyle(secondaryStanza, style)
      : null;

    const pTiming = getStanzaTiming(primaryStanza);
    const transitionMs = 560;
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
    const easedEntry = easeInOutCubic(entryProgress);

    // Reserve clean headroom inside safe zone for countdown + singer eyebrow + visualizer
    const topReserve = (style.showCountdown ? 96 : 44) * scale;
    const bottomReserve = vizReservedH + 22 * scale;
    const maxBlockW = safe.width * 0.94;
    const availableH = Math.max(220 * scale, safe.height - topReserve - bottomReserve);
    const stanzaGapPx = Math.min(
      style.stanzaGap * scale,
      availableH * (secondaryStanza ? 0.14 : 0)
    );

    const preferredPrimaryPx = Math.round(
      style.fontSize * scale * (isVertical ? 0.92 : isSquare ? 0.88 : 1)
    );
    const preferredSecondaryPx = Math.round(preferredPrimaryPx * 0.72);
    const minReadablePrimaryPx = Math.round(28 * scale);
    const minReadableSecondaryPx = Math.round(22 * scale);

    // Allocate per-stanza height budgets inside the visible Instagram / YouTube safe area!
    const useAutoFit = style.autoFitSafeZone || isVertical || isSquare;
    const primaryMaxH = secondaryStanza
      ? availableH * 0.54 - stanzaGapPx * 0.5
      : availableH * 0.92;
    const secondaryMaxH = availableH * 0.36 - stanzaGapPx * 0.5;

    const primaryFit = useAutoFit
      ? fitStanzaToBox(
          ctx,
          primaryStanza,
          primaryStyle.fontFamily,
          style.fontWeight,
          preferredPrimaryPx,
          minReadablePrimaryPx,
          maxBlockW,
          Math.max(90 * scale, primaryMaxH),
          style.lineSpacing
        )
      : fitStanzaToBox(
          ctx,
          primaryStanza,
          primaryStyle.fontFamily,
          style.fontWeight,
          preferredPrimaryPx,
          preferredPrimaryPx,
          maxBlockW,
          availableH * 2,
          style.lineSpacing
        );

    const secondaryFit =
      secondaryStanza && secondaryStyle
        ? useAutoFit
          ? fitStanzaToBox(
              ctx,
              secondaryStanza,
              secondaryStyle.fontFamily,
              Math.max(400, style.fontWeight - 100),
              Math.min(preferredSecondaryPx, Math.round(primaryFit.fontSizePx * 0.8)),
              minReadableSecondaryPx,
              maxBlockW,
              Math.max(70 * scale, secondaryMaxH),
              style.lineSpacing
            )
          : fitStanzaToBox(
              ctx,
              secondaryStanza,
              secondaryStyle.fontFamily,
              Math.max(400, style.fontWeight - 100),
              preferredSecondaryPx,
              preferredSecondaryPx,
              maxBlockW,
              availableH * 2,
              style.lineSpacing
            )
        : null;

    const totalBlockH =
      primaryFit.totalHeight +
      (secondaryFit ? stanzaGapPx + secondaryFit.totalHeight : 0);

    const anchorX = style.align === "center" ? safe.centerX : safe.x + safe.width * 0.03;
    const safeMinTop = safe.y + topReserve;
    const safeMaxBottom = safe.y + safe.height - bottomReserve;
    const idealCenterY =
      safe.y +
      topReserve +
      (safe.height - topReserve - bottomReserve) / 2 +
      (style.verticalOffset / 100) * (safe.height * 0.45);
    const unclampedTop = idealCenterY - totalBlockH / 2;
    const primaryBaseTop = Math.max(
      safeMinTop,
      Math.min(safeMaxBottom - totalBlockH, unclampedTop)
    );
    const secondaryBaseTop = primaryBaseTop + primaryFit.totalHeight + stanzaGapPx;

    const slideAmt =
      style.transitionMode === "slide"
        ? (1 - easedEntry) * (primaryFit.lineHeightPx * 0.8)
        : style.transitionMode === "rise"
        ? (1 - easedEntry) * 24 * scale
        : 0;

    // 4-to-1 Countdown before vocal entry (anchored cleanly inside safe zone)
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
      ctx.globalAlpha = alpha;
      ctx.font = `${isPrimary ? style.fontWeight : Math.max(400, style.fontWeight - 100)} ${fSize}px "${resolved.fontFamily}", sans-serif`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";

      const drawX =
        style.align === "center" ? xAnchor - row.totalWidth / 2 : xAnchor;
      const drawY = yTop + (fSize * style.lineSpacing) / 2;

      const isLineActive = timeMs >= line.startMs && timeMs <= line.endMs;
      const isLineSung = timeMs > line.endMs;
      const strokeW = Math.max(0, style.outlineWidth * scale * (isPrimary ? 1 : 0.7));

      ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
      ctx.shadowBlur = 14 * scale;
      ctx.shadowOffsetY = 3 * scale;

      if (strokeW > 0.2) {
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        ctx.lineWidth = strokeW * 2;
        ctx.strokeStyle = style.outlineColor;
        ctx.strokeText(row.text, drawX, drawY);
      }

      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = isPrimary
        ? isLineSung
          ? resolved.activeColor
          : resolved.inactiveColor
        : style.nextStanzaColor;
      ctx.fillText(row.text, drawX, drawY);

      if (isPrimary && isLineActive && !isLineSung) {
        if (style.highlightMode === "line") {
          ctx.save();
          if (style.glowStrength > 0) {
            ctx.shadowColor = resolved.activeColor;
            ctx.shadowBlur = style.glowStrength * scale;
          }
          ctx.fillStyle = resolved.activeColor;
          ctx.fillText(row.text, drawX, drawY);
          ctx.restore();
        } else if (style.highlightMode === "word") {
          ctx.save();
          if (style.glowStrength > 0) {
            ctx.shadowColor = resolved.activeColor;
            ctx.shadowBlur = style.glowStrength * scale;
          }
          ctx.fillStyle = resolved.activeColor;
          for (const w of row.words) {
            if (timeMs >= w.startMs) {
              ctx.fillText(w.text, drawX + w.xOffset, drawY);
            }
          }
          ctx.restore();
        } else {
          let clipW = 0;
          for (const w of row.words) {
            if (timeMs >= w.endMs) {
              clipW = w.xOffset + w.width;
            } else if (timeMs > w.startMs) {
              const p = (timeMs - w.startMs) / Math.max(1, w.endMs - w.startMs);
              clipW = w.xOffset + w.width * p;
              break;
            } else {
              break;
            }
          }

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
            if (style.glowStrength > 0) {
              ctx.shadowColor = resolved.activeColor;
              ctx.shadowBlur = style.glowStrength * scale;
            }
            ctx.fillStyle = resolved.activeColor;
            ctx.fillText(row.text, drawX, drawY);
            ctx.restore();
          }
        }
      }
      ctx.restore();
    };

    // Outgoing stanza glide during transition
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
        style.lineSpacing
      );
      const outAlpha = (1 - easeOutCubic(entryProgress)) * 0.72;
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
      ctx.font = `600 ${Math.round(17 * scale)}px "DM Sans", sans-serif`;
      ctx.fillStyle = primaryStyle.activeColor;
      ctx.textAlign = style.align;
      ctx.textBaseline = "bottom";
      ctx.fillText(
        primaryEyebrowParts.join(" · "),
        anchorX,
        primaryBaseTop - 12 * scale + slideAmt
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
      const secAlpha = 0.58 * (prevStanza ? 0.35 + 0.65 * easedEntry : easedEntry);
      const secEyebrowParts = [
        secondaryStanza.label,
        style.showSingerTag ? secondaryStyle.roleLabel : null,
      ].filter(Boolean);

      if (secEyebrowParts.length > 0) {
        ctx.save();
        ctx.globalAlpha = secAlpha * 0.92;
        ctx.font = `500 ${Math.round(15 * scale)}px "DM Sans", sans-serif`;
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

  // 7. Subtle bottom progress hairline
  if (durationMs > 0) {
    const progress = Math.max(0, Math.min(1, timeMs / durationMs));
    const barH = Math.max(2, Math.round(4 * scale));
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(0, height - barH, width, barH);
    ctx.fillStyle = ambientAccent;
    ctx.fillRect(0, height - barH, width * progress, barH);
  }

  // 8. PREVIEW-ONLY Safe-Zone Guide Overlay (never drawn during video export!)
  if (drawSafeGuides && (isVertical || isSquare)) {
    ctx.save();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.55)";
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.setLineDash([8 * scale, 6 * scale]);
    ctx.strokeRect(safe.x, safe.y, safe.width, safe.height);
    ctx.setLineDash([]);

    // Quiet label in corner of safe zone
    ctx.font = `500 ${Math.round(14 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = "rgba(251, 191, 36, 0.85)";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(
      isVertical ? "Instagram Visible Safe Area" : "Square Safe Area",
      safe.x + 6 * scale,
      safe.y - 6 * scale
    );
    ctx.restore();
  }

  ctx.restore();
}
