import { gunzipSync, unzipSync } from 'fflate';
import type {
  ExtractedEntry,
  JobMode,
  MediaJob,
  OutputFormat,
  QualityPreset,
  SidecarStatus,
  UrlExtractMode,
  UrlMetadata,
} from '../types/media';

export const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'avif',
  'heic',
  'gif',
  'bmp',
]);

export const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'mov',
  'mkv',
  'webm',
  'avi',
  'm4v',
]);

export const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'wav',
  'flac',
  'm4a',
  'ogg',
  'aac',
]);

export const ARCHIVE_EXTENSIONS = new Set([
  'zip',
  'tar',
  'gz',
  'tgz',
  '7z',
  'rar',
]);

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function extractExtension(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.gz')) return 'tar.gz';
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1 || dotIdx === lower.length - 1) return '';
  return lower.slice(dotIdx + 1);
}

export function extractBaseName(pathOrName: string): string {
  const segments = pathOrName.split(/[\\/]/);
  return segments[segments.length - 1] || pathOrName;
}

export function stripExtension(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.gz')) return filename.slice(0, -7);
  const dotIdx = filename.lastIndexOf('.');
  return dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
}

export function detectJobModeFromExt(ext: string): JobMode {
  const clean = ext.toLowerCase();
  if (clean === 'tar.gz' || ARCHIVE_EXTENSIONS.has(clean)) {
    return 'extractor';
  }
  return 'converter';
}

export function isImageExt(ext: string): boolean {
  return IMAGE_EXTENSIONS.has(ext.toLowerCase());
}

export function isVideoExt(ext: string): boolean {
  return VIDEO_EXTENSIONS.has(ext.toLowerCase());
}

export function isAudioExt(ext: string): boolean {
  return AUDIO_EXTENSIONS.has(ext.toLowerCase());
}

export function getSuggestedFormatsForExt(ext: string): OutputFormat[] {
  const lower = ext.toLowerCase();
  if (IMAGE_EXTENSIONS.has(lower)) {
    return ['WEBP', 'JPG', 'PNG', 'AVIF'];
  }
  if (AUDIO_EXTENSIONS.has(lower)) {
    return ['MP3', 'WAV', 'FLAC'];
  }
  return ['MP4', 'WEBM', 'MP3', 'WEBP', 'JPG', 'PNG'];
}

export function pickDefaultOutputFormat(
  sourceExt: string,
  routeDefaultFormat?: OutputFormat
): OutputFormat {
  const lower = sourceExt.toLowerCase();
  if (IMAGE_EXTENSIONS.has(lower)) {
    if (
      routeDefaultFormat &&
      ['JPG', 'PNG', 'WEBP', 'AVIF'].includes(routeDefaultFormat)
    ) {
      return routeDefaultFormat;
    }
    return lower === 'jpg' || lower === 'jpeg' ? 'WEBP' : 'JPG';
  }
  if (AUDIO_EXTENSIONS.has(lower)) {
    return lower === 'mp3' ? 'WAV' : 'MP3';
  }
  if (
    routeDefaultFormat &&
    ['MP4', 'WEBM', 'MP3'].includes(routeDefaultFormat)
  ) {
    return routeDefaultFormat;
  }
  return 'MP4';
}

export function detectUrlMode(url: string): UrlExtractMode {
  const lower = url.toLowerCase();
  if (
    /\.(png|jpe?g|webp|avif|gif)(\?.*)?$/.test(lower) ||
    lower.includes('imgur.com') ||
    lower.includes('pinterest.') ||
    lower.includes('unsplash.com') ||
    lower.includes('/photo/') ||
    lower.includes('/p/')
  ) {
    return 'images';
  }
  if (
    /\.(mp3|wav|flac|m4a|ogg)(\?.*)?$/.test(lower) ||
    lower.includes('soundcloud.com') ||
    lower.includes('bandcamp.com') ||
    lower.includes('podcasts.') ||
    lower.includes('music.youtube.com')
  ) {
    return 'audio';
  }
  return 'video';
}

