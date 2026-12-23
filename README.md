<div align="center">

# Modular Macropad System

**Build the control surface you need, then keep adding to it.**

Keys, rotary encoders, potentiometers and slide faders on one shared PCB.
Up to 16 modules dock side by side and reach your computer as one USB MIDI device.

[![Live demo](https://img.shields.io/badge/Live_3D_Customizer-openmacropad.pages.dev-2ea44f?style=for-the-badge)](https://openmacropad.pages.dev)
![MCU](https://img.shields.io/badge/Modules-STM32G030-03234b)
![Hub](https://img.shields.io/badge/Hub-Raspberry_Pi_Pico-c51a4a)
![Bus](https://img.shields.io/badge/Bus-RS--485-orange)
![App](https://img.shields.io/badge/App-Tauri_2_+_Three.js-24c8db)

<img src="docs/images/fig11.jpg" alt="Fully assembled hub" width="46%"> <img src="docs/images/fig10.jpg" alt="Finished module" width="46%">

</div>

*By Rehber Singh Basra & Manuel Angelo Bracero. NAIT Computer Engineering Technology, CMPE2965 Technical Project, 2026.*

## Why

Most macropads have a fixed layout. You can remap the keys, but you can't swap a key for a fader or add more controls when your needs grow. This project tackles both problems:

- **Flexible layout.** One custom PCB overlaps the footprints of several input devices, so the same board can be built as a keypad, a bank of knobs or faders, or a mix.
- **Modularity.** Modules chain over CAT5 cables with RJ45 connectors on a shared RS-485 bus. A Raspberry Pi Pico hub polls up to 16 of them and presents everything to the PC as USB MIDI.

## How it fits together

<p align="center"><img src="docs/images/fig01.jpg" alt="Bus architecture of the Modular Macropad System" width="85%"></p>

- **Modules.** Every module uses the same PCB. Which controls are fitted decides the module. An STM32G030 reads the inputs and a DIP switch sets its bus address (the photo shows address 2).
- **Hub.** A Raspberry Pi Pico polls addresses 1 to 16 over half-duplex RS-485 at 115200 baud, turns changes into USB MIDI, and writes a debug log to a USB serial port. Modules can be added and removed while it runs.
- **Bus.** Each module has RJ45 IN and OUT ports. The cable carries 5 V, GND and the RS-485 pair, so you add a module by plugging it into the last one.
- **Host application.** The website shows every module as an interactive 3D model. The desktop app is the same code in a Tauri shell and adds flashing, a macro engine and live input from real hardware.

<p align="center"><img src="docs/images/fig02.jpg" alt="DIP switch address on the PCB" width="38%"> <img src="docs/images/fig03.jpg" alt="CAT cables connecting modules" width="52%"></p>

## Host application

<p align="center"><img src="docs/images/fig04.jpg" alt="Hub view of the OpenMacropad app in demo mode" width="90%"></p>

| | |
|---|---|
| <img src="docs/images/fig13.jpg" alt="Switch pressed in the app"> **Live controls and sound feedback.** Press a control on the hardware and see it light up in 3D. | <img src="docs/images/fig14.jpg" alt="Layout Studio"> **Layout Studio.** Drag inputs onto a bare PCB grid; constraints are enforced live and the faceplate is generated for you. |
| <img src="docs/images/fig15.jpg" alt="AR mode"> **AR mode.** Preview a module at real size in your space. | <img src="docs/images/fig16.jpg" alt="Hardware downloads"> **Hardware downloads.** Grab the print and CAD files for each design. |
| <img src="docs/images/fig17.jpg" alt="Flashing pane"> **Flashing.** Detects devices automatically and flashes module and hub firmware. | <img src="docs/images/fig18.jpg" alt="Macro binding editor"> **Macro engine.** Bind controls to shortcuts, per-app profiles and layers. |
| <img src="docs/images/fig19.jpg" alt="Mixer pane"> **Mixer.** Map faders and knobs to volume and system actions. | <img src="docs/images/fig21.jpg" alt="Profile marketplace"> **Profile library.** Share and install profile packs. |

<p align="center"><img src="docs/images/fig20.jpg" alt="On-screen volume overlay" width="45%"></p>

## From idea to hardware

<table>
<tr>
<td width="50%"><img src="docs/images/fig05.jpg" alt="Proof of life with three prototype modules"><br><sub><b>Proof of life.</b> Three prototype modules on a shared RS-485 bus.</sub></td>
<td width="50%"><img src="docs/images/fig06.jpg" alt="Module PCB design"><br><sub><b>PCB design.</b> One board, overlapping footprints for every input type.</sub></td>
</tr>
<tr>
<td><img src="docs/images/fig07.jpg" alt="Jumper wire on PCB"><br><sub><b>Assembly.</b> Fixing a board revision with a jumper wire...</sub></td>
<td><img src="docs/images/fig08.jpg" alt="Trace cut on PCB"><br><sub>...and a trace cut.</sub></td>
</tr>
<tr>
<td><img src="docs/images/fig09.jpg" alt="Printed module case parts"><br><sub><b>Case.</b> Printed base, faceplate, keycaps and knobs. Magnets dock modules to the backplate.</sub></td>
<td><img src="docs/images/fig12.jpg" alt="Hub internals"><br><sub><b>Hub internals.</b></sub></td>
</tr>
</table>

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
- **[`models/`](./models/)**: 3D print files for the module case, faceplates, knobs, fader handle, keycaps and hub case.
- **[`pcb/`](./pcb/)**: KiCad projects, schematics and fabrication files for the module and hub boards.

Each folder's README has the details: how to build, test and run it.

## Getting started

| To… | Go to |
|---|---|
| Run the 3D viewer or the desktop app | [`website/README.md`](./website/README.md) |
| Build, test or flash the firmware | [`firmware/README.md`](./firmware/README.md) |
| Look up the wire protocol or the MIDI mapping | [`firmware/README.md`](./firmware/README.md#wire-protocol) |
