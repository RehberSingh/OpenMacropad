//! Per-app volume on macOS, which has none of its own. An app whose level is
//! turned down or muted gets a Core Audio process tap (macOS 14.2+): the tap
//! takes the app's sound and silences the original, and an IO proc on a
//! private aggregate device plays it again at the chosen gain. The tap
//! silences the app only while something reads it, so if this side stops for
//! any reason the app is heard again at full level. Apps at 100% have no tap.
//!
//! A watcher thread keeps the taps in step with the apps: a browser starts a
//! new helper process per tab, an app quits and comes back, the output device
//! changes. It runs while any app has a level set.

use std::collections::HashMap;
use std::ffi::{c_void, CStr};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use core_foundation::array::CFArray;
use core_foundation::base::{CFRelease, CFType, CFTypeRef, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::string::{CFString, CFStringRef};
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject};
use objc2::msg_send;
use objc2_app_kit::{NSApplicationActivationPolicy, NSRunningApplication};
use objc2_foundation::{NSArray, NSNumber, NSString};

use super::config::AppRef;
use super::system::AudioApp;

const fn code(tag: &[u8; 4]) -> u32 {
    u32::from_be_bytes(*tag)
}

const SYSTEM_OBJECT: u32 = 1;
const SCOPE_GLOBAL: u32 = code(b"glob");
const SCOPE_INPUT: u32 = code(b"inpt");
const PROCESS_LIST: u32 = code(b"prs#");
const PROCESS_PID: u32 = code(b"ppid");
const PROCESS_BUNDLE: u32 = code(b"pbid");
const PROCESS_RUNNING_OUTPUT: u32 = code(b"piro");
const TAP_DESCRIPTION: u32 = code(b"tdsc");
const DEFAULT_OUTPUT: u32 = code(b"dOut");
const DEVICE_UID: u32 = code(b"uid ");
const STREAM_CONFIGURATION: u32 = code(b"slay");
/// CATapMuteBehavior.mutedWhenTapped
const MUTED_WHEN_TAPPED: isize = 2;
/// How often the watcher looks at the apps and the output device
const WATCH_EVERY: Duration = Duration::from_millis(500);

#[repr(C)]
struct Address {
    selector: u32,
    scope: u32,
    element: u32,
}

impl Address {
    fn global(selector: u32) -> Self {
        Self {
            selector,
            scope: SCOPE_GLOBAL,
            element: 0,
        }
    }
}

#[repr(C)]
struct AudioBuffer {
    channels: u32,
    bytes: u32,
    data: *mut c_void,
}

#[repr(C)]
struct AudioBufferList {
    count: u32,
    buffers: [AudioBuffer; 1],
}

type IoProc = unsafe extern "C" fn(
    device: u32,
    now: *const c_void,
    input: *const AudioBufferList,
    input_time: *const c_void,
    output: *mut AudioBufferList,
    output_time: *const c_void,
    client: *mut c_void,
) -> i32;

#[link(name = "CoreAudio", kind = "framework")]
extern "C" {
    fn AudioObjectGetPropertyDataSize(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
    ) -> i32;
    fn AudioObjectGetPropertyData(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
        data: *mut c_void,
    ) -> i32;
    fn AudioObjectSetPropertyData(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: u32,
        data: *const c_void,
    ) -> i32;
    fn AudioHardwareCreateProcessTap(description: *mut AnyObject, tap: *mut u32) -> i32;
    fn AudioHardwareDestroyProcessTap(tap: u32) -> i32;
    fn AudioHardwareCreateAggregateDevice(description: CFDictionaryRef, device: *mut u32) -> i32;
    fn AudioHardwareDestroyAggregateDevice(device: u32) -> i32;
    fn AudioDeviceCreateIOProcID(
        device: u32,
        proc_: IoProc,
        client: *mut c_void,
        id: *mut Option<IoProc>,
    ) -> i32;
    fn AudioDeviceDestroyIOProcID(device: u32, id: IoProc) -> i32;
    fn AudioDeviceStart(device: u32, id: Option<IoProc>) -> i32;
    fn AudioDeviceStop(device: u32, id: Option<IoProc>) -> i32;
}

