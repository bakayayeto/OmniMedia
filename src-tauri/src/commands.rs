use chrono::Local;
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tar::Archive;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::oneshot;
use zip::ZipArchive;

static QUEUE_RUN_COUNTER: AtomicU64 = AtomicU64::new(1);

pub struct ActiveJobEntry {
    cancel_tx: Option<oneshot::Sender<()>>,
    cancel_flag: Arc<AtomicBool>,
    queue_folder: String,
}

#[derive(Default)]
pub struct ActiveJobRegistry {
    jobs: Arc<Mutex<HashMap<String, ActiveJobEntry>>>,
}

impl ActiveJobRegistry {
    fn register(&self, job_id: &str, queue_folder: String) -> (oneshot::Receiver<()>, Arc<AtomicBool>) {
        let (tx, rx) = oneshot::channel();
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = self.jobs.lock() {
            map.insert(
                job_id.to_string(),
                ActiveJobEntry {
                    cancel_tx: Some(tx),
                    cancel_flag: Arc::clone(&flag),
                    queue_folder,
                },
            );
        }
        (rx, flag)
    }

    fn unregister(&self, job_id: &str) {
        if let Ok(mut map) = self.jobs.lock() {
            map.remove(job_id);
        }
    }

    fn cancel(&self, job_id: &str) -> Option<String> {
        if let Ok(mut map) = self.jobs.lock() {
            if let Some(entry) = map.get_mut(job_id) {
                entry.cancel_flag.store(true, Ordering::SeqCst);
                if let Some(tx) = entry.cancel_tx.take() {
                    let _ = tx.send(());
                }
                return Some(entry.queue_folder.clone());
            }
        }
        None
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub job_id: String,
    pub percent: f64,
    pub stage: String,
    pub detail: String,
    pub queue_folder: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertResult {
    pub output_path: String,
    pub queue_folder: String,
    pub output_size: u64,
    pub input_size: u64,
    pub command_used: String,
    pub stopped: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedFileEntry {
    pub relative_path: String,
    pub size: u64,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractResult {
    pub output_dir: String,
    pub queue_folder: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub entries: Vec<ExtractedFileEntry>,
    pub stopped: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UrlFormatOption {
    pub format_id: String,
    pub ext: String,
    pub resolution: String,
    pub filesize_approx: Option<u64>,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UrlInspectResult {
    pub url: String,
    pub title: String,
    pub uploader: Option<String>,
    pub duration_seconds: Option<f64>,
    pub thumbnail: Option<String>,
    pub detected_mode: String,
    pub image_assets: Vec<String>,
    pub formats: Vec<UrlFormatOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    pub output_path: String,
    pub queue_folder: String,
    pub output_size: u64,
    pub file_count: usize,
    pub title: Option<String>,
    pub command_used: String,
    pub stopped: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelResult {
    pub job_id: String,
    pub queue_folder: Option<String>,
    pub preserved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SidecarStatus {
    pub ffmpeg_available: bool,
    pub ffmpeg_path: String,
    pub yt_dlp_available: bool,
    pub yt_dlp_path: String,
}

fn emit_progress(
    app: &AppHandle,
    job_id: &str,
    percent: f64,
    stage: &str,
    detail: impl Into<String>,
    queue_folder: Option<&str>,
) {
    let clamped = percent.clamp(0.0, 100.0);
    let _ = app.emit(
        "omnimedia-progress",
        ProgressEvent {
            job_id: job_id.to_string(),
            percent: clamped,
            stage: stage.to_string(),
            detail: detail.into(),
            queue_folder: queue_folder.map(String::from),
        },
    );
}

fn current_target_triple() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "x86_64-pc-windows-msvc"
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        "aarch64-pc-windows-msvc"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "aarch64-apple-darwin"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "x86_64-apple-darwin"
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "x86_64-unknown-linux-gnu"
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
    )))]
    {
        "unknown"
    }
}

fn binary_ext() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        ".exe"
    }
    #[cfg(not(target_os = "windows"))]
    {
        ""
    }
}

/// Resolves a sidecar binary from Tauri's executable dir, bundled resources, dev binaries folder, or PATH.
fn resolve_sidecar_binary(app: &AppHandle, name: &str) -> PathBuf {
    let ext = binary_ext();
    let triple = current_target_triple();
    let plain_name = format!("{name}{ext}");
    let triple_name = format!("{name}-{triple}{ext}");

    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            candidates.push(exe_dir.join(&plain_name));
            candidates.push(exe_dir.join(&triple_name));
            candidates.push(exe_dir.join("binaries").join(&plain_name));
            candidates.push(exe_dir.join("binaries").join(&triple_name));
        }
    }

    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("binaries").join(&plain_name));
        candidates.push(resource_dir.join("binaries").join(&triple_name));
    }

    let manifest_binaries = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries");
    candidates.push(manifest_binaries.join(&triple_name));
    candidates.push(manifest_binaries.join(&plain_name));

    for candidate in candidates {
        if candidate.is_file() {
            return candidate;
        }
    }

    PathBuf::from(plain_name)
}

fn configure_hidden_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

fn resolve_output_dir(app: &AppHandle, output_dir: Option<String>) -> Result<PathBuf, String> {
    let base = match output_dir {
        Some(dir) if !dir.trim().is_empty() => PathBuf::from(dir.trim()),
        _ => app
            .path()
            .download_dir()
            .unwrap_or_else(|_| std::env::temp_dir())
            .join("OmniMedia"),
    };
    fs::create_dir_all(&base).map_err(|e| format!("Failed to create output directory: {e}"))?;
    Ok(base)
}

