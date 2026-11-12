# Firmware

Firmware for the two microcontrollers in the Modular Macropad System, and the
wire protocol between them. This page is everything you need to set up a
machine, build, flash, test and debug it.

| Folder | What it holds |
|---|---|
| [`stm32/`](./stm32/) | Module firmware for the STM32G030C8T6. One image per preset. |
| [`pico/`](./pico/) | Hub firmware for the Raspberry Pi Pico (RP2040). |
| [`shared/protocol/`](./shared/protocol/) | The RS-485 wire protocol, compiled into both. |
| [`tests/`](./tests/) | Host unit tests for everything that does not touch hardware. |
| [`tools/flasher/`](./tools/flasher/) | A small bench window that builds and flashes a module. |
| [`VERSION`](./VERSION) | The one version number every firmware project reads. |

## How it works

```
                    RS-485 bus over RJ45 patch cables
                    (half duplex, 115200 baud, 8N1)
 ┌──────────┐    ┌──────────┐    ┌──────────┐
 │ Module   │    │ Module   │    │ Module   │   up to 16 modules,
 │ STM32G030│    │ STM32G030│    │ STM32G030│   one DIP address each
 │ addr 1   │    │ addr 2   │    │ addr 3   │
 └────┬─────┘    └────┬─────┘    └────┬─────┘
      │ breakout      │ breakout      │ breakout
 ═════╪═══════════════╪═══════════════╪══════════════╪═══ A/B, +5 V, GND
                                                     │ breakout
                                              ┌──────┴───────┐  USB   ┌──────────┐
                                              │ Hub          ├────────┤ Computer │
                                              │ Pico (RP2040)│ MIDI + │          │
                                              └──────────────┘ serial └──────────┘
```

Every module is the same PCB with an STM32G030. It scans its keys, pots, faders
and encoders all the time and keeps the results in RAM. The hub polls bus
addresses 1 to 16 in turn. A module answers only its own address, and only with
the controls that changed since the last poll. The hub turns each change into a
USB MIDI message and writes a debug log to a USB serial port. The hub never
knows which controls a module has: every report describes itself.

Modules can be plugged in and removed while the hub runs. The hub marks a module
present on its first valid reply and absent after three polls in a row without
one. It probes one absent address per sweep. With four modules a full sweep
takes about 11 ms.

## Set up your machine

The firmware builds with CMake, Ninja and the Arm GNU Toolchain on macOS, Linux
and Windows. The libraries it needs (ST HAL, CMSIS, the Pico SDK with TinyUSB,
Unity) are already in the repository, so nothing is downloaded during a build.

