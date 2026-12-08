# Dual-screen Pip-Boy hub

This is the C implementation of the two-screen `pipboy-hub.html` design. Each
screen is 128 × 160 in portrait. J6 is the left status display and J7 is the right
activity display. Both are ST7735R/S-compatible SPI modules. The current build
uses the actual eight-frame Vault Boy walk cycle generated locally.

## PCB wiring

Taken from the supplied `Main_Hub.kicad_pcb` (November 16, 2026). Numbers below
are GPIO numbers, not Pico header pin numbers.

| Signal | GPIO | Header / connection |
|---|---:|---|
| RS-485 TX | 8 | UART1, auto-direction breakout TXD |
| RS-485 RX | 9 | UART1, breakout receiver through PCB divider |
| Display clock | 18 | J6/J7 pin 7 |
| Display MOSI | 19 | J6/J7 pin 6 |
| Display DC / A0 | 22 | J6/J7 pin 5 |
| Shared display reset | 26 | J6/J7 pin 4 |
| Left CS | 27 | J6 pin 3 |
| Right CS | 17 | J7 pin 3 (jumper wire; the PCB trace from GP16 is open) |
| Display power / backlight | 3V3 | J6/J7 pins 1 and 8 |
| Display ground | GND | J6/J7 pin 2 |

The bus moved from GP0/GP1 (UART0) to GP8/GP9 (UART1) and uses the same
auto-direction RS-485 breakout as the modules.

The backlights are permanently powered. Standby draws black on the right
screen; it does not turn off its backlight or claim a backlight power saving.

## Behavior

- Left: Vault Boy animation; valid-reply ratio; USB ready status; worst core-0
  service-loop time in microseconds; approximate RP2040 die temperature;
  module count; input count; CRC errors; most recent input; uptime; XP/level.
- Right rotates INV → DATA → MAP every nine seconds. Inventory scrolls through
  connected addresses and shows observed types, distinct control IDs seen,
  link uptime and maximum observed reply-start latency. `SEEN IDS` is not a
  claim about the module's total controls. A fresh module is `UNSEEN` until
  it sends input. Types can accumulate as `KEY+FDR+POT+ENC`.
- DATA includes full-network/clean-signal/500-input progress and the most recent
  nine entries from a 14-entry log. Repeated events from the same control merge
  for 1.5 seconds. Logs and input counts reset on boot.
- MAP highlights actual live addresses and recent input. A removed module leaves
  an empty slot, as in the final HTML design; it does not remain a ghost device.
- Keys/encoder pushes open V.A.T.S. with the real address, ID, hold duration and
  pressed state. Faders show a reactor and raw 0–127 value. Pots show an animated
  radio dial plus raw value. Encoders show the lockpick and their accumulated
  relative detents, tracked independently for each address/control ID.
- Inputs hold their page for 1.5 seconds (keys, longer while held) or 2.2 seconds
  (analog/encoder). Presence changes play the join/leave animation for 4.3/4.6
  seconds and return to MAP. A new event can replace the currently displayed
  event; counters, held states and module presence are retained.
- Five-second boot sequence, Vault Boy level-up and full-network celebrations,
  and a standby test-card after 75 seconds without input/presence changes.
  Any input or presence change wakes it. A newly detected frame-error condition
  also wakes it. A held key prevents standby even if another input has replaced
  its overlay.
- Four palettes: green (default), amber, blue and white, selected in
  `config/display_config.h` with `HUB_LCD_PALETTE`.

The HTML's test buttons, palette buttons and gallery were browser controls, not
physical hub controls. The firmware reacts to the real bus. Browser glass/glow
are not emitted as screen pixels. The decorative MHz dial and HIT percentage
remain Fallout artwork; they are not radio reception or input-delivery metrics.
The pretend CPU percentage became measured loop duration. Temperature is a die
sensor estimate, not room temperature. `MAX ... US` is maximum reply-start
latency since boot, not a fabricated ping. Actual baud rate is 115200.

## Flash and RAM

Core 0 services the UART, USB MIDI, state machine, and watchdog. Core 1 draws and
sends both displays. A mutex-protected, nonblocking publication copies a full
state snapshot at most once per 50 ms; core 0 never waits for core 1 to finish a
frame. Core 1 draws from its private copy. Held keys and presence cannot be lost
to an overflowing UI event queue because there is no such queue.

Two 4-bit framebuffers cost 20 KiB. Two 8-line RGB565 conversion buffers cost
4 KiB. SPI0 DMA reads only those SRAM buffers; it never reads sprite flash while
flash is being programmed. Fonts and two-bit sprites are read-only flash data.
Core 1 has a 4 KiB stack. Rendering targets a 50 ms frame interval, but at the
conservative 12 MHz SPI clock the wire time alone for two full screens is about
55 ms; actual frame rate will be lower than 20 fps. `Display_FrameTime()` records
it. Raising SPI speed requires a hardware signal-integrity check.

XP and levels are stored on the Pico with a two-sector append-only journal:

- Flash offsets `0x1FE000`–`0x1FFFFF` (last 8 KiB of the 2 MiB Pico flash).
- The linker excludes these sectors from the firmware image. A normal UF2 update
  retains them; a full-chip erase does not.
