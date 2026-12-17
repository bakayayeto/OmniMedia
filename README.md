# OmniMedia — Local-First File Converter, Archive Extractor & Media Suite

OmniMedia is a dual-target **Local Media & File Productivity Suite** built with **Tauri v2 (Rust)** for native desktop performance and **Vite + React + TypeScript** for an instant, zero-server-cost Web/Vercel preview.

---

## Why Local-First Architecture?

Traditional online file converters burn margin on S3 storage, egress bandwidth, and cloud transcoding GPUs/CPUs—while forcing users to upload private footage and archives to third-party servers.

OmniMedia flips the economics:
- **Zero Cloud Conversion Servers:** Every transcode, archive extraction, and asset backup runs directly on the user's own CPU/GPU. Infrastructure cost stays effectively `$0`, preserving **high software margins** on one-time desktop licenses (`$12 / ₱399`) and creator plans (`$7/mo`).
- **100% Local Privacy:** Files never leave the user's machine.
- **Dual-Target Distribution:**
  - **Web App (Vercel):** Real in-browser Image conversion (`PNG`, `JPG`, `WEBP`, `AVIF` via HTML5 `<canvas>`) and `.zip` / `.tar` / `.gz` archive extraction via `fflate`—powering high-intent programmatic SEO landing routes (`/heic-to-jpg`, `/mov-to-mp4`, `/zip-extractor`, `/media-downloader`) that funnel heavy video and batch users to the desktop app.
  - **Desktop App (Tauri v2 + Rust):** Wraps native `ffmpeg` and `yt-dlp` sidecars plus Rust `zip` / `tar` / `flate2` extractors (with strict Zip Slip directory-traversal protection) for hardware-speed, zero-limit batch processing.

---

## Sidecar Binaries Setup (`src-tauri/binaries/`)

During local development, OmniMedia automatically checks `src-tauri/binaries/` first and falls back to `ffmpeg` / `yt-dlp` on your system `PATH`.

For self-contained production desktop installers, drop target-triple suffixed binaries into `src-tauri/binaries/`:

| Platform | Required Filenames in `src-tauri/binaries/` |
| --- | --- |
| **Windows (x64)** | `ffmpeg-x86_64-pc-windows-msvc.exe`, `yt-dlp-x86_64-pc-windows-msvc.exe` |
| **macOS (Apple Silicon)** | `ffmpeg-aarch64-apple-darwin`, `yt-dlp-aarch64-apple-darwin` |
| **macOS (Intel)** | `ffmpeg-x86_64-apple-darwin`, `yt-dlp-x86_64-apple-darwin` |
| **Linux (x64)** | `ffmpeg-x86_64-unknown-linux-gnu`, `yt-dlp-x86_64-unknown-linux-gnu` |

Where to get official static builds:
- **FFmpeg:** https://www.gyan.dev/ffmpeg/builds/ (Windows essentials) or https://evermeet.cx/ffmpeg/ (macOS)
- **yt-dlp:** https://github.com/yt-dlp/yt-dlp/releases/latest

> Note: Large sidecar executables are ignored in `.gitignore` and fetched automatically by `.github/workflows/release.yml` when cutting a release tag.

---

## Development & Build Commands

### 1. Install Dependencies
```bash
npm install
```

### 2. Run Web Dev Server
```bash
npm run dev
```

### 3. Build Web App (Vercel / Static Production)
```bash
npm run build
```

### 4. Run Tauri v2 Desktop App in Dev Mode
```bash
npm run tauri dev
```

### 5. Build Native Desktop Installers (`.exe` / `.msi`)
Without bundled sidecars (uses system `PATH` or manually placed binaries):
```bash
npm run tauri build
```

With bundled sidecars placed in `src-tauri/binaries/`:
```bash
npm run tauri build -- --config src-tauri/tauri.sidecars.conf.json
```

---

## Programmatic SEO Web Routes

`vercel.json` rewrites all paths to `index.html`, enabling clean single-screen landing presets:
- `/` — Unified Local Media & File Productivity Suite
- `/heic-to-jpg` — Local HEIC & Photo to JPG Converter
- `/mov-to-mp4` — Local MOV to MP4 Video Transcoder
- `/zip-extractor` — Instant Browser & Native ZIP/TAR/GZ Extractor
- `/media-downloader` — Local Public Media & Asset Backup

## Offline Pro License Testing

OmniMedia includes a built-in offline license verifier ready to wire to Lemon Squeezy, Gumroad, or PayMongo fulfillment webhooks.
- Test key format: `OMNI-PRO-XXXX-XXXX` (e.g. `OMNI-PRO-2026-DESK`)
- Unlocks unlimited simultaneous batch queues, `Lossless / 4K` presets, and `Auto-Sort` output folders.

---

## Automated GitHub Releases

Push a semantic version tag to build and publish Windows `.exe` (NSIS) and `.msi` installers automatically via GitHub Actions:
```bash
git tag v0.1.0
git push origin v0.1.0
```
