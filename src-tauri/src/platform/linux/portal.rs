//! Global shortcut through `org.freedesktop.portal.GlobalShortcuts` (Wayland).
//!
//! If the portal is missing or refuses the session (older GNOME, wlroots compositors
//! without a portal backend), `is_active()` stays `false` and the app falls back to
//! `GlobalHotkey::CliOnly`: the user binds `exord --trigger` in the desktop environment.

use ashpd::desktop::global_shortcuts::{
    BindShortcutsOptions, ConfigureShortcutsOptions, GlobalShortcuts, NewShortcut,
};
use ashpd::desktop::CreateSessionOptions;
use futures_util::StreamExt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use tauri::AppHandle;
use tokio::sync::mpsc;

const SHORTCUT_ID: &str = "trigger";

static ACTIVE: AtomicBool = AtomicBool::new(false);
static CONFIGURE_TX: OnceLock<mpsc::UnboundedSender<()>> = OnceLock::new();

pub fn is_active() -> bool {
    ACTIVE.load(Ordering::SeqCst)
}

/// Asks the portal to open the system's shortcut settings for Exord.
pub fn request_configure() -> Result<(), String> {
    match CONFIGURE_TX.get() {
        Some(tx) if is_active() => tx
            .send(())
            .map_err(|_| "The shortcut portal session has ended".to_string()),
        _ => Err("The shortcut portal is not available".to_string()),
    }
}

/// Starts the portal session in the background. `shortcut` is the normalized Exord
/// shortcut, sent only as the *preferred* trigger; the user has the final say.
pub fn start(app: AppHandle, shortcut: String) {
    let preferred = crate::platform::session::to_portal_trigger(&shortcut).ok();
    let (tx, rx) = mpsc::unbounded_channel();
    if CONFIGURE_TX.set(tx).is_err() {
        return; // Already started.
    }
    tauri::async_runtime::spawn(async move {
        if let Err(err) = run(app, preferred, rx).await {
            eprintln!("exord: global shortcut portal unavailable: {err}");
        }
        ACTIVE.store(false, Ordering::SeqCst);
    });
}

async fn run(
    app: AppHandle,
    preferred: Option<String>,
    mut configure_rx: mpsc::UnboundedReceiver<()>,
) -> Result<(), ashpd::Error> {
    let portal = GlobalShortcuts::new().await?;
    let session = portal.create_session(CreateSessionOptions::default()).await?;

    let mut shortcut = NewShortcut::new(SHORTCUT_ID, "Sharpen the selected prompt");
    if let Some(trigger) = preferred.as_deref() {
        shortcut = shortcut.preferred_trigger(trigger);
    }
    let mut activated = Box::pin(portal.receive_activated().await?);
    portal
        .bind_shortcuts(&session, &[shortcut], None, BindShortcutsOptions::default())
        .await?
        .response()?;

    ACTIVE.store(true, Ordering::SeqCst);
    loop {
        tokio::select! {
            event = activated.next() => match event {
                Some(event) => {
                    if event.shortcut_id() == SHORTCUT_ID {
                        crate::trigger_popup_capture(&app);
                    }
                }
                None => break,
            },
            request = configure_rx.recv() => match request {
                Some(()) => {
                    let _ = portal
                        .configure_shortcuts(&session, None, ConfigureShortcutsOptions::default())
                        .await;
                }
                None => break,
            },
        }
    }
    Ok(())
}