export function buildCommandPreview(params: {
  mode: JobMode;
  name: string;
  outputFormat: OutputFormat;
  quality: QualityPreset;
  urlMode?: UrlExtractMode;
  sourceUrl?: string;
}): string {
  const { mode, name, outputFormat, quality, urlMode, sourceUrl } = params;
  const stem = stripExtension(name);
  const fmt = outputFormat.toLowerCase();

  if (mode === 'extractor') {
    return `omnimedia-rs extract --zip-slip-guard "${name}" --out "./${stem}"`;
  }

  if (mode === 'url') {
    const safeUrl = sourceUrl || name;
    if (urlMode === 'audio') {
      const q = quality === 'lossless' ? '0' : quality === 'compact' ? '128K' : '192K';
      return `yt-dlp -x --audio-format mp3 --audio-quality ${q} "${safeUrl}"`;
    }
    if (urlMode === 'images') {
      return `yt-dlp --ignore-errors --ignore-no-formats-error --write-thumbnail --convert-thumbnails png --skip-download "${safeUrl}"`;
    }
    const sel =
      quality === 'lossless'
        ? 'bestvideo+bestaudio/best'
        : quality === 'compact'
          ? 'bestvideo[height<=720]+bestaudio/best'
          : 'bestvideo[height<=1080]+bestaudio/best';
    return `yt-dlp -f "${sel}" --merge-output-format mp4 "${safeUrl}"`;
  }

  // Converter mode
  if (['jpg', 'png', 'webp', 'avif'].includes(fmt)) {
    const qFlag =
      fmt === 'jpg'
        ? `-q:v ${quality === 'lossless' ? 2 : quality === 'compact' ? 7 : 4}`
        : fmt === 'webp'
          ? `-quality ${quality === 'lossless' ? 100 : quality === 'compact' ? 72 : 86}`
          : '';
    return `ffmpeg -y -i "${name}" -frames:v 1 ${qFlag} "${stem}.${fmt}"`.replace(/\s+/g, ' ');
  }

  if (fmt === 'mp3' || fmt === 'wav' || fmt === 'flac') {
    const br = quality === 'lossless' ? '320k' : quality === 'compact' ? '128k' : '192k';
    return `ffmpeg -y -i "${name}" -vn -b:a ${br} "${stem}.${fmt}"`;
  }

  const crf = quality === 'lossless' ? 16 : quality === 'compact' ? 28 : 22;
  const vcodec = fmt === 'webm' ? 'libvpx-vp9' : 'libx264';
  return `ffmpeg -y -i "${name}" -c:v ${vcodec} -crf ${crf} "${stem}.${fmt}"`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatSizeDelta(inputSize: number, outputSize?: number): {
  label: string;
  isSmaller: boolean;
} | null {
  if (!outputSize || inputSize <= 0) return null;
  const deltaPct = Math.round(((outputSize - inputSize) / inputSize) * 100);
  const sign = deltaPct > 0 ? '+' : '';
  return {
    label: `${formatBytes(inputSize)} → ${formatBytes(outputSize)} (${sign}${deltaPct}%)`,
    isSmaller: deltaPct <= 0,
  };
}

// ============================================================================
// Browser-Side Processing Engines (Web Fallback when __TAURI_INTERNALS__ absent)
// ============================================================================

function sanitizeArchivePath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === '..' || seg === '.' || seg.includes('\0')) {
      return null;
    }
  }
  return segments.join('/');
}

function parsePosixTar(tarBytes: Uint8Array): Array<{ name: string; data: Uint8Array; isDir: boolean }> {
  const results: Array<{ name: string; data: Uint8Array; isDir: boolean }> = [];
  const decoder = new TextDecoder('utf-8');
  let offset = 0;

  while (offset + 512 <= tarBytes.length) {
    const header = tarBytes.subarray(offset, offset + 512);
    // Check for empty 512-byte EOF block
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = decoder.decode(header.subarray(0, 100)).replace(/\0.*$/, '');
    const rawPrefix = decoder.decode(header.subarray(345, 500)).replace(/\0.*$/, '');
    const fullName = rawPrefix ? `${rawPrefix}/${rawName}` : rawName;
    const rawSize = decoder
      .decode(header.subarray(124, 136))
      .replace(/\0.*$/, '')
      .trim();
    const size = parseInt(rawSize, 8) || 0;
    const typeFlag = String.fromCharCode(header[156]);

    offset += 512;
    const contentEnd = offset + size;

    // Skip symlinks/hardlinks ('1' or '2') for security
    if (typeFlag !== '1' && typeFlag !== '2') {
      const safeName = sanitizeArchivePath(fullName);
      if (safeName) {
        const isDir = typeFlag === '5' || fullName.endsWith('/');
        const data = isDir ? new Uint8Array(0) : tarBytes.slice(offset, Math.min(contentEnd, tarBytes.length));
        results.push({ name: safeName, data, isDir });
      }
    }

    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;
  }

  return results;
}

