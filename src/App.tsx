import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cpu,
  Crown,
  Download,
  Globe,
  HardDrive,
  Lock,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { OmniDropzone } from './components/OmniDropzone';
import { QueueList } from './components/QueueList';
import { ProUpgradeModal } from './components/ProUpgradeModal';
import {
  SEO_ROUTE_LIST,
  resolveSeoRoute,
  type SeoRouteConfig,
  type SeoRoutePath,
} from './config/seoRoutes';
import {
  DESKTOP_RELEASE_URL,
  FREE_TIER_LIMITS,
  fetchLatestDesktopInstaller,
  loadLicenseState,
  type DesktopInstallerInfo,
} from './services/licenseService';
import {
  checkAndInstallDesktopUpdate,
  getDesktopAppVersion,
  listenToUpdateStatus,
} from './services/updater';
import {
  buildCommandPreview,
  cancelDesktopJob,
  detectJobModeFromExt,
  extractBaseName,
  extractExtension,
  getDesktopDefaultOutputDir,
  getDesktopSidecarStatus,
  inspectUrl,
  isImageExt,
  isTauriRuntime,
  listenToProgressEvents,
  pickDefaultOutputFormat,
  pickDesktopOutputDir,
  processMediaJob,
} from './services/mediaEngine';
import type {
  LicenseState,
  MediaJob,
  OutputFormat,
  ProGateReason,
  QualityPreset,
  SidecarStatus,
  UrlExtractMode,
} from './types/media';

function createJobId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function extractErrorMessage(err: unknown): string {
  if (typeof err === 'string' && err.trim().length > 0) return err.trim();
  if (err instanceof Error && err.message.trim().length > 0) return err.message.trim();
  if (err && typeof err === 'object' && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string' && m.trim().length > 0) return m.trim();
  }
  return 'Unexpected processing error.';
}

function revokeJobUrls(job: MediaJob): void {
  if (job.thumbnailUrl?.startsWith('blob:')) {
    URL.revokeObjectURL(job.thumbnailUrl);
  }
  if (job.outputBlobUrl?.startsWith('blob:')) {
    URL.revokeObjectURL(job.outputBlobUrl);
  }
  job.extractedEntries?.forEach((entry) => {
    if (entry.downloadUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(entry.downloadUrl);
    }
  });
}

