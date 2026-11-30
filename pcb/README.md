# PCB Files

The KiCad projects for the two boards, and fabrication files made from them:

| Folder | Board | Files |
|---|---|---|
| `module/` | Module PCB (`Macropad_PCB_1`), one for every module | KiCad project, `Macropad_PCB_1-schematic.pdf`, and in `fab/` the gerbers and drill files (zip), BOM, positions, and the JLCPCB SMT assembly BOM (LCSC part numbers) and CPL |
| `hub/` | Hub PCB (`Main_Hub`) for the Raspberry Pi Pico | KiCad project, `Main_Hub-schematic.pdf`, and in `fab/` the gerbers and drill files, BOM and positions |

`export.sh` remakes everything in `fab/` and the schematic PDFs with KiCad's
`kicad-cli` (KiCad 8 or later). Run it after changing a board. The JLCPCB
assembly files come from the JLCPCB KiCad plugin; only the through-hole parts
have moved since they were made, and those are not in them.

The two boards:

- **Module PCB.** One board for every module, with an STM32G030C8T6, three
  status LEDs, a 4-way DIP switch, an SWD header for an ST-Link, a header for
  the RS-485 breakout and two RJ45 jacks that carry the bus and 5 V power on to
  the next module.
- **Hub PCB.** Carries the Raspberry Pi Pico that polls the modules and connects
  to the computer over USB.

## One board, six modules

Every module uses the same PCB. The front is a grid of four rows, and each row
can take one of a few sets of parts. Which parts are fitted decides the module,
and each combination has its own firmware image (a *preset*).

| Row (from the top) | Can hold |
|---|---|
| 1 | 4 rotary encoders (with push switches) or 4 keys |
| 2 | 4 keys or 1 slide fader |
| 3 | 4 keys or 1 slide fader |
| 4 | 4 keys, 1 slide fader or 4 potentiometers |

Potentiometers fit only in the bottom row. A row that holds a fader or pots has
no keys.

| # | Firmware preset | Row 1 | Row 2 | Row 3 | Row 4 |
|---|---|---|---|---|---|
| 1 | `keys16` | keys | keys | keys | keys |
| 2 | `keys12_enc4` | encoders | keys | keys | keys |
| 3 | `keys12_pot4` | keys | keys | keys | pots |
| 4 | `keys8_fader1_enc4` | encoders | keys | keys | fader |
| 5 | `enc4_fader3` | encoders | fader | fader | fader |
| 6 | `keys8_pot4_enc4` | encoders | keys | keys | pots |

The parts: Alps EC11E18244AU encoders, 10 kΩ potentiometers and faders, and key
switches in a 4 × 4 diode matrix. The encoder push switches share the matrix
with the top row of keys, so that row takes either.

The firmware README has the
[control IDs and MIDI mapping](../firmware/README.md#module-presets), the
[DIP switch](../firmware/README.md#dip-switch) and the
[RJ45 pinout and bus rules](../firmware/README.md#rs-485-wiring).
