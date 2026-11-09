# OpenMacropad — Interactive 3D Hardware Viewer

A static website showcasing the OpenMacropad assemblies as interactive 3D models using Three.js and Vite.

🌐 **Live Website**: [https://openmacropad.pages.dev](https://openmacropad.pages.dev)

## Features

- **4 Macropad Models**:
  - **Module 1**: 16 keys (4×4 matrix)
  - **Module 2**: 12 keys + 4 rotary encoders
  - **Module 3**: 12 keys + 4 analog potentiometers
  - **Module 4**: 4 rotary encoders + 3 linear slide faders
- **Interactive Mechanics**:
  - Keys: Click & spring-back animation (3.5mm travel) with mechanical switch sound synthesis
  - Rotary Encoders: Continuous 360° rotation with position indicators
  - Potentiometers: 300° limited analog sweep
  - Faders: 60 mm smooth slider tracking
  - Explode View: Vertical scrubber breaking apart the faceplate, switches, PCB, and base chassis
- **Raspberry Pi Hub Overview**:
  - Simulated connect/disconnect button (or `P`) that lays every connected module out side by side in 3D, still fully interactive
  - USB tray to plug in or unplug individual modules while connected (stand-in for the Pi's USB CDC attach/detach reports); unplugged modules crumble to dust (Thanos snap) before the assembly re-joins around the gap, and re-form from dust when plugged back in
- **Settings** (gear button): an Animation tab to turn the Thanos snap off separately for connecting and disconnecting, so modules slide in and snap on, or pull away, instead
  - Only modules the Pi reports join the assembly: if the module on screen isn't one of them it crumbles away and an attached module takes its place; with none attached the hub still shows as connected, with an empty bay waiting for a module
- **Component glow**: Settings → Animation → Component glow controls hover and press highlights for keys, knobs and faders. Saved preferences and the `H` shortcut stay synchronized. Use the info icon beside each setting for a short explanation on hover, keyboard focus or tap.
- **Developer tools**: Settings → Developer → Debug mode enables model tooltips, the model control panel and performance diagnostics. It defaults to off; disabling it dismisses tooltips and hides and closes the panel. The saved choice survives reloads. The legacy `?debug` URL remains an explicit opt-in when no preference has been saved.
- **Real-Time Filament Color Customizer**:
  - Customize case and faceplate with Bambu Lab PLA Matte finishes
- **Controls**:
  - OrbitControls for pan, zoom, and rotate (desktop and mobile touch)
  - Keyboard shortcuts (`[ / ]` to scrub explode, `R` to reset camera, `E` to toggle explode, `P` to simulate Pi connect/disconnect)

## Quick Start

```bash
# Install dependencies
npm install

# Run local development server
npm run dev

# Build for production
npm run build
```

## Desktop app (Tauri 2)

The desktop app uses the same `src/`, `index.html`, and `public/` assets as the
website. `src-tauri/` contains only the Rust application shell, window configuration,
and desktop icons. There is no separate copy of the viewer. The packaged app
includes the models and works offline.

### Flashing (desktop only)

The desktop app adds firmware flashing for the STM32G030 modules and the Pico hub.
None of it is in the website: `src/device/` is compiled out of `npm run build` and
only starts inside the Tauri shell.

- **Detection:** a popup appears only when a single ST-Link is connected and an
  STM32G030 (64 KB) has answered for 300 ms. Unplugging dismisses it.
- **Hub (Pico):** plugging in a Pico shows the same popup as a board. With
  Settings → Hardware → Connect to the hub automatically (off by default) the hub
  view opens by itself; otherwise the popup offers Connect. The Pico flow is a
  first pass: see the TODO in `src/device/index.js`. The Raspberry Pi pill
  appears only while a Pico is plugged in, and after connecting, a pill under it
  offers to install or update the hub firmware. Unplugging the Pico leaves the
  hub view.
- **Flash mode** (⚡ button, or the popup): a side panel takes the specifications
  pane's place and the model stays beside it. The DIP switch picks the module; the
  Module menu overrides it, and flashing an override needs a press and hold.
  Presets without a 3D model (4 and 6) show the closest module as a dark
  silhouette that arcs in like any module switch, and arcs back out on the reveal.
  Opening flash mode from the hub view lifts the board's module straight off the
  table while the panel slides in.
- **Progress on the model:** the PCB lifts out of the case, a band of light sweeps
  across it as bytes are written, a shimmer verifies it, and the keys ripple when
  done. A failure leaves the PCB glowing red with a Retry button.
- **Live input:** when the board's firmware reports its controls, the model moves
  with them.
- **Settings → Hardware:** open flash mode straight away instead of the popup,
  show the popup at the bottom (default) or the top, and turn live input on or off.
  The popup has no close button: after a few seconds it sinks away (at the
  bottom) or tucks into the ⚡ button (at the top), and Escape dismisses it.
- **Debug mode → Hardware simulator** (bottom left): fake ST-Links, boards, Picos,
  flash failures and live input, plus one-click scenarios, so the whole flow can
  be tested without hardware. `npm run test:flasher` drives it end to end.

#### Real hardware

`src-tauri/src/device/` talks to the hardware; `src/device/hardware.js` is its
end in the webview. Real devices take over from the simulator whenever they
report anything.

- **ST-Link (probe-rs):** with exactly one probe connected, the app attaches as an
  STM32G030C8, reads the chip ID, flash size and UID, and reads the DIP switch.
  When the firmware has set the DIP pins up it only reads them; on a blank chip
  it halts the core for a moment, reads them and restores every register.
  Flashing erases, programs and verifies at `0x08000000`, then resets the module.
- **Live input:** firmware that keeps the LiveState record at `0x20000000`
  (ADR 0008) is polled every 16 ms over SWD while it runs. Firmware without
  it is shown as not supporting live input.
- **Pico:** found over USB in BOOTSEL (`2E8A:0003`) or running the hub firmware
  (`1209:0001`, version from bcdDevice). Installing copies the UF2 to the
  `RPI-RP2` drive and waits for the hub to come back with the new version. A
  running hub is asked to restart into BOOTSEL with a 1200-baud touch; until
  the hub firmware supports that, hold BOOTSEL while plugging it in.
- **Firmware images:** `tauri dev` builds the needed preset from `../firmware`
  with the CMake presets when the image is missing or older than its sources
  (tools from PATH, `~/.pico-sdk` or Homebrew). `npm run desktop:build` first
  runs `npm run firmware:dist`, which builds every preset and the hub into
  `src-tauri/resources/firmware/` for the release app.
- **Per OS:** Windows needs ST's ST-Link driver (STSW-LINK009). Linux needs udev
  rules for the ST-Link and the Pico (probe-rs and picotool ship them).

Rust unit tests: `cargo test` in `src-tauri/`.

Install Node.js 20.19+ (or a supported newer LTS), the stable Rust toolchain, and
the [Tauri prerequisites for your OS](https://v2.tauri.app/start/prerequisites/).
On macOS, install Xcode Command Line Tools with `xcode-select --install`.
Windows requires the C++ build tools and WebView2; Linux requires the WebKitGTK
and other system packages listed in the prerequisites.

Run these commands from `website/`:

```bash
npm ci

# Open the native window with frontend hot reload
npm run desktop:dev

# Build the desktop application and platform installer
npm run desktop:build

# Faster local macOS .app build, without creating a DMG
npm run desktop:build -- --debug --bundles app
```

Desktop development starts Vite on port 3000 without opening a browser. Keep that
port free; desktop mode fails rather than silently switching ports. `npm run dev`
and `npm run build` still run the browser version without compiling Rust.

Build outputs are under `src-tauri/target/release/bundle/` (or
`src-tauri/target/debug/bundle/` for `--debug`). Build on each target operating
system to produce its application package. Local builds are unsigned; distributing
the app publicly requires the appropriate platform signing setup.

Browser and desktop preferences are stored separately in their respective webview
origins. To regenerate desktop icons from the shared favicon design, run
`npx tauri icon src-tauri/icons/app.svg`.

## License

MIT