/// Which process is responsible for another: a browser for its tab helpers
type Responsible = unsafe extern "C" fn(i32) -> i32;

extern "C" {
    fn dlsym(handle: *mut c_void, symbol: *const std::ffi::c_char) -> *mut c_void;
}

const RTLD_DEFAULT: *mut c_void = -2isize as *mut c_void;

fn responsible_pid(pid: i32) -> i32 {
    static FN: std::sync::OnceLock<Option<Responsible>> = std::sync::OnceLock::new();
    let f = FN.get_or_init(|| unsafe {
        let name: &CStr = c"responsibility_get_pid_responsible_for_pid";
        let ptr = dlsym(RTLD_DEFAULT, name.as_ptr());
        (!ptr.is_null()).then(|| std::mem::transmute::<*mut c_void, Responsible>(ptr))
    });
    match f {
        Some(f) => match unsafe { f(pid) } {
            owner if owner > 0 => owner,
            _ => pid,
        },
        None => pid,
    }
}

unsafe fn read<T: Copy>(id: u32, address: &Address, default: T) -> Option<T> {
    let mut value = default;
    let mut size = std::mem::size_of::<T>() as u32;
    (AudioObjectGetPropertyData(
        id,
        address,
        0,
        std::ptr::null(),
        &mut size,
        &mut value as *mut T as *mut c_void,
    ) == 0)
        .then_some(value)
}

unsafe fn read_string(id: u32, address: &Address) -> Option<String> {
    let value: CFStringRef = read(id, address, std::ptr::null())?;
    if value.is_null() {
        return None;
    }
    Some(CFString::wrap_under_create_rule(value).to_string())
}

unsafe fn read_ids(id: u32, address: &Address) -> Vec<u32> {
    let mut size = 0u32;
    if AudioObjectGetPropertyDataSize(id, address, 0, std::ptr::null(), &mut size) != 0 {
        return Vec::new();
    }
    let mut ids = vec![0u32; size as usize / 4];
    if AudioObjectGetPropertyData(
        id,
        address,
        0,
        std::ptr::null(),
        &mut size,
        ids.as_mut_ptr() as *mut c_void,
    ) != 0
    {
        return Vec::new();
    }
    ids.truncate(size as usize / 4);
    ids
}

