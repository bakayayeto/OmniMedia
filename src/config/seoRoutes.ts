import type { JobMode, OutputFormat, UrlExtractMode } from '../types/media';

export type SeoRoutePath =
  | '/'
  | '/heic-to-jpg'
  | '/mov-to-mp4'
  | '/zip-extractor'
  | '/media-downloader';

export interface SeoRouteConfig {
  path: SeoRoutePath;
  shortLabel: string;
  badge: string;
  headline: string;
  subheadline: string;
  metaTitle: string;
  metaDescription: string;
  defaultMode: JobMode;
  defaultFormat: OutputFormat;
  defaultUrlMode?: UrlExtractMode;
  acceptedHint: string;
  focusUrlBar?: boolean;
  accentColor: string;
}

export const SEO_ROUTES: Record<SeoRoutePath, SeoRouteConfig> = {
  '/': {
    path: '/',
    shortLabel: 'All Tools',
    badge: 'LOCAL MEDIA & FILE PRODUCTIVITY SUITE',
    headline: 'Convert, extract & back up media locally.',
    subheadline:
      'Zero cloud uploads. Hardware-speed FFmpeg, native Rust archive safety, and instant in-browser processing.',
    metaTitle: 'OmniMedia — Local-First File Converter, Archive Extractor & Media Suite',
    metaDescription:
      'Convert media and images, extract ZIP/TAR archives safely, and back up your media assets 100% locally with zero server uploads.',
    defaultMode: 'converter',
    defaultFormat: 'MP4',
    acceptedHint: 'MP4, MOV, MKV, MP3, WAV, PNG, JPG, WEBP, HEIC, ZIP, TAR, GZ',
    accentColor: '#21ffc0',
  },
  '/heic-to-jpg': {
    path: '/heic-to-jpg',
    shortLabel: 'HEIC → JPG',
    badge: 'LOCAL IMAGE CONVERTER',
    headline: 'Convert HEIC & photos to JPG locally.',
    subheadline:
      'Drop iPhone HEIC, PNG, or WEBP shots for instant local JPG compression with exact size savings and zero cloud uploads.',
    metaTitle: 'HEIC to JPG Local Converter — OmniMedia Suite',
    metaDescription:
      'Convert HEIC, PNG, and WEBP images to JPG 100% locally on your device. No file limits, no cloud servers, full privacy.',
    defaultMode: 'converter',
    defaultFormat: 'JPG',
    acceptedHint: 'HEIC, PNG, WEBP, AVIF, JPG → JPG',
    accentColor: '#38bdf8',
  },
  '/mov-to-mp4': {
    path: '/mov-to-mp4',
    shortLabel: 'MOV → MP4',
    badge: 'LOCAL VIDEO TRANSCODER',
    headline: 'Transcode MOV to MP4 at hardware speed.',
    subheadline:
      'Convert QuickTime MOV, MKV, and WebM recordings to universally playable H.264 MP4 locally via native FFmpeg.',
    metaTitle: 'MOV to MP4 Local Video Converter — OmniMedia Suite',
    metaDescription:
      'Convert MOV and MKV videos to fast-start MP4 locally with FFmpeg. Choose Compact, Balanced, or Lossless 4K presets.',
    defaultMode: 'converter',
    defaultFormat: 'MP4',
    acceptedHint: 'MOV, MKV, WEBM, MP4 → MP4 (H.264 + AAC)',
    accentColor: '#38bdf8',
  },
  '/zip-extractor': {
    path: '/zip-extractor',
    shortLabel: 'ZIP Extractor',
    badge: 'SAFE LOCAL ARCHIVE EXTRACTOR',
    headline: 'Extract ZIP, TAR & GZ archives instantly.',
    subheadline:
      'Unpack archives directly in your browser with fflate or natively in Rust with built-in Zip Slip path traversal protection.',
    metaTitle: 'Local ZIP & TAR Archive Extractor — OmniMedia Suite',
    metaDescription:
      'Safely inspect and extract ZIP, TAR, and GZ archives locally in-browser or on desktop with Zip Slip protection.',
    defaultMode: 'extractor',
    defaultFormat: 'PNG',
    acceptedHint: 'ZIP, TAR, TAR.GZ, TGZ, GZ, 7Z, RAR',
    accentColor: '#f59e0b',
  },
  '/media-downloader': {
    path: '/media-downloader',
    shortLabel: 'URL Backup',
    badge: 'LOCAL MEDIA & ASSET BACKUP',
    headline: 'Back up your public media links locally.',
    subheadline:
      'Paste a public post or asset URL to inspect metadata and save Video (MP4), Audio (MP3), or Thumbnails directly to your drive.',
    metaTitle: 'Local Media & Asset Backup — OmniMedia Suite',
    metaDescription:
      'Inspect and back up public media links, thumbnails, MP4 video, and MP3 audio locally with OmniMedia Desktop.',
    defaultMode: 'url',
    defaultFormat: 'MP4',
    defaultUrlMode: 'video',
    acceptedHint: 'Paste any public video, audio, or image gallery URL',
    focusUrlBar: true,
    accentColor: '#a78bfa',
  },
};

export const SEO_ROUTE_LIST: SeoRouteConfig[] = [
  SEO_ROUTES['/'],
  SEO_ROUTES['/heic-to-jpg'],
  SEO_ROUTES['/mov-to-mp4'],
  SEO_ROUTES['/zip-extractor'],
  SEO_ROUTES['/media-downloader'],
];

export function resolveSeoRoute(pathname: string, hash?: string): SeoRouteConfig {
  // Support subpath static hosting (e.g. /omnimedia/#/heic-to-jpg)
  if (hash && hash.startsWith('#/')) {
    const hashPath = hash.slice(1).toLowerCase().replace(/\/+$/, '') || '/';
    if (hashPath in SEO_ROUTES) {
      return SEO_ROUTES[hashPath as SeoRoutePath];
    }
  }

  const stripped = pathname.toLowerCase().replace(/^\/omnimedia(?=\/|$)/, '') || '/';
  const normalized = stripped.replace(/\/+$/, '') || '/';
  if (normalized in SEO_ROUTES) {
    return SEO_ROUTES[normalized as SeoRoutePath];
  }
  return SEO_ROUTES['/'];
}
