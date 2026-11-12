# Firmware

Firmware for the two microcontrollers in the Modular Macropad System, and the
wire protocol between them.

| Folder | What it holds |
|---|---|
| [`stm32/`](./stm32/) | Module firmware for the STM32G030C8T6. One image per preset. |
| [`pico/`](./pico/) | Hub firmware for the Raspberry Pi Pico (RP2040). |
| [`shared/protocol/`](./shared/protocol/) | The RS-485 wire protocol, compiled into both. |
| [`tests/`](./tests/) | Host unit tests for everything that does not touch hardware. |
| [`tools/flasher/`](./tools/flasher/) | A small bench window that builds and flashes a module. |
| [`VERSION`](./VERSION) | The one version number every firmware project reads. |

## How it works

Every module is the same PCB with an STM32G030. It scans its keys, pots, faders
and encoders all the time and keeps the results in RAM. The hub polls bus
addresses 1 to 16 in turn over RS-485 (half duplex, 115200 baud, 8N1). A module
answers only its own address, and only with the controls that changed since the
last poll. The hub turns each change into a USB MIDI message and writes a debug
log to a USB serial port.

Modules can be plugged in and removed while the hub runs. The hub marks a module
present on its first valid reply and absent after three polls in a row without
one. It probes one absent address per sweep.

## Module presets

The PCB is the same for every module; a preset says which parts are fitted. Each
preset is its own firmware image.

| # | Preset | Keys | Encoders | Pots | Faders | Control IDs |
|---|---|---|---|---|---|---|
| 1 | `keys16` | 16 | | | | keys 0–15 |
| 2 | `keys12_enc4` | 12 | 4 | | | keys 0–11, encoders 12–15 |
| 3 | `keys12_pot4` | 12 | | 4 | | keys 0–11, pots 12–15 |
| 4 | `keys8_fader1_enc4` | 8 | 4 | | 1 | keys 0–7, fader 8, encoders 9–12 |
| 5 | `enc4_fader3` | | 4 | | 3 | faders 0–2, encoders 3–6 |
| 6 | `keys8_pot4_enc4` | 8 | 4 | 4 | | keys 0–7, pots 8–11, encoders 12–15 |

Control IDs follow the position on the front of the module, left to right and
top to bottom: keys first, then pots or faders, then encoders. An encoder's push
switch shares the encoder's ID.

The preset names are defined once, in [`stm32/config/presets.c`](./stm32/config/presets.c).
Configuring fails if `stm32/CMakePresets.json` disagrees with them.

## Wire protocol

Defined in [`shared/protocol/protocol.h`](./shared/protocol/protocol.h).

- **Request** (hub to module, 4 bytes): `[addr][cmd][crc_hi][crc_lo]`. The only
  command is `0xA0`, poll.
- **Response** (module to hub, 4 + 3n bytes, at most 100):
  `[addr][n][n × (control_id, control_type, value)][crc_hi][crc_lo]`. With
  nothing to report, n is 0 and the reply only shows the module is there.
- **CRC**: CRC-16/CCITT-FALSE (polynomial `0x1021`, start value `0xFFFF`), high
  byte first.

| Control type | Code | Value |
|---|---|---|
| `KEY` | `0x01` | 0 released, 1 pressed |
| `POT` | `0x02` | 0–127 |
| `FADER` | `0x03` | 0–127 |
| `ENC` | `0x04` | signed detent count since the last poll, −127 to +127 |
| `ENC_PUSH` | `0x05` | 0 released, 1 pressed |

A key pressed and released between two polls is reported as a press in one reply
and a release in the next, so a quick tap is never lost.

## MIDI mapping

The MIDI channel is the module's bus address minus one.

| Control | MIDI message |
|---|---|
| Key, encoder push | Note On (velocity 100) on press, Note Off on release. Note = 36 + control ID. |
| Pot, fader | Control Change, CC number = control ID, value 0–127. |
| Encoder | Relative Control Change, CC number = control ID, value 64 + detents. Turns of more than 63 detents are split over several messages. |

Many DAWs treat channel 10 as drums, so address 10 is best left unused.

## Bus address

The 4-way DIP switch sets the address, read once at boot. Switch 1 is the lowest
bit. Change it, then reset or power-cycle the module.

| Switches ON | Address |
|---|---|
| none | 16 |
| 1 | 1 |
| 2 | 2 |
| 1 + 2 | 3 |
| 3 | 4 |
| … | binary value of the switches, up to 15 |

Two modules on the same address garble each other's replies. The hub's log then
adds "error burst: two modules on one DIP address?" to that address's error line,
usually within two seconds.

## Module LEDs

| LED | Meaning |
|---|---|
| Green | Heartbeat, blinks once a second |
| Yellow | Blips each time the module answers the hub |
| Red | Flashes quickly: the module hit an error and stops answering. It resets itself within half a second (Release builds). Solid for 2 s at boot: the watchdog reset the module |

