export type JobMode = 'converter' | 'extractor' | 'url';

export type JobStatus =
  | 'queued'
  | 'inspecting'
  | 'processing'
  | 'completed'
  | 'stopped'
  | 'error'
  | 'desktop-required';

export type OutputFormat =
  | 'MP4'
  | 'WEBM'
  | 'MP3'
  | 'WAV'
  | 'FLAC'
  | 'WEBP'
  | 'JPG'
  | 'PNG'
  | 'AVIF';

export type QualityPreset = 'compact' | 'balanced' | 'lossless';

export type UrlExtractMode = 'video' | 'audio' | 'images';

export interface ExtractedEntry {
  relativePath: string;
  size: number;
  isDir: boolean;
  downloadUrl?: string;
}

export interface UrlFormatOption {
  formatId: string;
  ext: string;
  resolution: string;
  filesizeApprox?: number;
  note: string;
}

export interface UrlMetadata {
  url: string;
  title: string;
  uploader?: string;
  durationSeconds?: number;
  thumbnail?: string;
  detectedMode: UrlExtractMode;
  imageAssets: string[];
  formats: UrlFormatOption[];
}

export interface MediaJob {
  id: string;
  mode: JobMode;
  status: JobStatus;
  name: string;
  sourceExt: string;
  file?: File;
  inputPath?: string;
  sourceUrl?: string;
  thumbnailUrl?: string;
  inputSize: number;
  outputSize?: number;
  outputFormat: OutputFormat;
  quality: QualityPreset;
  urlMode: UrlExtractMode;
  progress: number;
  stageLabel: string;
  outputPath?: string;
  queueFolder?: string;
  savedFileCount?: number;
  outputBlobUrl?: string;
  outputFileName?: string;
  extractedEntries?: ExtractedEntry[];
  extractedFileCount?: number;
  urlMetadata?: UrlMetadata;
  commandPreview: string;
  errorMessage?: string;
  createdAt: number;
}

export interface SidecarStatus {
  ffmpegAvailable: boolean;
  ffmpegPath: string;
  ytDlpAvailable: boolean;
  ytDlpPath: string;
}

export type ProGateReason =
  | 'batch'
  | 'lossless'
  | 'auto-sort'
  | 'upgrade';

export interface LicenseState {
  isPro: boolean;
  licenseKey: string | null;
  planLabel: string;
  activatedAt: string | null;
}