export async function extractArchiveInBrowser(
  file: File,
  onProgress: (percent: number, stage: string) => void
): Promise<{
  entries: ExtractedEntry[];
  fileCount: number;
  totalBytes: number;
  desktopRequired?: string;
}> {
  const ext = extractExtension(file.name);
  if (ext === '7z' || ext === 'rar') {
    return {
      entries: [],
      fileCount: 0,
      totalBytes: 0,
      desktopRequired: `Native .${ext.toUpperCase()} archive extraction requires OmniMedia Desktop for full multi-threaded speed.`,
    };
  }

  onProgress(15, 'Reading archive bytes locally');
  const buf = new Uint8Array(await file.arrayBuffer());
  const entries: ExtractedEntry[] = [];
  let totalBytes = 0;

  if (ext === 'zip') {
    onProgress(45, 'Unpacking ZIP via fflate (Zip Slip protected)');
    const unzipped = unzipSync(buf);
    const keys = Object.keys(unzipped);
    const total = Math.max(keys.length, 1);

    keys.forEach((rawKey, idx) => {
      const isDir = rawKey.endsWith('/');
      const safePath = sanitizeArchivePath(rawKey);
      if (!safePath) return;

      const bytes = unzipped[rawKey];
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blobUrl = isDir ? undefined : URL.createObjectURL(new Blob([copy]));
      totalBytes += isDir ? 0 : bytes.byteLength;

      entries.push({
        relativePath: safePath,
        size: bytes.byteLength,
        isDir,
        downloadUrl: blobUrl,
      });

      if (idx % 10 === 0) {
        onProgress(45 + ((idx + 1) / total) * 50, `Extracted ${idx + 1}/${total} entries`);
      }
    });
  } else if (ext === 'tar' || ext === 'tar.gz' || ext === 'tgz') {
    onProgress(40, ext === 'tar' ? 'Parsing TAR entries' : 'Decompressing GZIP stream via fflate');
    const tarBytes = ext === 'tar' ? buf : gunzipSync(buf);
    onProgress(70, 'Unpacking POSIX TAR entries locally');
    const parsed = parsePosixTar(tarBytes);

    for (const item of parsed) {
      const copy = new Uint8Array(item.data.byteLength);
      copy.set(item.data);
      const blobUrl = item.isDir ? undefined : URL.createObjectURL(new Blob([copy]));
      totalBytes += item.isDir ? 0 : item.data.byteLength;
      entries.push({
        relativePath: item.name,
        size: item.data.byteLength,
        isDir: item.isDir,
        downloadUrl: blobUrl,
      });
    }
  } else if (ext === 'gz') {
    onProgress(55, 'Decompressing GZIP file via fflate');
    const decompressed = gunzipSync(buf);
    const copy = new Uint8Array(decompressed.byteLength);
    copy.set(decompressed);
    const outName = stripExtension(file.name) || 'decompressed.bin';
    totalBytes = decompressed.byteLength;
    entries.push({
      relativePath: outName,
      size: decompressed.byteLength,
      isDir: false,
      downloadUrl: URL.createObjectURL(new Blob([copy])),
    });
  } else {
    return {
      entries: [],
      fileCount: 0,
      totalBytes: 0,
      desktopRequired: `Archive format .${ext} is handled by OmniMedia Desktop.`,
    };
  }

  const fileCount = entries.filter((e) => !e.isDir).length;
  onProgress(100, `Extracted ${fileCount} file${fileCount === 1 ? '' : 's'} in-browser`);
  return { entries, fileCount, totalBytes };
}

async function decodeImageToCanvasSource(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx) => ctx.drawImage(bitmap, 0, 0),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx) => ctx.drawImage(img, 0, 0),
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Browser could not decode this image format natively.'));
    };
    img.src = url;
  });
}

export async function convertImageInBrowser(
  file: File,
  outputFormat: OutputFormat,
  quality: QualityPreset,
  onProgress: (percent: number, stage: string) => void
): Promise<{
  blobUrl: string;
  outputSize: number;
  outputFileName: string;
}> {
  onProgress(18, 'Decoding image onto local HTML5 Canvas');
  const decoded = await decodeImageToCanvasSource(file);

  try {
    const canvas = document.createElement('canvas');
    const scale = quality === 'compact' && Math.max(decoded.width, decoded.height) > 2560
      ? 2560 / Math.max(decoded.width, decoded.height)
      : 1;
    canvas.width = Math.max(1, Math.round(decoded.width * scale));
    canvas.height = Math.max(1, Math.round(decoded.height * scale));

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    if (outputFormat === 'JPG') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale(scale, scale);
    decoded.draw(ctx);

    onProgress(62, `Encoding ${outputFormat} (${quality} preset)`);

    const mimeMap: Record<string, string> = {
      PNG: 'image/png',
      JPG: 'image/jpeg',
      WEBP: 'image/webp',
      AVIF: 'image/avif',
    };
    const targetMime = mimeMap[outputFormat] || 'image/webp';
    const qualityVal =
      quality === 'compact' ? 0.68 : quality === 'lossless' ? 0.98 : 0.86;

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error(`Browser failed to encode ${outputFormat}.`));
        },
        targetMime,
        outputFormat === 'PNG' ? undefined : qualityVal
      );
    });

    const blobUrl = URL.createObjectURL(blob);
    const actualExt =
      outputFormat === 'AVIF' && blob.type === 'image/png'
        ? 'png'
        : outputFormat.toLowerCase();
    const outputFileName = `${stripExtension(file.name)}.${actualExt}`;

    onProgress(100, `Converted to ${actualExt.toUpperCase()} locally`);
    return {
      blobUrl,
      outputSize: blob.size,
      outputFileName,
    };
  } finally {
    decoded.cleanup();
  }
}

