export type StudioTab = "edit" | "audio" | "style" | "export";

export type SeparationMode =
  | "adaptive_spectral"
  | "stereo_cancel"
  | "deep_karaoke"
  | "acoustic_pocket"
  | "original";

export type HighlightMode = "sweep" | "word" | "line";
export type TransitionMode = "slide" | "fade" | "rise";
export type TextAlignMode = "center" | "left";
export type AspectRatioPreset = "16:9" | "9:16" | "1:1";
export type ResolutionPreset = "1080p" | "1440p" | "4k" | "shorts" | "instagram_post";
export type BackgroundType = "preset" | "gradient" | "custom_image" | "custom_video";
export type SingerRole = "male" | "female" | "duet" | "custom";

export interface SingerStylePreset {
  label: string;
  activeColor: string;
  inactiveColor: string;
  fontFamily: string;
}

export interface SyncWord {
  text: string;
  startMs: number;
  endMs: number;
}

export interface LyricLine {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  words: SyncWord[];
}

export interface LyricStanza {
  id: string;
  label: string;
  singerRole?: SingerRole;
  activeColor?: string;
  inactiveColor?: string;
  fontFamily?: string;
  lines: LyricLine[];
}

export interface LyricStyle {
  fontFamily: string;
  fontSize: number; // Base px on 1920x1080 reference height
  fontWeight: number;
  activeColor: string;
  inactiveColor: string;
  nextStanzaColor: string;
  outlineColor: string;
  outlineWidth: number;
  glowStrength: number;
  lineSpacing: number;
  stanzaGap: number;
  align: TextAlignMode;
  verticalOffset: number; // -20 to +20 (% of canvas height)
  highlightMode: HighlightMode;
  transitionMode: TransitionMode;
  showCountdown: boolean;
  countdownSeconds: number; // 4-to-1 by default
  showInterlude: boolean;
  interludeThresholdSec: number; // Minimum gap between stanzas to display interlude
  interludeLabel: string;
  showSingerTag: boolean;
  autoFitSafeZone: boolean;
  showSafeZoneGuides: boolean;
  singerPresets: Record<"male" | "female" | "duet", SingerStylePreset>;
  showSongHeader: boolean;
  songHeaderMode: "intro" | "always" | "off";
  showVisualizer: boolean;
  visualizerStyle: "bars" | "pulse";
  showParticles: boolean;
  backgroundType: BackgroundType;
  backdropId: string;
  gradientId: string;
  backdropDim: number; // 0 to 0.85
  backdropBlur: number; // 0 to 20
  kenBurns: boolean;
}

export interface MixerSettings {
  instrumentalVolume: number; // 0 to 1.5
  guideVocalPercent: number; // 0 to 100
  instrumentalMuted: boolean;
  vocalSolo: boolean;
  bgmVolume: number; // 0 to 1.2
  bgmMuted: boolean;
  bgmOffsetMs: number;
  bgmLoop: boolean;
  bgmFadeInSec: number;
  bgmFadeOutSec: number;
  masterVolume: number; // 0 to 1.2
}

export interface ExportSettings {
  resolution: ResolutionPreset;
  fps: 30 | 60;
  qualityMbps: number;
  preferredFormat: "auto" | "mp4" | "webm";
}

export interface BackdropOption {
  id: string;
  name: string;
  subtitle: string;
  src: string;
}

export interface GradientOption {
  id: string;
  name: string;
  from: string;
  via: string;
  to: string;
}

export interface SeparationModeMeta {
  id: SeparationMode;
  name: string;
  summary: string;
  bestFor: string;
}

export const SEPARATION_MODES: SeparationModeMeta[] = [
  {
    id: "adaptive_spectral",
    name: "Adaptive Spectral",
    summary: "Frequency-domain panning mask removes center vocals while keeping stereo drums, synths, and reverb lush.",
    bestFor: "Pop, R&B, modern mixes",
  },
  {
    id: "stereo_cancel",
    name: "Studio Mid-Side",
    summary: "Phase-locked center cancellation between 180Hz and 4.8kHz with full mono bass and high-air preservation.",
    bestFor: "Clean stereo studio tracks",
  },
  {
    id: "deep_karaoke",
    name: "Deep Karaoke",
    summary: "Aggressive spectral vocal suppression with harmonic sculpting and restored sub-bass punch below 160Hz.",
    bestFor: "Dense rock & loud leads",
  },
  {
    id: "acoustic_pocket",
    name: "Acoustic Warmth",
    summary: "Gentle mid-channel vocal pocket dip that preserves natural room ambience and guitar/piano resonance.",
    bestFor: "Ballads, live & acoustic",
  },
  {
    id: "original",
    name: "Original Mix",
    summary: "Unprocessed backing track with full vocal clarity for lyric videos or A/B comparison.",
    bestFor: "Lyric videos & reference",
  },
];

export const GENERATED_BACKDROPS: BackdropOption[] = [
  {
    id: "midnight_stage",
    name: "Midnight Stage",
    subtitle: "Warm tungsten haze",
    src: "/src/assets/images/backdrop_midnight_stage_1798348905773.jpg",
  },
  {
    id: "rain_window",
    name: "Rain Window",
    subtitle: "Amber city bokeh",
    src: "/src/assets/images/backdrop_rain_window_1798348905909.jpg",
  },
  {
    id: "desert_dusk",
    name: "Desert Dusk",
    subtitle: "Volcanic horizon",
    src: "/src/assets/images/backdrop_desert_dusk_1798348906290.jpg",
  },
  {
    id: "studio_vinyl",
    name: "Acoustic Room",
    subtitle: "Walnut timber glow",
    src: "/src/assets/images/backdrop_studio_vinyl_1798348907139.jpg",
  },
];

