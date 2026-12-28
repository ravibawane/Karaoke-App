import type { FiveStemMixerState, LyricStanza, SeparationMode, StemId } from "../types/karaoke";
import { buildWordsForLine, uid } from "./timeFormat";

/**
 * In-place radix-2 Cooley-Tukey FFT.
 * n must be a power of 2.
 */
function fft(real: Float32Array, imag: Float32Array, inverse = false): void {
  const n = real.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wlenR = Math.cos(ang);
    const wlenI = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wR = 1;
      let wI = 0;
      for (let k = 0; k < half; k++) {
        const uIdx = i + k;
        const vIdx = uIdx + half;
        const uR = real[uIdx];
        const uI = imag[uIdx];
        const vR = real[vIdx] * wR - imag[vIdx] * wI;
        const vI = real[vIdx] * wI + imag[vIdx] * wR;
        real[uIdx] = uR + vR;
        imag[uIdx] = uI + vI;
        real[vIdx] = uR - vR;
        imag[vIdx] = uI - vI;
        const nextR = wR * wlenR - wI * wlenI;
        wI = wR * wlenI + wI * wlenR;
        wR = nextR;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] *= invN;
      imag[i] *= invN;
    }
  }
}

export interface SeparatedStems {
  instrumental: AudioBuffer;
  vocalGuide: AudioBuffer;
  mode: SeparationMode;
  monoFallback: boolean;
}

/**
 * Generates high-quality instrumental & isolated guide-vocal stem estimates directly
 * in the browser from the decoded stereo PCM AudioBuffer.
 *
 * Guarantees phase coherence: instrumental + vocalGuide = original (so dialing back
 * Guide Vocal % introduces zero comb filtering or phasing lag).
 */