export const App: React.FC = () => {
  const desktop = isTauriRuntime();

  const [routeConfig, setRouteConfig] = useState<SeoRouteConfig>(() =>
    resolveSeoRoute(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      typeof window !== 'undefined' ? window.location.hash : undefined
    )
  );
  const [jobs, setJobs] = useState<MediaJob[]>([]);
  const [license, setLicense] = useState<LicenseState>(() => loadLicenseState());
  const [proModalOpen, setProModalOpen] = useState(false);
  const [proModalReason, setProModalReason] = useState<ProGateReason>('upgrade');
  const [outputDir, setOutputDir] = useState<string>(
    desktop ? 'Downloads/OmniMedia' : 'Browser Local Download'
  );
  const [autoSort, setAutoSort] = useState(false);
  const [sidecars, setSidecars] = useState<SidecarStatus | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installerInfo, setInstallerInfo] = useState<DesktopInstallerInfo>({
    downloadUrl: DESKTOP_RELEASE_URL,
    releasePageUrl: DESKTOP_RELEASE_URL,
    version: null,
    fileName: null,
  });

  const jobsRef = useRef<MediaJob[]>(jobs);
  jobsRef.current = jobs;

  // Sync document metadata when SEO route changes
  useEffect(() => {
    document.title = routeConfig.metaTitle;
    const desc = document.querySelector('meta[name="description"]');
    if (desc) {
      desc.setAttribute('content', routeConfig.metaDescription);
    }
  }, [routeConfig]);

  // Handle browser back/forward navigation for programmatic SEO routes
  useEffect(() => {
    const handleNavChange = () => {
      setRouteConfig(resolveSeoRoute(window.location.pathname, window.location.hash));
    };
    window.addEventListener('popstate', handleNavChange);
    window.addEventListener('hashchange', handleNavChange);
    return () => {
      window.removeEventListener('popstate', handleNavChange);
      window.removeEventListener('hashchange', handleNavChange);
    };
  }, []);

  // Resolve direct Windows .exe/.msi installer asset in Web mode
  useEffect(() => {
    if (desktop) return;
    let active = true;
    void fetchLatestDesktopInstaller().then((info) => {
      if (active) setInstallerInfo(info);
    });
    return () => {
      active = false;
    };
  }, [desktop]);

  // Initialize Tauri desktop output directory, sidecar check, and live progress listener
  useEffect(() => {
    if (!desktop) return;

    void getDesktopDefaultOutputDir()
      .then((dir) => setOutputDir(dir))
      .catch(() => {});

    void getDesktopSidecarStatus()
      .then((status) => setSidecars(status))
      .catch(() => {});

    void getDesktopAppVersion()
      .then((ver) => setAppVersion(ver))
      .catch(() => {});

    let unlisten: (() => void) | undefined;
    let unlistenUpdate: (() => void) | undefined;

    void listenToProgressEvents((ev) => {
      setJobs((prev) =>
        prev.map((job) =>
          job.id === ev.jobId
            ? {
                ...job,
                progress: ev.stage === 'stopped' ? job.progress : ev.percent,
                stageLabel: ev.detail,
                queueFolder: ev.queueFolder || job.queueFolder,
              }
            : job
        )
      );
    }).then((fn) => {
      unlisten = fn;
    });

    void listenToUpdateStatus((status) => {
      setUpdateStatus(status);
    }).then((fn) => {
      unlistenUpdate = fn;
    });

    return () => {
      unlisten?.();
      unlistenUpdate?.();
    };
  }, [desktop]);

  const navigateToRoute = (path: SeoRoutePath) => {
    if (typeof window !== 'undefined') {
      const isSubpathHosted = window.location.pathname.toLowerCase().startsWith('/omnimedia');
      if (isSubpathHosted) {
        const targetHash = path === '/' ? '' : `#${path}`;
        window.history.replaceState({}, '', `/omnimedia/${targetHash}`);
      } else if (window.location.pathname !== path) {
        window.history.pushState({}, '', path);
      }
    }
    setRouteConfig(resolveSeoRoute(path));
  };

  const openProGate = useCallback((reason: ProGateReason) => {
    setProModalReason(reason);
    setProModalOpen(true);
  }, []);

  const flashNotice = useCallback((msg: string) => {
    setBannerNotice(msg);
    setTimeout(() => {
      setBannerNotice((cur) => (cur === msg ? null : cur));
    }, 4000);
  }, []);

  const runJobById = useCallback(
    async (id: string, jobOverride?: MediaJob) => {
      const target = jobOverride || jobsRef.current.find((j) => j.id === id);
      if (!target) return;

      setJobs((prev) =>
        prev.map((j) =>
          j.id === id
            ? {
                ...j,
                status: 'processing',
                progress: 6,
                stageLabel:
                  j.mode === 'extractor'
                    ? 'Inspecting archive & verifying paths'
                    : j.mode === 'url'
                      ? 'Preparing local asset stream'
                      : `Converting to ${j.outputFormat}`,
                errorMessage: undefined,
              }
            : j
        )
      );

      try {
        const outcome = await processMediaJob(
          target,
          {
            outputDir: desktop ? outputDir : undefined,
            autoSort,
          },
          {
            onProgress: (percent, stage) => {
              setJobs((prev) =>
                prev.map((j) =>
                  j.id === id ? { ...j, progress: percent, stageLabel: stage } : j
                )
              );
            },
          }
        );

        setJobs((prev) =>
          prev.map((j) => {
            if (j.id !== id) return j;
            if (outcome.status === 'completed') {
              return {
                ...j,
                status: 'completed',
                progress: 100,
                stageLabel:
                  j.mode === 'extractor'
                    ? `Extracted ${outcome.extractedFileCount ?? 0} files safely`
                    : outcome.savedFileCount && outcome.savedFileCount > 1
                      ? `Saved ${outcome.savedFileCount} files in isolated folder`
                      : 'Saved in isolated folder',
                outputPath: outcome.outputPath,
                queueFolder: outcome.queueFolder || j.queueFolder,
                outputSize: outcome.outputSize,
                savedFileCount: outcome.savedFileCount,
                outputBlobUrl: outcome.outputBlobUrl,
                outputFileName: outcome.outputFileName,
                extractedEntries: outcome.extractedEntries,
                extractedFileCount: outcome.extractedFileCount,
                commandPreview: outcome.commandUsed || j.commandPreview,
              };
            }

            if (outcome.status === 'stopped') {
              return {
                ...j,
                status: 'stopped',
                stageLabel:
                  outcome.savedFileCount && outcome.savedFileCount > 0
                    ? `Stopped — ${outcome.savedFileCount} file(s) preserved in folder`
                    : 'Stopped — queue folder preserved',
                outputPath: outcome.outputPath,
                queueFolder: outcome.queueFolder || j.queueFolder,
                outputSize: outcome.outputSize,
                savedFileCount: outcome.savedFileCount,
                extractedEntries: outcome.extractedEntries,
                extractedFileCount: outcome.extractedFileCount,
                commandPreview: outcome.commandUsed || j.commandPreview,
              };
            }

            if (outcome.status === 'desktop-required') {
              return {
                ...j,
                status: 'desktop-required',
                progress: 100,
                stageLabel: 'Desktop Engine Recommended',
                errorMessage: outcome.errorMessage,
              };
            }

            return {
              ...j,
              status: 'error',
              progress: 0,
              stageLabel: 'Processing failed',
              errorMessage: outcome.errorMessage || 'Unknown processing error.',
            };
          })
        );
      } catch (err) {
        const message = extractErrorMessage(err);
        setJobs((prev) =>
          prev.map((j) =>
            j.id === id
              ? {
                  ...j,
                  status: 'error',
                  progress: 0,
                  stageLabel: 'Error',
                  errorMessage: message,
                }
              : j
          )
        );
      }
    },
    [autoSort, desktop, outputDir]
  );

  const enqueueIncomingItems = useCallback(
    (incomingJobs: MediaJob[]) => {
      if (incomingJobs.length === 0) return;

      const unfinishedCount = jobsRef.current.filter(
        (j) => j.status === 'queued' || j.status === 'processing'
      ).length;

      let accepted = incomingJobs;
      if (!license.isPro) {
        const slotsRemaining = Math.max(
          0,
          FREE_TIER_LIMITS.maxConcurrentFiles - unfinishedCount
        );
        if (incomingJobs.length > 1 || slotsRemaining === 0) {
          openProGate('batch');
          if (slotsRemaining === 0) {
            flashNotice(
              'Free tier handles 1 active file at a time. Finish or clear the current job, or unlock Pro batch mode.'
            );
            return;
          }
          accepted = incomingJobs.slice(0, slotsRemaining);
          flashNotice(
            'Queued your first file on Free tier. Unlock Pro to process 2+ files in parallel.'
          );
        }
      }

      setJobs((prev) => [...accepted, ...prev]);

      // Auto-extract dropped archives immediately since they need no format picker
      accepted.forEach((job) => {
        if (job.mode === 'extractor') {
          void runJobById(job.id, job);
        }
      });
    },
    [flashNotice, license.isPro, openProGate, runJobById]
  );

  const handleFilesDropped = useCallback(
    (files: File[]) => {
      const built: MediaJob[] = files.map((file) => {
        const ext = extractExtension(file.name);
        const mode = detectJobModeFromExt(ext);
        const outputFormat = pickDefaultOutputFormat(
          ext,
          routeConfig.defaultMode === 'converter'
            ? routeConfig.defaultFormat
            : undefined
        );
        const quality: QualityPreset = 'balanced';
        const thumbnailUrl = isImageExt(ext) && ext !== 'heic'
          ? URL.createObjectURL(file)
          : undefined;

        return {
          id: createJobId(),
          mode,
          status: 'queued',
          name: file.name,
          sourceExt: ext,
          file,
          thumbnailUrl,
          inputSize: file.size,
          outputFormat,
          quality,
          urlMode: 'video',
          progress: 0,
          stageLabel:
            mode === 'extractor'
              ? 'Queued for local archive extraction'
              : `Ready → ${outputFormat}`,
          commandPreview: buildCommandPreview({
            mode,
            name: file.name,
            outputFormat,
            quality,
          }),
          createdAt: Date.now(),
        };
      });

      enqueueIncomingItems(built);
    },
    [enqueueIncomingItems, routeConfig]
  );

  const handleDesktopPathsSelected = useCallback(
    (paths: string[]) => {
      const built: MediaJob[] = paths.map((inputPath) => {
        const name = extractBaseName(inputPath);
        const ext = extractExtension(name);
        const mode = detectJobModeFromExt(ext);
        const outputFormat = pickDefaultOutputFormat(
          ext,
          routeConfig.defaultMode === 'converter'
            ? routeConfig.defaultFormat
            : undefined
        );
        const quality: QualityPreset = 'balanced';

        return {
          id: createJobId(),
          mode,
          status: 'queued',
          name,
          sourceExt: ext,
          inputPath,
          inputSize: 0,
          outputFormat,
          quality,
          urlMode: 'video',
          progress: 0,
          stageLabel:
            mode === 'extractor'
              ? 'Queued for Rust Zip Slip safe extract'
              : `Ready for native FFmpeg → ${outputFormat}`,
          commandPreview: buildCommandPreview({
            mode,
            name,
            outputFormat,
            quality,
          }),
          createdAt: Date.now(),
        };
      });

      enqueueIncomingItems(built);
    },
    [enqueueIncomingItems, routeConfig]
  );

  const handleUrlSubmitted = useCallback(
    (url: string, urlMode: UrlExtractMode) => {
      const id = createJobId();
      const quality: QualityPreset = 'balanced';
      const outputFormat: OutputFormat =
        urlMode === 'audio' ? 'MP3' : urlMode === 'images' ? 'PNG' : 'MP4';

      const job: MediaJob = {
        id,
        mode: 'url',
        status: desktop ? 'inspecting' : 'queued',
        name: url,
        sourceExt: 'url',
        sourceUrl: url,
        inputSize: 0,
        outputFormat,
        quality,
        urlMode,
        progress: desktop ? 12 : 0,
        stageLabel: desktop
          ? 'Inspecting link metadata via yt-dlp...'
          : `Ready for ${urlMode.toUpperCase()} backup`,
        commandPreview: buildCommandPreview({
          mode: 'url',
          name: url,
          outputFormat,
          quality,
          urlMode,
          sourceUrl: url,
        }),
        createdAt: Date.now(),
      };

      enqueueIncomingItems([job]);

      // In Desktop mode, automatically inspect metadata via yt-dlp --dump-json
      if (desktop) {
        void inspectUrl(url)
          .then((meta) => {
            if (!meta) return;
            setJobs((prev) =>
              prev.map((j) =>
                j.id === id
                  ? {
                      ...j,
                      status: 'queued',
                      progress: 0,
                      name: meta.title || j.name,
                      thumbnailUrl: meta.thumbnail,
                      urlMetadata: meta,
                      stageLabel: meta.uploader
                        ? `${meta.uploader} · Ready to save locally`
                        : 'Metadata loaded · Ready to save locally',
                    }
                  : j
              )
            );
          })
          .catch((err) => {
            const msg = extractErrorMessage(err);
            setJobs((prev) =>
              prev.map((j) =>
                j.id === id
                  ? {
                      ...j,
                      status: 'queued',
                      progress: 0,
                      stageLabel: `Inspect note: ${msg.slice(0, 72)}`,
                    }
                  : j
              )
            );
          });
      }
    },
    [desktop, enqueueIncomingItems]
  );

  const handleUpdateJobFormat = (id: string, format: OutputFormat) => {
    setJobs((prev) =>
      prev.map((j) =>
        j.id === id
          ? {
              ...j,
              outputFormat: format,
              status: j.status === 'completed' || j.status === 'desktop-required' ? 'queued' : j.status,
              progress: j.status === 'completed' ? 0 : j.progress,
              stageLabel: `Ready → ${format}`,
              commandPreview: buildCommandPreview({
                mode: j.mode,
                name: j.name,
                outputFormat: format,
                quality: j.quality,
                urlMode: j.urlMode,
                sourceUrl: j.sourceUrl,
              }),
            }
          : j
      )
    );
  };

  const handleUpdateJobQuality = (id: string, quality: QualityPreset) => {
    setJobs((prev) =>
      prev.map((j) =>
        j.id === id
          ? {
              ...j,
              quality,
              status: j.status === 'completed' ? 'queued' : j.status,
              progress: j.status === 'completed' ? 0 : j.progress,
              commandPreview: buildCommandPreview({
                mode: j.mode,
                name: j.name,
                outputFormat: j.outputFormat,
                quality,
                urlMode: j.urlMode,
                sourceUrl: j.sourceUrl,
              }),
            }
          : j
      )
    );
  };

  const handleUpdateJobUrlMode = (id: string, urlMode: UrlExtractMode) => {
    const nextFmt: OutputFormat =
      urlMode === 'audio' ? 'MP3' : urlMode === 'images' ? 'PNG' : 'MP4';
    setJobs((prev) =>
      prev.map((j) =>
        j.id === id
          ? {
              ...j,
              urlMode,
              outputFormat: nextFmt,
              stageLabel: `Ready → ${nextFmt} (${urlMode})`,
              commandPreview: buildCommandPreview({
                mode: j.mode,
                name: j.name,
                outputFormat: nextFmt,
                quality: j.quality,
                urlMode,
                sourceUrl: j.sourceUrl,
              }),
            }
          : j
      )
    );
  };

  const handleRunAll = async () => {
    const queued = jobsRef.current.filter((j) => j.status === 'queued');
    if (queued.length > 1 && !license.isPro) {
      openProGate('batch');
      return;
    }
    for (const job of queued) {
      await runJobById(job.id, job);
    }
  };

  const handleStopJob = useCallback((id: string) => {
    setJobs((prev) =>
      prev.map((j) =>
        j.id === id ? { ...j, stageLabel: 'Stopping — preserving queue folder…' } : j
      )
    );
    void cancelDesktopJob(id);
  }, []);

  const handleRemoveJob = (id: string) => {
    const target = jobsRef.current.find((j) => j.id === id);
    if (target?.status === 'processing' && desktop) {
      void cancelDesktopJob(id);
    }
    setJobs((prev) => {
      const item = prev.find((j) => j.id === id);
      if (item) revokeJobUrls(item);
      return prev.filter((j) => j.id !== id);
    });
  };

  const handleClearCompleted = () => {
    setJobs((prev) => {
      prev.forEach((j) => {
        if (j.status === 'completed') revokeJobUrls(j);
      });
      return prev.filter((j) => j.status !== 'completed');
    });
  };

  const handleChangeOutputDir = async () => {
    const picked = await pickDesktopOutputDir();
    if (picked) setOutputDir(picked);
  };

  const handleToggleAutoSort = () => {
    if (!license.isPro) {
      openProGate('auto-sort');
      return;
    }
    setAutoSort((prev) => !prev);
  };

  const handleManualUpdateCheck = async () => {
    if (!desktop || checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const outcome = await checkAndInstallDesktopUpdate((msg) => setUpdateStatus(msg));
      if (outcome === 'up-to-date') {
        setTimeout(() => {
          setUpdateStatus((cur) => (cur === 'OmniMedia is up to date.' ? null : cur));
        }, 3200);
      }
    } catch (err) {
      const msg = extractErrorMessage(err);
      setUpdateStatus(`Update check note: ${msg}`);
      setTimeout(() => {
        setUpdateStatus((cur) => (cur?.startsWith('Update check note:') ? null : cur));
      }, 5000);
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-[#fafafa] flex flex-col">
      {/* Slim Top Utility Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0a0a0a]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => navigateToRoute('/')}
            className="flex items-center gap-2.5 text-left cursor-pointer group"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#121212] hairline group-hover:border-[#21ffc0]/50 transition">
              <span className="h-3.5 w-3.5 rounded-full border-[2.5px] border-[#21ffc0] flex items-center justify-center">
                <span className="h-1 w-1 rounded-full bg-[#38bdf8]" />
              </span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-[#fafafa]">
                  OmniMedia
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium tabular-mono border ${
                    desktop
                      ? 'border-[#21ffc0]/35 bg-[#21ffc0]/10 text-[#21ffc0]'
                      : 'border-white/12 bg-[#171717] text-[#888888]'
                  }`}
                >
                  {desktop ? (
                    <>
                      <Cpu className="h-2.5 w-2.5" />
                      DESKTOP NATIVE
                    </>
                  ) : (
                    <>
                      <Globe className="h-2.5 w-2.5" />
                      WEB LOCAL
                    </>
                  )}
                </span>
              </div>
              <p className="hidden text-[10px] text-[#888888] sm:block">
                Local Media &amp; File Productivity Suite
              </p>
            </div>
          </button>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {desktop && sidecars && (
              <div className="hidden items-center gap-1.5 rounded-lg bg-[#121212] px-2.5 py-1 text-[10px] tabular-mono text-[#888888] hairline-subtle md:flex">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    sidecars.ffmpegAvailable ? 'bg-[#21ffc0]' : 'bg-[#fb7185]'
                  }`}
                />
                <span>ffmpeg</span>
                <span className="opacity-30">|</span>
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    sidecars.ytDlpAvailable ? 'bg-[#21ffc0]' : 'bg-[#fb7185]'
                  }`}
                />
                <span>yt-dlp</span>
              </div>
            )}

            {desktop && (
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void handleManualUpdateCheck()}
                title="Check GitHub Releases for signed Ed25519 updates"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#121212] px-2.5 py-1.5 text-[11px] font-medium tabular-mono text-[#888888] transition hover:border-[#21ffc0]/40 hover:text-[#21ffc0] hairline-subtle cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${checkingUpdate ? 'animate-spin text-[#21ffc0]' : ''}`} />
                <span>{appVersion ? `v${appVersion}` : 'Update'}</span>
              </button>
            )}

            {!desktop && (
              <a
                href={installerInfo.downloadUrl}
                target="_blank"
                rel="noreferrer"
                title={
                  installerInfo.fileName
                    ? `Download ${installerInfo.fileName}`
                    : 'Download OmniMedia Windows Desktop Installer (.exe / .msi)'
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#121212] px-2.5 py-1.5 text-xs font-medium text-[#fafafa] transition hover:border-[#21ffc0]/40 hover:text-[#21ffc0] hairline-subtle"
              >
                <Download className="h-3.5 w-3.5 text-[#21ffc0]" />
                <span>
                  Desktop App{installerInfo.version ? ` ${installerInfo.version}` : ''}
                </span>
              </a>
            )}

            <button
              type="button"
              onClick={() => openProGate('upgrade')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                license.isPro
                  ? 'border border-[#21ffc0]/40 bg-[#21ffc0]/12 text-[#21ffc0]'
                  : 'bg-[#171717] text-[#fafafa] hover:border-[#21ffc0]/40 hover:text-[#21ffc0] hairline'
              }`}
            >
              {license.isPro ? (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Pro Active
                </>
              ) : (
                <>
                  <Crown className="h-3.5 w-3.5 text-[#f59e0b]" />
                  Upgrade Pro
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Single-Screen Workspace */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
        {/* Compact Route Hero + SEO Quick-Route Bar */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span
              className="inline-block text-[10px] font-semibold uppercase tracking-[0.14em] tabular-mono"
              style={{ color: routeConfig.accentColor }}
            >
              {routeConfig.badge}
            </span>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#fafafa] sm:text-3xl">
              {routeConfig.headline}
            </h1>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-[#888888] sm:text-sm">
              {routeConfig.subheadline}
            </p>
          </div>

          {/* Programmatic SEO Preset Route Pills */}
          <nav
            aria-label="Quick tool presets"
            className="flex flex-wrap items-center gap-1.5"
          >
            {SEO_ROUTE_LIST.map((r) => {
              const active = r.path === routeConfig.path;
              return (
                <a
                  key={r.path}
                  href={r.path}
                  onClick={(e) => {
                    e.preventDefault();
                    navigateToRoute(r.path);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium tabular-mono transition ${
                    active
                      ? 'bg-[#171717] text-[#fafafa] border border-[#21ffc0]/50'
                      : 'bg-[#121212] text-[#888888] hover:text-[#fafafa] hairline-subtle'
                  }`}
                >
                  {r.shortLabel}
                </a>
              );
            })}
          </nav>
        </div>

        {/* Signed Auto-Updater Status Banner (Desktop) */}
        {updateStatus && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#21ffc0]/35 bg-[#21ffc0]/10 px-3.5 py-2 text-xs tabular-mono text-[#21ffc0]">
            <span>{updateStatus}</span>
          </div>
        )}

        {/* Transient Notice */}
        {bannerNotice && (
          <div className="rounded-lg border border-[#fb7185]/35 bg-[#fb7185]/10 px-3.5 py-2 text-xs text-[#fb7185]">
            {bannerNotice}
          </div>
        )}

        {/* Unified Dropzone + URL Bar */}
        <OmniDropzone
          routeConfig={routeConfig}
          isPro={license.isPro}
          onFilesDropped={handleFilesDropped}
          onDesktopPathsSelected={handleDesktopPathsSelected}
          onUrlSubmitted={handleUrlSubmitted}
        />

        {/* Job Queue & Batch Manager */}
        <QueueList
          jobs={jobs}
          isPro={license.isPro}
          outputDir={outputDir}
          autoSort={autoSort}
          desktopDownloadUrl={installerInfo.downloadUrl}
          onChangeOutputDir={() => void handleChangeOutputDir()}
          onToggleAutoSort={handleToggleAutoSort}
          onUpdateJobFormat={handleUpdateJobFormat}
          onUpdateJobQuality={handleUpdateJobQuality}
          onUpdateJobUrlMode={handleUpdateJobUrlMode}
          onRunJob={(id) => void runJobById(id)}
          onStopJob={handleStopJob}
          onRunAll={() => void handleRunAll()}
          onRemoveJob={handleRemoveJob}
          onClearCompleted={handleClearCompleted}
          onTriggerProGate={openProGate}
        />
      </main>

      {/* Minimal Obsidian Footer */}
      <footer className="border-t border-white/8 bg-[#0a0a0a]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-[11px] text-[#888888] sm:px-6">
          <div className="flex items-center gap-3 tabular-mono">
            <span className="inline-flex items-center gap-1 text-[#21ffc0]">
              <Lock className="h-3 w-3" />
              Zero Cloud Uploads
            </span>
            <span className="opacity-30">·</span>
            <span className="inline-flex items-center gap-1">
              <HardDrive className="h-3 w-3" />
              Local-First Engine
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span>OmniMedia — Local Media &amp; File Productivity Suite</span>
          </div>
        </div>
      </footer>

      {/* Freemium Pro Upgrade & Offline License Modal */}
      <ProUpgradeModal
        isOpen={proModalOpen}
        reason={proModalReason}
        license={license}
        onClose={() => setProModalOpen(false)}
        onLicenseChanged={(next) => setLicense(next)}
      />
    </div>
  );
};

export default App;