/// How many input buffers a device has: the aggregate lists them before the
/// tap's
unsafe fn input_buffers(device: u32) -> u32 {
    let address = Address {
        selector: STREAM_CONFIGURATION,
        scope: SCOPE_INPUT,
        element: 0,
    };
    let mut size = 0u32;
    if AudioObjectGetPropertyDataSize(device, &address, 0, std::ptr::null(), &mut size) != 0 || size < 4 {
        return 0;
    }
    let mut bytes = vec![0u8; size as usize];
    if AudioObjectGetPropertyData(
        device,
        &address,
        0,
        std::ptr::null(),
        &mut size,
        bytes.as_mut_ptr() as *mut c_void,
    ) != 0
    {
        return 0;
    }
    u32::from_ne_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

fn default_output() -> u32 {
    unsafe { read(SYSTEM_OBJECT, &Address::global(DEFAULT_OUTPUT), 0u32).unwrap_or(0) }
}

/// One process with an audio client
struct Process {
    object: u32,
    pid: i32,
    playing: bool,
}

/// The app a process belongs to
#[derive(Clone)]
struct Owner {
    id: String,
    name: String,
    path: String,
    regular: bool,
}

fn owner_of(pid: i32, own_bundle: &str) -> Option<Owner> {
    let app = NSRunningApplication::runningApplicationWithProcessIdentifier(responsible_pid(pid))
        .or_else(|| NSRunningApplication::runningApplicationWithProcessIdentifier(pid))?;
    let id = app
        .bundleIdentifier()
        .map(|b| b.to_string())
        .unwrap_or_else(|| own_bundle.to_string());
    if id.is_empty() {
        return None;
    }
    Some(Owner {
        name: app
            .localizedName()
            .map(|n| n.to_string())
            .unwrap_or_else(|| id.clone()),
        path: app
            .bundleURL()
            .and_then(|url| url.path())
            .map(|p| p.to_string())
            .unwrap_or_default(),
        regular: app.activationPolicy() == NSApplicationActivationPolicy::Regular,
        id,
    })
}

/// Every process with audio, grouped by the app it belongs to
fn processes_by_app() -> HashMap<String, (Owner, Vec<Process>)> {
    let mut apps: HashMap<String, (Owner, Vec<Process>)> = HashMap::new();
    unsafe {
        for object in read_ids(SYSTEM_OBJECT, &Address::global(PROCESS_LIST)) {
            let Some(pid) = read(object, &Address::global(PROCESS_PID), 0i32) else {
                continue;
            };
            if pid <= 0 || pid == std::process::id() as i32 {
                continue;
            }
            let bundle = read_string(object, &Address::global(PROCESS_BUNDLE)).unwrap_or_default();
            let Some(owner) = owner_of(pid, &bundle) else {
                continue;
            };
            let playing = read(object, &Address::global(PROCESS_RUNNING_OUTPUT), 0u32).unwrap_or(0) != 0;
            apps.entry(owner.id.to_lowercase())
                .or_insert_with(|| (owner, Vec::new()))
                .1
                .push(Process { object, pid, playing });
        }
    }
    apps
}

/// Shared with the IO proc: the gain it heads for, where it is, and the
/// loudest sample since the mixer last looked
struct Gain {
    target: AtomicU32,
    current: AtomicU32,
    peak: AtomicU32,
    /// Input buffers that are the output device's own, before the tap's
    skip: u32,
}

impl Gain {
    fn set(&self, gain: f32) {
        self.target.store(gain.to_bits(), Ordering::Relaxed);
    }
}

unsafe fn buffers<'a>(list: *const AudioBufferList) -> &'a [AudioBuffer] {
    if list.is_null() {
        return &[];
    }
    std::slice::from_raw_parts((*list).buffers.as_ptr(), (*list).count as usize)
}

/// Sample `frame` of channel `channel` counted across the buffers
unsafe fn sample(list: &[AudioBuffer], mut channel: u32, frame: usize) -> f32 {
    for buffer in list {
        let n = buffer.channels.max(1);
        if channel < n {
            let frames = buffer.bytes as usize / 4 / n as usize;
            if frame >= frames || buffer.data.is_null() {
                return 0.0;
            }
            return *(buffer.data as *const f32).add(frame * n as usize + channel as usize);
        }
        channel -= n;
    }
    0.0
}

unsafe fn write(list: &[AudioBuffer], mut channel: u32, frame: usize, value: f32) {
    for buffer in list {
        let n = buffer.channels.max(1);
        if channel < n {
            let frames = buffer.bytes as usize / 4 / n as usize;
            if frame < frames && !buffer.data.is_null() {
                *(buffer.data as *mut f32).add(frame * n as usize + channel as usize) = value;
            }
            return;
        }
        channel -= n;
    }
}

/// Runs on the audio thread: copies the tap to the output at the gain,
/// ramping across the buffer so a change never clicks
unsafe extern "C" fn io_proc(
    _device: u32,
    _now: *const c_void,
    input: *const AudioBufferList,
    _input_time: *const c_void,
    output: *mut AudioBufferList,
    _output_time: *const c_void,
    client: *mut c_void,
) -> i32 {
    let gain = &*(client as *const Gain);
    let ins = buffers(input);
    let tap = &ins[(gain.skip as usize).min(ins.len())..];
    let outs = buffers(output);
    for buffer in outs {
        if !buffer.data.is_null() {
            std::ptr::write_bytes(buffer.data as *mut u8, 0, buffer.bytes as usize);
        }
    }
    let tap_channels: u32 = tap.iter().map(|b| b.channels).sum();
    let out_channels: u32 = outs.iter().map(|b| b.channels).sum();
    let Some(first) = outs.first() else {
        return 0;
    };
    if tap_channels == 0 || out_channels == 0 {
        return 0;
    }
    let frames = first.bytes as usize / 4 / first.channels.max(1) as usize;
    let start = f32::from_bits(gain.current.load(Ordering::Relaxed));
    let end = f32::from_bits(gain.target.load(Ordering::Relaxed));
    let step = if frames > 0 { (end - start) / frames as f32 } else { 0.0 };
    let mut peak = 0f32;
    for frame in 0..frames {
        let g = start + step * frame as f32;
        let left = sample(tap, 0, frame);
        let right = if tap_channels > 1 { sample(tap, 1, frame) } else { left };
        let (left, right) = (left * g, right * g);
        peak = peak.max(left.abs()).max(right.abs());
        if out_channels == 1 {
            write(outs, 0, frame, (left + right) * 0.5);
        } else {
            write(outs, 0, frame, left);
            write(outs, 1, frame, right);
        }
    }
    gain.current.store(end.to_bits(), Ordering::Relaxed);
    gain.peak.fetch_max(peak.to_bits(), Ordering::Relaxed);
    0
}

struct Tap {
    tap: u32,
    aggregate: u32,
    io: IoProc,
    gain: Arc<Gain>,
    /// The process objects it taps, sorted
    objects: Vec<u32>,
}

// The ids are plain numbers and the gain is atomics
unsafe impl Send for Tap {}

fn tap_description(objects: &[u32]) -> Result<Retained<AnyObject>, String> {
    let class = AnyClass::get(c"CATapDescription")
        .ok_or("App volume needs macOS 14.2 or later")?;
    let numbers: Vec<Retained<NSNumber>> = objects.iter().map(|o| NSNumber::new_u32(*o)).collect();
    let array = NSArray::from_retained_slice(&numbers);
    unsafe {
        let allocated: Allocated<AnyObject> = msg_send![class, alloc];
        let description: Option<Retained<AnyObject>> =
            msg_send![allocated, initStereoMixdownOfProcesses: &*array];
        let description = description.ok_or("Could not describe the tap")?;
        let _: () = msg_send![&*description, setMuteBehavior: MUTED_WHEN_TAPPED];
        let _: () = msg_send![&*description, setPrivate: true];
        Ok(description)
    }
}

fn uuid_of(description: &AnyObject) -> String {
    unsafe {
        let uuid: Retained<AnyObject> = msg_send![description, UUID];
        let text: Retained<NSString> = msg_send![&*uuid, UUIDString];
        text.to_string()
    }
}

impl Tap {
    fn new(objects: Vec<u32>, output: u32, gain: f32) -> Result<Self, String> {
        let description = tap_description(&objects)?;
        let mut tap = 0u32;
        let err = unsafe { AudioHardwareCreateProcessTap(Retained::as_ptr(&description) as *mut _, &mut tap) };
        if err != 0 || tap == 0 {
            return Err(format!(
                "macOS would not let OpenMacropad change app volume ({err}). Allow it under Privacy & Security > Screen & System Audio Recording"
            ));
        }
        let cleanup_tap = |message: String| {
            unsafe { AudioHardwareDestroyProcessTap(tap) };
            Err(message)
        };
        let Some(output_uid) = (unsafe { read_string(output, &Address::global(DEVICE_UID)) }) else {
            return cleanup_tap("No audio output".into());
        };
        let key = |k: &str| CFString::new(k);
        let sub_device = CFDictionary::from_CFType_pairs(&[(key("uid"), CFString::new(&output_uid).as_CFType())]);
        let tap_entry = CFDictionary::from_CFType_pairs(&[
            (key("uid"), CFString::new(&uuid_of(&description)).as_CFType()),
            (key("drift"), CFBoolean::true_value().as_CFType()),
        ]);
        let pairs: Vec<(CFString, CFType)> = vec![
            (key("name"), CFString::new("OpenMacropad app volume").as_CFType()),
            (key("uid"), CFString::new(&format!("dev.openmacropad.tap.{tap}")).as_CFType()),
            (key("master"), CFString::new(&output_uid).as_CFType()),
            (key("private"), CFBoolean::true_value().as_CFType()),
            (key("stacked"), CFBoolean::false_value().as_CFType()),
            (key("tapautostart"), CFBoolean::true_value().as_CFType()),
            (key("subdevices"), CFArray::from_CFTypes(&[sub_device]).as_CFType()),
            (key("taps"), CFArray::from_CFTypes(&[tap_entry]).as_CFType()),
        ];
        let dictionary = CFDictionary::from_CFType_pairs(&pairs);
        let mut aggregate = 0u32;
        let err = unsafe { AudioHardwareCreateAggregateDevice(dictionary.as_concrete_TypeRef(), &mut aggregate) };
        if err != 0 || aggregate == 0 {
            return cleanup_tap(format!("Could not set up app volume ({err})"));
        }
        let gain = Arc::new(Gain {
            target: AtomicU32::new(gain.to_bits()),
            current: AtomicU32::new(gain.to_bits()),
            peak: AtomicU32::new(0),
            skip: unsafe { input_buffers(output) },
        });
        let mut io: Option<IoProc> = None;
        unsafe {
            let err = AudioDeviceCreateIOProcID(aggregate, io_proc, Arc::as_ptr(&gain) as *mut c_void, &mut io);
            let started = io.filter(|_| err == 0).map(|io| (io, AudioDeviceStart(aggregate, Some(io))));
            match started {
                Some((io, 0)) => Ok(Self {
                    tap,
                    aggregate,
                    io,
                    gain,
                    objects,
                }),
                other => {
                    if let Some((io, _)) = other {
                        AudioDeviceDestroyIOProcID(aggregate, io);
                    }
                    AudioHardwareDestroyAggregateDevice(aggregate);
                    cleanup_tap(format!("Could not start app volume ({err})"))
                }
            }
        }
    }

    /// Points the tap at a new set of processes without stopping the sound
    fn retarget(&mut self, objects: Vec<u32>) -> Result<(), String> {
        let description = tap_description(&objects)?;
        unsafe {
            // The tap keeps its UUID; only its process list changes
            let current: CFTypeRef = read(self.tap, &Address::global(TAP_DESCRIPTION), std::ptr::null())
                .filter(|p: &CFTypeRef| !p.is_null())
                .ok_or("Could not read the tap")?;
            let current = current as *mut AnyObject;
            let processes: Retained<AnyObject> = msg_send![&*description, processes];
            let _: () = msg_send![&*current, setProcesses: &*processes];
            let err = AudioObjectSetPropertyData(
                self.tap,
                &Address::global(TAP_DESCRIPTION),
                0,
                std::ptr::null(),
                std::mem::size_of::<*mut AnyObject>() as u32,
                &current as *const *mut AnyObject as *const c_void,
            );
            CFRelease(current as CFTypeRef);
            if err != 0 {
                return Err(format!("Could not follow the app ({err})"));
            }
        }
        self.objects = objects;
        Ok(())
    }
}

impl Drop for Tap {
    fn drop(&mut self) {
        unsafe {
            AudioDeviceStop(self.aggregate, Some(self.io));
            AudioDeviceDestroyIOProcID(self.aggregate, self.io);
            AudioHardwareDestroyAggregateDevice(self.aggregate);
            AudioHardwareDestroyProcessTap(self.tap);
        }
    }
}

/// One app's setting
struct Level {
    name: String,
    path: String,
    level: f32,
    muted: bool,
    tap: Option<Tap>,
    error: Option<String>,
}

impl Level {
    fn gain(&self) -> f32 {
        if self.muted {
            0.0
        } else {
            // A volume slider feels even when gain follows its square
            self.level * self.level
        }
    }

    fn untouched(&self) -> bool {
        !self.muted && self.level >= 0.999
    }
}

#[derive(Default)]
struct Mixer {
    /// By lowercase bundle identifier
    levels: HashMap<String, Level>,
    output: u32,
    watching: bool,
}

static MIXER: Mutex<Option<Mixer>> = Mutex::new(None);
static STOPPING: AtomicBool = AtomicBool::new(false);

fn mixer() -> MutexGuard<'static, Option<Mixer>> {
    MIXER.lock().unwrap_or_else(|e| e.into_inner())
}