export async function separateAudioStems(
  source: AudioBuffer,
  mode: SeparationMode,
  onProgress?: (percent: number, stage: string) => void
): Promise<SeparatedStems> {
  const sampleRate = source.sampleRate;
  const length = source.length;
  const outCtx = new OfflineAudioContext(2, length, sampleRate);
  const instrumental = outCtx.createBuffer(2, length, sampleRate);
  const vocalGuide = outCtx.createBuffer(2, length, sampleRate);

  const srcL = source.getChannelData(0);
  const srcR = source.numberOfChannels > 1 ? source.getChannelData(1) : srcL;
  // Detect true mono OR dual-mono stereo files (identical L and R channels)
  let isMono = source.numberOfChannels < 2;
  if (!isMono) {
    let midSq = 0;
    let sideSq = 0;
    const stride = Math.max(1, Math.floor(length / 40000));
    for (let i = 0; i < length; i += stride) {
      const m = 0.5 * (srcL[i] + srcR[i]);
      const s = 0.5 * (srcL[i] - srcR[i]);
      midSq += m * m;
      sideSq += s * s;
    }
    if (midSq > 1e-7 && Math.sqrt(sideSq / midSq) < 0.025) {
      isMono = true;
    }
  }

  const instL = instrumental.getChannelData(0);
  const instR = instrumental.getChannelData(1);
  const vocL = vocalGuide.getChannelData(0);
  const vocR = vocalGuide.getChannelData(1);

  if (mode === "original") {
    instL.set(srcL);
    instR.set(srcR);
    onProgress?.(100, "Original mix ready");
    return { instrumental, vocalGuide, mode, monoFallback: isMono };
  }

  // Zero-phase STFT Mid-Side & spectral soft-mask separation for ALL removal modes
  // Eliminates Butterworth phase-shift artifacts and keeps instrumental + vocalGuide = original.
  const fftSize = 2048;
  const hopSize = 512; // 75% overlap
  const halfBins = fftSize / 2;
  const win = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const lReal = new Float32Array(fftSize);
  const lImag = new Float32Array(fftSize);
  const rReal = new Float32Array(fftSize);
  const rImag = new Float32Array(fftSize);
  const normBuf = new Float32Array(length);

  const freqPerBin = sampleRate / fftSize;

  // Mode tuning: strong, real-world vocal suppression while protecting bass & wide instruments
  const cfg =
    mode === "deep_karaoke"
      ? {
          lowCutHz: 145,
          highCutHz: 8500,
          lowTaperHz: 55,
          highTaperHz: 900,
          lowCenter: 0.28,
          highCenter: 0.52,
          midFloor: 0.012, // ~ -38 dB center vocal suppression
          reverbDuckFloor: 0.68, // gently tames centered vocal reverb bleed
          monoDip: 0.84, // ~ -16 dB formant reduction when mono/dual-mono
          label: "Applying deep vocal suppression",
        }
      : mode === "stereo_cancel"
      ? {
          lowCutHz: 160,
          highCutHz: 6800,
          lowTaperHz: 50,
          highTaperHz: 650,
          lowCenter: 0.0,
          highCenter: 0.01,
          midFloor: 0.018, // ~ -35 dB zero-phase Mid-Side center cancel
          reverbDuckFloor: 1.0,
          monoDip: 0.72,
          label: "Cancelling centered vocals (Mid-Side)",
        }
      : mode === "acoustic_pocket"
      ? {
          lowCutHz: 230,
          highCutHz: 4400,
          lowTaperHz: 90,
          highTaperHz: 700,
          lowCenter: 0.40,
          highCenter: 0.70,
          midFloor: 0.14, // ~ -17 dB gentle pocket
          reverbDuckFloor: 1.0,
          monoDip: 0.55,
          label: "Carving acoustic vocal pocket",
        }
      : {
          // adaptive_spectral (default)
          lowCutHz: 165,
          highCutHz: 7200,
          lowTaperHz: 65,
          highTaperHz: 800,
          lowCenter: 0.30,
          highCenter: 0.58,
          midFloor: 0.028, // ~ -31 dB center vocal suppression
          reverbDuckFloor: 0.86,
          monoDip: 0.72,
          label: "Separating vocals from backing track",
        };

  const totalFrames = Math.ceil(length / hopSize);
  const chunkFrames = 140; // yield to UI thread regularly

  onProgress?.(5, "Analyzing stereo spectrum");

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const start = frameIdx * hopSize;
    if (start >= length) break;

    for (let i = 0; i < fftSize; i++) {
      const idx = start + i;
      const w = win[i];
      if (idx < length) {
        lReal[i] = srcL[idx] * w;
        rReal[i] = srcR[idx] * w;
      } else {
        lReal[i] = 0;
        rReal[i] = 0;
      }
      lImag[i] = 0;
      rImag[i] = 0;
    }

    fft(lReal, lImag, false);
    fft(rReal, rImag, false);

    for (let k = 0; k <= halfBins; k++) {
      const freq = k * freqPerBin;

      if (freq >= cfg.lowCutHz && freq <= cfg.highCutHz) {
        const lr = lReal[k];
        const li = lImag[k];
        const rr = rReal[k];
        const ri = rImag[k];

        const midR = 0.5 * (lr + rr);
        const midI = 0.5 * (li + ri);
        const sideR = 0.5 * (lr - rr);
        const sideI = 0.5 * (li - ri);

        // Smooth boundary taper to keep kick/bass punch and cymbal air intact
        let bandWeight = 1.0;
        if (freq < cfg.lowCutHz + cfg.lowTaperHz) {
          bandWeight = (freq - cfg.lowCutHz) / cfg.lowTaperHz;
        } else if (freq > cfg.highCutHz - cfg.highTaperHz) {
          bandWeight = (cfg.highCutHz - freq) / cfg.highTaperHz;
        }
        bandWeight = Math.max(0, Math.min(1, bandWeight));

        let midWeight = 1.0;
        let sideWeight = 1.0;

        if (isMono) {
          // Mono / dual-mono fallback: carve core vocal formant band cleanly
          const formant =
            freq >= 260 && freq <= 3800
              ? 1.0
              : freq < 260
              ? Math.max(0, (freq - cfg.lowCutHz) / Math.max(1, 260 - cfg.lowCutHz))
              : Math.max(0.25, 1 - (freq - 3800) / Math.max(1, cfg.highCutHz - 3800));
          midWeight = Math.max(cfg.midFloor, 1 - cfg.monoDip * bandWeight * formant);
        } else if (mode === "stereo_cancel") {
          // True zero-phase Mid-Side cancellation: remove mid cleanly inside vocal band, keep 100% side
          midWeight = 1 - bandWeight * (1 - cfg.midFloor);
        } else {
          const midMag = Math.hypot(midR, midI);
          const sideMag = Math.hypot(sideR, sideI);
          const centerRatio = midMag / (midMag + sideMag + 1e-8);

          // Linear/concave ramp reaches full vocal suppression by highCenter (e.g. 0.52-0.58)
          // so real-world pop mixes with stereo instruments + reverb get genuinely clean removal.
          const span = Math.max(0.01, cfg.highCenter - cfg.lowCenter);
          const t = Math.max(0, Math.min(1, (centerRatio - cfg.lowCenter) / span));
          const smoothT = t * t * (3 - 2 * t); // smoothstep

          // Emphasize core singing formant presence (260Hz - 4.2kHz)
          const formantWeight = freq >= 260 && freq <= 4200 ? 1.0 : 0.85;
          const vocalProb = Math.min(1, smoothT * bandWeight * formantWeight);

          midWeight = Math.max(cfg.midFloor, 1 - vocalProb * (1 - cfg.midFloor));

          // Optional light side-reverb ducking only in strongly centered core vocal formants
          if (cfg.reverbDuckFloor < 1.0 && freq >= 400 && freq <= 4000 && centerRatio > 0.62) {
            const revT = Math.min(1, (centerRatio - 0.62) / 0.25) * bandWeight;
            sideWeight = 1 - revT * (1 - cfg.reverbDuckFloor);
          }
        }

        const keptMidR = midR * midWeight;
        const keptMidI = midI * midWeight;
        const keptSideR = sideR * sideWeight;
        const keptSideI = sideI * sideWeight;

        lReal[k] = keptMidR + keptSideR;
        lImag[k] = keptMidI + keptSideI;
        rReal[k] = keptMidR - keptSideR;
        rImag[k] = keptMidI - keptSideI;

        if (k > 0 && k < halfBins) {
          const mirror = fftSize - k;
          lReal[mirror] = lReal[k];
          lImag[mirror] = -lImag[k];
          rReal[mirror] = rReal[k];
          rImag[mirror] = -rImag[k];
        }
      }
    }

    fft(lReal, lImag, true);
    fft(rReal, rImag, true);

    for (let i = 0; i < fftSize; i++) {
      const idx = start + i;
      if (idx >= length) break;
      const w = win[i];
      instL[idx] += lReal[i] * w;
      instR[idx] += rReal[i] * w;
      normBuf[idx] += w * w;
    }

    if (frameIdx % chunkFrames === 0) {
      const pct = Math.min(94, Math.round(5 + (frameIdx / totalFrames) * 89));
      onProgress?.(pct, cfg.label);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // Normalize overlap-add & compute exact phase-coherent vocal residual
  for (let i = 0; i < length; i++) {
    const norm = normBuf[i] > 1e-6 ? 1 / normBuf[i] : 1;
    const iL = Math.max(-0.99, Math.min(0.99, instL[i] * norm));
    const iR = Math.max(-0.99, Math.min(0.99, instR[i] * norm));
    instL[i] = iL;
    instR[i] = iR;
    // Residual guarantees smooth Guide Vocal blending without delay/comb-filtering
    vocL[i] = Math.max(-0.99, Math.min(0.99, srcL[i] - iL));
    vocR[i] = Math.max(-0.99, Math.min(0.99, srcR[i] - iR));
  }

  onProgress?.(100, "Separation complete");
  return { instrumental, vocalGuide, mode, monoFallback: isMono };
}

/** Downsample AudioBuffer to compact peak array for fast crisp timeline waveform drawing */
export function computeWaveformPeaks(buffer: AudioBuffer, buckets = 1600): Float32Array {
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const total = ch0.length;
  const blockSize = Math.max(1, Math.floor(total / buckets));
  const peaks = new Float32Array(buckets);
  let globalMax = 0.001;

  for (let b = 0; b < buckets; b++) {
    const start = b * blockSize;
    const end = Math.min(total, start + blockSize);
    let maxVal = 0;
    const step = Math.max(1, Math.floor((end - start) / 64));
    for (let i = start; i < end; i += step) {
      const v = Math.max(Math.abs(ch0[i]), Math.abs(ch1[i]));
      if (v > maxVal) maxVal = v;
    }
    peaks[b] = maxVal;
    if (maxVal > globalMax) globalMax = maxVal;
  }

  for (let b = 0; b < buckets; b++) {
    peaks[b] = Math.min(1, peaks[b] / globalMax);
  }
  return peaks;
}

/** Encode an AudioBuffer (stereo 16-bit PCM WAV) to Blob for lossless downloads */
export function encodeWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numSamples = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numSamples * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const chData: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) chData.push(buffer.getChannelData(c));

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, chData[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

/**
 * Downmixes and resamples an AudioBuffer to a compact mono 16-bit WAV Blob
 * sized to stay safely under reverse-proxy body limits for AI sync/transcription.
 */
export async function encodeAiSyncWavBlob(
  buffer: AudioBuffer,
  maxBytes = 6_000_000
): Promise<Blob> {
  const durationSec = Math.max(0.5, buffer.duration);
  // Choose highest crisp sample rate that fits within maxBytes (2 bytes/sample mono)
  const candidates = [16000, 12000, 10000, 8000, 6000];
  let targetRate = 6000;
  for (const rate of candidates) {
    if (durationSec * rate * 2 + 44 <= maxBytes) {
      targetRate = rate;
      break;
    }
  }

  const numFrames = Math.max(1, Math.floor(durationSec * targetRate));
  const offCtx = new OfflineAudioContext(1, numFrames, targetRate);
  const src = offCtx.createBufferSource();
  src.buffer = buffer;
  src.connect(offCtx.destination);
  src.start(0);
  const mono = await offCtx.startRendering();

  const samples = mono.getChannelData(0);
  const dataSize = samples.length * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

/** Synthesizes a clean stereo demo track + matching timed stanzas so users can test immediately */
export async function createDemoProject(): Promise<{
  title: string;
  artist: string;
  audioBuffer: AudioBuffer;
  stanzas: LyricStanza[];
}> {
  const sampleRate = 44100;
  const durationSec = 36;
  const ctx = new OfflineAudioContext(2, sampleRate * durationSec, sampleRate);

  const master = ctx.createGain();
  master.gain.value = 0.85;
  master.connect(ctx.destination);

  // Warm stereo chord progression (Fmaj7 -> Dm7 -> Bbmaj7 -> Csus4/C)
  const chords = [
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [146.83, 174.61, 220.0, 261.63], // Dm7
    [233.08, 293.66, 349.23, 440.0], // Bbmaj7
    [196.0, 261.63, 329.63, 392.0], // C/G
  ];

  const barSec = 4; // 120 BPM feel, 2 bars per chord = 8s? Let's do 1 chord per 4s (9 chords total = 36s)
  for (let bar = 0; bar < 9; bar++) {
    const start = bar * barSec;
    const chord = chords[bar % chords.length];

    // Stereo electric pad chords (spread L/R so spectral separation shines!)
    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? "triangle" : "sine";
      osc.frequency.value = freq;
      const panner = ctx.createStereoPanner();
      panner.pan.value = idx % 2 === 0 ? -0.68 : 0.68;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.085, start + 0.18);
      g.gain.exponentialRampToValueAtTime(0.03, start + barSec - 0.15);
      g.gain.linearRampToValueAtTime(0.0001, start + barSec);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1400;
      osc.connect(lp);
      lp.connect(g);
      g.connect(panner);
      panner.connect(master);
      osc.start(start);
      osc.stop(start + barSec + 0.02);
    });

    // Warm mono sub bass
    const bass = ctx.createOscillator();
    bass.type = "sine";
    bass.frequency.value = chord[0] * 0.5;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.001, start);
    bg.gain.linearRampToValueAtTime(0.24, start + 0.05);
    bg.gain.exponentialRampToValueAtTime(0.07, start + barSec - 0.1);
    bg.gain.linearRampToValueAtTime(0.001, start + barSec);
    bass.connect(bg);
    bg.connect(master);
    bass.start(start);
    bass.stop(start + barSec + 0.02);

    // Subtle kick & stereo shaker groove
    for (let beat = 0; beat < 4; beat++) {
      const bt = start + beat * 1.0;
      if (beat === 0 || beat === 2) {
        const kick = ctx.createOscillator();
        kick.type = "sine";
        kick.frequency.setValueAtTime(115, bt);
        kick.frequency.exponentialRampToValueAtTime(44, bt + 0.14);
        const kg = ctx.createGain();
        kg.gain.setValueAtTime(0.26, bt);
        kg.gain.exponentialRampToValueAtTime(0.001, bt + 0.22);
        kick.connect(kg);
        kg.connect(master);
        kick.start(bt);
        kick.stop(bt + 0.24);
      }
      // Stereo hi-hat shimmer
      const hatBuf = ctx.createBuffer(1, Math.floor(sampleRate * 0.06), sampleRate);
      const hd = hatBuf.getChannelData(0);
      for (let i = 0; i < hd.length; i++) hd[i] = (Math.random() * 2 - 1) * Math.exp(-i / 600);
      const hat = ctx.createBufferSource();
      hat.buffer = hatBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 6500;
      const hPan = ctx.createStereoPanner();
      hPan.pan.value = beat % 2 === 0 ? -0.45 : 0.45;
      const hg = ctx.createGain();
      hg.gain.value = 0.08;
      hat.connect(hp);
      hp.connect(hg);
      hg.connect(hPan);
      hPan.connect(master);
      hat.start(bt + 0.5);
    }
  }

  // Centered lead vocal-like melody line (demonstrates Guide Vocal % & separation clearly!)
  const melodyNotes: Array<[number, number, number]> = [
    [4.0, 0.7, 349.23], [4.75, 0.75, 440.0], [5.5, 1.1, 523.25], [6.7, 0.9, 440.0],
    [8.0, 0.65, 392.0], [8.7, 0.7, 440.0], [9.45, 1.2, 523.25], [10.75, 0.9, 349.23],
    [12.0, 0.7, 440.0], [12.75, 0.75, 466.16], [13.5, 1.15, 587.33], [14.75, 0.85, 523.25],
    [16.0, 0.7, 440.0], [16.75, 0.75, 392.0], [17.5, 1.2, 523.25], [18.8, 0.8, 392.0],
    [20.0, 0.65, 523.25], [20.7, 0.75, 587.33], [21.5, 1.25, 698.46], [22.8, 0.85, 523.25],
    [24.0, 0.65, 587.33], [24.7, 0.7, 523.25], [25.45, 1.2, 440.0], [26.7, 0.95, 392.0],
    [28.0, 0.7, 440.0], [28.75, 0.8, 466.16], [29.6, 1.3, 523.25], [31.0, 1.2, 349.23],
  ];

  melodyNotes.forEach(([t, d, freq]) => {
    const vOsc = ctx.createOscillator();
    vOsc.type = "sawtooth";
    vOsc.frequency.value = freq;
    // Formant bandpass centered in vocal range so Mid-Side & Spectral isolate it cleanly
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1150;
    bp.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.11, t + d - 0.08);
    g.gain.linearRampToValueAtTime(0.0001, t + d);
    vOsc.connect(bp);
    bp.connect(g);
    g.connect(master); // dead center (pan = 0)
    vOsc.start(t);
    vOsc.stop(t + d + 0.02);
  });

  const audioBuffer = await ctx.startRendering();

  const rawStanzas: Array<{
    label: string;
    singerRole: "male" | "female" | "duet";
    lines: Array<[string, number, number]>;
  }> = [
    {
      label: "Verse 1",
      singerRole: "male",
      lines: [
        ["Golden shadows cross the silent floor", 4600, 8000],
        ["Neon fades behind the studio door", 8300, 11700],
      ],
    },
    {
      label: "Verse 2",
      singerRole: "female",
      lines: [
        ["Hold the melody until the morning breaks", 12200, 15500],
        ["Every quiet breath is every note it takes", 15800, 19000],
      ],
    },
    {
      label: "Chorus",
      singerRole: "duet",
      lines: [
        ["Sing it softly into amber light", 24000, 27400],
        ["Let the rhythm carry us tonight", 27700, 31200],
      ],
    },
    {
      label: "Outro",
      singerRole: "duet",
      lines: [
        ["Voices drifting past the midnight haze", 31600, 34800],
      ],
    },
  ];

  const stanzas: LyricStanza[] = rawStanzas.map((st) => ({
    id: uid("stanza"),
    label: st.label,
    singerRole: st.singerRole,
    lines: st.lines.map(([text, startMs, endMs]) => ({
      id: uid("line"),
      text,
      startMs,
      endMs,
      words: buildWordsForLine(text, startMs, endMs),
    })),
  }));

  return {
    title: "Amber Light (Demo Track)",
    artist: "Synthesized Reference",
    audioBuffer,
    stanzas,
  };
}