| Tool | Used for | Tested with | Oldest that works |
|---|---|---|---|
| [CMake](https://cmake.org/download/) | every build | 4.3.4 | 3.25 |
| [Ninja](https://github.com/ninja-build/ninja/releases) | every build | 1.13.2 | 1.11 |
| [Arm GNU Toolchain](https://developer.arm.com/downloads/-/arm-gnu-toolchain-downloads) (`arm-none-eabi-gcc`) | module and hub builds | 15.2.Rel1 | 10.3 |
| Python 3 | the hub build (a Pico SDK step) | 3.14.0 | 3.9 |
| [picotool](https://github.com/raspberrypi/picotool) | the hub build and flashing the hub | 2.3.1 | 2.3.0 (the hub build stops without it) |
| [OpenOCD](https://github.com/xpack-dev-tools/openocd-xpack/releases) | flashing and debugging modules over an ST-Link | 0.12.0 | 0.12 |
| A host C compiler | the unit tests | Apple clang 17 | any C11 compiler |

Use the Arm toolchain from Arm's website (or a package that repackages it). The
`gcc-arm-none-eabi` packages some Linux distributions and Homebrew ship can lack
the C library and fail to link. Tools are found on your `PATH`. If you keep one
elsewhere, CMake can be told where:

- Arm toolchain for the modules: `-DARM_TOOLCHAIN_DIR=<install folder>`
- Arm toolchain for the hub: the `PICO_TOOLCHAIN_PATH` environment variable
- picotool: `-Dpicotool_DIR=<folder holding picotoolConfig.cmake>`
- OpenOCD: `-DOPENOCD_EXECUTABLE=<path to openocd>`

If the Raspberry Pi Pico extension for VS Code is installed, it has already put
CMake, Ninja, the Arm toolchain and picotool under `~/.pico-sdk/`. Adding their
`bin` folders to your `PATH` is enough.

### macOS

```sh
xcode-select --install                     # Apple clang, for the unit tests
brew install cmake ninja python open-ocd picotool
brew install --cask gcc-arm-embedded       # Arm's own toolchain build
```

### Linux (Debian and Ubuntu)

```sh
sudo apt install build-essential cmake ninja-build python3 openocd
```

- Check `cmake --version`. Ubuntu 22.04 ships 3.22, which is too old: install a
  newer one from cmake.org, Kitware's APT repository or `pip install cmake`.
- Download the Arm GNU Toolchain `x86_64-arm-none-eabi` (or `aarch64`) tarball,
  unpack it and add its `bin` folder to your `PATH`.
- picotool must be 2.3 or newer. Distribution packages are often older; build it
  from source (its README explains how) or use the prebuilt one from
  [`raspberrypi/pico-sdk-tools`](https://github.com/raspberrypi/pico-sdk-tools/releases).
- So that OpenOCD and picotool work without `sudo`, install the udev rules that
  come with them (`60-openocd.rules`, and picotool's `udev/` folder) into
  `/etc/udev/rules.d/`, then unplug and replug the device.

### Windows

```powershell
winget install Kitware.CMake Ninja-build.Ninja Python.Python.3.12
```

- Install the Arm GNU Toolchain `mingw-w64-x86_64-arm-none-eabi` installer and
  tick "Add path to environment variable" at the end.
- Unzip [xPack OpenOCD](https://github.com/xpack-dev-tools/openocd-xpack/releases)
  and add its `bin` folder to your `PATH`. Install ST's ST-Link driver,
  [STSW-LINK009](https://www.st.com/en/development-tools/stsw-link009.html).
- picotool: unzip the Windows build from
  [`raspberrypi/pico-sdk-tools`](https://github.com/raspberrypi/pico-sdk-tools/releases)
  and point `picotool_DIR` at it (the folder holding `picotoolConfig.cmake`). To
  flash with it, give the Pico's "RP2 Boot" interface the WinUSB driver once with
  [Zadig](https://zadig.akeo.ie/). Copying the `.uf2` file needs no driver.
- For the unit tests, install the Visual Studio Build Tools ("Desktop development
  with C++") and run the commands from a "Developer PowerShell", or use MinGW-w64.

### Check the setup

```sh
cmake --version && ninja --version && arm-none-eabi-gcc --version
python3 --version && picotool version && openocd --version
```

The steps for macOS have been followed on a real machine. The Linux and Windows
steps come from each tool's documentation and have not been tried end to end
yet. If something is missing, please fix this section.

## Build

Run every command from the folder named. Each project has its own CMake presets,
and every build, flash and test step is a preset.

**Module** (in `firmware/stm32/`; replace `keys16` with any
[preset](#module-presets)):

```sh
cmake --preset keys16
cmake --build --preset keys16-release      # or keys16-debug
cmake --workflow --preset all-presets      # all six presets, Debug and Release
```

Images land in `stm32/build/<preset>/<Config>/macropad_<preset>_v<version>.bin`
(with `.elf`, `.hex` and `.map` beside them). Every build prints the flash and
RAM it uses. Release builds are optimised for size; Debug builds also stop at a
breakpoint on an error and measure stack use.

**Hub** (in `firmware/pico/`):

```sh
cmake --preset hub-release                 # or hub-debug
cmake --build --preset hub-release
```

The output is `pico/build/hub-release/macropad_hub_v<version>.uf2`.

The hub's bus transceiver is chosen when you configure. The default,
`BREAKOUT`, suits the same auto-direction breakout the modules use. For a bare
transceiver whose driver-enable pin is wired to GP0, configure with
`-DMACROPAD_HUB_TRANSCEIVER=DE_KEYED`. The choice is kept in the build folder,
so deleting the folder brings back the default. Flashing the wrong one jams the
bus (see [RS-485 wiring](#rs-485-wiring)).

## Test

The host tests cover the protocol, the poll scheduler, the MIDI translation and
all of the module's logic (debounce, encoder decoding, pot filtering, preset
tables). They need only a host C compiler. In `firmware/tests/`:

```sh
cmake --workflow --preset host
```

This configures, builds and runs all of them. To run one, use
`ctest --preset host -R crc` (any part of a test name).

## Flash

- **Module, command line:** connect an ST-Link to the module's SWD header, then
  in `firmware/stm32/` run `cmake --build --preset keys16-release --target flash`
  (after `cmake --preset keys16`). This uses OpenOCD.
- **Module, desktop app:** the [desktop app](../website/README.md#desktop-app-tauri-2)
  detects the board, picks the preset from the DIP switch and flashes it.
- **Module, bench window:** the [bench flasher](./tools/flasher/README.md) builds
  and flashes with `st-flash`.
- **Hub:** hold BOOTSEL while plugging in the Pico, then in `firmware/pico/` run
  `cmake --build --preset hub-release --target flash` (uses picotool). Or copy
  the `.uf2` file to the `RPI-RP2` drive that appears.

After the first flash of a blank STM32, power-cycle the module. Until then the
chip can stay in its built-in bootloader.

## DIP switch

The 4-way DIP switch on each module has two jobs. Switch 1 is the lowest bit,
and the value is the binary number of the switches that are ON.

**When flashing**, the desktop app reads the switch over SWD and uses it to pick
the preset. Values 0 and 7–15 are not presets; the app asks you to choose.

| Switches ON | Value | Preset flashed |
|---|---|---|
| 1 | 1 | `keys16` |
| 2 | 2 | `keys12_enc4` |
| 1 + 2 | 3 | `keys12_pot4` |
| 3 | 4 | `keys8_fader1_enc4` |
| 1 + 3 | 5 | `enc4_fader3` |
| 2 + 3 | 6 | `keys8_pot4_enc4` |

**When running**, the same switch sets the module's bus address. The module
reads it once at boot, so after changing it, reset or power-cycle the module.

| Switches ON | Address |
|---|---|
| none (value 0) | 16 |
| 1 | 1 |
| 2 | 2 |
| 1 + 2 | 3 |
| … | the binary value of the switches, up to 15 |
| 1 + 2 + 3 + 4 | 15 |

Value 0 means address 16 because a bus address of 0 is not used.

Every module on the bus needs its own address. Two modules on the same address
garble each other's replies; the hub's log then adds "error burst: two modules
on one DIP address?" to that address's error line, usually within two seconds.

The address also sets the MIDI channel (address − 1). **Avoid address 10**:
many DAWs treat channel 10 as drums (see [MIDI mapping](#midi-mapping)).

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

Every module hears every frame, including other modules' replies. A module
treats bytes as a request only if they have a valid CRC, a command byte of
`0x80` or above (a reply can never start like that), at least 0.5 ms of silence
before them and about 0.2 ms after. The hub leaves 1 ms between transactions.

## MIDI mapping

The MIDI channel is the module's bus address minus one.

| Control | MIDI message |
|---|---|
| Key, encoder push | Note On (velocity 100) on press, Note Off on release. Note = 36 + control ID. |
| Pot, fader | Control Change, CC number = control ID, value 0–127. |
| Encoder | Relative Control Change, CC number = control ID, value 64 + detents. Turns of more than 63 detents are split over several messages. |

Many DAWs treat channel 10 as drums, so address 10 is best left unused.

## RS-485 wiring

Each module and the hub connect to the bus through an RS-485 breakout board
(MAX485 class, "automatic flow control"). Modules are chained with ordinary RJ45
patch cables. The RJ45 pins are **not** Ethernet: never plug a module into a
network port or a PoE switch.

| RJ45 pin | Signal |
|---|---|
| 1 | RS-485 B |
| 2 | RS-485 A |
| 3, 4, 7 | +5 V |
| 5, 6, 8 | GND |

The breakout's TXD (DI) goes to the chip's UART TX (module PA2, hub GP0) and its
RXD (RO) to UART RX (module PA3, hub GP1), with the breakout powered from the
bus's 5 V. The Pico's pins are not 5 V tolerant, so on the hub put a divider
between the breakout's RO and GP1.

**Never leave a node's TX low.** These breakouts have no direction pin. A
transistor switches the driver on whenever TX is low, and when TX is high the
driver turns off and resistors hold the line at "1". So a TX pin that sits low,
or floats, makes that board drive a 0 onto the bus without end, and no other
node can be heard. The firmware sets the TX pin high before anything else at
boot, keeps it high in the error handler, and never uses the TX pin for anything
but the UART. The hub's serial `printf` output is turned off because it would
otherwise go onto the bus. When the bus stops working, look for a node whose TX
is low: a module held in reset, a board without power, or a hub image built for
the wrong transceiver. The hub log shows a jammed bus as `brk` (UART break)
counts and `present []`.

**Termination: leave the 120 Ω jumpers open.** The "1" level comes only from the
breakouts' bias resistors, and two 120 Ω terminators can pull it below what the
receivers can read. At 115200 baud on short patch cables, reflections die out
long before each bit is sampled, so the bus does not need terminators. Bridge
them only if an idle bus with every node connected still measures at least
+200 mV from A to B.

**Hub transceiver.** The design uses the same breakout on the hub (build
`BREAKOUT`, the default). A hub built with a bare transceiver instead (for
example an SN75LBC180 with D tied to GND and GP0 on DE) needs the `DE_KEYED`
build; see [Build](#build).

## LEDs

**Module:**

| LED | Meaning |
|---|---|
| Green | Heartbeat, blinks once a second |
| Yellow | Blips each time the module answers the hub |
| Red | Flashes quickly: the module hit an error and stops answering. It resets itself within half a second (Release builds). Solid for 2 s at boot: the watchdog reset the module |

All three light briefly at boot as a lamp test.

**Hub:** the Pico's own LED blinks once a second while the hub runs.

## Watchdogs

Both chips run a watchdog that is reloaded at the end of every main-loop pass and
paused while a debugger halts the core. A module resets 424–488 ms after its loop
stops (the spread is the tolerance of its internal clock), then comes back at its
DIP address with no help. The hub resets after 500 ms and enumerates on USB again.

## Debugging

### Hub: the USB serial log

The hub shows up as a USB MIDI device and a USB serial port. Open the serial
port in any terminal (the baud rate setting does not matter):

- macOS: `screen /dev/cu.usbmodem*` (quit with Ctrl-A then K)
- Linux: `screen /dev/ttyACM0`, or `tio /dev/ttyACM0`
- Windows: the COM port in Device Manager, with PuTTY or the VS Code Serial Monitor

When the port opens, the hub says why it last reset. After that it writes a line
when a module appears or disappears, an error line for an address that had
timeouts, CRC errors or bad frames, and once a second a status block:

```
hub: last reset: power-on, RUN pin or debugger
bus: module 1 present
bus: sweeps/s 89, last sweep 11309 us, present [1,2,4,5], uart ovr 0 fe 0 brk 0 ring 0 rx 2685137 echo 3763232
bus: addr 1 ok 267728 timeout 7 crc 0 bad 0, reply start max 670 us
bus: addr 2 ok 139593 timeout 0 crc 0 bad 0, reply start max 681 us
```

`present` lists the modules that answer. `fe` (framing errors) and `brk`
(breaks) should stay at 0; a fast-rising `brk` means a node is holding the bus
low. Per address, `ok` counts good replies since boot and `reply start max` is
the longest wait from sending a poll to the reply's first byte. In a Debug build,
typing `fault hang` into the port stops the hub's main loop so its watchdog must
reset it.

### Module: diag counters over SWD

A module has no log. Instead, the `g_diag` struct (see
[`stm32/core/diag.h`](./stm32/core/diag.h)) counts received bytes, UART errors,
rejected frames, replies sent, the longest reply start and main-loop pass, the
reset cause and the address read from the DIP switch. Debug builds also record
the deepest stack use (`stack_used_bytes`). Read it with an ST-Link while the
module runs.

With GDB (prints every field by name, halts the module while it reads). In
`firmware/stm32/`, start OpenOCD in one terminal:

```sh
openocd -f interface/stlink.cfg -f target/stm32g0x.cfg
```

and in a second:

```sh
arm-none-eabi-gdb build/keys16/Debug/macropad_keys16_v<version>.elf \
  -ex "target extended-remote :3333" -ex "print g_diag" -ex "detach" -ex "quit"
```

With OpenOCD alone (does not stop the module): find the struct's address with
`arm-none-eabi-nm <elf> | grep g_diag`, then

```sh
openocd -f interface/stlink.cfg -f target/stm32g0x.cfg \
  -c init -c "mdw <address> 21" -c "mww 0xE000EDF0 0xA05F0000" -c shutdown
```

prints the 21 counters in the order `diag.h` declares them. The `mww` line tells
the chip no debugger is attached any more, so a Debug image that hits an error
strobes the red LED instead of waiting at a breakpoint for a debugger that has
gone.

In VS Code, the launch configuration "STM32: attach (read diag counters, no
reset)" opens the same struct in the watch panel.

### Module: fault tests (Debug builds)

`--target fault-hang` stops the main loop so the watchdog must reset the module,
`fault-error` calls the error handler and `fault-init` resets the module into an
init failure. For example `cmake --build --preset keys16-debug --target fault-hang`.
Each writes a code over SWD to `0x20000020` (see
[`stm32/drivers/fault_inject.h`](./stm32/drivers/fault_inject.h)); Release
builds ignore it.

### Module: live state

The module keeps a 32-byte record of its pressed keys, analog values and encoder
totals at the start of RAM (`0x20000000`, see
[`stm32/core/live_state.h`](./stm32/core/live_state.h)). The desktop app reads
it over SWD to move the 3D model.

## VS Code (optional)

Nothing needs VS Code, but the repository's `.vscode/` folder makes it a one-click
setup. It recommends the CMake Tools, Cortex-Debug and C/C++ extensions, has a
task for every build, flash and test command above (Terminal → Run Task), and two
launch configurations: "STM32: debug" flashes and stops at `main`, and "STM32:
attach" connects to a running module without resetting it.

## Vendored dependencies

The libraries are copied into the repository, pinned to a release and never
edited. Each copy has a `VENDORED.md` with its source, tag, commit, date and
what was left out.

| Library | Version | Folder |
|---|---|---|
| STM32G0 HAL driver | v1.4.7 | [`stm32/third_party/STM32G0xx_HAL_Driver/`](./stm32/third_party/STM32G0xx_HAL_Driver/VENDORED.md) |
| CMSIS device files for the STM32G0 | v1.4.5 | [`stm32/third_party/CMSIS/Device/ST/STM32G0xx/`](./stm32/third_party/CMSIS/Device/ST/STM32G0xx/VENDORED.md) |
| CMSIS core | 5.9.0 | [`stm32/third_party/CMSIS/Core/`](./stm32/third_party/CMSIS/Core/VENDORED.md) |
| Pico SDK (with TinyUSB 0.18.0), trimmed | 2.3.1 | [`pico/third_party/pico-sdk/`](./pico/third_party/pico-sdk/VENDORED.md) |
| Unity (unit tests) | v2.7.0 | [`tests/third_party/unity/`](./tests/third_party/unity/VENDORED.md) |

To update one:

1. Download the new tag from the source named in its `VENDORED.md`.
2. Replace the folder's contents, copying the same parts and leaving out the
   same parts the `VENDORED.md` lists. For the Pico SDK, take TinyUSB at the
   commit the new SDK tag pins.
3. Update the `VENDORED.md`: tag, commit, date and any change to what was copied.
4. Check that git sees every new file (`git status --ignored`): the root
   `.gitignore` ignores folders such as `build/` and `bin/` anywhere.
5. Rebuild every preset and the hub, and run the tests. A newer Pico SDK may
   also need a newer picotool.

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
- The USB ID is the pid.codes test ID `1209:0001`. A product of its own needs
  its own ID before a public release.
