mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            commands::convert_media,
            commands::extract_archive,
            commands::inspect_url_media,
            commands::download_url_media,
            commands::open_output_folder,
            commands::get_default_output_dir,
            commands::check_sidecars,
        ])
        .run(tauri::generate_context!())
        .expect("error while running OmniMedia desktop application");
}
