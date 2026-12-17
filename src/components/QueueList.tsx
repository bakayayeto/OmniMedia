import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crown,
  Download,
  ExternalLink,
  FileCode2,
  Film,
  FolderOpen,
  FolderTree,
  Image as ImageIcon,
  Link2,
  Loader2,
  Music,
  Play,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MediaJob,
  OutputFormat,
  ProGateReason,
  QualityPreset,
  UrlExtractMode,
} from '../types/media';
import {
  formatBytes,
  formatSizeDelta,
  getSuggestedFormatsForExt,
  isAudioExt,
  isImageExt,
  isTauriRuntime,
  openDesktopFolder,
} from '../services/mediaEngine';

interface QueueListProps {
  jobs: MediaJob[];
  isPro: boolean;
  outputDir: string;
  autoSort: boolean;
  desktopDownloadUrl: string;
  onChangeOutputDir: () => void;
  onToggleAutoSort: () => void;
  onUpdateJobFormat: (id: string, format: OutputFormat) => void;
  onUpdateJobQuality: (id: string, quality: QualityPreset) => void;
  onUpdateJobUrlMode: (id: string, urlMode: UrlExtractMode) => void;
  onRunJob: (id: string) => void;
  onStopJob: (id: string) => void;
  onRunAll: () => void;
  onRemoveJob: (id: string) => void;
  onClearCompleted: () => void;
  onTriggerProGate: (reason: ProGateReason) => void;
}

const MODE_ACCENTS = {
  converter: {
    color: '#38bdf8',
    label: 'CONVERTER',
    bgClass: 'bg-[#38bdf8]/12 text-[#38bdf8] border-[#38bdf8]/30',
    barColor: '#38bdf8',
  },
  extractor: {
    color: '#f59e0b',
    label: 'EXTRACTOR',
    bgClass: 'bg-[#f59e0b]/12 text-[#f59e0b] border-[#f59e0b]/30',
    barColor: '#f59e0b',
  },
  url: {
    color: '#a78bfa',
    label: 'URL ASSET',
    bgClass: 'bg-[#a78bfa]/12 text-[#a78bfa] border-[#a78bfa]/30',
    barColor: '#a78bfa',
  },
} as const;

const QUALITY_OPTIONS: Array<{
  id: QualityPreset;
  label: string;
  proOnly?: boolean;
}> = [
  { id: 'compact', label: 'Compact' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'lossless', label: 'Lossless / 4K', proOnly: true },
];

