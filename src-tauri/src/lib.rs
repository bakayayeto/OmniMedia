mod commands;

use tauri::AppHandle;

pub const EVENT_UPDATE_STATUS: &str = "omnimedia://update-status";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::ActiveJobRegistry::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            commands::convert_media,
            commands::extract_archive,
            commands::inspect_url_media,
            commands::download_url_media,
            commands::cancel_job,
            commands::open_output_folder,
            commands::get_default_output_dir,
            commands::check_sidecars,
        ])
        .setup(|app| {
            // Discord-style silent Ed25519 startup auto-updater (runs in release builds)
            spawn_startup_auto_updater(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running OmniMedia desktop application");
}

#[cfg(not(debug_assertions))]
fn spawn_startup_auto_updater(app: AppHandle) {
    use std::time::Duration;
    use tauri::Emitter;
    use tauri_plugin_updater::UpdaterExt;

    tauri::async_runtime::spawn(async move {
        // Brief delay so the UI renders immediately with zero startup lag
        tokio::time::sleep(Duration::from_secs(3)).await;

        let Ok(updater) = app.updater() else {
            return;
        };

        let Ok(Some(update)) = updater.check().await else {
            return;
        };

        let version = update.version.clone();
        let _ = app.emit(
            EVENT_UPDATE_STATUS,
            format!("Updating OmniMedia to v{version}…"),
        );

        let app_progress = app.clone();
        let version_progress = version.clone();
        let mut downloaded: usize = 0;

        let app_finish = app.clone();
        let version_finish = version.clone();

        match update
            .download_and_install(
                move |chunk_len, content_len| {
                    downloaded = downloaded.saturating_add(chunk_len);
                    if let Some(total) = content_len.filter(|&t| t > 0) {
                        let pct = ((downloaded as f64 / total as f64) * 100.0).min(100.0) as u8;
                        let _ = app_progress.emit(
                            EVENT_UPDATE_STATUS,
                            format!("Updating OmniMedia to v{version_progress} ({pct}%)…"),
                        );
                    }
                },
                move || {
                    let _ = app_finish.emit(
                        EVENT_UPDATE_STATUS,
                        format!("Installing OmniMedia v{version_finish} — restarting…"),
                    );
                },
            )
            .await
        {
            Ok(()) => {
                app.restart();
            }
            Err(_) => {
                let _ = app.emit(EVENT_UPDATE_STATUS, Option::<String>::None);
            }
        }
    });
}

#[cfg(debug_assertions)]
fn spawn_startup_auto_updater(_app: AppHandle) {
    // Skipped in debug/dev builds so `tauri dev` does not self-overwrite while developing.
}
