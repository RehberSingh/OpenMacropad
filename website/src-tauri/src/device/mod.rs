//! Hardware for the desktop app: STM32G030 modules on an ST-Link (probe-rs) and
//! the Pico hub (USB). The webview talks to it through the commands below and
//! one event channel; src/device/hardware.js is the other end.

mod images;
mod parse;
mod pico;
mod stm32;

use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::State;

/// Everything the webview hears without asking
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DeviceEvent {
    /// Connected debug probes and what answers on each
    Probes { probes: Value },
    /// The Pico, or null
    Pico { pico: Value },
    /// The board's LiveState record changed
    Live { live: parse::LiveState },
}

/// Progress of a flash or install, streamed per call
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FlashEvent {
    Progress {
        step: &'static str,
        fraction: f64,
        done: u64,
        total: u64,
    },
    Log {
        line: String,
    },
}

/// Why a flash failed, in the step where it happened; `message` reads
/// "What failed: detail" so the panel can show the first part
#[derive(Debug, Clone, Serialize)]
pub struct FlashError {
    pub step: &'static str,
    pub message: String,
}

impl FlashError {
    pub fn new(step: &'static str, message: impl Into<String>) -> Self {
        Self {
            step,
            message: message.into(),
        }
    }
}

struct EventsInner {
    channel: Option<Channel<DeviceEvent>>,
    probes: Value,
    pico: Value,
}

/// The webview's event channel, plus the latest state so a reload catches up
#[derive(Clone)]
pub struct Events(Arc<Mutex<EventsInner>>);

impl Events {
    fn new() -> Self {
        Self(Arc::new(Mutex::new(EventsInner {
            channel: None,
            probes: json!([]),
            pico: Value::Null,
        })))
    }

    fn send(inner: &EventsInner, event: DeviceEvent) {
        if let Some(channel) = &inner.channel {
            let _ = channel.send(event);
        }
    }

    fn watch(&self, channel: Channel<DeviceEvent>) {
        let mut inner = self.0.lock().unwrap();
        inner.channel = Some(channel);
        Self::send(
            &inner,
            DeviceEvent::Probes {
                probes: inner.probes.clone(),
            },
        );
        Self::send(
            &inner,
            DeviceEvent::Pico {
                pico: inner.pico.clone(),
            },
        );
    }

    pub fn probes(&self, probes: Value) {
        let mut inner = self.0.lock().unwrap();
        if inner.probes == probes {
            return;
        }
        inner.probes = probes.clone();
        Self::send(&inner, DeviceEvent::Probes { probes });
    }

    pub fn pico(&self, pico: Value) {
        let mut inner = self.0.lock().unwrap();
        if inner.pico == pico {
            return;
        }
        inner.pico = pico.clone();
        Self::send(&inner, DeviceEvent::Pico { pico });
    }

    pub fn live(&self, live: parse::LiveState) {
        let inner = self.0.lock().unwrap();
        Self::send(&inner, DeviceEvent::Live { live });
    }
}

pub struct DeviceState {
    events: Events,
    firmware: Option<images::Source>,
    stm32: stm32::Handle,
}

impl DeviceState {
    /// Starts the hardware workers; they publish whether or not the webview listens yet
    pub fn new(resource_dir: Option<std::path::PathBuf>) -> Self {
        let events = Events::new();
        let firmware = images::Source::locate(resource_dir);
        let stm32 = stm32::spawn(events.clone(), firmware.clone());
        pico::spawn(events.clone());
        Self {
            events,
            firmware,
            stm32,
        }
    }
}

#[tauri::command]
pub fn device_watch(state: State<'_, DeviceState>, channel: Channel<DeviceEvent>) {
    state.events.watch(channel);
}

#[tauri::command]
pub async fn flash_module(
    state: State<'_, DeviceState>,
    preset: String,
    progress: Channel<FlashEvent>,
) -> Result<stm32::FlashOutcome, FlashError> {
    state.stm32.flash(preset, progress).await
}

#[tauri::command]
pub async fn flash_hub(
    state: State<'_, DeviceState>,
    progress: Channel<FlashEvent>,
) -> Result<(), FlashError> {
    let firmware = state.firmware.clone();
    tauri::async_runtime::spawn_blocking(move || pico::install(firmware.as_ref(), &progress))
        .await
        .unwrap_or_else(|_| Err(FlashError::new("program", "Install interrupted")))
}

#[tauri::command]
pub fn firmware_images(state: State<'_, DeviceState>) -> Option<images::ImagesInfo> {
    state.firmware.as_ref().map(images::Source::info)
}
