export type LeftToolId =
  | "media"
  | "audio"
  | "lyrics"
  | "text"
  | "templates"
  | "backgrounds"
  | "effects"
  | "branding"
  | "settings";

export type InspectorTabId = "style" | "transform" | "animation" | "effects";

export type SelectedElementType =
  | "lyrics"
  | "background"
  | "watermark"
  | "intro"
  | "outro"
  | "overlay"
  | "audio"
  | "bgm";

export type SeparationMode =
  | "adaptive_spectral"
  | "stereo_cancel"
  | "deep_karaoke"
  | "acoustic_pocket"
  | "original";

export type StemId = "leadVocals" | "backingVocals" | "bass" | "drums" | "other";

export interface StemChannelSettings {
  volume: number; // 0..1.5
  muted: boolean;
  solo: boolean;
  pan: number; // -1 (L) .. +1 (R)
  deReverb?: boolean;
}

export interface FiveStemMixerState {
  vocalsGroupExpanded: boolean;
  vocalsGroupMuted: boolean;
  vocalsGroupSolo: boolean;
  vocalsGroupVolume: number; // 0..1.5
  hiFi: boolean;
  stems: Record<StemId, StemChannelSettings>;
}

export const DEFAULT_FIVE_STEM_MIXER: FiveStemMixerState = {
  vocalsGroupExpanded: true,
  vocalsGroupMuted: false,
  vocalsGroupSolo: false,
  vocalsGroupVolume: 1,
  hiFi: false,
  stems: {
    leadVocals: { volume: 0.0, muted: false, solo: false, pan: 0, deReverb: true },
    backingVocals: { volume: 0.4, muted: false, solo: false, pan: 0, deReverb: false },
    bass: { volume: 1.0, muted: false, solo: false, pan: 0 },
    drums: { volume: 1.0, muted: false, solo: false, pan: 0 },
    other: { volume: 1.0, muted: false, solo: false, pan: 0 },
  },
};

export type HighlightMode =
  | "sweep"
  | "word"
  | "line"
  | "bounce"
  | "underline"
  | "gradient"
  | "neon"
  | "fade"
  | "scale"
  | "dual";

export type TransitionMode = "slide" | "fade" | "rise";
export type AnimationEasing = "smooth" | "linear" | "snappy";
export type TextAlignMode = "center" | "left";
export type PositionPreset = "top" | "center" | "bottom" | "lower_third" | "custom";
export type AspectRatioPreset = "16:9" | "9:16" | "1:1" | "4:5" | "custom";
export type ResolutionPreset =
  | "720p"
  | "1080p"
  | "1440p"
  | "4k"
  | "shorts"
  | "instagram_post"
  | "instagram_portrait"
  | "custom";

export type BackgroundType = "preset" | "solid" | "gradient" | "custom_image" | "custom_video";
export type SingerRole = "male" | "female" | "duet" | "custom";
export type PreviewQuality = "draft" | "hd";
export type SyncStatus = "unsynced" | "ai" | "manual" | "review";
export type SyncMode = "ai" | "manual";
export type ManualSyncGranularity = "line" | "word";

export const PLAYBACK_SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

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
  syncStatus?: SyncStatus;
}

export interface LyricLine {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  words: SyncWord[];
  /** Distinguishes genuine word-level timing (AI/enhanced LRC) from estimated line-level timing */
  timingPrecision?: "word" | "line";
  /** Tracks whether timestamp is unsynced, AI-generated, manually corrected, or needs review */
  syncStatus?: SyncStatus;
  /** Optional per-line singer override (inherits parent stanza when unset) */
  singerRole?: SingerRole;
  activeColor?: string;
  inactiveColor?: string;
  fontFamily?: string;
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

export interface OverlayTextItem {
  id: string;
  text: string;
  xPercent: number; // 0-100
  yPercent: number; // 0-100
  startMs: number;
  endMs: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  opacity: number;
  backgroundBox: boolean;
  boxColor: string;
}

export interface BrandingSettings {
  channelName: string;
  logoDataUrl: string | null;
  watermarkText: string;
  watermarkPosition: "top_left" | "top_right" | "bottom_left" | "bottom_right";
  watermarkScale: number; // 0.5 to 2.0
  watermarkOpacity: number; // 0 to 1
  watermarkAlwaysOn: boolean;
  introEnabled: boolean;
  introDurationSec: number;
  introTitle: string;
  introSubtitle: string;
  outroEnabled: boolean;
  outroDurationSec: number;
  outroTitle: string;
  outroCredits: string;
  showSubscribeCta: boolean;
  brandColor: string;
  brandFont: string;
}

export interface TrackState {
  visible: boolean;
  locked: boolean;
}

export interface TrackStates {
  intro: TrackState;
  watermark: TrackState;
  overlay: TrackState;
  lyrics: TrackState;
  background: TrackState;
  audio: TrackState;
  bgm: TrackState;
}

export interface LyricStyle {
  fontFamily: string;
  fontSize: number; // Reference px at 1080p height
  fontWeight: number;
  letterSpacing: number; // px
  lineSpacing: number;
  stanzaGap: number;
  align: TextAlignMode;
  positionPreset: PositionPreset;
  horizontalOffset: number; // -40 to +40 (%)
  verticalOffset: number; // -40 to +40 (%)
  opacity: number; // 0 to 1