fn auto_sort_subfolder(category_or_ext: &str) -> &'static str {
    match category_or_ext.to_lowercase().as_str() {
        "mp4" | "webm" | "mov" | "mkv" | "video" => "Video",
        "mp3" | "wav" | "flac" | "m4a" | "ogg" | "audio" => "Audio",
        "png" | "jpg" | "jpeg" | "webp" | "avif" | "images" => "Images",
        "archive" | "zip" | "tar" | "tar-gz" | "gz" => "Archives",
        _ => "Exports",
    }
}

fn sanitize_folder_segment(raw: &str, max_len: usize) -> String {
    let mut out = String::new();
    let mut prev_sep = false;

    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_sep = false;
        } else if (ch == '-' || ch == '_' || ch == ' ') && !prev_sep && !out.is_empty() {
            out.push('_');
            prev_sep = true;
        }
        if out.len() >= max_len {
            break;
        }
    }

    let trimmed = out.trim_matches('_').to_string();
    if trimmed.is_empty() {
        "item".to_string()
    } else {
        trimmed
    }
}

fn derive_url_label(url: &str) -> String {
    let stripped = url
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_start_matches("www.");
    let no_query = stripped.split(['?', '#']).next().unwrap_or(stripped);
    let parts: Vec<&str> = no_query
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    if parts.is_empty() {
        return "media".to_string();
    }
    let host = parts[0].split('.').next().unwrap_or("web");
    let tail = parts
        .iter()
        .rev()
        .find(|seg| seg.len() >= 3 && **seg != "p" && **seg != "reel" && **seg != "watch")
        .copied()
        .unwrap_or("asset");
    if tail == host {
        sanitize_folder_segment(host, 32)
    } else {
        sanitize_folder_segment(&format!("{host}_{tail}"), 36)
    }
}

/// Creates a dedicated format folder + unique isolated per-queue subfolder:
///   <base>/[AutoSortCategory/]<OperationGroup>/<FORMAT>/<YYYY-MM-DD_HH-MM-SS>_<label>_Q<seq>/
/// Every queue run gets its own folder, and stopped/finished folders are always preserved intact.
fn create_isolated_queue_dir(
    app: &AppHandle,
    output_dir: Option<String>,
    auto_sort: bool,
    operation_group: &str,
    format_label: &str,
    item_label: &str,
    job_id: &str,
) -> Result<PathBuf, String> {
    let mut root = resolve_output_dir(app, output_dir)?;
    let fmt_folder = format_label
        .trim()
        .trim_start_matches('.')
        .to_uppercase()
        .replace('.', "-");
    let fmt_folder = if fmt_folder.is_empty() {
        "MEDIA".to_string()
    } else {
        fmt_folder
    };

    if auto_sort {
        root = root.join(auto_sort_subfolder(&fmt_folder));
    }

    // Dedicated operation + format folder (e.g. Converted/JPG, Downloaded/PNG, Extracted/ZIP)
    let format_root = root.join(operation_group).join(&fmt_folder);

    // Unique per-queue isolated folder name
    let timestamp = Local::now().format("%Y-%m-%d_%H-%M-%S").to_string();
    let clean_label = sanitize_folder_segment(item_label, 36);
    let seq = QUEUE_RUN_COUNTER.fetch_add(1, Ordering::Relaxed);
    let short_id: String = job_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(4)
        .collect();
    let suffix = if short_id.is_empty() {
        format!("Q{seq:02}")
    } else {
        format!("Q{seq:02}_{short_id}")
    };

    let mut queue_dir = format_root.join(format!("{timestamp}_{clean_label}_{suffix}"));
    let mut attempt = 1u32;
    while queue_dir.exists() {
        attempt += 1;
        queue_dir = format_root.join(format!("{timestamp}_{clean_label}_{suffix}_{attempt}"));
    }

    fs::create_dir_all(&queue_dir)
        .map_err(|e| format!("Failed to create isolated queue folder: {e}"))?;
    Ok(queue_dir)
}

fn dir_files_summary(dir: &Path) -> (usize, u64) {
    let mut count = 0usize;
    let mut total = 0u64;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    count += 1;
                    total = total.saturating_add(meta.len());
                }
            }
        }
    }
    (count, total)
}

fn parse_ffmpeg_timestamp(ts: &str) -> Option<f64> {
    let parts: Vec<&str> = ts.trim().split(':').collect();
    if parts.len() != 3 {
        return None;
    }
    let hours: f64 = parts[0].parse().ok()?;
    let minutes: f64 = parts[1].parse().ok()?;
    let seconds: f64 = parts[2].parse().ok()?;
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

fn extract_after_token<'a>(line: &'a str, token: &str) -> Option<&'a str> {
    let idx = line.find(token)?;
    let rest = &line[idx + token.len()..];
    let end = rest
        .find(|c: char| c.is_whitespace() || c == ',')
        .unwrap_or(rest.len());
    Some(&rest[..end])
}

