# Modular Macropad System

**Rehber Singh Basra & Manuel Angelo Bracero**

A modular macropad: control modules with keys, rotary encoders, potentiometers
and slide faders that dock side by side and reach the computer as one USB MIDI
device. It comes with an interactive 3D viewer and a desktop app that flashes
the modules and mirrors them live.

🌐 **Live 3D Customizer & Interactive Viewer**: **[https://openmacropad.pages.dev](https://openmacropad.pages.dev)**

---

## How it fits together

```
 Modules (up to 16)                 Hub                       Computer
┌──────────────────────┐      ┌──────────────────┐      ┌─────────────────────┐
│ STM32G030 on a shared│ RJ45 │ Raspberry Pi Pico│ USB  │ DAW or any MIDI app │
│ PCB: keys, encoders, ├──────┤ polls each module├──────┤                     │
│ pots, faders         │RS-485│ and speaks MIDI  │      │ Website / desktop   │
└──────────┬───────────┘      └──────────────────┘      │ app: 3D viewer,     │
           │                                            │ flasher, live input │
           └──────────── ST-Link (flashing, live view) ─┤                     │
                                                        └─────────────────────┘
```

- **Modules.** Every module uses the same PCB. Which controls are fitted decides
  the module; there are 16 designs, six of them with firmware so far. A DIP
  switch gives each module its bus address.
- **Hub.** A Raspberry Pi Pico polls the modules over RS-485, turns what changed
  into USB MIDI and writes a debug log to a USB serial port. Modules can be
  added and removed while it runs.
- **Website and desktop app.** The website shows every module as an interactive
  3D model. The desktop app is the same code in a Tauri shell, and adds firmware
  flashing and live input from real hardware.

## Modules

Six modules have firmware. Each one is the same PCB with a different set of
parts fitted.

| # | Module | Controls |
|---|---|---|
| 1 | `keys16` | 16 keys |
| 2 | `keys12_enc4` | 12 keys, 4 rotary encoders |
| 3 | `keys12_pot4` | 12 keys, 4 potentiometers |
| 4 | `keys8_fader1_enc4` | 8 keys, 4 rotary encoders, 1 slide fader |
| 5 | `enc4_fader3` | 4 rotary encoders, 3 slide faders |
| 6 | `keys8_pot4_enc4` | 8 keys, 4 rotary encoders, 4 potentiometers |

Designs 7 to 16 can be explored on the website as 3D models; they have no
firmware yet. How each module's controls become MIDI notes and CCs is in the
[firmware README](./firmware/README.md#module-presets), and the rows of parts the
PCB can take are in the [PCB README](./pcb/README.md).

## Repository Layout

- **[`website/`](./website/)**: The 3D viewer (Three.js + Vite) and the desktop app (Tauri 2).
- **[`firmware/`](./firmware/)**: Firmware for the STM32 modules and the Pico hub, their shared wire protocol, host tests and a bench flasher.
- **[`models/`](./models/)**: Reserved for the enclosure files (STL, STEP). Nothing published yet.
- **[`pcb/`](./pcb/)**: Reserved for the KiCad files of the module and hub boards. Nothing published yet.

Each folder's README has the details: how to build, test and run it.

## Getting started

| To… | Go to |
|---|---|
| Run the 3D viewer or the desktop app | [`website/README.md`](./website/README.md) |
| Build, test or flash the firmware | [`firmware/README.md`](./firmware/README.md) |
| Look up the wire protocol or the MIDI mapping | [`firmware/README.md`](./firmware/README.md#wire-protocol) |