All three light briefly at boot as a lamp test.

## Watchdogs

Both chips run a watchdog that is reloaded at the end of every main-loop pass and
paused while a debugger halts the core. A module resets 424–488 ms after its loop
stops (the spread is the tolerance of its internal clock), then comes back at its
DIP address with no help. The hub resets after 500 ms and enumerates on USB again.

## Build

You need CMake 3.25 or newer, Ninja and the Arm GNU Toolchain
(`arm-none-eabi-gcc`) on your `PATH`. A toolchain installed elsewhere can be
named with `-DARM_TOOLCHAIN_DIR=<path>`. The ST HAL, CMSIS, the Pico SDK with
TinyUSB, and Unity are copied into `third_party/` folders, each with a
`VENDORED.md` recording its source and version. Nothing is downloaded.

**Module** (run in `firmware/stm32/`; replace `keys16` with any preset):

```sh
cmake --preset keys16
cmake --build --preset keys16-release      # or keys16-debug
cmake --workflow --preset all-presets      # all six presets, Debug and Release
```

Images land in `stm32/build/<preset>/<Config>/macropad_<preset>_v<version>.bin`
(with `.elf`, `.hex` and `.map` beside them).

**Hub** (run in `firmware/pico/`):

```sh
cmake --preset hub-release                 # or hub-debug
cmake --build --preset hub-release
```

The hub's bus transceiver is chosen at configure time. The default suits an
auto-direction RS-485 breakout. For a bare transceiver whose driver-enable pin
is wired to GP0, add `-DMACROPAD_HUB_TRANSCEIVER=DE_KEYED`. Flashing the wrong
one jams the bus.

**Tests** (run in `firmware/tests/`; needs only a host C compiler):

```sh
cmake --workflow --preset host
```

## Flash

- **Module, command line:** connect an ST-Link, then in `firmware/stm32/` run
  `cmake --build --preset keys16-release --target flash`. This needs OpenOCD.
- **Module, window:** the [bench flasher](./tools/flasher/README.md) builds and
  flashes with `st-flash`.
- **Module, desktop app:** the [desktop app](../website/README.md#desktop-app-tauri-2)
  detects the board, picks the preset from the DIP switch and flashes it.
- **Hub:** hold BOOTSEL while plugging in the Pico, then run
  `cmake --build --preset hub-release --target flash` in `firmware/pico/`
  (needs picotool), or copy the `.uf2` from `pico/build/hub-release/` to the `RPI-RP2` drive.

After the first flash of a blank STM32, power-cycle the module. Until then the
chip can stay in its built-in bootloader.

## Debugging

- **Module:** there is no log. `g_diag` (see [`stm32/core/diag.h`](./stm32/core/diag.h))
  holds counters for bus errors, timings and the reset cause, read over SWD with
  GDB. The VS Code launch configuration "STM32: attach" opens them without
  resetting the chip. Debug builds also measure the deepest stack use
  (`stack_used_bytes`) and stop at a breakpoint in `Error_Handler`.
- **Fault tests (Debug builds):** `--target fault-hang` stops the main loop so the
  watchdog must reset the module, `fault-error` calls the error handler and
  `fault-init` resets the module into an init failure. For example
  `cmake --build --preset keys16-debug --target fault-hang`. Each writes a code
  over SWD to `0x20000020` (see
  [`stm32/drivers/fault_inject.h`](./stm32/drivers/fault_inject.h)); Release
  builds ignore it.
- **Live state:** the module keeps a 32-byte record of its pressed keys, analog
  values and encoder totals at the start of RAM (`0x20000000`, see
  [`stm32/core/live_state.h`](./stm32/core/live_state.h)). The desktop app reads
  it over SWD to move the 3D model.
- **Hub:** open its USB serial port. It prints why it last reset when the port
  opens, a line when a module appears or disappears, an error line per address,
  and a bus summary once a second followed by each module's totals since boot and
  its longest reply start. In a Debug build, typing `fault hang` stops its main
  loop so the watchdog must reset it.

The repository's `.vscode/` folder has tasks for every build, flash and test
step above.

## Code layout

Both firmware projects use the same split:

- `app/` – `main.c`: start-up and the main loop.
- `core/` – logic with no hardware access. All of it is covered by host tests.
- `drivers/` – everything that touches a peripheral.
- `config/` – pins, presets and timing constants.

Code is formatted with the `.clang-format` in this folder and builds with
`-Wall -Wextra -Werror`.

Comments that cite "plan §…" or "ADR 000N" refer to the team's design
documents, which are kept outside the repository.

## Not done yet

- The hub does not restart into BOOTSEL on request, so updating it means
  holding the BOOTSEL button.
