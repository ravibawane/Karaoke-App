import {
  RESOLUTION_DIMENSIONS,
  type ExportSettings,
  type LyricStanza,
  type LyricStyle,
  type MixerSettings,
} from "../types/karaoke";
import { encodeWavBlob } from "./audioSeparation";
import { renderKaraokeFrame } from "./canvasRenderer";

export interface ExportJobParams {
  instrumentalBuffer: AudioBuffer;
  vocalGuideBuffer: AudioBuffer;
  bgmBuffer: AudioBuffer | null;
  stanzas: LyricStanza[];
  style: LyricStyle;
  mixer: MixerSettings;
  exportSettings: ExportSettings;
  songTitle: string;
  songArtist: string;
  backdropImage: HTMLImageElement | null;
  backdropVideo: HTMLVideoElement | null;
  onProgress: (progress: number, statusLabel: string) => void;
  signal: AbortSignal;
}

export function selectSupportedVideoMime(preferred: "auto" | "mp4" | "webm"): {
  mimeType: string;
  extension: "mp4" | "webm";
} {
  const mp4Candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4",
  ];
  const webmCandidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];

  const candidates =
    preferred === "mp4"
      ? [...mp4Candidates, ...webmCandidates]
      : preferred === "webm"
      ? [...webmCandidates, ...mp4Candidates]
      : [...webmCandidates, ...mp4Candidates];

  if (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function") {
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return { mimeType: mime, extension: mime.startsWith("video/mp4") ? "mp4" : "webm" };
      }
    }
  }
  return { mimeType: "video/webm", extension: "webm" };
}

/**
 * Renders the exact high-res mixed audio track offline (Instrumental + Guide Vocal % + Background Music Bed).
 * Returns a stereo 16-bit WAV Blob ready for direct download.
 */
export async function renderMixedAudioBuffer(
  instrumental: AudioBuffer,
  vocalGuide: AudioBuffer,
  bgm: AudioBuffer | null,
  mixer: MixerSettings
): Promise<AudioBuffer> {
  const sampleRate = instrumental.sampleRate;
  const length = instrumental.length;
  const durationSec = length / sampleRate;
  const ctx = new OfflineAudioContext(2, length, sampleRate);

  const master = ctx.createGain();
  master.gain.value = mixer.masterVolume;
  master.connect(ctx.destination);

  // Instrumental stem
  const instGain = ctx.createGain();
  instGain.gain.value = mixer.instrumentalMuted || mixer.vocalSolo ? 0 : mixer.instrumentalVolume;
  const instSrc = ctx.createBufferSource();
  instSrc.buffer = instrumental;
  instSrc.connect(instGain);
  instGain.connect(master);
  instSrc.start(0);

  // Guide vocal stem (0-100%)
  const vocGain = ctx.createGain();
  vocGain.gain.value = mixer.vocalSolo ? 1.0 : mixer.guideVocalPercent / 100;
  const vocSrc = ctx.createBufferSource();
  vocSrc.buffer = vocalGuide;
  vocSrc.connect(vocGain);
  vocGain.connect(master);
  vocSrc.start(0);

  // Optional background music bed
  if (bgm && !mixer.bgmMuted && !mixer.vocalSolo && mixer.bgmVolume > 0.001) {
    const bgmGain = ctx.createGain();
    const startSec = Math.max(0, mixer.bgmOffsetMs / 1000);
    const fadeIn = Math.max(0.01, mixer.bgmFadeInSec);
    const fadeOut = Math.max(0.01, mixer.bgmFadeOutSec);

    bgmGain.gain.setValueAtTime(0.0001, startSec);
    bgmGain.gain.linearRampToValueAtTime(mixer.bgmVolume, Math.min(durationSec, startSec + fadeIn));
    if (durationSec - fadeOut > startSec + fadeIn) {
      bgmGain.gain.setValueAtTime(mixer.bgmVolume, durationSec - fadeOut);
      bgmGain.gain.linearRampToValueAtTime(0.0001, durationSec);
    }

    const bgmSrc = ctx.createBufferSource();
    bgmSrc.buffer = bgm;
    bgmSrc.loop = mixer.bgmLoop;
    bgmSrc.connect(bgmGain);
    bgmGain.connect(master);
    if (startSec < durationSec) {
      bgmSrc.start(startSec);
      bgmSrc.stop(durationSec);
    }
  }

  return await ctx.startRendering();
}

export async function exportMixedWav(
  instrumental: AudioBuffer,
  vocalGuide: AudioBuffer,
  bgm: AudioBuffer | null,
  mixer: MixerSettings
): Promise<Blob> {
  const mixed = await renderMixedAudioBuffer(instrumental, vocalGuide, bgm, mixer);
  return encodeWavBlob(mixed);
}

