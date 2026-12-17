import type { LicenseState } from '../types/media';

const STORAGE_KEY = 'omnimedia_pro_license_v1';
const LICENSE_REGEX = /^OMNI-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export const FREE_TIER_LIMITS = {
  maxConcurrentFiles: 1,
  allowLosslessPreset: false,
  allowAutoSortFolders: false,
} as const;

export const DESKTOP_RELEASE_URL =
  'https://github.com/omnimedia-suite/omnimedia/releases/latest';

export function formatLicenseKeyInput(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';

  // Support pasting full key or typing segments after OMNI-PRO
  const parts: string[] = [];
  if (cleaned.startsWith('OMNIPRO')) {
    parts.push('OMNI', 'PRO');
    const rest = cleaned.slice(7);
    if (rest.length > 0) parts.push(rest.slice(0, 4));
    if (rest.length > 4) parts.push(rest.slice(4, 8));
    return parts.join('-');
  }

  return raw.toUpperCase().trim();
}

export function validateLicenseKeyFormat(key: string): boolean {
  return LICENSE_REGEX.test(key.trim().toUpperCase());
}

export function loadLicenseState(): LicenseState {
  if (typeof window === 'undefined') {
    return {
      isPro: false,
      licenseKey: null,
      planLabel: 'Free Local',
      activatedAt: null,
    };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        isPro: false,
        licenseKey: null,
        planLabel: 'Free Local',
        activatedAt: null,
      };
    }
    const parsed = JSON.parse(raw) as Partial<LicenseState>;
    if (parsed.isPro && parsed.licenseKey && validateLicenseKeyFormat(parsed.licenseKey)) {
      return {
        isPro: true,
        licenseKey: parsed.licenseKey,
        planLabel: parsed.planLabel || 'Pro Desktop License',
        activatedAt: parsed.activatedAt || new Date().toISOString(),
      };
    }
  } catch {
    // Ignore malformed localStorage state
  }

  return {
    isPro: false,
    licenseKey: null,
    planLabel: 'Free Local',
    activatedAt: null,
  };
}

/**
 * Offline license key activation ready to pair with Lemon Squeezy, Gumroad, or PayMongo webhooks.
 */
export function activateLocalLicense(inputKey: string): {
  ok: boolean;
  state?: LicenseState;
  error?: string;
} {
  const normalized = inputKey.trim().toUpperCase();
  if (!validateLicenseKeyFormat(normalized)) {
    return {
      ok: false,
      error: 'Invalid key format. Expected OMNI-PRO-XXXX-XXXX (letters & digits).',
    };
  }

  const planLabel = normalized.endsWith('MNTH')
    ? 'Creator Monthly Pro'
    : 'One-Time Desktop Pro';

  const nextState: LicenseState = {
    isPro: true,
    licenseKey: normalized,
    planLabel,
    activatedAt: new Date().toISOString(),
  };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // Non-fatal in private browsing
  }

  return { ok: true, state: nextState };
}

export function deactivateLocalLicense(): LicenseState {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return {
    isPro: false,
    licenseKey: null,
    planLabel: 'Free Local',
    activatedAt: null,
  };
}
