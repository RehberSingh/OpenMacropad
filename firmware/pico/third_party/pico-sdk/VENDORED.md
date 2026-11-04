# Vendored: Raspberry Pi Pico SDK (+ TinyUSB), trimmed

| | |
|---|---|
| Source | https://github.com/raspberrypi/pico-sdk |
| Tag | `2.3.1` |
| Commit | `079c6f39023649b154152db30f1d781e884879bc` |
| TinyUSB source | https://github.com/hathach/tinyusb |
| TinyUSB commit | `86ad6e56c1700e85f1c5678607a762cfe3aa2f47` (the `lib/tinyusb` submodule pin of SDK 2.3.1; TinyUSB 0.18.0) |
| Copied | 2026-11-04 |
| Licences | SDK: BSD-3-Clause (`LICENSE.TXT`). TinyUSB: MIT (`lib/tinyusb/LICENSE`). |
| Size | ~31 MB |

## Contents

- The whole SDK tree at the tag, **except**:
  - `lib/btstack`, `lib/lwip`, `lib/mbedtls`, `lib/cyw43-driver` (Pico W / networking / crypto, not used. ADR 0007 §2)
  - `.git`, `.github`, `.gitmodules`, `.gitignore`, `.gitattributes`
- `lib/tinyusb/`:
  - `src/` (whole) and `LICENSE`
  - From `hw/`, only the four CMake files the SDK's TinyUSB integration reads. This set was found
    by building the hub with all of `hw/` present, listing every `hw/` file in the CMake
    configure dependencies and the compiler dependency database, then deleting the rest and
    rebuilding both hub presets from scratch:
    - `hw/bsp/family_support.cmake`
    - `hw/bsp/rp2040/family.cmake`
    - `hw/bsp/rp2040/pico_sdk_import.cmake`
    - `hw/bsp/rp2040/boards/pico_sdk/board.cmake`
  - Not copied: `examples/`, `docs/`, `test/`, `tools/`, `lib/` and every other BSP.
    The hub links `tinyusb_device` only. `tinyusb_board` (the TinyUSB BSP) is **not available**
    with this trimmed copy and must not be linked.

## Build notes

- The SDK configure step printed no "submodule not initialised" warnings for the hub
  (the omitted libraries are only referenced by Pico W / networking targets).
- picotool is not vendored. The SDK finds an installed picotool through `find_package(picotool)`
  (PATH prefix or `picotool_DIR`). The hub presets set `FETCHCONTENT_FULLY_DISCONNECTED=ON`, so a
  missing picotool fails the configure instead of downloading it.

**Not edited.**