impl Mixer {
    /// Brings every tap in line with the apps and the output device
    fn sync(&mut self) {
        let output = default_output();
        if output != self.output {
            for level in self.levels.values_mut() {
                level.tap = None;
            }
            self.output = output;
        }
        self.levels.retain(|_, level| !level.untouched());
        if self.levels.is_empty() {
            return;
        }
        let apps = processes_by_app();
        for (id, level) in self.levels.iter_mut() {
            let mut objects: Vec<u32> = apps
                .get(id)
                .map(|(_, processes)| processes.iter().map(|p| p.object).collect())
                .unwrap_or_default();
            objects.sort_unstable();
            if let Some((owner, _)) = apps.get(id) {
                level.name.clone_from(&owner.name);
                level.path.clone_from(&owner.path);
            }
            if objects.is_empty() || output == 0 {
                level.tap = None;
                continue;
            }
            let gain = level.gain();
            match &mut level.tap {
                Some(tap) if tap.objects == objects => tap.gain.set(gain),
                Some(tap) => {
                    if tap.retarget(objects.clone()).is_err() {
                        level.tap = None;
                    }
                }
                None => {}
            }
            if level.tap.is_none() {
                match Tap::new(objects, output, gain) {
                    Ok(tap) => {
                        level.tap = Some(tap);
                        level.error = None;
                    }
                    Err(err) => level.error = Some(err),
                }
            }
        }
    }
}

