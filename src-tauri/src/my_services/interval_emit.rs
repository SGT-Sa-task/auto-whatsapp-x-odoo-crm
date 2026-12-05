use std::time::Duration;

use tauri::{AppHandle, Emitter};

pub fn start_test_emitter(app_handle: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(5));
        let _ = app_handle.emit("test-event", "Test");
    });
}