export const QueueList: React.FC<QueueListProps> = ({
  jobs,
  isPro,
  outputDir,
  autoSort,
  desktopDownloadUrl,
  onChangeOutputDir,
  onToggleAutoSort,
  onUpdateJobFormat,
  onUpdateJobQuality,
  onUpdateJobUrlMode,
  onRunJob,
  onStopJob,
  onRunAll,
  onRemoveJob,
  onClearCompleted,
  onTriggerProGate,
}) => {
  const [expandedArchiveIds, setExpandedArchiveIds] = useState<Record<string, boolean>>({});
  const [expandedCliIds, setExpandedCliIds] = useState<Record<string, boolean>>({});

  const desktop = isTauriRuntime();
  const queuedCount = jobs.filter((j) => j.status === 'queued').length;
  const completedCount = jobs.filter((j) => j.status === 'completed').length;
  const activeCount = jobs.filter(
    (j) => j.status === 'processing' || j.status === 'inspecting'
  ).length;

  const toggleArchiveEntries = (id: string) => {
    setExpandedArchiveIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleCli = (id: string) => {
    setExpandedCliIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section aria-label="Processing Queue" className="space-y-3">
      {/* Batch Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[#121212] px-4 py-2.5 hairline">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#fafafa]">
              Queue
            </span>
            <span className="rounded-md bg-[#171717] px-2 py-0.5 text-[11px] tabular-mono text-[#888888] hairline-subtle">
              {jobs.length} total · {activeCount} active · {completedCount} done
            </span>
          </div>

          {/* Output Folder Selector (Desktop) or Browser Label */}
          <button
            type="button"
            onClick={desktop ? onChangeOutputDir : undefined}
            className={`inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-2.5 py-1 text-[11px] tabular-mono text-[#888888] hairline-subtle transition ${
              desktop ? 'hover:border-white/25 hover:text-[#fafafa] cursor-pointer' : 'cursor-default'
            }`}
            title={desktop ? `Output folder: ${outputDir} (click to change)` : 'Files save locally via browser download'}
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#21ffc0]" />
            <span className="max-w-[180px] truncate">{outputDir}</span>
          </button>

          {/* Auto-Sort Output Folders Toggle (Pro Gated) */}
          <button
            type="button"
            onClick={onToggleAutoSort}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer border ${
              autoSort
                ? 'border-[#21ffc0]/40 bg-[#21ffc0]/12 text-[#21ffc0]'
                : 'border-white/10 bg-[#171717] text-[#888888] hover:text-[#fafafa]'
            }`}
            title="Automatically sort outputs into /Video, /Audio, /Images, and /Archives"
          >
            <FolderTree className="h-3.5 w-3.5" />
            <span>Auto-Sort</span>
            {!isPro && <Crown className="h-3 w-3 text-[#f59e0b]" />}
          </button>
        </div>

        <div className="flex items-center gap-2">
          {completedCount > 0 && (
            <button
              type="button"
              onClick={onClearCompleted}
              className="inline-flex items-center gap-1 rounded-lg bg-[#171717] px-2.5 py-1.5 text-[11px] font-medium text-[#888888] transition hover:text-[#fafafa] hairline-subtle cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Clear Done
            </button>
          )}

          {queuedCount > 0 && (
            <button
              type="button"
              onClick={onRunAll}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#21ffc0] px-3 py-1.5 text-xs font-semibold text-[#0a0a0a] transition hover:brightness-110 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Process {queuedCount > 1 ? `Batch (${queuedCount})` : 'Now'}
            </button>
          )}
        </div>
      </div>

      {/* Empty Queue Hint */}
      {jobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl bg-[#121212]/60 px-6 py-10 text-center hairline-subtle">
          <p className="text-xs font-medium text-[#888888]">
            No active jobs in queue. Drop a file above or paste a media link to begin.
          </p>
          <p className="mt-1 text-[11px] tabular-mono text-[#888888]/70">
            Web mode processes Images (Canvas) &amp; ZIP/TAR/GZ (fflate) instantly in-browser.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <AnimatePresence initial={false}>
            {jobs.map((job) => {
              const modeStyle = MODE_ACCENTS[job.mode];
              const delta = formatSizeDelta(job.inputSize, job.outputSize);
              const formats = getSuggestedFormatsForExt(job.sourceExt);
              const isBusy = job.status === 'processing' || job.status === 'inspecting';
              const showArchiveFiles = Boolean(expandedArchiveIds[job.id]);
              const showCli = Boolean(expandedCliIds[job.id]);

              const progressBarColor =
                job.status === 'completed'
                  ? '#21ffc0'
                  : job.status === 'stopped'
                    ? '#f59e0b'
                    : job.status === 'error' || job.status === 'desktop-required'
                      ? '#fb7185'
                      : modeStyle.barColor;

              const shortQueueFolder = job.queueFolder
                ? job.queueFolder
                    .split(/[\\/]/)
                    .slice(-3)
                    .join('\\')
                : null;

              return (
                <motion.article
                  key={job.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.18 }}
                  className="rounded-xl bg-[#121212] p-3.5 sm:p-4 hairline transition-colors hover:border-white/20"
                >
                  {/* Primary Horizontal Card Row */}
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    {/* Left: Thumbnail / Icon + File Info */}
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#171717] hairline-subtle">
                        {job.thumbnailUrl ? (
                          <img
                            src={job.thumbnailUrl}
                            alt={job.name}
                            className="h-full w-full object-cover"
                          />
                        ) : job.mode === 'extractor' ? (
                          <Archive className="h-5 w-5 text-[#f59e0b]" />
                        ) : job.mode === 'url' ? (
                          <Link2 className="h-5 w-5 text-[#a78bfa]" />
                        ) : isImageExt(job.sourceExt) ? (
                          <ImageIcon className="h-5 w-5 text-[#38bdf8]" />
                        ) : isAudioExt(job.sourceExt) ? (
                          <Music className="h-5 w-5 text-[#38bdf8]" />
                        ) : (
                          <Film className="h-5 w-5 text-[#38bdf8]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3
                            className="truncate text-sm font-semibold text-[#fafafa]"
                            title={job.name}
                          >
                            {job.name}
                          </h3>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-mono border ${modeStyle.bgClass}`}
                          >
                            {modeStyle.label}
                          </span>
                          {job.sourceExt && job.mode !== 'url' && (
                            <span className="rounded bg-[#171717] px-1.5 py-0.5 text-[10px] uppercase tabular-mono text-[#888888] hairline-subtle">
                              .{job.sourceExt}
                            </span>
                          )}
                        </div>

                        {/* Metrics & Stage Row */}
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-mono text-[#888888]">
                          {delta ? (
                            <span
                              className={
                                delta.isSmaller ? 'text-[#21ffc0]' : 'text-[#fafafa]'
                              }
                            >
                              {delta.label}
                            </span>
                          ) : job.inputSize > 0 ? (
                            <span>{formatBytes(job.inputSize)}</span>
                          ) : (
                            <span>{job.urlMetadata?.uploader || 'Local stream'}</span>
                          )}

                          {job.extractedFileCount !== undefined && (
                            <span className="text-[#f59e0b]">
                              {job.extractedFileCount} files extracted
                            </span>
                          )}

                          {job.savedFileCount !== undefined &&
                            job.mode === 'url' &&
                            job.savedFileCount > 0 && (
                              <span className="text-[#21ffc0]">
                                {job.savedFileCount} {job.savedFileCount === 1 ? 'file' : 'files'}
                              </span>
                            )}

                          {shortQueueFolder && (
                            <button
                              type="button"
                              onClick={() =>
                                job.queueFolder && void openDesktopFolder(job.queueFolder)
                              }
                              title={`Isolated queue folder: ${job.queueFolder}`}
                              className="inline-flex max-w-[260px] items-center gap-1 truncate rounded bg-[#171717] px-1.5 py-0.5 text-[10px] text-[#21ffc0]/90 hover:text-[#21ffc0] hairline-subtle cursor-pointer"
                            >
                              <FolderOpen className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate">{shortQueueFolder}</span>
                            </button>
                          )}

                          <span className="truncate text-[#888888]">
                            {job.stageLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Middle: Inline Format & Preset Pill Selectors */}
                    <div className="flex flex-wrap items-center gap-2">
                      {job.mode === 'converter' && (
                        <div
                          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#171717] p-1 hairline-subtle"
                          role="group"
                          aria-label="Output format"
                        >
                          {formats.map((fmt) => {
                            const active = job.outputFormat === fmt;
                            return (
                              <button
                                key={fmt}
                                type="button"
                                disabled={isBusy}
                                onClick={() => onUpdateJobFormat(job.id, fmt)}
                                className={`rounded px-2 py-1 text-[10px] font-semibold tabular-mono transition cursor-pointer disabled:opacity-50 ${
                                  active
                                    ? 'bg-[#38bdf8]/20 text-[#38bdf8] border border-[#38bdf8]/40'
                                    : 'text-[#888888] hover:text-[#fafafa] border border-transparent'
                                }`}
                              >
                                {fmt}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {job.mode === 'url' && (
                        <div
                          className="inline-flex items-center gap-1 rounded-lg bg-[#171717] p-1 hairline-subtle"
                          role="group"
                          aria-label="URL extraction mode"
                        >
                          {(
                            [
                              { id: 'video', label: 'MP4' },
                              { id: 'audio', label: 'MP3' },
                              { id: 'images', label: 'IMG' },
                            ] as const
                          ).map((opt) => {
                            const active = job.urlMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={isBusy}
                                onClick={() => onUpdateJobUrlMode(job.id, opt.id)}
                                className={`rounded px-2 py-1 text-[10px] font-semibold tabular-mono transition cursor-pointer disabled:opacity-50 ${
                                  active
                                    ? 'bg-[#a78bfa]/20 text-[#a78bfa] border border-[#a78bfa]/40'
                                    : 'text-[#888888] hover:text-[#fafafa] border border-transparent'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {job.mode !== 'extractor' && (
                        <div
                          className="inline-flex items-center gap-1 rounded-lg bg-[#171717] p-1 hairline-subtle"
                          role="group"
                          aria-label="Quality preset"
                        >
                          {QUALITY_OPTIONS.map((preset) => {
                            const active = job.quality === preset.id;
                            const locked = Boolean(preset.proOnly && !isPro);
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  if (locked) {
                                    onTriggerProGate('lossless');
                                    return;
                                  }
                                  onUpdateJobQuality(job.id, preset.id);
                                }}
                                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium transition cursor-pointer disabled:opacity-50 ${
                                  active
                                    ? 'bg-[#21ffc0]/18 text-[#21ffc0] border border-[#21ffc0]/40'
                                    : locked
                                      ? 'text-[#888888] hover:text-[#f59e0b] border border-transparent'
                                      : 'text-[#888888] hover:text-[#fafafa] border border-transparent'
                                }`}
                              >
                                {preset.label}
                                {locked && <Crown className="h-2.5 w-2.5 text-[#f59e0b]" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Right: Actions */}
                    <div className="flex shrink-0 items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleCli(job.id)}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#171717] text-[#888888] transition hover:text-[#fafafa] hairline-subtle cursor-pointer ${
                          showCli ? 'border-[#21ffc0]/40 text-[#21ffc0]' : ''
                        }`}
                        title="Toggle local CLI command preview"
                      >
                        <Terminal className="h-3.5 w-3.5" />
                      </button>

                      {job.status === 'queued' && (
                        <button
                          type="button"
                          onClick={() => onRunJob(job.id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#21ffc0] px-3 text-xs font-semibold text-[#0a0a0a] transition hover:brightness-110 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          Run
                        </button>
                      )}

                      {isBusy && (
                        <>
                          <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#171717] px-3 text-xs tabular-mono text-[#fafafa] hairline-subtle">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#21ffc0]" />
                            {Math.round(job.progress)}%
                          </span>
                          {desktop && job.status === 'processing' && (
                            <button
                              type="button"
                              onClick={() => onStopJob(job.id)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#f59e0b]/40 bg-[#f59e0b]/15 px-2.5 text-xs font-semibold text-[#f59e0b] transition hover:bg-[#f59e0b]/25 cursor-pointer"
                              title="Stop this queue and leave its folder untouched"
                            >
                              <Square className="h-3 w-3 fill-current" />
                              Stop
                            </button>
                          )}
                        </>
                      )}

                      {(job.status === 'completed' || job.status === 'stopped') && (
                        <>
                          {desktop && (job.queueFolder || job.outputPath) && (
                            <button
                              type="button"
                              onClick={() =>
                                void openDesktopFolder((job.queueFolder || job.outputPath)!)
                              }
                              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold border transition cursor-pointer ${
                                job.status === 'stopped'
                                  ? 'bg-[#f59e0b]/15 text-[#f59e0b] border-[#f59e0b]/35 hover:bg-[#f59e0b]/25'
                                  : 'bg-[#21ffc0]/15 text-[#21ffc0] border-[#21ffc0]/35 hover:bg-[#21ffc0]/25'
                              }`}
                              title="Open this queue's isolated folder"
                            >
                              <FolderOpen className="h-3.5 w-3.5" />
                              Open Folder
                            </button>
                          )}

                          {!desktop && job.outputBlobUrl && (
                            <a
                              href={job.outputBlobUrl}
                              download={job.outputFileName || 'omnimedia-output'}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#21ffc0] px-3 text-xs font-semibold text-[#0a0a0a] transition hover:brightness-110"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Save
                            </a>
                          )}

                          {!desktop &&
                            job.extractedEntries &&
                            job.extractedEntries.length > 0 && (
                              <button
                                type="button"
                                onClick={() => toggleArchiveEntries(job.id)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#f59e0b]/15 px-2.5 text-xs font-semibold text-[#f59e0b] border border-[#f59e0b]/35 transition hover:bg-[#f59e0b]/25 cursor-pointer"
                              >
                                Files ({job.extractedFileCount ?? 0})
                                {showArchiveFiles ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                        </>
                      )}

                      {(job.status === 'error' ||
                        job.status === 'completed' ||
                        job.status === 'stopped') && (
                        <button
                          type="button"
                          onClick={() => onRunJob(job.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#171717] text-[#888888] transition hover:text-[#fafafa] hairline-subtle cursor-pointer"
                          title="Run again in a new isolated folder"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onRemoveJob(job.id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#171717] text-[#888888] transition hover:border-[#fb7185]/40 hover:text-[#fb7185] hairline-subtle cursor-pointer"
                        title="Cancel / Remove from queue"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Live Progress Bar */}
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1c1c1c]">
                      <motion.div
                        className="h-full rounded-full"
                        initial={{ width: 0 }}
                        animate={{
                          width: `${
                            job.status === 'completed'
                              ? 100
                              : job.status === 'queued'
                                ? 0
                                : Math.max(job.progress, 6)
                          }%`,
                        }}
                        transition={{ duration: 0.25 }}
                        style={{ backgroundColor: progressBarColor }}
                      />
                    </div>
                    <span className="w-10 text-right text-[11px] tabular-mono text-[#888888]">
                      {job.status === 'completed' ? (
                        <CheckCircle2 className="ml-auto h-3.5 w-3.5 text-[#21ffc0]" />
                      ) : (
                        `${Math.round(job.progress)}%`
                      )}
                    </span>
                  </div>

                  {/* Error Banner */}
                  {job.status === 'error' && job.errorMessage && (
                    <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-[#fb7185]/35 bg-[#fb7185]/10 px-3 py-2 text-xs text-[#fb7185]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <p className="break-words">{job.errorMessage}</p>
                    </div>
                  )}

                  {/* Desktop Handoff Banner for Heavy Video / URL in Browser Mode */}
                  {job.status === 'desktop-required' && (
                    <div className="mt-2.5 flex flex-col gap-2.5 rounded-lg border border-[#38bdf8]/30 bg-[#171717] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-[#fafafa]">
                          Process Faster &amp; Unlimited in Desktop App
                        </p>
                        <p className="text-[11px] text-[#888888]">
                          {job.errorMessage}
                        </p>
                      </div>
                      <a
                        href={desktopDownloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#21ffc0] px-3 py-1.5 text-xs font-semibold text-[#0a0a0a] transition hover:brightness-110"
                      >
                        Get Desktop App
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}

                  {/* CLI Preview Drawer */}
                  {showCli && (
                    <div className="mt-2.5 rounded-lg bg-[#0d0d0d] px-3 py-2 text-[11px] tabular-mono text-[#21ffc0]/90 hairline-subtle overflow-x-auto">
                      <span className="mr-2 select-none text-[#888888]">$</span>
                      <span>{job.commandPreview}</span>
                    </div>
                  )}

                  {/* Web Mode Extracted Archive Files List */}
                  {showArchiveFiles && job.extractedEntries && (
                    <div className="mt-3 max-h-52 overflow-y-auto rounded-lg bg-[#0d0d0d] p-2 hairline-subtle">
                      <div className="mb-1.5 flex items-center justify-between px-1.5 text-[10px] uppercase tracking-wider text-[#888888] tabular-mono">
                        <span>Extracted Contents (Zip Slip Checked)</span>
                        <span>{job.extractedFileCount} files</span>
                      </div>
                      <div className="space-y-1">
                        {job.extractedEntries
                          .filter((e) => !e.isDir)
                          .map((entry) => (
                            <div
                              key={entry.relativePath}
                              className="flex items-center justify-between gap-2 rounded-md bg-[#151515] px-2.5 py-1.5 text-xs"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#f59e0b]" />
                                <span
                                  className="truncate tabular-mono text-[11px] text-[#fafafa]"
                                  title={entry.relativePath}
                                >
                                  {entry.relativePath}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-2.5">
                                <span className="text-[10px] tabular-mono text-[#888888]">
                                  {formatBytes(entry.size)}
                                </span>
                                {entry.downloadUrl && (
                                  <a
                                    href={entry.downloadUrl}
                                    download={
                                      entry.relativePath.split('/').pop() || 'file'
                                    }
                                    className="inline-flex items-center gap-1 rounded bg-[#21ffc0]/15 px-2 py-0.5 text-[10px] font-semibold text-[#21ffc0] hover:bg-[#21ffc0]/25"
                                  >
                                    <Download className="h-3 w-3" />
                                    Save
                                  </a>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </motion.article>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
};