fn watch() {
    thread::Builder::new()
        .name("app-volume".into())
        .spawn(|| loop {
            thread::sleep(WATCH_EVERY);
            let mut guard = mixer();
            let Some(mixer) = guard.as_mut() else {
                return;
            };
            mixer.sync();
            if mixer.levels.is_empty() || STOPPING.load(Ordering::Relaxed) {
                mixer.watching = false;
                return;
            }
        })
        .expect("cannot start the app volume watcher");
}

fn key(app: &AppRef) -> Result<String, String> {
    if app.mac.is_empty() {
        return Err(format!("{} has no macOS app set", app.name));
    }
    Ok(app.mac.to_lowercase())
}

fn change(app: &AppRef, apply: impl FnOnce(&mut Level)) -> Result<(), String> {
    let id = key(app)?;
    let mut guard = mixer();
    let mixer = guard.get_or_insert_with(Mixer::default);
    let level = mixer.levels.entry(id).or_insert_with(|| Level {
        name: app.name.clone(),
        path: app.path.clone(),
        level: 1.0,
        muted: false,
        tap: None,
        error: None,
    });
    apply(level);
    // Most changes are a fader moving: the tap is already there
    if let Some(tap) = &level.tap {
        tap.gain.set(level.gain());
        if level.untouched() {
            mixer.sync();
        }
        return Ok(());
    }
    mixer.sync();
    if !mixer.watching && !mixer.levels.is_empty() {
        mixer.watching = true;
        watch();
    }
    match mixer.levels.get(&key(app)?).and_then(|l| l.error.clone()) {
        Some(err) => Err(err),
        None => Ok(()),
    }
}