  // Colors & Text Styling
  activeColor: string;
  secondaryHighlightColor: string; // Used for gradient progression / gradient text
  inactiveColor: string;
  completedColor: string;
  nextStanzaColor: string;
  useGradientText: boolean;
  outlineColor: string;
  outlineWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetY: number;
  glowStrength: number;
  textContainerEnabled: boolean;
  textContainerColor: string;
  textContainerOpacity: number;
  textContainerRadius: number;

  // Animation & Karaoke Highlighting
  highlightMode: HighlightMode;
  transitionMode: TransitionMode;
  animationDurationMs: number;
  animationEasing: AnimationEasing;
  showCountdown: boolean;
  countdownSeconds: number;
  showInterlude: boolean;
  interludeThresholdSec: number;
  interludeLabel: string;
  showSingerTag: boolean;
  autoFitSafeZone: boolean;
  showSafeZoneGuides: boolean;
  showAlignmentGuides: boolean;

  singerPresets: Record<"male" | "female" | "duet", SingerStylePreset>;

  // Header
  showSongHeader: boolean;
  songHeaderMode: "intro" | "always" | "off";

  // Background & Visual Effects
  backgroundType: BackgroundType;
  backdropId: string;
  solidColor: string;
  gradientId: string;
  gradientFrom: string;
  gradientTo: string;
  backdropDim: number;
  backdropBlur: number;
  backdropOpacity: number;
  backdropScale: number;
  kenBurns: boolean;
  showVisualizer: boolean;
  visualizerStyle: "bars" | "pulse";
  visualizerIntensity: number; // 0.3 to 1.8
  showParticles: boolean;
  particleIntensity: number; // 0.2 to 1.6
  particleSpeed: number; // 0.3 to 2.0
  showBokeh: boolean;
  bokehIntensity: number; // 0 to 1
  cinematicLighting: boolean;
  vignetteStrength: number; // 0 to 0.9
  filmGrain: number; // 0 to 0.35
  colorOverlay: string;
  colorOverlayOpacity: number; // 0 to 0.6
}

export interface MixerSettings {
  instrumentalVolume: number;
  guideVocalPercent: number;
  instrumentalMuted: boolean;
  vocalSolo: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  bgmVolume: number;
  bgmMuted: boolean;
  bgmOffsetMs: number;
  bgmLoop: boolean;
  bgmFadeInSec: number;
  bgmFadeOutSec: number;
  masterVolume: number;
  playbackRate: number;
  trimStartMs: number;
  trimEndMs: number;
}

export interface ExportSettings {
  filename: string;
  resolution: ResolutionPreset;
  customWidth: number;
  customHeight: number;
  fps: 30 | 60;
  qualityMbps: number;
  audioKbps: 128 | 192 | 256 | 320;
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

export interface ProjectAsset {
  id: string;
  name: string;
  kind: "audio" | "image" | "video" | "logo";
  url: string;
  sizeBytes: number;
  addedAt: number;
}

export interface SavedTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  accent: string;
  bgPreview: string;
  sampleLine: string;
  recommendedAspect?: ResolutionPreset;
  isCustom?: boolean;
  stylePatch: Partial<LyricStyle>;
}

export interface SavedLyricsRecord {
  id: string;
  title: string;
  artist: string;
  rawLyrics: string;
  stanzas?: LyricStanza[];
  hasTimestamps: boolean;
  lineCount: number;
  updatedAt: number;
}

export interface ProjectRecord {
  id: string;
  name: string;
  songTitle: string;
  songArtist: string;
  durationMs: number;
  aspect: AspectRatioPreset;
  resolution: ResolutionPreset;
  status: "draft" | "exported";
  lastModified: number;
  thumbnailSrc?: string;
  accentColor: string;
  rawLyrics: string;
  stanzas: LyricStanza[];
  overlays: OverlayTextItem[];
  style: LyricStyle;
  branding: BrandingSettings;
  mixer: MixerSettings;
  exportSettings: ExportSettings;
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
  { id: "obsidian_violet", name: "Obsidian Violet", from: "#0d0f15", via: "#1e1635", to: "#0d0f15" },
  { id: "midnight_slate", name: "Midnight Slate", from: "#060913", via: "#111827", to: "#090d16" },
  { id: "obsidian_amber", name: "Warm Amber", from: "#09090b", via: "#1c140d", to: "#09090b" },
  { id: "velvet_crimson", name: "Velvet Dusk", from: "#10080a", via: "#271115", to: "#0b090c" },
  { id: "forest_night", name: "Deep Pine", from: "#060d0b", via: "#11221c", to: "#070b0a" },
];

export const LYRIC_FONTS = [
  { label: "Inter", value: "Inter" },
  { label: "Outfit", value: "Outfit" },
  { label: "Plus Jakarta Sans", value: "Plus Jakarta Sans" },
  { label: "Manrope", value: "Manrope" },
  { label: "Bricolage Grotesque", value: "Bricolage Grotesque" },
  { label: "Playfair Display", value: "Playfair Display" },
  { label: "Cormorant Garamond", value: "Cormorant Garamond" },
  { label: "Lora", value: "Lora" },
  { label: "Oswald", value: "Oswald" },
];

export const HIGHLIGHT_PRESETS: Array<{ id: HighlightMode; label: string; summary: string }> = [
  { id: "sweep", label: "Classic Sweep", summary: "Left-to-right karaoke fill" },
  { id: "word", label: "Word Change", summary: "Word-by-word color switch" },
  { id: "line", label: "Line Highlight", summary: "Full active line glow" },
  { id: "bounce", label: "Bounce Marker", summary: "Moving dot over active word" },
  { id: "underline", label: "Underline", summary: "Animated progress bar below text" },
  { id: "gradient", label: "Gradient Flow", summary: "Two-tone gradient wipe" },
  { id: "neon", label: "Neon Glow", summary: "High-energy luminous highlight" },
  { id: "fade", label: "Fade Reveal", summary: "Soft crossfade word reveal" },
  { id: "scale", label: "Word Scale", summary: "Gentle active word pop" },
  { id: "dual", label: "Dual Line", summary: "Balanced two-stanza contrast" },
];

export const DEFAULT_BRANDING: BrandingSettings = {
  channelName: "Cadence Lyrics",
  logoDataUrl: null,
  watermarkText: "",
  watermarkPosition: "bottom_right",
  watermarkScale: 1,
  watermarkOpacity: 0.72,
  watermarkAlwaysOn: true,
  introEnabled: false,
  introDurationSec: 3.5,
  introTitle: "",
  introSubtitle: "Official Karaoke Version",
  outroEnabled: false,
  outroDurationSec: 4,
  outroTitle: "Thanks for singing along",
  outroCredits: "Produced in Cadence Studio",
  showSubscribeCta: true,
  brandColor: "#8b5cf6",
  brandFont: "Outfit",
};

export const DEFAULT_TRACK_STATES: TrackStates = {
  intro: { visible: true, locked: false },
  watermark: { visible: true, locked: false },
  overlay: { visible: true, locked: false },
  lyrics: { visible: true, locked: false },
  background: { visible: true, locked: false },
  audio: { visible: true, locked: false },
  bgm: { visible: true, locked: false },
};

export const DEFAULT_STYLE: LyricStyle = {
  fontFamily: "Outfit",
  fontSize: 66,
  fontWeight: 700,
  letterSpacing: 0,
  lineSpacing: 1.32,
  stanzaGap: 76,
  align: "center",
  positionPreset: "center",
  horizontalOffset: 0,
  verticalOffset: 2,
  opacity: 1,

  activeColor: "#a78bfa",
  secondaryHighlightColor: "#34d399",
  inactiveColor: "#f8fafc",
  completedColor: "#a78bfa",
  nextStanzaColor: "#a1a1aa",
  useGradientText: false,
  outlineColor: "#000000",
  outlineWidth: 3,
  shadowColor: "rgba(0,0,0,0.7)",
  shadowBlur: 14,
  shadowOffsetY: 3,
  glowStrength: 18,
  textContainerEnabled: false,
  textContainerColor: "#0d0f15",
  textContainerOpacity: 0.55,
  textContainerRadius: 16,

  highlightMode: "sweep",
  transitionMode: "slide",
  animationDurationMs: 1200,
  animationEasing: "smooth",
  showCountdown: true,
  countdownSeconds: 5,
  showInterlude: true,
  interludeThresholdSec: 3.5,
  interludeLabel: "Instrumental Interlude",
  showSingerTag: false,
  autoFitSafeZone: true,
  showSafeZoneGuides: true,
  showAlignmentGuides: true,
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
      activeColor: "#a78bfa",
      inactiveColor: "#f8fafc",
      fontFamily: "Plus Jakarta Sans",
    },
  },
  showSongHeader: true,
  songHeaderMode: "intro",

  backgroundType: "preset",
  backdropId: "midnight_stage",
  solidColor: "#0d0f15",
  gradientId: "obsidian_violet",
  gradientFrom: "#0d0f15",
  gradientTo: "#1e1635",
  backdropDim: 0.48,
  backdropBlur: 1,
  backdropOpacity: 1,
  backdropScale: 1,
  kenBurns: true,
  showVisualizer: true,
  visualizerStyle: "bars",
  visualizerIntensity: 1.0,
  showParticles: true,
  particleIntensity: 0.9,
  particleSpeed: 1.0,
  showBokeh: false,
  bokehIntensity: 0.45,
  cinematicLighting: true,
  vignetteStrength: 0.48,
  filmGrain: 0,
  colorOverlay: "#8b5cf6",
  colorOverlayOpacity: 0,
};

