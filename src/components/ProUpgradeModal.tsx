import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Crown,
  KeyRound,
  Layers,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { LicenseState, ProGateReason } from '../types/media';
import {
  activateLocalLicense,
  deactivateLocalLicense,
  formatLicenseKeyInput,
} from '../services/licenseService';

interface ProUpgradeModalProps {
  isOpen: boolean;
  reason: ProGateReason;
  license: LicenseState;
  onClose: () => void;
  onLicenseChanged: (next: LicenseState) => void;
}

const REASON_COPY: Record<ProGateReason, { badge: string; text: string }> = {
  batch: {
    badge: 'PRO BATCH LIMIT REACHED',
    text: 'Free local mode processes 1 file or link at a time. Unlock Pro to queue unlimited batch conversions and archive extractions simultaneously.',
  },
  lossless: {
    badge: '4K & LOSSLESS PRESET',
    text: 'Lossless / 4K mastering presets and full-bitrate audio exports are part of the OmniMedia Pro Desktop Productivity Suite.',
  },
  'auto-sort': {
    badge: 'AUTO-SORT WORKFLOW',
    text: 'Automatically organize exports into /Video, /Audio, /Images, and /Archives subfolders with a local Pro license.',
  },
  upgrade: {
    badge: 'LOCAL MEDIA & FILE PRODUCTIVITY SUITE',
    text: 'Upgrade once for hardware-speed unlimited local batch conversion, archive unpacking, and personal media backup—zero recurring cloud fees.',
  },
};

