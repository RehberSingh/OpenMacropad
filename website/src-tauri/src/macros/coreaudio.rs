//! The Core Audio property calls the macOS sound code shares (system.rs,
//! control.rs, tap.rs): an object's properties, found by selector, scope and
//! element, read and written.

use std::ffi::c_void;

use core_foundation::base::TCFType;
use core_foundation::string::{CFString, CFStringRef};

#[repr(C)]
pub struct Address {
    pub selector: u32,
    pub scope: u32,
    pub element: u32,
}

impl Address {
    pub const fn new(selector: u32, scope: u32) -> Self {
        Self {
            selector,
            scope,
            element: 0,
        }
    }

    pub const fn global(selector: u32) -> Self {
        Self::new(selector, SCOPE_GLOBAL)
    }
}

pub const fn code(tag: &[u8; 4]) -> u32 {
    u32::from_be_bytes(*tag)
}

pub const SYSTEM_OBJECT: u32 = 1;
pub const SCOPE_GLOBAL: u32 = code(b"glob");
pub const SCOPE_OUTPUT: u32 = code(b"outp");
pub const SCOPE_INPUT: u32 = code(b"inpt");
pub const DEFAULT_OUTPUT: u32 = code(b"dOut");
pub const DEFAULT_INPUT: u32 = code(b"dIn ");

#[link(name = "CoreAudio", kind = "framework")]
extern "C" {
    pub fn AudioObjectHasProperty(id: u32, address: *const Address) -> u8;
    pub fn AudioObjectGetPropertyDataSize(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
    ) -> i32;
    pub fn AudioObjectGetPropertyData(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
        data: *mut c_void,
    ) -> i32;
    pub fn AudioObjectSetPropertyData(
        id: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: u32,
        data: *const c_void,
    ) -> i32;
}

pub fn has(id: u32, address: &Address) -> bool {
    unsafe { AudioObjectHasProperty(id, address) != 0 }
}

/// The property as a `T`, which must be the type Core Audio stores for it
pub unsafe fn read<T: Copy>(id: u32, address: &Address, default: T) -> Option<T> {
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

pub unsafe fn read_string(id: u32, address: &Address) -> Option<String> {
    let value: CFStringRef = read(id, address, std::ptr::null())?;
    if value.is_null() {
        return None;
    }
    Some(CFString::wrap_under_create_rule(value).to_string())
}

pub unsafe fn read_ids(id: u32, address: &Address) -> Vec<u32> {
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

/// Sets the property to a `T` (the type Core Audio stores for it); the
/// status is 0 when it took
pub unsafe fn write<T>(id: u32, address: &Address, value: &T) -> i32 {
    AudioObjectSetPropertyData(
        id,
        address,
        0,
        std::ptr::null(),
        std::mem::size_of::<T>() as u32,
        value as *const T as *const c_void,
    )
}
