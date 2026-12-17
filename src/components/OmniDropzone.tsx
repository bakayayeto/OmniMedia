import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Archive,
  ClipboardPaste,
  Film,
  Image as ImageIcon,
  Link2,
  Music,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { SeoRouteConfig } from '../config/seoRoutes';
import type { UrlExtractMode } from '../types/media';
import { detectUrlMode, isTauriRuntime, pickDesktopFiles } from '../services/mediaEngine';

interface OmniDropzoneProps {
  routeConfig: SeoRouteConfig;
  isPro: boolean;
  onFilesDropped: (files: File[]) => void;
  onDesktopPathsSelected: (paths: string[]) => void;
  onUrlSubmitted: (url: string, mode: UrlExtractMode) => void;
}

export const OmniDropzone: React.FC<OmniDropzoneProps> = ({
  routeConfig,
  isPro,
  onFilesDropped,
  onDesktopPathsSelected,
  onUrlSubmitted,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [urlValue, setUrlValue] = useState('');
  const [urlMode, setUrlMode] = useState<UrlExtractMode>(
    routeConfig.defaultUrlMode ?? 'video'
  );
  const [manualModeOverride, setManualModeOverride] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const desktop = isTauriRuntime();

  useEffect(() => {
    if (routeConfig.defaultUrlMode) {
      setUrlMode(routeConfig.defaultUrlMode);
      setManualModeOverride(false);
    }
    if (routeConfig.focusUrlBar) {
      urlInputRef.current?.focus();
    }
  }, [routeConfig]);

  // Listen to native Tauri v2 drag-drop events so desktop receives real OS file paths
  useEffect(() => {
    if (!desktop) return;
    let unlisten: (() => void) | undefined;

    (async () => {
      try {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview');
        const webview = getCurrentWebview();
        unlisten = await webview.onDragDropEvent((event) => {
          if (event.payload.type === 'over' || event.payload.type === 'enter') {
            setIsDragging(true);
          } else if (event.payload.type === 'leave') {
            setIsDragging(false);
          } else if (event.payload.type === 'drop') {
            setIsDragging(false);
            if (event.payload.paths && event.payload.paths.length > 0) {
              onDesktopPathsSelected(event.payload.paths);
            }
          }
        });
      } catch {
        // Fallback to standard browser drag-drop handlers
      }
    })();

    return () => {
      unlisten?.();
    };
  }, [desktop, onDesktopPathsSelected]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (desktop) return; // Handled natively via onDragDropEvent
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      onFilesDropped(dropped);
    }
  };

  const handleBrowseClick = async () => {
    if (desktop) {
      const paths = await pickDesktopFiles();
      if (paths.length > 0) {
        onDesktopPathsSelected(paths);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length > 0) {
      onFilesDropped(selected);
    }
    e.target.value = '';
  };

  const handleUrlChange = (next: string) => {
    setUrlValue(next);
    if (!manualModeOverride && next.trim().length > 6) {
      setUrlMode(detectUrlMode(next));
    }
  };

  const handlePasteClick = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        const trimmed = text.trim();
        setUrlValue(trimmed);
        const detected = detectUrlMode(trimmed);
        setUrlMode(detected);
        setManualModeOverride(false);
        setPasteNotice('Pasted');
        setTimeout(() => setPasteNotice(null), 1600);
        urlInputRef.current?.focus();
      }
    } catch {
      setPasteNotice('Ctrl+V');
      setTimeout(() => setPasteNotice(null), 1800);
      urlInputRef.current?.focus();
    }
  };

  const handleUrlFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlValue.trim();
    if (!cleaned) return;
    const normalized = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    onUrlSubmitted(normalized, urlMode);
    setUrlValue('');
    setManualModeOverride(false);
  };

  return (
    <section aria-label="Unified Local Dropzone and URL Bar" className="space-y-3">
      {/* Main Unified Drag-and-Drop Zone */}
      <motion.div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={handleBrowseClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            void handleBrowseClick();
          }
        }}
        whileHover={{ scale: 1.002 }}
        transition={{ duration: 0.16 }}
        className={`group relative cursor-pointer overflow-hidden rounded-2xl bg-[#121212] px-6 py-8 sm:px-8 sm:py-10 transition-all duration-200 hairline ${
          isDragging
            ? 'dropzone-active'
            : 'hover:border-[#21ffc0]/40 hover:bg-[#141414]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileInputChange}
          className="hidden"
          accept=".mp4,.mov,.mkv,.webm,.mp3,.wav,.flac,.m4a,.png,.jpg,.jpeg,.webp,.heic,.avif,.zip,.tar,.gz,.tgz,.7z,.rar"
        />

        {/* Subtle radial obsidian glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-48 w-96 -translate-x-1/2 rounded-full opacity-20 blur-3xl transition-opacity duration-300 group-hover:opacity-35"
          style={{ background: routeConfig.accentColor }}
        />

        <div className="relative flex flex-col items-center text-center">
          <div
            className={`mb-4 flex h-13 w-13 items-center justify-center rounded-xl border transition-all duration-200 ${
              isDragging
                ? 'border-[#21ffc0] bg-[#21ffc0]/15 text-[#21ffc0]'
                : 'border-white/12 bg-[#171717] text-[#fafafa] group-hover:border-[#21ffc0]/50 group-hover:text-[#21ffc0]'
            }`}
          >
            <Upload className="h-5 w-5" />
          </div>

          <p className="text-base font-semibold tracking-tight text-[#fafafa] sm:text-lg">
            {isDragging
              ? 'Release to route automatically into local engine'
              : 'Drop media, images, or archives anywhere here'}
          </p>

          <p className="mt-1.5 max-w-xl text-xs text-[#888888] sm:text-sm">
            Auto-routes to{' '}
            <span className="font-medium text-[#38bdf8]">Converter</span> or{' '}
            <span className="font-medium text-[#f59e0b]">Archive Extractor</span>{' '}
            instantly.{' '}
            <span className="text-[#fafafa]/80 underline decoration-white/25 underline-offset-4 group-hover:text-[#21ffc0] group-hover:decoration-[#21ffc0]">
              Browse files
            </span>
          </p>

          {/* Supported Format & Privacy Strip */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#171717] px-2.5 py-1 text-[11px] tabular-mono text-[#38bdf8] hairline-subtle">
              <Film className="h-3 w-3" />
              MP4 · MOV · MKV · MP3 · WEBP · HEIC
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#171717] px-2.5 py-1 text-[11px] tabular-mono text-[#f59e0b] hairline-subtle">
              <Archive className="h-3 w-3" />
              ZIP · TAR · GZ · 7Z · RAR
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#171717] px-2.5 py-1 text-[11px] tabular-mono text-[#21ffc0] hairline-subtle">
              <ShieldCheck className="h-3 w-3" />
              100% LOCAL · ZERO UPLOADS
            </span>
            {!isPro && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#fb7185]/10 px-2.5 py-1 text-[11px] tabular-mono text-[#fb7185] border border-[#fb7185]/25">
                <Sparkles className="h-3 w-3" />
                FREE: 1 FILE AT A TIME · PRO: UNLIMITED BATCH
              </span>
            )}
          </div>
        </div>
      </motion.div>

      {/* Smart URL Paste Bar */}
      <form
        onSubmit={handleUrlFormSubmit}
        className="rounded-xl bg-[#121212] p-2.5 sm:p-3 hairline"
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex flex-1 items-center">
            <Link2 className="pointer-events-none absolute left-3 h-4 w-4 text-[#a78bfa]" />
            <input
              ref={urlInputRef}
              type="text"
              value={urlValue}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="Paste public media, thumbnail, or post link to back up locally..."
              className="w-full rounded-lg bg-[#171717] py-2.5 pl-9 pr-24 text-xs text-[#fafafa] placeholder:text-[#888888] focus:outline-none focus:ring-1 focus:ring-[#a78bfa]/70 sm:text-sm tabular-mono hairline-subtle"
              aria-label="Media or post URL"
            />
            <button
              type="button"
              onClick={handlePasteClick}
              className="absolute right-1.5 inline-flex items-center gap-1 rounded-md bg-[#222222] px-2.5 py-1.5 text-[11px] font-medium text-[#fafafa] transition hover:bg-[#2c2c2c] hover:text-[#21ffc0] cursor-pointer"
              title="Paste link from clipboard"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              {pasteNotice || 'Paste'}
            </button>
          </div>

          {/* Auto-Detected URL Extraction Mode Pills */}
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <div
              className="inline-flex rounded-lg bg-[#171717] p-0.5 hairline-subtle"
              role="group"
              aria-label="URL backup mode"
            >
              {(
                [
                  { id: 'video', label: 'MP4', icon: Film },
                  { id: 'audio', label: 'MP3', icon: Music },
                  { id: 'images', label: 'Images', icon: ImageIcon },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = urlMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setUrlMode(id);
                      setManualModeOverride(true);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium tabular-mono transition cursor-pointer ${
                      active
                        ? 'bg-[#a78bfa]/20 text-[#a78bfa] border border-[#a78bfa]/40'
                        : 'text-[#888888] hover:text-[#fafafa] border border-transparent'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    {label}
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={!urlValue.trim()}
              className="inline-flex items-center justify-center rounded-lg bg-[#21ffc0] px-4 py-2 text-xs font-semibold text-[#0a0a0a] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
            >
              Queue URL
            </button>
          </div>
        </div>
      </form>
    </section>
  );
};
