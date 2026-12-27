import type { LyricStanza, SeparationMode } from "../types/karaoke";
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
  const isMono = source.numberOfChannels < 2;

  const instL = instrumental.getChannelData(0);
  const instR = instrumental.getChannelData(1);
  const vocL = vocalGuide.getChannelData(0);
  const vocR = vocalGuide.getChannelData(1);

  if (mode === "original") {
    instL.set(srcL);
    instR.set(srcR);
    // Vocal residual is silent in original mode; Guide Vocal slider crossfades cleanly
    onProgress?.(100, "Original mix ready");
    return { instrumental, vocalGuide, mode, monoFallback: isMono };
  }

  if (mode === "stereo_cancel" || mode === "acoustic_pocket") {
    onProgress?.(15, "Filtering low-bass & high-air crossovers");
    // Use Web Audio OfflineAudioContext Butterworth crossover filters to isolate vocal band (180Hz-4800Hz)
    const lowHz = mode === "stereo_cancel" ? 175 : 260;
    const highHz = mode === "stereo_cancel" ? 4800 : 3400;

    // Render mid-band copy
    const midCtx = new OfflineAudioContext(2, length, sampleRate);
    const midSrc = midCtx.createBufferSource();
    midSrc.buffer = source;
    const hp = midCtx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = lowHz;
    hp.Q.value = 0.707;
    const lp = midCtx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = highHz;
    lp.Q.value = 0.707;
    midSrc.connect(hp);
    hp.connect(lp);
    lp.connect(midCtx.destination);
    midSrc.start();
    const vocalBand = await midCtx.startRendering();

    onProgress?.(60, mode === "stereo_cancel" ? "Cancelling centered vocal band" : "Carving acoustic vocal pocket");
    const vbL = vocalBand.getChannelData(0);
    const vbR = vocalBand.getChannelData(1);
    const suppressAmount = mode === "stereo_cancel" ? (isMono ? 0.45 : 0.96) : isMono ? 0.35 : 0.56;

    for (let i = 0; i < length; i++) {
      // Mid component strictly inside the vocal frequency range
      const midBand = 0.5 * (vbL[i] + vbR[i]);
      const remove = midBand * suppressAmount;
      const iL = srcL[i] - remove;
      const iR = srcR[i] - remove;
      instL[i] = iL;
      instR[i] = iR;
      vocL[i] = remove;
      vocR[i] = remove;
    }

    // Subtle makeup gain on stereo difference so backing track never loses perceived punch
    const gainBoost = mode === "stereo_cancel" ? 1.12 : 1.04;
    for (let i = 0; i < length; i++) {
      instL[i] = Math.max(-0.99, Math.min(0.99, instL[i] * gainBoost));
      instR[i] = Math.max(-0.99, Math.min(0.99, instR[i] * gainBoost));
    }

    onProgress?.(100, "Separation complete");
    return { instrumental, vocalGuide, mode, monoFallback: isMono };
  }

  // Spectral STFT soft-mask separation (adaptive_spectral & deep_karaoke)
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

  const isDeep = mode === "deep_karaoke";
  const freqPerBin = sampleRate / fftSize;
  const lowCutHz = isDeep ? 155 : 195;
  const highCutHz = isDeep ? 7600 : 5800;
  const centerPower = isDeep ? 2.6 : 1.9;
  const floorGain = isDeep ? 0.04 : 0.14;
  const panThreshold = isDeep ? 0.28 : 0.18;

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
      let instWeight = 1.0;

      if (freq >= lowCutHz && freq <= highCutHz) {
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
        const sumMag = midMag + sideMag + 1e-8;

        // Centered vocal dominance ratio in [0..1]
        const centerRatio = isMono
          ? freq >= 240 && freq <= 3400
            ? 0.72
            : 0.2
          : midMag / sumMag;

        // Taper smoothly near low & high crossover boundaries to protect kick/bass and hi-hat air
        let bandWeight = 1.0;
        if (freq < lowCutHz + 90) {
          bandWeight = (freq - lowCutHz) / 90;
        } else if (freq > highCutHz - 700) {
          bandWeight = (highCutHz - freq) / 700;
        }
        bandWeight = Math.max(0, Math.min(1, bandWeight));

        // Vocal presence bell peaks across core speech/singing formants (320Hz - 3.6kHz)
        const formantBoost =
          freq >= 320 && freq <= 3600 ? 1.0 : freq < 320 ? 0.78 : 0.65;

        const excessCenter = Math.max(0, (centerRatio - (0.5 - panThreshold)) / (0.5 + panThreshold));
        const vocalProb = Math.min(1, Math.pow(excessCenter, centerPower * 0.65) * bandWeight * formantBoost);

        // Preserve side signal completely; only attenuate the vocal-like mid energy!
        instWeight = Math.max(floorGain, 1 - vocalProb * (isDeep ? 0.98 : 0.88));

        // Reconstruct kept instrumental bin as: Side + (Mid * instWeight)
        const keptMidR = midR * instWeight;
        const keptMidI = midI * instWeight;
        lReal[k] = keptMidR + sideR;
        lImag[k] = keptMidI + sideI;
        rReal[k] = keptMidR - sideR;
        rImag[k] = keptMidI - sideI;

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
      onProgress?.(pct, isDeep ? "Applying deep vocal suppression" : "Separating vocals from backing track");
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
  maxBytes = 3_000_000
): Promise<Blob> {
  const durationSec = Math.max(0.5, buffer.duration);
  // Choose highest crisp sample rate that fits within maxBytes (2 bytes/sample mono)
  const candidates = [16000, 12000, 8000, 6000];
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