/**
 * Exports a high-bitrate YouTube-ready video by rendering the exact HTML5 Canvas at target resolution
 * and recording both video + real-time mixed audio stream through MediaRecorder.
 */
export async function exportKaraokeVideo(params: ExportJobParams): Promise<{
  blob: Blob;
  extension: "mp4" | "webm";
  mimeType: string;
}> {
  const {
    instrumentalBuffer,
    vocalGuideBuffer,
    bgmBuffer,
    stanzas,
    style,
    mixer,
    exportSettings,
    songTitle,
    songArtist,
    backdropImage,
    backdropVideo,
    onProgress,
    signal,
  } = params;

  // Ensure fonts are loaded before rendering crisp text frames
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  onProgress(2, "Mixing high-resolution audio stems");
  const mixedBuffer = await renderMixedAudioBuffer(
    instrumentalBuffer,
    vocalGuideBuffer,
    bgmBuffer,
    mixer
  );

  if (signal.aborted) throw new Error("Export cancelled.");

  const dims = RESOLUTION_DIMENSIONS[exportSettings.resolution];
  const offscreen = document.createElement("canvas");
  offscreen.width = dims.width;
  offscreen.height = dims.height;
  const ctx = offscreen.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const audioCtx = new AudioContext();
  const dest = audioCtx.createMediaStreamDestination();
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.78;
  const spectrum = new Uint8Array(analyser.frequencyBinCount);

  const audioSrc = audioCtx.createBufferSource();
  audioSrc.buffer = mixedBuffer;
  audioSrc.connect(analyser);
  analyser.connect(dest);

  const canvasStream = offscreen.captureStream(exportSettings.fps);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const { mimeType, extension } = selectSupportedVideoMime(exportSettings.preferredFormat);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: exportSettings.qualityMbps * 1_000_000,
    audioBitsPerSecond: 256_000,
  });

  const durationMs = mixedBuffer.duration * 1000;
  let rafId = 0;
  let finished = false;

  const stopAll = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(rafId);
    try {
      audioSrc.stop();
    } catch {
      // ignore if already stopped
    }
    try {
      if (backdropVideo) backdropVideo.pause();
    } catch {
      // ignore
    }
    if (recorder.state !== "inactive") {
      recorder.stop();
    }
  };

  signal.addEventListener("abort", stopAll, { once: true });

  return new Promise<{ blob: Blob; extension: "mp4" | "webm"; mimeType: string }>(
    (resolve, reject) => {
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onerror = () => {
        stopAll();
        audioCtx.close().catch(() => {});
        reject(new Error("Video encoder failed during recording."));
      };

      recorder.onstop = () => {
        signal.removeEventListener("abort", stopAll);
        audioCtx.close().catch(() => {});
        if (signal.aborted) {
          reject(new Error("Export cancelled."));
          return;
        }
        const blob = new Blob(chunks, { type: mimeType });
        onProgress(100, "Export complete");
        resolve({ blob, extension, mimeType });
      };

      // Reset custom video backdrop if present
      if (backdropVideo) {
        try {
          backdropVideo.currentTime = 0;
          backdropVideo.play().catch(() => {});
        } catch {
          // ignore
        }
      }

      // Draw initial frame before starting recorder
      renderKaraokeFrame(ctx, dims.width, dims.height, {
        timeMs: 0,
        durationMs,
        stanzas,
        style,
        songTitle,
        songArtist,
        backdropImage,
        backdropVideo,
        spectrumData: spectrum,
        audioEnergy: 0,
      });

      const startTime = audioCtx.currentTime + 0.08;
      recorder.start(250);
      audioSrc.start(startTime);

      const renderLoop = () => {
        if (finished || signal.aborted) return;
        const elapsedMs = Math.max(0, (audioCtx.currentTime - startTime) * 1000);
        analyser.getByteFrequencyData(spectrum);
        let energy = 0;
        for (let i = 0; i < 16; i++) energy += spectrum[i];
        energy /= 16 * 255;

        renderKaraokeFrame(ctx, dims.width, dims.height, {
          timeMs: Math.min(durationMs, elapsedMs),
          durationMs,
          stanzas,
          style,
          songTitle,
          songArtist,
          backdropImage,
          backdropVideo,
          spectrumData: spectrum,
          audioEnergy: energy,
        });

        const pct = Math.min(99, Math.round(4 + (elapsedMs / durationMs) * 95));
        onProgress(pct, `Rendering ${dims.tag} @ ${exportSettings.fps}fps`);

        if (elapsedMs >= durationMs + 120) {
          stopAll();
        } else {
          rafId = requestAnimationFrame(renderLoop);
        }
      };

      rafId = requestAnimationFrame(renderLoop);
    }
  );
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
