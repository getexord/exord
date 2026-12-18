// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Must run before any window or thread exists (it sets environment variables).
    exord_lib::platform::apply_linux_gpu_workarounds();
    exord_lib::run();
}