fn build_ffmpeg_args(
    input_path: &Path,
    output_path: &Path,
    output_format: &str,
    preset_quality: &str,
) -> Vec<String> {
    let fmt = output_format.to_lowercase();
    let quality = preset_quality.to_lowercase();
    let mut args: Vec<String> = vec![
        "-y".to_string(),
        "-i".to_string(),
        input_path.to_string_lossy().to_string(),
    ];

    match fmt.as_str() {
        "mp4" => {
            let crf = match quality.as_str() {
                "compact" => "28",
                "lossless" => "16",
                _ => "22",
            };
            args.extend([
                "-c:v".into(),
                "libx264".into(),
                "-preset".into(),
                if quality == "compact" { "fast" } else { "medium" }.into(),
                "-crf".into(),
                crf.into(),
                "-pix_fmt".into(),
                "yuv420p".into(),
                "-c:a".into(),
                "aac".into(),
                "-b:a".into(),
                if quality == "lossless" { "256k" } else { "160k" }.into(),
                "-movflags".into(),
                "+faststart".into(),
            ]);
        }
        "webm" => {
            let crf = match quality.as_str() {
                "compact" => "34",
                "lossless" => "20",
                _ => "28",
            };
            args.extend([
                "-c:v".into(),
                "libvpx-vp9".into(),
                "-crf".into(),
                crf.into(),
                "-b:v".into(),
                "0".into(),
                "-c:a".into(),
                "libopus".into(),
            ]);
        }
        "mp3" => {
            let bitrate = match quality.as_str() {
                "compact" => "128k",
                "lossless" => "320k",
                _ => "192k",
            };
            args.extend([
                "-vn".into(),
                "-c:a".into(),
                "libmp3lame".into(),
                "-b:a".into(),
                bitrate.into(),
            ]);
        }
        "wav" => {
            args.extend(["-vn".into(), "-c:a".into(), "pcm_s16le".into()]);
        }
        "flac" => {
            args.extend(["-vn".into(), "-c:a".into(), "flac".into()]);
        }
        "webp" => {
            let q = match quality.as_str() {
                "compact" => "72",
                "lossless" => "100",
                _ => "86",
            };
            args.extend(["-frames:v".into(), "1".into(), "-quality".into(), q.into()]);
            if quality == "lossless" {
                args.extend(["-lossless".into(), "1".into()]);
            }
        }
        "jpg" | "jpeg" => {
            let q = match quality.as_str() {
                "compact" => "7",
                "lossless" => "2",
                _ => "4",
            };
            args.extend(["-frames:v".into(), "1".into(), "-q:v".into(), q.into()]);
        }
        "png" => {
            args.extend(["-frames:v".into(), "1".into()]);
        }
        "avif" => {
            let crf = match quality.as_str() {
                "compact" => "34",
                "lossless" => "12",
                _ => "24",
            };
            args.extend([
                "-frames:v".into(),
                "1".into(),
                "-c:v".into(),
                "libaom-av1".into(),
                "-still-picture".into(),
                "1".into(),
                "-crf".into(),
                crf.into(),
            ]);
        }
        _ => {}
    }

    args.push(output_path.to_string_lossy().to_string());
    args
}

/// Validates and joins an archive member path onto `dest_root`, preventing Zip Slip / directory traversal.
fn safe_join_archive_path(dest_root: &Path, entry_path: &Path) -> Result<PathBuf, String> {
    let mut clean_rel = PathBuf::new();

    for component in entry_path.components() {
        match component {
            Component::Normal(segment) => {
                let s = segment.to_string_lossy();
                if s.contains('\0') {
                    return Err("Archive entry contains null byte".to_string());
                }
                clean_rel.push(segment);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!(
                    "Blocked unsafe archive path (Zip Slip protection): {}",
                    entry_path.display()
                ));
            }
        }
    }

    if clean_rel.as_os_str().is_empty() {
        return Ok(dest_root.to_path_buf());
    }

    let joined = dest_root.join(&clean_rel);
    let canonical_root = dest_root
        .canonicalize()
        .map_err(|e| format!("Failed to canonicalize extraction root: {e}"))?;

    if let Some(parent) = joined.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent folder: {e}"))?;
        let canonical_parent = parent
            .canonicalize()
            .map_err(|e| format!("Failed to verify extraction parent path: {e}"))?;
        if !canonical_parent.starts_with(&canonical_root) {
            return Err(format!(
                "Blocked path escape outside destination folder: {}",
                entry_path.display()
            ));
        }
    }

    Ok(joined)
}

#[tauri::command]
pub async fn cancel_job(
    registry: State<'_, ActiveJobRegistry>,
    job_id: String,
) -> Result<CancelResult, String> {
    let queue_folder = registry.cancel(&job_id);
    Ok(CancelResult {
        job_id,
        queue_folder,
        preserved: true,
    })
}