pub fn volume(app: &AppRef) -> Result<f32, String> {
    let id = key(app)?;
    Ok(mixer()
        .as_ref()
        .and_then(|m| m.levels.get(&id))
        .map_or(1.0, |l| l.level))
}

pub fn set_volume(app: &AppRef, level: f32) -> Result<(), String> {
    change(app, |l| l.level = level.clamp(0.0, 1.0))
}

pub fn muted(app: &AppRef) -> Result<bool, String> {
    let id = key(app)?;
    Ok(mixer()
        .as_ref()
        .and_then(|m| m.levels.get(&id))
        .is_some_and(|l| l.muted))
}

pub fn set_mute(app: &AppRef, mute: bool) -> Result<(), String> {
    change(app, |l| l.muted = mute)
}

/// Apps that use sound, with their levels, for the mixer
pub fn apps() -> Vec<AudioApp> {
    let found = processes_by_app();
    let mut guard = mixer();
    let mut list: Vec<AudioApp> = found
        .iter()
        .filter(|(_, (owner, _))| owner.regular)
        .map(|(id, (owner, processes))| {
            let level = guard.as_ref().and_then(|m| m.levels.get(id));
            AudioApp {
                id: owner.id.clone(),
                name: owner.name.clone(),
                path: owner.path.clone(),
                pids: processes.iter().map(|p| p.pid as u32).collect(),
                playing: processes.iter().any(|p| p.playing),
                volume: level.map_or(1.0, |l| l.level),
                muted: level.is_some_and(|l| l.muted),
                peak: level
                    .and_then(|l| l.tap.as_ref())
                    .map(|t| f32::from_bits(t.gain.peak.swap(0, Ordering::Relaxed)))
                    .unwrap_or(0.0),
                error: level.and_then(|l| l.error.clone()),
            }
        })
        .collect();
    // Apps set to a level that are not running are listed too, to reset them
    if let Some(mixer) = guard.as_mut() {
        for (id, level) in &mixer.levels {
            if !found.contains_key(id) {
                list.push(AudioApp {
                    id: id.clone(),
                    name: level.name.clone(),
                    path: level.path.clone(),
                    pids: Vec::new(),
                    playing: false,
                    volume: level.level,
                    muted: level.muted,
                    peak: 0.0,
                    error: None,
                });
            }
        }
    }
    list.sort_by(|a, b| b.playing.cmp(&a.playing).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    list
}

/// Puts every app back at full level and removes the taps (on quit)
pub fn release_all() {
    STOPPING.store(true, Ordering::Relaxed);
    *mixer() = None;
}

#[cfg(test)]
mod checks {
    use super::*;

    /// Plays a quiet sound with afplay and turns it down through a tap; run
    /// by hand with `cargo test tap -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn taps_a_playing_app() {
        let tone = std::env::temp_dir().join("openmacropad-tap.aiff");
        let _ = std::process::Command::new("say")
            .args(["-o", tone.to_str().unwrap(), "testing the app volume tap for a few seconds of speech"])
            .status();
        let mut player = std::process::Command::new("afplay")
            .args(["-v", "0.02", tone.to_str().unwrap()])
            .spawn()
            .unwrap();
        thread::sleep(Duration::from_millis(400));
        let objects: Vec<u32> = unsafe {
            read_ids(SYSTEM_OBJECT, &Address::global(PROCESS_LIST))
                .into_iter()
                .filter(|o| read(*o, &Address::global(PROCESS_PID), 0i32) == Some(player.id() as i32))
                .collect()
        };
        assert!(!objects.is_empty(), "afplay has no audio process object");
        let tap = Tap::new(objects, default_output(), 0.5).unwrap();
        thread::sleep(Duration::from_millis(1500));
        let peak = f32::from_bits(tap.gain.peak.load(Ordering::Relaxed));
        println!("peak after gain: {peak}");
        drop(tap);
        let _ = player.kill();
        assert!(peak > 0.0, "the IO proc saw no sound");
    }

    /// The mixer path: an app's processes found by owner, a tap while it is
    /// turned down, none once it is back at 100%
    #[test]
    #[ignore]
    fn turns_an_app_down_and_back() {
        let tone = std::env::temp_dir().join("openmacropad-tap.aiff");
        let _ = std::process::Command::new("say")
            .args(["-o", tone.to_str().unwrap(), "testing app volume through the mixer for a few seconds of speech"])
            .status();
        let mut player = std::process::Command::new("afplay")
            .args(["-v", "0.02", tone.to_str().unwrap()])
            .spawn()
            .unwrap();
        thread::sleep(Duration::from_millis(400));
        let owner = apps()
            .into_iter()
            .chain(processes_by_app().into_values().map(|(o, p)| AudioApp {
                id: o.id, name: o.name, path: o.path, pids: p.iter().map(|p| p.pid as u32).collect(),
                playing: false, volume: 1.0, muted: false, peak: 0.0, error: None,
            }))
            .find(|a| a.pids.contains(&player.id()))
            .expect("afplay belongs to no app");
        println!("afplay belongs to {} ({})", owner.name, owner.id);
        let app = AppRef { name: owner.name.clone(), mac: owner.id.clone(), win: String::new(), path: owner.path.clone() };
        set_volume(&app, 0.5).unwrap();
        thread::sleep(Duration::from_millis(1200));
        let listed = apps().into_iter().find(|a| a.id == owner.id).unwrap();
        println!("listed at {} peak {}", listed.volume, listed.peak);
        assert_eq!(listed.volume, 0.5);
        assert!(listed.peak > 0.0, "no sound through the tap");
        set_volume(&app, 1.0).unwrap();
        assert!(mixer().as_ref().is_none_or(|m| m.levels.is_empty()), "the tap stayed at 100%");
        let _ = player.kill();
    }
}