export const ProUpgradeModal: React.FC<ProUpgradeModalProps> = ({
  isOpen,
  reason,
  license,
  onClose,
  onLicenseChanged,
}) => {
  const [keyInput, setKeyInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const triggerInfo = REASON_COPY[reason];

  const handleActivate = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const res = activateLocalLicense(keyInput);
    if (!res.ok || !res.state) {
      setErrorMsg(res.error || 'Could not validate license key.');
      return;
    }

    onLicenseChanged(res.state);
    setSuccessMsg(`Activated ${res.state.planLabel} (${res.state.licenseKey})`);
    setKeyInput('');
  };

  const handleDeactivate = () => {
    const next = deactivateLocalLicense();
    onLicenseChanged(next);
    setSuccessMsg(null);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pro-modal-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
          />

          {/* Modal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl bg-[#121212] p-5 sm:p-6 hairline shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-md border border-[#fb7185]/35 bg-[#fb7185]/12 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider tabular-mono text-[#fb7185]">
                  <Crown className="h-3 w-3" />
                  {triggerInfo.badge}
                </div>
                <h2
                  id="pro-modal-title"
                  className="mt-2.5 text-xl font-bold tracking-tight text-[#fafafa]"
                >
                  OmniMedia Pro — Local Media &amp; File Productivity Suite
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#888888] sm:text-sm">
                  {triggerInfo.text}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-[#171717] p-1.5 text-[#888888] transition hover:text-[#fafafa] hairline-subtle cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Pricing Comparison Cards */}
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {/* One-Time Desktop License */}
              <div className="relative flex flex-col justify-between rounded-xl border border-[#21ffc0]/45 bg-[#171717] p-4">
                <span className="absolute right-3 top-3 rounded bg-[#21ffc0]/15 px-2 py-0.5 text-[10px] font-semibold tabular-mono text-[#21ffc0]">
                  BEST VALUE
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#21ffc0]">
                    One-Time Desktop License
                  </p>
                  <div className="mt-2 flex items-baseline gap-2 tabular-mono">
                    <span className="text-2xl font-bold text-[#fafafa]">$12</span>
                    <span className="text-xs text-[#888888]">/ ₱399 once</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#888888]">
                    Pay once. Own v1 forever. Works 100% offline.
                  </p>
                  <ul className="mt-3.5 space-y-2 text-xs text-[#fafafa]/90">
                    {[
                      'Unlimited simultaneous batch file queue',
                      'Lossless / 4K FFmpeg & high-bitrate audio presets',
                      'Auto-Sort Output Folders (/Video, /Audio, /Images)',
                      'Native Rust Zip/Tar extractor with Zip Slip guard',
                    ].map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#21ffc0]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <a
                  href="#activate-key"
                  onClick={(e) => {
                    e.preventDefault();
                    setKeyInput('OMNI-PRO-2026-DESK');
                  }}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#21ffc0] px-3 py-2 text-xs font-semibold text-[#0a0a0a] transition hover:brightness-110"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Get One-Time License ($12 / ₱399)
                </a>
              </div>

              {/* Creator Monthly */}
              <div className="flex flex-col justify-between rounded-xl bg-[#171717] p-4 hairline">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#38bdf8]">
                    Creator Monthly
                  </p>
                  <div className="mt-2 flex items-baseline gap-2 tabular-mono">
                    <span className="text-2xl font-bold text-[#fafafa]">$7</span>
                    <span className="text-xs text-[#888888]">/ month</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#888888]">
                    Flexible monthly access for studios &amp; content teams.
                  </p>
                  <ul className="mt-3.5 space-y-2 text-xs text-[#fafafa]/85">
                    {[
                      'All Pro Desktop batch & 4K conversion presets',
                      'Priority sidecar updates (FFmpeg & yt-dlp)',
                      'Multi-device workstation activation (up to 3)',
                      'Cancel anytime via Lemon Squeezy / PayMongo',
                    ].map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <a
                  href="#activate-key"
                  onClick={(e) => {
                    e.preventDefault();
                    setKeyInput('OMNI-PRO-2026-MNTH');
                  }}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#222222] px-3 py-2 text-xs font-semibold text-[#fafafa] transition hover:bg-[#2a2a2a] hairline-subtle"
                >
                  <Layers className="h-3.5 w-3.5 text-[#38bdf8]" />
                  Start Creator Monthly ($7/mo)
                </a>
              </div>
            </div>

            {/* Offline License Key Activation Section */}
            <div
              id="activate-key"
              className="mt-4 rounded-xl bg-[#0d0d0d] p-4 hairline-subtle"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#fafafa]">
                  <KeyRound className="h-3.5 w-3.5 text-[#21ffc0]" />
                  <span>Activate License Key (Offline Verified)</span>
                </div>
                <span className="text-[10px] tabular-mono text-[#888888]">
                  Format: OMNI-PRO-XXXX-XXXX
                </span>
              </div>

              {license.isPro ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#21ffc0]/35 bg-[#21ffc0]/10 px-3 py-2">
                  <div className="flex items-center gap-2 text-xs text-[#21ffc0]">
                    <ShieldCheck className="h-4 w-4" />
                    <span className="font-semibold">{license.planLabel}</span>
                    <span className="tabular-mono text-[11px] opacity-80">
                      ({license.licenseKey})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDeactivate}
                    className="rounded bg-[#171717] px-2.5 py-1 text-[11px] text-[#888888] hover:text-[#fb7185] cursor-pointer"
                  >
                    Deactivate
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleActivate}
                  className="mt-3 flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="text"
                    value={keyInput}
                    onChange={(e) => {
                      setKeyInput(formatLicenseKeyInput(e.target.value));
                      setErrorMsg(null);
                    }}
                    placeholder="OMNI-PRO-XXXX-XXXX"
                    className="flex-1 rounded-lg bg-[#171717] px-3 py-2 text-xs uppercase tracking-wider tabular-mono text-[#fafafa] placeholder:text-[#888888] focus:outline-none focus:ring-1 focus:ring-[#21ffc0] hairline-subtle"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#21ffc0] px-4 py-2 text-xs font-semibold text-[#0a0a0a] transition hover:brightness-110 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Activate Key
                  </button>
                </form>
              )}

              {errorMsg && (
                <p className="mt-2 text-[11px] text-[#fb7185]">{errorMsg}</p>
              )}
              {successMsg && (
                <p className="mt-2 text-[11px] text-[#21ffc0]">{successMsg}</p>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
