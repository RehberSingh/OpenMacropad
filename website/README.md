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
- **Developer tools**: Settings → Developer → Debug mode enables model tooltips, the model control panel, scene guides and performance diagnostics. It defaults to off; disabling it dismisses tooltips, hides and closes the panel, and releases the guides. The saved choice survives reloads. The legacy `?debug` URL remains an explicit opt-in when no preference has been saved.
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
and desktop icons. There is no separate copy of the viewer and no hardware access
or flashing integration yet. The packaged app includes the models and works offline.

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