- Each 256-byte record has a magic/version, sequence, level, XP, rewarded-address
  mask, quest flag, and CRC32. Boot scans both sectors and uses the newest valid
  record. Torn records are ignored. Rollover erases the other sector while the
  newest valid record remains in the current one.
- Checkpoints are eligible every 60 seconds, or sooner on level-up/quest
  completion. They wait for two seconds without input or presence changes, no
  held keys, and a completed bus transaction (READY or GUARD). A failed write is
  read back and retried later, and the left display shows a save warning.
- Recent XP since the last checkpoint can be lost on sudden power removal.
  Continuous activity deliberately defers saving until the user pauses.
- Flash programming/sector erasure temporarily stalls both CPUs and USB/polling.
  SDK `flash_safe_execute` coordinates core 1 and disables interrupts safely.
  No transaction is awaiting a reply when saving starts. This is a bounded
  interruption of service, not a zero-jitter storage solution. Validate erase
  duration against the 500 ms watchdog on the installed Pico's flash chip.

A new address grants +25 XP once across saved sessions. Normal inputs grant +2,
throttled to one award every 400 ms. An encoder landing at a nonzero multiple of
12 grants +5. The first complete network awards +100 and persists the quest.
Repeatedly reconnecting the same address does not farm XP. Level thresholds are
`40 × level`, capped at level 999. These are local cosmetic rewards and do not
alter MIDI mappings.

## Assets and builds

The generator has no network access and does not run automatically during a
build. Pixel font source is in `../tools/display/fonts.json`. The sprite input
is the 832 × 150 strip at:
https://github.com/ricroad/folotoy-pipboy-living-clock/blob/main/assets/vaultboy-walk-preview.png

Original Vault Boy/Fallout artwork belongs to Bethesda. Its generated header is
ignored by git. Preserve your local input strip. On this workstation it is
`firmware/pico/assets/vaultboy-walk-preview.png` (also ignored by git).

From the repository root:

```sh
python3 firmware/tools/gen_display_assets.py --sprite /path/to/vaultboy-walk-preview.png
cd firmware/pico
cmake --preset hub-release
cmake --build --preset hub-release
```

The normal build requires the local sprite header, so missing artwork cannot
silently produce a different UI. For source-only CI or initial driver bring-up,
`-DMACROPAD_HUB_VAULTBOY=OFF` explicitly builds an `ASSET MISSING` placeholder.
Both Release and Debug builds include the display. Bench SILENT/TESTBYTE modes
retain their bus behavior and disable XP writes.

Flash with `cmake --build --preset hub-release --target flash` (which reboots a
running hub into BOOTSEL automatically over USB), through the desktop app, or
through BOOTSEL with `build/hub-release/macropad_hub_v0.1.0.uf2`. This file is
for the new GP8/GP9 PCB wiring.

## Unknown panel variant: first hardware test

Edit `config/display_config.h`, then rebuild:

1. Set `HUB_LCD_TEST_PATTERN=1`. Both screens show a border, TOP, LEFT J6/RIGHT J7,
   and black/red/green/blue/white bars. A correct 128 × 160 viewport has all four
   borders and the bottom-right pixel visible.
2. Both panels default to offsets `(0,0)`, MADCTL `0x00` (180° portrait, RGB), and
   inversion off. Common green-tab panels use offsets `(2,1)` and BGR. Set each
   panel independently.
3. If red/blue swap, toggle MADCTL bit `0x08`. To rotate either panel 180° from
   the default, use `0xC0` (RGB) or `0xC8` (BGR). Landscape/MV is rejected
   because this UI is 128 × 160. Inversion is separately configurable.
4. Check both screens while modules produce MIDI. Lower `HUB_LCD_SPI_HZ` if
   artifacts appear. Turn the test pattern off after calibration.
5. Check that joins/removals, rapid taps, held keys, faders, pot/encoder movement,
   CRC errors, standby/wake and reconnects match their on-screen states.
6. Leave the hub quiet after a level-up; CDC should print `XP checkpoint saved`.
   Power-cycle and verify restoration. Check bus timing/USB around a save and
   a journal rollover before relying on the build for latency-sensitive use.

## Host validation

```sh
cd firmware/tests
cmake --workflow --preset host
./build/host/render_ui /tmp/firmware-states.ppm
```

The renderer produces 15 pairs from the actual C drawing routines, in this order:
INV, DATA, MAP, V.A.T.S., REACTOR, RADIO, LOCKPICK, NEW ALLY, SIGNAL LOST,
AFTER REMOVAL, BUS NOISE, BOOT, LEVEL UP, QUEST COMPLETE, STANDBY.
Tests cover actual addresses/control types, simultaneous held keys, encoder
sign/overflow, invalid reports, boot input, wrap-safe timing, standby/wake,
progress restoration, all rendered states' bounds, corrupted/torn saves,
sequence wrap, and 1,000 journal writes with rollover.

Release and Debug builds were checked with the local sprites, and the UI tests
also passed UndefinedBehaviorSanitizer. AddressSanitizer could not initialize on
this macOS installation (stalled in its shadow-memory setup before main); the
explicit framebuffer guard checks passed in the normal and UBSan runs.

Builds and host tests do not verify the physical panel variant, SPI wiring,
actual frame rate, or flash interruption latency. Those require the hub.