export const DEFAULT_MIXER: MixerSettings = {
  instrumentalVolume: 1.0,
  guideVocalPercent: 12,
  instrumentalMuted: false,
  vocalSolo: false,
  fadeInSec: 0,
  fadeOutSec: 0,
  bgmVolume: 0.35,
  bgmMuted: false,
  bgmOffsetMs: 0,
  bgmLoop: true,
  bgmFadeInSec: 1.5,
  bgmFadeOutSec: 2.5,
  masterVolume: 1.0,
  playbackRate: 1.0,
  trimStartMs: 0,
  trimEndMs: 0,
};

export const DEFAULT_EXPORT: ExportSettings = {
  filename: "cadence-karaoke",
  resolution: "1080p",
  customWidth: 1920,
  customHeight: 1080,
  fps: 30,
  qualityMbps: 12,
  audioKbps: 192,
  preferredFormat: "auto",
};

export const RESOLUTION_DIMENSIONS: Record<
  ResolutionPreset,
  {
    label: string;
    platform: "YouTube" | "Instagram" | "Custom";
    tag: string;
    width: number;
    height: number;
    aspect: AspectRatioPreset;
    recommendedMbps: number;
    description: string;
  }
> = {
  "720p": {
    label: "YouTube 720p HD",
    platform: "YouTube",
    tag: "1280×720",
    width: 1280,
    height: 720,
    aspect: "16:9",
    recommendedMbps: 8,
    description: "Fast draft landscape export",
  },
  "1080p": {
    label: "YouTube Standard",
    platform: "YouTube",
    tag: "1920×1080",
    width: 1920,
    height: 1080,
    aspect: "16:9",
    recommendedMbps: 12,
    description: "Full HD widescreen lyric video",
  },
  "1440p": {
    label: "YouTube 1440p QHD",
    platform: "YouTube",
    tag: "2560×1440",
    width: 2560,
    height: 1440,
    aspect: "16:9",
    recommendedMbps: 18,
    description: "High-clarity YouTube VP9 tier",
  },
  "4k": {
    label: "YouTube 4K UHD",
    platform: "YouTube",
    tag: "3840×2160",
    width: 3840,
    height: 2160,
    aspect: "16:9",
    recommendedMbps: 24,
    description: "Ultra-crisp broadcast export",
  },
  shorts: {
    label: "Instagram Reels / Shorts",
    platform: "Instagram",
    tag: "1080×1920",
    width: 1080,
    height: 1920,
    aspect: "9:16",
    recommendedMbps: 12,
    description: "Vertical 9:16 with safe-zone auto-fit",
  },
  instagram_post: {
    label: "Instagram Square",
    platform: "Instagram",
    tag: "1080×1080",
    width: 1080,
    height: 1080,
    aspect: "1:1",
    recommendedMbps: 10,
    description: "Square 1:1 feed video with safe margins",
  },
  instagram_portrait: {
    label: "Instagram Feed 4:5",
    platform: "Instagram",
    tag: "1080×1350",
    width: 1080,
    height: 1350,
    aspect: "4:5",
    recommendedMbps: 10,
    description: "Tall portrait feed composition",
  },
  custom: {
    label: "Custom Export",
    platform: "Custom",
    tag: "Custom",
    width: 1920,
    height: 1080,
    aspect: "custom",
    recommendedMbps: 12,
    description: "User-defined pixel dimensions",
  },
};

export function getExportDimensions(settings: ExportSettings): {
  width: number;
  height: number;
  aspect: AspectRatioPreset;
  tag: string;
} {
  if (settings.resolution === "custom") {
    const rawW = Math.max(480, Math.min(3840, Math.round(settings.customWidth || 1920)));
    const rawH = Math.max(480, Math.min(3840, Math.round(settings.customHeight || 1080)));
    const w = Math.max(480, Math.floor(rawW / 2) * 2);
    const h = Math.max(480, Math.floor(rawH / 2) * 2);
    return { width: w, height: h, aspect: "custom", tag: `${w}×${h}` };
  }
  const meta = RESOLUTION_DIMENSIONS[settings.resolution];
  return { width: meta.width, height: meta.height, aspect: meta.aspect, tag: meta.tag };
}
