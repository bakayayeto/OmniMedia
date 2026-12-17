import { isTauriRuntime } from './mediaEngine';

export const EVENT_UPDATE_STATUS = 'omnimedia://update-status';

export async function getDesktopAppVersion(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return await getVersion();
  } catch {
    return null;
  }
}

export async function listenToUpdateStatus(
  handler: (status: string | null) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<string | null>(EVENT_UPDATE_STATUS, (ev) => {
    handler(ev.payload);
  });
  return unlisten;
}

export async function checkAndInstallDesktopUpdate(
  onStatus: (message: string) => void
): Promise<'up-to-date' | 'updated' | 'error'> {
  if (!isTauriRuntime()) return 'up-to-date';

  onStatus('Checking GitHub Releases for signed updates…');
  const { check } = await import('@tauri-apps/plugin-updater');
  const { relaunch } = await import('@tauri-apps/plugin-process');

  const update = await check();
  if (!update) {
    onStatus('OmniMedia is up to date.');
    return 'up-to-date';
  }

  let downloaded = 0;
  let contentLength = 0;
  onStatus(`Downloading OmniMedia v${update.version}…`);

  await update.downloadAndInstall((event) => {
    if (event.event === 'Started') {
      contentLength = event.data.contentLength ?? 0;
    } else if (event.event === 'Progress') {
      downloaded += event.data.chunkLength;
      if (contentLength > 0) {
        const pct = Math.min(100, Math.round((downloaded / contentLength) * 100));
        onStatus(`Downloading OmniMedia v${update.version} (${pct}%)…`);
      }
    } else if (event.event === 'Finished') {
      onStatus(`Installing OmniMedia v${update.version} — restarting…`);
    }
  });

  await relaunch();
  return 'updated';
}