export interface FiveStemBuffers {
  leadVocals: AudioBuffer;
  backingVocals: AudioBuffer;
  bass: AudioBuffer;
  drums: AudioBuffer;
  other: AudioBuffer;
  monoFallback: boolean;
  hiFi: boolean;
  mode: SeparationMode;
}

/**
 * Separates a stereo AudioBuffer into 5 coherent stems using a single-pass zero-phase STFT:
 *  - Lead Vocals (tight center-panned dry harmonic energy in vocal formant band)
 *  - Backing Vocals (wider/softer vocal harmonies & mid-band reverb bleed)
 *  - Bass (smooth low-frequency crossover below ~195 Hz)
 *  - Drums (spectral-flux / transient percussive energy across full spectrum)
 *  - Other (remaining melodic stereo instruments, synths, guitars, keys, high air)
 *
 * Guarantees sum coherence: leadVocals + backingVocals + bass + drums + other ≈ source.
 */
export async function separateFiveStems(
  source: AudioBuffer,
  mode: SeparationMode,
  hiFi = false,
  onProgress?: (percent: number, stage: string) => void
): Promise<FiveStemBuffers> {
  const sampleRate = source.sampleRate;
  const length = source.length;
  const outCtx = new OfflineAudioContext(2, length, sampleRate);

  const leadVocals = outCtx.createBuffer(2, length, sampleRate);
  const backingVocals = outCtx.createBuffer(2, length, sampleRate);
  const bass = outCtx.createBuffer(2, length, sampleRate);
  const drums = outCtx.createBuffer(2, length, sampleRate);
  const other = outCtx.createBuffer(2, length, sampleRate);

  const srcL = source.getChannelData(0);
  const srcR = source.numberOfChannels > 1 ? source.getChannelData(1) : srcL;

  // Detect mono / dual-mono
  let isMono = source.numberOfChannels < 2;
  if (!isMono) {
    let midSq = 0;
    let sideSq = 0;
    const stride = Math.max(1, Math.floor(length / 40000));
    for (let i = 0; i < length; i += stride) {
      const m = 0.5 * (srcL[i] + srcR[i]);
      const s = 0.5 * (srcL[i] - srcR[i]);
      midSq += m * m;
      sideSq += s * s;
    }
    if (midSq > 1e-7 && Math.sqrt(sideSq / midSq) < 0.025) {
      isMono = true;
    }
  }

  const leadL = leadVocals.getChannelData(0);
  const leadR = leadVocals.getChannelData(1);
  const backL = backingVocals.getChannelData(0);
  const backR = backingVocals.getChannelData(1);
  const bassL = bass.getChannelData(0);
  const bassR = bass.getChannelData(1);
  const drumL = drums.getChannelData(0);
  const drumR = drums.getChannelData(1);
  const othL = other.getChannelData(0);
  const othR = other.getChannelData(1);

  const fftSize = hiFi ? 4096 : 2048;
  const hopSize = fftSize / 4; // 75% overlap
  const halfBins = fftSize / 2;
  const freqPerBin = sampleRate / fftSize;

  const win = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const lReal = new Float32Array(fftSize);
  const lImag = new Float32Array(fftSize);
  const rReal = new Float32Array(fftSize);
  const rImag = new Float32Array(fftSize);

  const stemBufs: Record<"lead" | "back" | "bass" | "drum" | "oth", [Float32Array, Float32Array]> = {
    lead: [new Float32Array(fftSize), new Float32Array(fftSize)],
    back: [new Float32Array(fftSize), new Float32Array(fftSize)],
    bass: [new Float32Array(fftSize), new Float32Array(fftSize)],
    drum: [new Float32Array(fftSize), new Float32Array(fftSize)],
    oth: [new Float32Array(fftSize), new Float32Array(fftSize)],
  };

  const prevMag = new Float32Array(halfBins + 1);
  const normBuf = new Float32Array(length);

  // Tune aggressiveness per selected Vocal Removal Mode
  const leadCenterLow =
    mode === "deep_karaoke" ? 0.38 : mode === "stereo_cancel" ? 0.25 : mode === "acoustic_pocket" ? 0.52 : 0.44;
  const leadCenterHigh =
    mode === "deep_karaoke" ? 0.62 : mode === "stereo_cancel" ? 0.5 : mode === "acoustic_pocket" ? 0.78 : 0.68;

  const totalFrames = Math.ceil(length / hopSize);
  const chunkFrames = hiFi ? 60 : 120;

  onProgress?.(4, hiFi ? "Running Hi-Fi 5-stem spectral separation" : "Separating 5 stems");

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const start = frameIdx * hopSize;
    if (start >= length) break;

    for (let i = 0; i < fftSize; i++) {
      const idx = start + i;
      const w = win[i];
      if (idx < length) {
        lReal[i] = srcL[idx] * w;
        rReal[i] = srcR[idx] * w;
      } else {
        lReal[i] = 0;
        rReal[i] = 0;
      }
      lImag[i] = 0;
      rImag[i] = 0;
    }

    fft(lReal, lImag, false);
    fft(rReal, rImag, false);

    // Zero imaginary & real arrays for each stem spectrum
    const sLeadLR = new Float32Array(fftSize);
    const sLeadLI = new Float32Array(fftSize);
    const sLeadRR = new Float32Array(fftSize);
    const sLeadRI = new Float32Array(fftSize);

    const sBackLR = new Float32Array(fftSize);
    const sBackLI = new Float32Array(fftSize);
    const sBackRR = new Float32Array(fftSize);
    const sBackRI = new Float32Array(fftSize);

    const sBassLR = new Float32Array(fftSize);
    const sBassLI = new Float32Array(fftSize);
    const sBassRR = new Float32Array(fftSize);
    const sBassRI = new Float32Array(fftSize);

    const sDrumLR = new Float32Array(fftSize);
    const sDrumLI = new Float32Array(fftSize);
    const sDrumRR = new Float32Array(fftSize);
    const sDrumRI = new Float32Array(fftSize);

    const sOthLR = new Float32Array(fftSize);
    const sOthLI = new Float32Array(fftSize);
    const sOthRR = new Float32Array(fftSize);
    const sOthRI = new Float32Array(fftSize);

    for (let k = 0; k <= halfBins; k++) {
      const freq = k * freqPerBin;
      const lr = lReal[k];
      const li = lImag[k];
      const rr = rReal[k];
      const ri = rImag[k];

      const midR = 0.5 * (lr + rr);
      const midI = 0.5 * (li + ri);
      const sideR = 0.5 * (lr - rr);
      const sideI = 0.5 * (li - ri);

      const midMag = Math.hypot(midR, midI);
      const sideMag = Math.hypot(sideR, sideI);
      const totalMag = midMag + sideMag + 1e-8;
      const centerRatio = isMono ? 0.85 : midMag / totalMag;

      // 1. Bass weight (smooth cosine rolloff 130 Hz .. 230 Hz)
      let wBass = 0;
      if (freq <= 130) wBass = 1;
      else if (freq < 230) wBass = 0.5 * (1 + Math.cos(((freq - 130) / 100) * Math.PI));

      // 2. Percussive / drum transient mask via temporal flux
      const pMag = prevMag[k];
      const flux = Math.max(0, totalMag - pMag * 1.12);
      const percussiveRatio = flux / (totalMag + 1e-7);
      prevMag[k] = pMag * 0.65 + totalMag * 0.35;

      let drumBand = 1;
      if (freq > 450 && freq < 2800) drumBand = 0.55; // spare core vocal sustain
      else if (freq <= 130) drumBand = 0.48; // keep sub bass in Bass stem
      const wDrumRaw = Math.min(0.88, Math.max(0, (percussiveRatio - 0.14) * 2.15) * drumBand);
      const wDrum = (1 - wBass * 0.6) * wDrumRaw;

      // 3. Remaining non-bass, non-drum headroom for Vocals vs Other
      const rem = Math.max(0, 1 - wBass - wDrum);

      let vocBand = 0;
      if (freq >= 160 && freq <= 7600) {
        if (freq < 260) vocBand = (freq - 160) / 100;
        else if (freq > 5800) vocBand = (7600 - freq) / 1800;
        else vocBand = 1;
      }

      let wLead = 0;
      let wBack = 0;
      if (rem > 0.001 && vocBand > 0.001) {
        const cNorm = Math.max(0, Math.min(1, (centerRatio - leadCenterLow) / Math.max(0.05, leadCenterHigh - leadCenterLow)));
        const coreFormant = freq >= 240 && freq <= 4400 ? 1.0 : 0.62;
        if (isMono) {
          wLead = rem * vocBand * coreFormant * 0.58;
          wBack = rem * vocBand * (1 - coreFormant * 0.55) * 0.36;
        } else if (mode === "stereo_cancel") {
          wLead = rem * vocBand * Math.min(1, cNorm * 1.15);
          wBack = rem * vocBand * Math.max(0, 0.45 * (1 - cNorm));
        } else {
          wLead = rem * vocBand * coreFormant * (cNorm * cNorm);
          // Backing vocals capture secondary vocal presence & stereo mid-band harmonies
          const backCenter = Math.max(0, Math.min(1, (centerRatio - 0.24) / 0.35));
          wBack = rem * vocBand * 0.42 * backCenter * (1 - cNorm * 0.65);
        }
      }

      const wOther = Math.max(0, rem - wLead - wBack);

      // Build stereo spectra (Lead stays focused center; Backing & Other preserve stereo width)
      const leadSideLeak = isMono ? 0 : 0.08;
      const fillBin = (idx: number, sign: number) => {
        const mr = midR;
        const mi = midI * sign;
        const sr = sideR;
        const si = sideI * sign;

        sBassLR[idx] = (mr + sr) * wBass;
        sBassLI[idx] = (mi + si) * wBass;
        sBassRR[idx] = (mr - sr) * wBass;
        sBassRI[idx] = (mi - si) * wBass;

        sDrumLR[idx] = (mr + sr) * wDrum;
        sDrumLI[idx] = (mi + si) * wDrum;
        sDrumRR[idx] = (mr - sr) * wDrum;
        sDrumRI[idx] = (mi - si) * wDrum;

        sLeadLR[idx] = mr * wLead + sr * wLead * leadSideLeak;
        sLeadLI[idx] = mi * wLead + si * wLead * leadSideLeak;
        sLeadRR[idx] = mr * wLead - sr * wLead * leadSideLeak;
        sLeadRI[idx] = mi * wLead - si * wLead * leadSideLeak;

        const backMid = mr * wBack;
        const backMidI = mi * wBack;
        const backSide = sr * (wBack * 0.9 + wLead * (1 - leadSideLeak) * 0.25);
        const backSideI = si * (wBack * 0.9 + wLead * (1 - leadSideLeak) * 0.25);
        sBackLR[idx] = backMid + backSide;
        sBackLI[idx] = backMidI + backSideI;
        sBackRR[idx] = backMid - backSide;
        sBackRI[idx] = backMidI - backSideI;

        sOthLR[idx] = (mr + sr) * wOther + sr * wLead * 0.72 * (1 - leadSideLeak);
        sOthLI[idx] = (mi + si) * wOther + si * wLead * 0.72 * (1 - leadSideLeak);
        sOthRR[idx] = (mr - sr) * wOther - sr * wLead * 0.72 * (1 - leadSideLeak);
        sOthRI[idx] = (mi - si) * wOther - si * wLead * 0.72 * (1 - leadSideLeak);
      };

      fillBin(k, 1);
      if (k > 0 && k < halfBins) {
        fillBin(fftSize - k, -1);
      }
    }

    const iFFTStem = (
      lr: Float32Array,
      li: Float32Array,
      rr: Float32Array,
      ri: Float32Array,
      dstL: Float32Array,
      dstR: Float32Array
    ) => {
      fft(lr, li, true);
      fft(rr, ri, true);
      for (let i = 0; i < fftSize; i++) {
        const idx = start + i;
        if (idx >= length) break;
        const w = win[i];
        dstL[idx] += lr[i] * w;
        dstR[idx] += rr[i] * w;
      }
    };

    iFFTStem(sLeadLR, sLeadLI, sLeadRR, sLeadRI, leadL, leadR);
    iFFTStem(sBackLR, sBackLI, sBackRR, sBackRI, backL, backR);
    iFFTStem(sBassLR, sBassLI, sBassRR, sBassRI, bassL, bassR);
    iFFTStem(sDrumLR, sDrumLI, sDrumRR, sDrumRI, drumL, drumR);
    iFFTStem(sOthLR, sOthLI, sOthRR, sOthRI, othL, othR);

    for (let i = 0; i < fftSize; i++) {
      const idx = start + i;
      if (idx >= length) break;
      normBuf[idx] += win[i] * win[i];
    }

    if (frameIdx % chunkFrames === 0) {
      const pct = Math.min(96, Math.round(6 + (frameIdx / Math.max(1, totalFrames)) * 90));
      onProgress?.(pct, hiFi ? "Separating Hi-Fi stems (Lead / Backing / Bass / Drums / Other)" : "Separating 5 stems");
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // Silence unused reference warning cleanly
  void stemBufs;

  // Normalize overlap-add windows cleanly
  for (let i = 0; i < length; i++) {
    const inv = normBuf[i] > 1e-4 ? 1 / normBuf[i] : 1;
    leadL[i] *= inv;
    leadR[i] *= inv;
    backL[i] *= inv;
    backR[i] *= inv;
    bassL[i] *= inv;
    bassR[i] *= inv;
    drumL[i] *= inv;
    drumR[i] *= inv;
    othL[i] *= inv;
    othR[i] *= inv;
  }

  onProgress?.(100, "5 stems ready");
  return { leadVocals, backingVocals, bass, drums, other, monoFallback: isMono, hiFi, mode };
}

function panGains(pan: number): [number, number] {
  const clamped = Math.max(-1, Math.min(1, pan || 0));
  const angle = ((clamped + 1) * Math.PI) / 4; // 0..pi/2
  return [Math.cos(angle) * Math.SQRT2, Math.sin(angle) * Math.SQRT2];
}

/** Applies a gentle dynamic gate/de-reverb attenuation directly to vocal stem PCM */
function applyDeReverbGate(l: number, r: number, env: number, peak: number): [number, number] {
  const ratio = peak > 1e-4 ? env / peak : 1;
  const g = ratio < 0.22 ? Math.max(0.28, ratio / 0.22) : 1.0;
  return [l * g, r * g];
}

export function isStemAudible(id: StemId, state: FiveStemMixerState): boolean {
  const allIds: StemId[] = ["leadVocals", "backingVocals", "bass", "drums", "other"];
  const anySolo =
    state.vocalsGroupSolo || allIds.some((sid) => state.stems[sid].solo);
  const isVocal = id === "leadVocals" || id === "backingVocals";
  const ch = state.stems[id];
  if (ch.muted || (isVocal && state.vocalsGroupMuted)) return false;
  if (anySolo) {
    return ch.solo || (isVocal && state.vocalsGroupSolo);
  }
  return true;
}

/**
 * Mixes the 5 separated stems back into the pair of buffers used by the Karaoke preview & exporter:
 *  - vocalGuide: Lead Vocals + Backing Vocals (with user's levels/mutes/solos/pan/de-reverb)
 *  - instrumental: Bass + Drums + Other (with user's levels/mutes/solos/pan)
 */
export function mixFiveStemsToKaraokeBuffers(
  stems: FiveStemBuffers,
  mixer: FiveStemMixerState
): { instrumental: AudioBuffer; vocalGuide: AudioBuffer } {
  const sr = stems.leadVocals.sampleRate;
  const len = stems.leadVocals.length;
  const ctx = new OfflineAudioContext(2, len, sr);
  const instrumental = ctx.createBuffer(2, len, sr);
  const vocalGuide = ctx.createBuffer(2, len, sr);

  const instL = instrumental.getChannelData(0);
  const instR = instrumental.getChannelData(1);
  const vocL = vocalGuide.getChannelData(0);
  const vocR = vocalGuide.getChannelData(1);

  const addStem = (
    buf: AudioBuffer,
    id: StemId,
    dstL: Float32Array,
    dstR: Float32Array,
    groupMult = 1
  ) => {
    if (!isStemAudible(id, mixer)) return;
    const ch = mixer.stems[id];
    const vol = Math.max(0, ch.volume * groupMult);
    if (vol <= 0.001) return;
    const [gL, gR] = panGains(ch.pan);
    const sL = buf.getChannelData(0);
    const sR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : sL;
    const useDeVerb = Boolean(ch.deReverb);

    let env = 0;
    let peak = 0;
    for (let i = 0; i < len; i++) {
      let l = sL[i];
      let r = sR[i];
      if (useDeVerb) {
        const mag = Math.max(Math.abs(l), Math.abs(r));
        env = mag > env ? env * 0.92 + mag * 0.08 : env * 0.9992 + mag * 0.0008;
        peak = mag > peak ? mag : peak * 0.99992;
        [l, r] = applyDeReverbGate(l, r, env, peak);
      }
      dstL[i] += l * vol * gL;
      dstR[i] += r * vol * gR;
    }
  };

  addStem(stems.leadVocals, "leadVocals", vocL, vocR, mixer.vocalsGroupVolume);
  addStem(stems.backingVocals, "backingVocals", vocL, vocR, mixer.vocalsGroupVolume);
  addStem(stems.bass, "bass", instL, instR, 1);
  addStem(stems.drums, "drums", instL, instR, 1);
  addStem(stems.other, "other", instL, instR, 1);

  // Soft-limit safety so extreme boost combinations never clip
  for (let i = 0; i < len; i++) {
    instL[i] = Math.max(-0.99, Math.min(0.99, instL[i]));
    instR[i] = Math.max(-0.99, Math.min(0.99, instR[i]));
    vocL[i] = Math.max(-0.99, Math.min(0.99, vocL[i]));
    vocR[i] = Math.max(-0.99, Math.min(0.99, vocR[i]));
  }

  return { instrumental, vocalGuide };
}