#[tauri::command]
pub async fn get_default_output_dir(app: AppHandle) -> Result<String, String> {
    let dir = resolve_output_dir(&app, None)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn check_sidecars(app: AppHandle) -> Result<SidecarStatus, String> {
    let ffmpeg = resolve_sidecar_binary(&app, "ffmpeg");
    let yt_dlp = resolve_sidecar_binary(&app, "yt-dlp");

    let mut ff_cmd = Command::new(&ffmpeg);
    ff_cmd.arg("-version").stdout(Stdio::null()).stderr(Stdio::null());
    configure_hidden_window(&mut ff_cmd);
    let ffmpeg_available = ff_cmd.status().await.map(|s| s.success()).unwrap_or(false);

    let mut yt_cmd = Command::new(&yt_dlp);
    yt_cmd.arg("--version").stdout(Stdio::null()).stderr(Stdio::null());
    configure_hidden_window(&mut yt_cmd);
    let yt_dlp_available = yt_cmd.status().await.map(|s| s.success()).unwrap_or(false);

    Ok(SidecarStatus {
        ffmpeg_available,
        ffmpeg_path: ffmpeg.to_string_lossy().to_string(),
        yt_dlp_available,
        yt_dlp_path: yt_dlp.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn convert_media(
    app: AppHandle,
    registry: State<'_, ActiveJobRegistry>,
    job_id: String,
    input_path: String,
    output_format: String,
    preset_quality: String,
    output_dir: Option<String>,
    auto_sort: Option<bool>,
) -> Result<ConvertResult, String> {
    let input = PathBuf::from(&input_path);
    if !input.is_file() {
        return Err(format!("Input file not found: {input_path}"));
    }

    let input_size = fs::metadata(&input).map(|m| m.len()).unwrap_or(0);
    let stem = input
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("omnimedia_output");
    let normalized_ext = output_format.trim().trim_start_matches('.').to_lowercase();

    // Dedicated format folder + unique isolated per-queue subfolder
    let queue_dir = create_isolated_queue_dir(
        &app,
        output_dir,
        auto_sort.unwrap_or(false),
        "Converted",
        &normalized_ext,
        stem,
        &job_id,
    )?;
    let queue_folder_str = queue_dir.to_string_lossy().to_string();
    let output_path = queue_dir.join(format!("{stem}.{normalized_ext}"));

    let (mut cancel_rx, _cancel_flag) = registry.register(&job_id, queue_folder_str.clone());

    let ffmpeg_bin = resolve_sidecar_binary(&app, "ffmpeg");
    let args = build_ffmpeg_args(&input, &output_path, &normalized_ext, &preset_quality);
    let command_used = format!("ffmpeg {}", args.join(" "));

    emit_progress(
        &app,
        &job_id,
        4.0,
        "starting",
        "Launching local FFmpeg sidecar",
        Some(&queue_folder_str),
    );

    let mut cmd = Command::new(&ffmpeg_bin);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    configure_hidden_window(&mut cmd);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            registry.unregister(&job_id);
            return Err(format!(
                "Could not launch ffmpeg ({}): {e}. Place ffmpeg binary in src-tauri/binaries/ or install on PATH.",
                ffmpeg_bin.display()
            ));
        }
    };

    let mut stderr = match child.stderr.take() {
        Some(s) => s,
        None => {
            registry.unregister(&job_id);
            return Err("Failed to attach to ffmpeg progress stream".to_string());
        }
    };

    let mut total_duration_secs: Option<f64> = None;
    let mut buffer = [0u8; 2048];
    let mut line_acc = String::new();
    let mut last_error_lines: Vec<String> = Vec::new();
    let mut was_stopped = false;

    loop {
        tokio::select! {
            _ = &mut cancel_rx => {
                was_stopped = true;
                let _ = child.kill().await;
                let _ = child.wait().await;
                break;
            }
            read_res = stderr.read(&mut buffer) => {
                let bytes_read = match read_res {
                    Ok(n) => n,
                    Err(e) => {
                        registry.unregister(&job_id);
                        return Err(format!("Error reading ffmpeg output: {e}"));
                    }
                };
                if bytes_read == 0 {
                    break;
                }
                let chunk = String::from_utf8_lossy(&buffer[..bytes_read]);
                line_acc.push_str(&chunk);

                while let Some(pos) = line_acc.find(['\r', '\n']) {
                    let line = line_acc[..pos].trim().to_string();
                    line_acc.drain(..=pos);
                    if line.is_empty() {
                        continue;
                    }

                    if total_duration_secs.is_none() {
                        if let Some(dur_str) = extract_after_token(&line, "Duration: ") {
                            total_duration_secs = parse_ffmpeg_timestamp(dur_str);
                        }
                    }

                    if let Some(time_str) = extract_after_token(&line, "time=") {
                        if let (Some(current), Some(total)) =
                            (parse_ffmpeg_timestamp(time_str), total_duration_secs)
                        {
                            if total > 0.0 {
                                let pct = ((current / total) * 100.0).clamp(5.0, 99.0);
                                emit_progress(
                                    &app,
                                    &job_id,
                                    pct,
                                    "transcoding",
                                    format!("Encoding {normalized_ext} ({pct:.0}%)"),
                                    Some(&queue_folder_str),
                                );
                            }
                        }
                    }

                    if last_error_lines.len() >= 12 {
                        last_error_lines.remove(0);
                    }
                    last_error_lines.push(line);
                }
            }
        }
    }

    registry.unregister(&job_id);

    if was_stopped {
        // Leave the isolated queue folder completely intact on disk
        let output_size = fs::metadata(&output_path).map(|m| m.len()).unwrap_or(0);
        emit_progress(
            &app,
            &job_id,
            0.0,
            "stopped",
            "Stopped — queue folder preserved",
            Some(&queue_folder_str),
        );
        return Ok(ConvertResult {
            output_path: queue_folder_str.clone(),
            queue_folder: queue_folder_str,
            output_size,
            input_size,
            command_used,
            stopped: true,
        });
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("FFmpeg process error: {e}"))?;

    if !status.success() {
        let tail = last_error_lines.join("\n");
        return Err(format!("FFmpeg exited with status {status}. Details:\n{tail}"));
    }

    let output_size = fs::metadata(&output_path).map(|m| m.len()).unwrap_or(0);
    emit_progress(
        &app,
        &job_id,
        100.0,
        "completed",
        "Conversion complete",
        Some(&queue_folder_str),
    );

    Ok(ConvertResult {
        output_path: output_path.to_string_lossy().to_string(),
        queue_folder: queue_folder_str,
        output_size,
        input_size,
        command_used,
        stopped: false,
    })
}

fn extract_zip_sync(
    app: &AppHandle,
    job_id: &str,
    archive_path: &Path,
    dest_root: &Path,
    cancel_flag: &AtomicBool,
) -> Result<(Vec<ExtractedFileEntry>, u64, bool), String> {
    let file = File::open(archive_path).map_err(|e| format!("Failed to open zip archive: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("Invalid ZIP archive: {e}"))?;
    let total_entries = archive.len().max(1);
    let mut entries = Vec::new();
    let mut total_bytes: u64 = 0;
    let folder_str = dest_root.to_string_lossy().to_string();

    for i in 0..archive.len() {
        if cancel_flag.load(Ordering::SeqCst) {
            return Ok((entries, total_bytes, true));
        }

        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed reading ZIP entry #{i}: {e}"))?;
        let enclosed = entry
            .enclosed_name()
            .ok_or_else(|| format!("Blocked unsafe ZIP path: {}", entry.name()))?
            .to_path_buf();

        let target_path = safe_join_archive_path(dest_root, &enclosed)?;
        let rel_display = enclosed.to_string_lossy().to_string();

        if entry.is_dir() {
            fs::create_dir_all(&target_path)
                .map_err(|e| format!("Failed creating directory {}: {e}", target_path.display()))?;
            entries.push(ExtractedFileEntry {
                relative_path: rel_display,
                size: 0,
                is_dir: true,
            });
        } else {
            if let Some(parent) = target_path.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed creating parent directory: {e}"))?;
            }
            let mut out = File::create(&target_path)
                .map_err(|e| format!("Failed writing {}: {e}", target_path.display()))?;
            let written = io::copy(&mut entry, &mut out)
                .map_err(|e| format!("Failed extracting {}: {e}", target_path.display()))?;
            total_bytes = total_bytes.saturating_add(written);
            entries.push(ExtractedFileEntry {
                relative_path: rel_display,
                size: written,
                is_dir: false,
            });
        }

        let pct = (((i + 1) as f64) / (total_entries as f64)) * 100.0;
        emit_progress(
            app,
            job_id,
            pct.min(99.0),
            "extracting",
            format!("Extracted {}/{total_entries} entries", i + 1),
            Some(&folder_str),
        );
    }

    Ok((entries, total_bytes, false))
}

fn extract_tar_reader_sync<R: Read>(
    app: &AppHandle,
    job_id: &str,
    reader: R,
    dest_root: &Path,
    cancel_flag: &AtomicBool,
) -> Result<(Vec<ExtractedFileEntry>, u64, bool), String> {
    let mut archive = Archive::new(reader);
    let mut entries = Vec::new();
    let mut total_bytes: u64 = 0;
    let mut count: usize = 0;
    let folder_str = dest_root.to_string_lossy().to_string();

    let raw_entries = archive
        .entries()
        .map_err(|e| format!("Failed reading TAR archive entries: {e}"))?;

    for item in raw_entries {
        if cancel_flag.load(Ordering::SeqCst) {
            return Ok((entries, total_bytes, true));
        }

        let mut entry = item.map_err(|e| format!("Corrupt TAR entry: {e}"))?;
        let entry_type = entry.header().entry_type();

        if entry_type.is_symlink() || entry_type.is_hard_link() {
            return Err("Blocked symlink/hardlink entry inside archive for local safety".to_string());
        }

        let rel_path = entry
            .path()
            .map_err(|e| format!("Invalid TAR entry path: {e}"))?
            .into_owned();
        let target_path = safe_join_archive_path(dest_root, &rel_path)?;
        let rel_display = rel_path.to_string_lossy().to_string();

        if entry_type.is_dir() {
            fs::create_dir_all(&target_path)
                .map_err(|e| format!("Failed creating directory: {e}"))?;
            entries.push(ExtractedFileEntry {
                relative_path: rel_display,
                size: 0,
                is_dir: true,
            });
        } else if entry_type.is_file() {
            if let Some(parent) = target_path.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed creating parent directory: {e}"))?;
            }
            let mut out = File::create(&target_path)
                .map_err(|e| format!("Failed writing {}: {e}", target_path.display()))?;
            let written = io::copy(&mut entry, &mut out)
                .map_err(|e| format!("Failed extracting {}: {e}", target_path.display()))?;
            total_bytes = total_bytes.saturating_add(written);
            entries.push(ExtractedFileEntry {
                relative_path: rel_display,
                size: written,
                is_dir: false,
            });
        }

        count += 1;
        if count % 5 == 0 {
            emit_progress(
                app,
                job_id,
                (count as f64).min(95.0),
                "extracting",
                format!("Extracted {count} archive entries"),
                Some(&folder_str),
            );
        }
    }

    Ok((entries, total_bytes, false))
}

#[tauri::command]
pub async fn extract_archive(
    app: AppHandle,
    registry: State<'_, ActiveJobRegistry>,
    job_id: String,
    archive_path: String,
    output_dir: Option<String>,
    auto_sort: Option<bool>,
) -> Result<ExtractResult, String> {
    let source = PathBuf::from(&archive_path);
    if !source.is_file() {
        return Err(format!("Archive file not found: {archive_path}"));
    }

    let file_name = source
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("archive")
        .to_lowercase();
    let archive_fmt = if file_name.ends_with(".tar.gz") || file_name.ends_with(".tgz") {
        "TAR-GZ"
    } else if file_name.ends_with(".zip") {
        "ZIP"
    } else if file_name.ends_with(".tar") {
        "TAR"
    } else if file_name.ends_with(".gz") {
        "GZ"
    } else {
        "ARCHIVE"
    };

    let folder_stem = file_name
        .trim_end_matches(".tar.gz")
        .trim_end_matches(".tgz")
        .trim_end_matches(".zip")
        .trim_end_matches(".tar")
        .trim_end_matches(".gz");
    let clean_stem = if folder_stem.is_empty() {
        "extracted"
    } else {
        folder_stem
    };

    // Dedicated format folder + unique isolated per-queue subfolder
    let dest_root = create_isolated_queue_dir(
        &app,
        output_dir,
        auto_sort.unwrap_or(false),
        "Extracted",
        archive_fmt,
        clean_stem,
        &job_id,
    )?;
    let queue_folder_str = dest_root.to_string_lossy().to_string();

    let (_cancel_rx, cancel_flag) = registry.register(&job_id, queue_folder_str.clone());

    emit_progress(
        &app,
        &job_id,
        5.0,
        "extracting",
        "Verifying archive safety (Zip Slip guard)",
        Some(&queue_folder_str),
    );

    let app_clone = app.clone();
    let job_id_clone = job_id.clone();
    let dest_clone = dest_root.clone();
    let source_clone = source.clone();
    let cancel_flag_clone = Arc::clone(&cancel_flag);

    let task_res = tokio::task::spawn_blocking(move || {
        if file_name.ends_with(".zip") {
            extract_zip_sync(&app_clone, &job_id_clone, &source_clone, &dest_clone, &cancel_flag_clone)
        } else if file_name.ends_with(".tar.gz") || file_name.ends_with(".tgz") {
            let file = File::open(&source_clone)
                .map_err(|e| format!("Failed to open .tar.gz archive: {e}"))?;
            let decoder = GzDecoder::new(file);
            extract_tar_reader_sync(&app_clone, &job_id_clone, decoder, &dest_clone, &cancel_flag_clone)
        } else if file_name.ends_with(".tar") {
            let file = File::open(&source_clone)
                .map_err(|e| format!("Failed to open .tar archive: {e}"))?;
            extract_tar_reader_sync(&app_clone, &job_id_clone, file, &dest_clone, &cancel_flag_clone)
        } else if file_name.ends_with(".gz") {
            let file = File::open(&source_clone)
                .map_err(|e| format!("Failed to open .gz file: {e}"))?;
            let mut decoder = GzDecoder::new(file);
            let out_name = source_clone
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("decompressed.bin");
            let safe_target = safe_join_archive_path(&dest_clone, Path::new(out_name))?;
            let mut out = File::create(&safe_target)
                .map_err(|e| format!("Failed creating output file: {e}"))?;
            let mut buf = Vec::new();
            decoder
                .read_to_end(&mut buf)
                .map_err(|e| format!("Failed decompressing gzip stream: {e}"))?;
            out.write_all(&buf)
                .map_err(|e| format!("Failed writing decompressed file: {e}"))?;
            let size = buf.len() as u64;
            Ok((
                vec![ExtractedFileEntry {
                    relative_path: out_name.to_string(),
                    size,
                    is_dir: false,
                }],
                size,
                false,
            ))
        } else {
            Err("Unsupported archive extension for native extractor. Supported: .zip, .tar, .tar.gz, .tgz, .gz.".to_string())
        }
    })
    .await;

    registry.unregister(&job_id);

    let (entries, total_bytes, stopped) = task_res
        .map_err(|e| format!("Archive extraction task panicked: {e}"))??;

    let file_count = entries.iter().filter(|e| !e.is_dir).count();
    if stopped {
        emit_progress(
            &app,
            &job_id,
            0.0,
            "stopped",
            format!("Stopped — {file_count} files preserved in queue folder"),
            Some(&queue_folder_str),
        );
    } else {
        emit_progress(
            &app,
            &job_id,
            100.0,
            "completed",
            format!("Extracted {file_count} files safely"),
            Some(&queue_folder_str),
        );
    }

    Ok(ExtractResult {
        output_dir: queue_folder_str.clone(),
        queue_folder: queue_folder_str,
        file_count,
        total_bytes,
        entries,
        stopped,
    })
}

fn validate_http_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("URL must begin with http:// or https://".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
pub async fn inspect_url_media(app: AppHandle, url: String) -> Result<UrlInspectResult, String> {
    let clean_url = validate_http_url(&url)?;
    let yt_dlp_bin = resolve_sidecar_binary(&app, "yt-dlp");

    let mut cmd = Command::new(&yt_dlp_bin);
    cmd.args([
        "--dump-json",
        "--no-download",
        "--ignore-errors",
        "--ignore-no-formats-error",
        "--playlist-end",
        "10",
        &clean_url,
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    configure_hidden_window(&mut cmd);

    let output = cmd.output().await.map_err(|e| {
        format!(
            "Could not launch yt-dlp ({}): {e}. Place yt-dlp binary in src-tauri/binaries/ or install on PATH.",
            yt_dlp_bin.display()
        )
    })?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let json_lines: Vec<&str> = stdout
        .lines()
        .filter(|line| line.trim_start().starts_with('{'))
        .collect();

    if json_lines.is_empty() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail = stderr
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("yt-dlp returned no metadata");
        return Err(format!("yt-dlp inspection failed: {detail}"));
    }

    let first_json = json_lines[0];
    let val: serde_json::Value =
        serde_json::from_str(first_json).map_err(|e| format!("Failed parsing yt-dlp JSON: {e}"))?;

    let title = val
        .get("playlist_title")
        .or_else(|| val.get("title"))
        .and_then(|v| v.as_str())
        .unwrap_or("Untitled Media Asset")
        .to_string();
    let uploader = val
        .get("playlist_uploader")
        .or_else(|| val.get("uploader"))
        .or_else(|| val.get("channel"))
        .and_then(|v| v.as_str())
        .map(String::from);
    let duration_seconds = val.get("duration").and_then(|v| v.as_f64());
    let thumbnail = val
        .get("thumbnail")
        .and_then(|v| v.as_str())
        .map(String::from);

    let mut image_assets: Vec<String> = Vec::new();
    let mut seen_imgs = HashSet::new();
    for line in &json_lines {
        if let Ok(item) = serde_json::from_str::<serde_json::Value>(line) {
            if let Some(u) = item.get("thumbnail").and_then(|v| v.as_str()) {
                if seen_imgs.insert(u.to_string()) {
                    image_assets.push(u.to_string());
                }
            }
        }
    }
    if let Some(thumbs) = val.get("thumbnails").and_then(|v| v.as_array()) {
        for t in thumbs.iter().rev().take(6) {
            if let Some(u) = t.get("url").and_then(|v| v.as_str()) {
                if seen_imgs.insert(u.to_string()) {
                    image_assets.push(u.to_string());
                }
            }
        }
    }

    let mut formats: Vec<UrlFormatOption> = Vec::new();
    let mut seen_res = HashSet::new();
    let mut has_video = false;
    let mut has_audio = false;

    if let Some(raw_formats) = val.get("formats").and_then(|v| v.as_array()) {
        for f in raw_formats.iter().rev() {
            let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
            let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
            if vcodec != "none" {
                has_video = true;
            }
            if acodec != "none" {
                has_audio = true;
            }

            let ext = f
                .get("ext")
                .and_then(|v| v.as_str())
                .unwrap_or("mp4")
                .to_string();
            let height = f.get("height").and_then(|v| v.as_u64());
            let resolution = match height {
                Some(h) => format!("{h}p"),
                None if vcodec == "none" && acodec != "none" => "Audio".to_string(),
                None => f
                    .get("resolution")
                    .and_then(|v| v.as_str())
                    .unwrap_or("auto")
                    .to_string(),
            };

            let key = format!("{resolution}-{ext}");
            if seen_res.insert(key) {
                formats.push(UrlFormatOption {
                    format_id: f
                        .get("format_id")
                        .and_then(|v| v.as_str())
                        .unwrap_or("best")
                        .to_string(),
                    ext,
                    resolution,
                    filesize_approx: f
                        .get("filesize")
                        .or_else(|| f.get("filesize_approx"))
                        .and_then(|v| v.as_u64()),
                    note: f
                        .get("format_note")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                });
            }
            if formats.len() >= 10 {
                break;
            }
        }
    }

    let detected_mode = if !has_video && !has_audio {
        "images".to_string()
    } else if !has_video && has_audio {
        "audio".to_string()
    } else {
        "video".to_string()
    };

    Ok(UrlInspectResult {
        url: clean_url,
        title,
        uploader,
        duration_seconds,
        thumbnail,
        detected_mode,
        image_assets,
        formats,
    })
}

fn parse_ytdlp_percent(line: &str) -> Option<f64> {
    if !line.contains("[download]") || !line.contains('%') {
        return None;
    }
    for token in line.split_whitespace() {
        if let Some(num) = token.strip_suffix('%') {
            if let Ok(val) = num.parse::<f64>() {
                return Some(val);
            }
        }
    }
    None
}

fn parse_ytdlp_item_progress(line: &str) -> Option<(usize, usize)> {
    let rest = line.strip_prefix("[download] Downloading item ")?;
    let mut parts = rest.split_whitespace();
    let current = parts.next()?.parse::<usize>().ok()?;
    let _of = parts.next()?;
    let total = parts.next()?.parse::<usize>().ok()?;
    if total == 0 {
        return None;
    }
    Some((current, total))
}

#[tauri::command]
pub async fn download_url_media(
    app: AppHandle,
    registry: State<'_, ActiveJobRegistry>,
    job_id: String,
    url: String,
    mode: String,
    quality: String,
    output_dir: Option<String>,
    auto_sort: Option<bool>,
) -> Result<DownloadResult, String> {
    let clean_url = validate_http_url(&url)?;
    let normalized_mode = mode.to_lowercase();
    let normalized_quality = quality.to_lowercase();

    let format_label = match normalized_mode.as_str() {
        "audio" => "MP3",
        "images" => "PNG",
        _ => "MP4",
    };
    let url_label = derive_url_label(&clean_url);

    // Dedicated format folder + unique isolated per-queue subfolder
    let queue_dir = create_isolated_queue_dir(
        &app,
        output_dir,
        auto_sort.unwrap_or(false),
        "Downloaded",
        format_label,
        &url_label,
        &job_id,
    )?;
    let queue_folder_str = queue_dir.to_string_lossy().to_string();

    let (mut cancel_rx, _cancel_flag) = registry.register(&job_id, queue_folder_str.clone());

    let yt_dlp_bin = resolve_sidecar_binary(&app, "yt-dlp");
    let ffmpeg_bin = resolve_sidecar_binary(&app, "ffmpeg");
    let output_template = queue_dir
        .join("%(title).100B [%(id)s].%(ext)s")
        .to_string_lossy()
        .to_string();

    let is_carousel_friendly = clean_url.to_lowercase().contains("instagram.com/p/")
        || clean_url.to_lowercase().contains("instagram.com/reel/")
        || clean_url.to_lowercase().contains("x.com/")
        || clean_url.to_lowercase().contains("twitter.com/")
        || clean_url.to_lowercase().contains("tiktok.com/");

    let mut args: Vec<String> = vec![
        "--newline".into(),
        "--progress".into(),
        "--ignore-errors".into(),
        "-o".into(),
        output_template,
    ];

    if !is_carousel_friendly && normalized_mode != "images" {
        args.push("--no-playlist".into());
    }

    if ffmpeg_bin.is_file() {
        if let Some(parent) = ffmpeg_bin.parent() {
            args.extend([
                "--ffmpeg-location".into(),
                parent.to_string_lossy().to_string(),
            ]);
        }
    }

    match normalized_mode.as_str() {
        "audio" => {
            let audio_q = match normalized_quality.as_str() {
                "compact" => "128K",
                "lossless" => "0",
                _ => "192K",
            };
            args.extend([
                "-x".into(),
                "--audio-format".into(),
                "mp3".into(),
                "--audio-quality".into(),
                audio_q.into(),
            ]);
        }
        "images" => {
            args.extend([
                "--ignore-no-formats-error".into(),
                "--write-thumbnail".into(),
                "--convert-thumbnails".into(),
                "png".into(),
                "--skip-download".into(),
            ]);
        }
        _ => {
            let format_expr = match normalized_quality.as_str() {
                "compact" => "bestvideo[height<=720]+bestaudio/best[height<=720]/best",
                "lossless" => "bestvideo+bestaudio/best",
                _ => "bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
            };
            args.extend([
                "-f".into(),
                format_expr.into(),
                "--merge-output-format".into(),
                "mp4".into(),
            ]);
        }
    }

    args.push(clean_url);
    let command_used = format!("yt-dlp {}", args.join(" "));

    emit_progress(
        &app,
        &job_id,
        5.0,
        "starting",
        "Fetching media stream via yt-dlp",
        Some(&queue_folder_str),
    );

    let mut cmd = Command::new(&yt_dlp_bin);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    configure_hidden_window(&mut cmd);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            registry.unregister(&job_id);
            return Err(format!(
                "Could not launch yt-dlp ({}): {e}. Place yt-dlp binary in src-tauri/binaries/ or install on PATH.",
                yt_dlp_bin.display()
            ));
        }
    };

    let stdout = match child.stdout.take() {
        Some(s) => s,
        None => {
            registry.unregister(&job_id);
            return Err("Failed to read yt-dlp progress stream".to_string());
        }
    };
    let mut reader = BufReader::new(stdout).lines();
    let mut detected_files: Vec<String> = Vec::new();
    let mut seen_files: HashSet<String> = HashSet::new();
    let mut was_stopped = false;

    let mut record_file = |p: String| {
        let trimmed = p.trim().trim_matches('"').to_string();
        if !trimmed.is_empty() && seen_files.insert(trimmed.clone()) {
            detected_files.push(trimmed);
        }
    };

    loop {
        tokio::select! {
            _ = &mut cancel_rx => {
                was_stopped = true;
                let _ = child.kill().await;
                let _ = child.wait().await;
                break;
            }
            next_res = reader.next_line() => {
                let maybe_line = match next_res {
                    Ok(l) => l,
                    Err(e) => {
                        registry.unregister(&job_id);
                        return Err(format!("Error reading yt-dlp output: {e}"));
                    }
                };
                let Some(line) = maybe_line else {
                    break;
                };

                if let Some((cur, total)) = parse_ytdlp_item_progress(&line) {
                    let pct = ((cur as f64) / (total as f64) * 92.0).clamp(8.0, 95.0);
                    emit_progress(
                        &app,
                        &job_id,
                        pct,
                        "downloading",
                        format!("Processing slide {cur} of {total}"),
                        Some(&queue_folder_str),
                    );
                } else if let Some(pct) = parse_ytdlp_percent(&line) {
                    emit_progress(
                        &app,
                        &job_id,
                        pct.min(98.0),
                        "downloading",
                        format!("Downloading asset ({pct:.1}%)"),
                        Some(&queue_folder_str),
                    );
                }

                if let Some(dest) = line.strip_prefix("[download] Destination: ") {
                    record_file(dest.to_string());
                } else if let Some(merged) = line.strip_prefix("[Merger] Merging formats into \"") {
                    record_file(merged.trim_end_matches('"').to_string());
                } else if let Some(dest) = line.strip_prefix("[ExtractAudio] Destination: ") {
                    record_file(dest.to_string());
                } else if let Some(conv) =
                    line.strip_prefix("[ThumbnailsConvertor] Converting thumbnail \"")
                {
                    if let Some(end_quote) = conv.find("\" to ") {
                        let src = &conv[..end_quote];
                        let target_ext = conv[end_quote + 5..].trim();
                        let converted_path = Path::new(src).with_extension(target_ext);
                        record_file(converted_path.to_string_lossy().to_string());
                    }
                } else if line.starts_with("[info] Writing video thumbnail") {
                    if let Some(idx) = line.find(" to: ") {
                        record_file(line[idx + 5..].to_string());
                    }
                }
            }
        }
    }

    registry.unregister(&job_id);

    if was_stopped {
        // Leave the isolated queue folder and any already-downloaded files untouched
        let (saved_count, saved_bytes) = dir_files_summary(&queue_dir);
        let detail = if saved_count > 0 {
            format!("Stopped — {saved_count} file(s) preserved in queue folder")
        } else {
            "Stopped — queue folder preserved".to_string()
        };
        emit_progress(
            &app,
            &job_id,
            0.0,
            "stopped",
            detail,
            Some(&queue_folder_str),
        );
        return Ok(DownloadResult {
            output_path: queue_folder_str.clone(),
            queue_folder: queue_folder_str,
            output_size: saved_bytes,
            file_count: saved_count,
            title: None,
            command_used,
            stopped: true,
        });
    }

    let output_result = child
        .wait_with_output()
        .await
        .map_err(|e| format!("yt-dlp process failed: {e}"))?;

    let existing_files: Vec<String> = detected_files
        .into_iter()
        .filter(|p| Path::new(p).is_file())
        .collect();
    let (dir_count, dir_bytes) = dir_files_summary(&queue_dir);
    let final_count = existing_files.len().max(dir_count);

    if !output_result.status.success() && final_count == 0 {
        let stderr = String::from_utf8_lossy(&output_result.stderr);
        let useful_error = stderr
            .lines()
            .filter(|l| l.contains("ERROR:") || !l.trim().is_empty())
            .last()
            .unwrap_or("No downloadable media found at this URL.")
            .trim()
            .to_string();
        return Err(format!("yt-dlp failed: {useful_error}"));
    }

    let total_size = if dir_bytes > 0 {
        dir_bytes
    } else {
        existing_files
            .iter()
            .filter_map(|p| fs::metadata(p).ok().map(|m| m.len()))
            .sum()
    };

    let done_detail = if final_count > 1 {
        format!("Saved {final_count} assets in isolated folder")
    } else {
        "Saved in isolated folder".to_string()
    };

    emit_progress(
        &app,
        &job_id,
        100.0,
        "completed",
        done_detail,
        Some(&queue_folder_str),
    );

    Ok(DownloadResult {
        output_path: queue_folder_str.clone(),
        queue_folder: queue_folder_str,
        output_size: total_size,
        file_count: final_count,
        title: if final_count > 1 {
            Some(format!("Saved {final_count} assets"))
        } else {
            existing_files
                .first()
                .and_then(|p| Path::new(p).file_stem())
                .and_then(|s| s.to_str())
                .map(String::from)
        },
        command_used,
        stopped: false,
    })
}

#[tauri::command]
pub async fn open_output_folder(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    let folder = if target.is_dir() {
        target
    } else {
        target
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or(target)
    };

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&folder)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&folder)
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(&folder)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }

    Ok(())
}