export const GRADIENT_PRESETS: GradientOption[] = [
  { id: "obsidian_amber", name: "Obsidian Amber", from: "#09090b", via: "#1c140d", to: "#09090b" },
  { id: "midnight_slate", name: "Midnight Slate", from: "#060913", via: "#111827", to: "#090d16" },
  { id: "velvet_crimson", name: "Velvet Dusk", from: "#10080a", via: "#271115", to: "#0b090c" },
  { id: "forest_night", name: "Deep Pine", from: "#060d0b", via: "#11221c", to: "#070b0a" },
  { id: "pure_matte", name: "Studio Matte", from: "#0d0d10", via: "#16161b", to: "#0d0d10" },
];

export const LYRIC_FONTS = [
  { label: "Outfit", value: "Outfit" },
  { label: "Plus Jakarta Sans", value: "Plus Jakarta Sans" },
  { label: "Manrope", value: "Manrope" },
  { label: "Bricolage Grotesque", value: "Bricolage Grotesque" },
  { label: "Playfair Display", value: "Playfair Display" },
  { label: "Cormorant Garamond", value: "Cormorant Garamond" },
  { label: "Lora", value: "Lora" },
  { label: "Oswald", value: "Oswald" },
];

export const DEFAULT_STYLE: LyricStyle = {
  fontFamily: "Outfit",
  fontSize: 66,
  fontWeight: 700,
  activeColor: "#fbbf24",
  inactiveColor: "#f4f4f5",
  nextStanzaColor: "#a1a1aa",
  outlineColor: "#000000",
  outlineWidth: 3,
  glowStrength: 18,
  lineSpacing: 1.32,
  stanzaGap: 78,
  align: "center",
  verticalOffset: 2,
  highlightMode: "sweep",
  transitionMode: "slide",
  showCountdown: true,
  countdownSeconds: 4,
  showInterlude: true,
  interludeThresholdSec: 3.5,
  interludeLabel: "Instrumental Interlude",
  showSingerTag: true,
  autoFitSafeZone: true,
  showSafeZoneGuides: true,
  singerPresets: {
    male: {
      label: "Male",
      activeColor: "#38bdf8",
      inactiveColor: "#f0f9ff",
      fontFamily: "Outfit",
    },
    female: {
      label: "Female",
      activeColor: "#fb7185",
      inactiveColor: "#fff1f2",
      fontFamily: "Playfair Display",
    },
    duet: {
      label: "Together",
      activeColor: "#fbbf24",
      inactiveColor: "#fefce8",
      fontFamily: "Plus Jakarta Sans",
    },
  },
  showSongHeader: true,
  songHeaderMode: "intro",
  showVisualizer: true,
  visualizerStyle: "bars",
  showParticles: true,
  backgroundType: "preset",
  backdropId: "midnight_stage",
  gradientId: "obsidian_amber",
  backdropDim: 0.48,
  backdropBlur: 1,
  kenBurns: true,
};

export const DEFAULT_MIXER: MixerSettings = {
  instrumentalVolume: 1.0,
  guideVocalPercent: 12,
  instrumentalMuted: false,
  vocalSolo: false,
  bgmVolume: 0.35,
  bgmMuted: false,
  bgmOffsetMs: 0,
  bgmLoop: true,
  bgmFadeInSec: 1.5,
  bgmFadeOutSec: 2.5,
  masterVolume: 1.0,
};

export const DEFAULT_EXPORT: ExportSettings = {
  resolution: "1080p",
  fps: 60,
  qualityMbps: 16,
  preferredFormat: "auto",
};

export const RESOLUTION_DIMENSIONS: Record<
  ResolutionPreset,
  {
    label: string;
    platform: "YouTube" | "Instagram";
    tag: string;
    width: number;
    height: number;
    aspect: AspectRatioPreset;
    recommendedMbps: number;
    description: string;
  }
> = {
  "1080p": {
    label: "YouTube 1080p HD",
    platform: "YouTube",
    tag: "1920×1080",
    width: 1920,
    height: 1080,
    aspect: "16:9",
    recommendedMbps: 16,
    description: "Standard widescreen lyric video",
  },
  "1440p": {
    label: "YouTube 1440p QHD",
    platform: "YouTube",
    tag: "2560×1440",
    width: 2560,
    height: 1440,
    aspect: "16:9",
    recommendedMbps: 24,
    description: "High-clarity YouTube VP9 tier",
  },
  "4k": {
    label: "YouTube 4K UHD",
    platform: "YouTube",
    tag: "3840×2160",
    width: 3840,
    height: 2160,
    aspect: "16:9",
    recommendedMbps: 36,
    description: "Ultra-crisp broadcast export",
  },
  shorts: {
    label: "Instagram Reels",
    platform: "Instagram",
    tag: "1080×1920",
    width: 1080,
    height: 1920,
    aspect: "9:16",
    recommendedMbps: 14,
    description: "Vertical 9:16 with safe-zone auto-fit",
  },
  instagram_post: {
    label: "Instagram Post",
    platform: "Instagram",
    tag: "1080×1080",
    width: 1080,
    height: 1080,
    aspect: "1:1",
    recommendedMbps: 12,
    description: "Square 1:1 feed video with safe margins",
  },
};
