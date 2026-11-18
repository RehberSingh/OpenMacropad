//! Hardware for the desktop app: STM32G030 modules on an ST-Link (probe-rs) and
//! the Pico hub (USB), with the modules on its bus and their MIDI. The webview talks to it through the commands below and
//! one event channel; src/device/hardware.js is the other end.

mod hub;
mod images;
mod parse;
mod pico;
mod stm32;

pub use parse::{HubInput, MIDI_BASE_NOTE};

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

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
    /// Bus addresses of the modules on the running hub, or null when unknown
    HubModules { modules: Option<Vec<u8>> },
    /// A control report from the hub's MIDI port
    HubInput { input: parse::HubInput },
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

impl FlashEvent {
    /// Sends a line of the flash log; a panel that has gone just misses it
    pub fn log(progress: &Channel<FlashEvent>, line: &str) {
        let _ = progress.send(FlashEvent::Log {
            line: line.to_string(),
        });
    }

    pub fn progress(
        progress: &Channel<FlashEvent>,
        step: &'static str,
        fraction: f64,
        done: u64,
        total: u64,
    ) {
        let _ = progress.send(FlashEvent::Progress {
            step,
            fraction,
            done,
            total,
        });
    }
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

/// Where the hub's control reports go besides the webview (the macros);
/// None means the hub went away
pub type InputSink = Box<dyn Fn(Option<HubInput>) + Send + Sync>;

struct EventsInner {
    channel: Option<Channel<DeviceEvent>>,
    input_sink: Option<Arc<InputSink>>,
    probes: Value,
    pico: Value,
    hub_modules: Option<Vec<u8>>,
}

/// The webview's event channel, plus the latest state so a reload catches up
#[derive(Clone)]
pub struct Events(Arc<Mutex<EventsInner>>);

impl Events {
    fn new(input_sink: Option<InputSink>) -> Self {
        Self(Arc::new(Mutex::new(EventsInner {
            channel: None,
            input_sink: input_sink.map(Arc::new),
            probes: json!([]),
            pico: Value::Null,
            hub_modules: None,
        })))
    }

    /// A worker that panicked while holding the lock must not take every later
    /// command down with it: each field is replaced whole, so the state is still sound
    fn lock(&self) -> MutexGuard<'_, EventsInner> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn send(inner: &EventsInner, event: DeviceEvent) {
        if let Some(channel) = &inner.channel {
            let _ = channel.send(event);
        }
    }

    fn watch(&self, channel: Channel<DeviceEvent>) {
        let mut inner = self.lock();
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
        Self::send(
            &inner,
            DeviceEvent::HubModules {
                modules: inner.hub_modules.clone(),
            },
        );
    }

    pub fn probes(&self, probes: Value) {
        let mut inner = self.lock();
        if inner.probes == probes {
            return;
        }
        inner.probes = probes.clone();
        Self::send(&inner, DeviceEvent::Probes { probes });
    }

    pub fn pico(&self, pico: Value) {
        let mut inner = self.lock();
        if inner.pico == pico {
            return;
        }
        inner.pico = pico.clone();
        Self::send(&inner, DeviceEvent::Pico { pico });
    }

    pub fn live(&self, live: parse::LiveState) {
        let inner = self.lock();
        Self::send(&inner, DeviceEvent::Live { live });
    }

    pub fn hub_modules(&self, modules: Option<Vec<u8>>) {
        let mut inner = self.lock();
        if inner.hub_modules == modules {
            return;
        }
        inner.hub_modules = modules.clone();
        Self::send(&inner, DeviceEvent::HubModules { modules });
    }

    pub fn hub_input(&self, input: parse::HubInput) {
        let sink = {
            let inner = self.lock();
            Self::send(&inner, DeviceEvent::HubInput { input: input.clone() });
            inner.input_sink.clone()
        };
        if let Some(sink) = sink {
            sink(Some(input));
        }
    }

    /// The hub's MIDI closed: anything it held down is up now
    pub fn hub_input_lost(&self) {
        let sink = self.lock().input_sink.clone();
        if let Some(sink) = sink {
            sink(None);
        }
    }
}

pub struct DeviceState {
    events: Events,
    firmware: Option<images::Source>,
    stm32: stm32::Handle,
    /// A hub install owns the hub's serial port
    hub_installing: Arc<AtomicBool>,
}

impl DeviceState {
    /// Starts the hardware workers; they publish whether or not the webview listens yet
    pub fn new(resource_dir: Option<std::path::PathBuf>, input_sink: Option<InputSink>) -> Self {
        let events = Events::new(input_sink);
        let firmware = images::Source::locate(resource_dir);
        let stm32 = stm32::spawn(events.clone(), firmware.clone());
        pico::spawn(events.clone());
        let hub_installing = Arc::new(AtomicBool::new(false));
        hub::spawn(events.clone(), hub_installing.clone());
        Self {
            events,
            firmware,
            stm32,
            hub_installing,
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
    state.hub_installing.store(true, Ordering::Relaxed);
    let result =
        tauri::async_runtime::spawn_blocking(move || pico::install(firmware.as_ref(), &progress))
            .await
            .unwrap_or_else(|_| Err(FlashError::new("program", "Install interrupted")));
    state.hub_installing.store(false, Ordering::Relaxed);
    result
}

#[tauri::command]
pub fn firmware_images(state: State<'_, DeviceState>) -> Option<images::ImagesInfo> {
    state.firmware.as_ref().map(images::Source::info)
}