// ============================================================================
// Tauri Desktop IPC Wrappers
// ============================================================================

export async function listenToProgressEvents(
  handler: (event: {
    jobId: string;
    percent: number;
    stage: string;
    detail: string;
    queueFolder?: string | null;
  }) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<{
    jobId: string;
    percent: number;
    stage: string;
    detail: string;
    queueFolder?: string | null;
  }>('omnimedia-progress', (ev) => {
    handler(ev.payload);
  });
  return unlisten;
}

export async function cancelDesktopJob(jobId: string): Promise<{
  jobId: string;
  queueFolder?: string | null;
  preserved: boolean;
} | null> {
  if (!isTauriRuntime()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('cancel_job', { jobId });
}

export async function getDesktopDefaultOutputDir(): Promise<string> {
  if (!isTauriRuntime()) return 'Browser Downloads';
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('get_default_output_dir');
}

export async function getDesktopSidecarStatus(): Promise<SidecarStatus | null> {
  if (!isTauriRuntime()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<SidecarStatus>('check_sidecars');
}

export async function pickDesktopOutputDir(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    directory: true,
    multiple: false,
    title: 'Choose OmniMedia Output Folder',
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickDesktopFiles(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    multiple: true,
    title: 'Select Media or Archive Files',
    filters: [
      {
        name: 'Media & Archives',
        extensions: [
          'mp4',
          'mov',
          'mkv',
          'webm',
          'mp3',
          'wav',
          'flac',
          'png',
          'jpg',
          'jpeg',
          'webp',
          'heic',
          'avif',
          'zip',
          'tar',
          'gz',
          'tgz',
          '7z',
          'rar',
        ],
      },
    ],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function openDesktopFolder(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_output_folder', { path });
}

export async function inspectUrl(url: string): Promise<UrlMetadata | null> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<UrlMetadata>('inspect_url_media', { url });
  }
  return null;
}

export interface ProcessJobCallbacks {
  onProgress: (percent: number, stage: string) => void;
}

export interface ProcessJobOutcome {
  status: 'completed' | 'stopped' | 'desktop-required' | 'error';
  outputPath?: string;
  queueFolder?: string;
  outputSize?: number;
  savedFileCount?: number;
  outputBlobUrl?: string;
  outputFileName?: string;
  extractedEntries?: ExtractedEntry[];
  extractedFileCount?: number;
  errorMessage?: string;
  commandUsed?: string;
}

/**
 * Unified Dual-Target execution entrypoint: routes cleanly to Rust/Tauri sidecars
 * on desktop, or in-browser Canvas/fflate engines on the Web.
 */
export async function processMediaJob(
  job: MediaJob,
  options: { outputDir?: string; autoSort: boolean },
  callbacks: ProcessJobCallbacks
): Promise<ProcessJobOutcome> {
  const desktop = isTauriRuntime();

  // ---- DESKTOP MODE (Tauri v2 + Rust + FFmpeg / yt-dlp sidecars) ----
  if (desktop) {
    const { invoke } = await import('@tauri-apps/api/core');

    if (job.mode === 'extractor') {
      if (!job.inputPath) {
        return {
          status: 'error',
          errorMessage: 'Desktop extractor requires a local file path. Use the file picker or native drag-and-drop.',
        };
      }
      const res = await invoke<{
        outputDir: string;
        queueFolder: string;
        fileCount: number;
        totalBytes: number;
        entries: ExtractedEntry[];
        stopped: boolean;
      }>('extract_archive', {
        jobId: job.id,
        archivePath: job.inputPath,
        outputDir: options.outputDir || null,
        autoSort: options.autoSort,
      });
      return {
        status: res.stopped ? 'stopped' : 'completed',
        outputPath: res.queueFolder || res.outputDir,
        queueFolder: res.queueFolder || res.outputDir,
        outputSize: res.totalBytes,
        savedFileCount: res.fileCount,
        extractedEntries: res.entries,
        extractedFileCount: res.fileCount,
      };
    }

    if (job.mode === 'url') {
      if (!job.sourceUrl) {
        return { status: 'error', errorMessage: 'Missing source URL.' };
      }
      const res = await invoke<{
        outputPath: string;
        queueFolder: string;
        outputSize: number;
        fileCount: number;
        title?: string;
        commandUsed: string;
        stopped: boolean;
      }>('download_url_media', {
        jobId: job.id,
        url: job.sourceUrl,
        mode: job.urlMode,
        quality: job.quality,
        outputDir: options.outputDir || null,
        autoSort: options.autoSort,
      });
      return {
        status: res.stopped ? 'stopped' : 'completed',
        outputPath: res.queueFolder || res.outputPath,
        queueFolder: res.queueFolder || res.outputPath,
        outputSize: res.outputSize,
        savedFileCount: res.fileCount,
        commandUsed: res.commandUsed,
      };
    }

    // Converter mode on Desktop
    if (!job.inputPath) {
      return {
        status: 'error',
        errorMessage: 'Desktop converter requires a local file path.',
      };
    }
    const res = await invoke<{
      outputPath: string;
      queueFolder: string;
      outputSize: number;
      inputSize: number;
      commandUsed: string;
      stopped: boolean;
    }>('convert_media', {
      jobId: job.id,
      inputPath: job.inputPath,
      outputFormat: job.outputFormat.toLowerCase(),
      presetQuality: job.quality,
      outputDir: options.outputDir || null,
      autoSort: options.autoSort,
    });
    return {
      status: res.stopped ? 'stopped' : 'completed',
      outputPath: res.queueFolder || res.outputPath,
      queueFolder: res.queueFolder || res.outputPath,
      outputSize: res.outputSize,
      savedFileCount: res.stopped ? (res.outputSize > 0 ? 1 : 0) : 1,
      commandUsed: res.commandUsed,
    };
  }

  // ---- WEB MODE (Zero-server-cost Browser Fallback) ----
  if (job.mode === 'extractor') {
    if (!job.file) {
      return { status: 'error', errorMessage: 'No archive file attached.' };
    }
    const result = await extractArchiveInBrowser(job.file, callbacks.onProgress);
    if (result.desktopRequired) {
      return {
        status: 'desktop-required',
        errorMessage: result.desktopRequired,
      };
    }
    return {
      status: 'completed',
      outputSize: result.totalBytes,
      extractedEntries: result.entries,
      extractedFileCount: result.fileCount,
    };
  }

  if (job.mode === 'url') {
    callbacks.onProgress(35, 'Checking browser CORS & asset availability');
    // Browser sandbox cannot invoke yt-dlp or bypass cross-origin media streams
    return {
      status: 'desktop-required',
      errorMessage:
        'Browser security restricts direct multi-stream URL extraction. Open OmniMedia Desktop to save MP4, MP3 & thumbnails at full native speed via yt-dlp.',
    };
  }

  // Converter mode in Web Browser
  if (!job.file) {
    return { status: 'error', errorMessage: 'No local file loaded.' };
  }

  const imageTarget = ['PNG', 'JPG', 'WEBP', 'AVIF'].includes(job.outputFormat);
  if (isImageExt(job.sourceExt) && imageTarget) {
    try {
      const converted = await convertImageInBrowser(
        job.file,
        job.outputFormat,
        job.quality,
        callbacks.onProgress
      );
      return {
        status: 'completed',
        outputBlobUrl: converted.blobUrl,
        outputSize: converted.outputSize,
        outputFileName: converted.outputFileName,
      };
    } catch (err) {
      if (job.sourceExt === 'heic') {
        return {
          status: 'desktop-required',
          errorMessage:
            'Your browser does not natively decode Apple HEIC. Use OmniMedia Desktop for instant hardware-accelerated HEIC → JPG batch conversion.',
        };
      }
      return {
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'Browser image conversion failed.',
      };
    }
  }

  // Heavy video/audio transcoding in Web mode -> crisp Desktop App handoff
  return {
    status: 'desktop-required',
    errorMessage: `Full ${job.sourceExt.toUpperCase()} → ${job.outputFormat} transcoding runs locally with native FFmpeg in OmniMedia Desktop (zero browser memory limits).`,
  };
}
