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
