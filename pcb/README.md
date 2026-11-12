# PCB Files

Nothing is published here yet. This folder is reserved for the KiCad design
files of the two boards:

- **Module PCB.** One board for every module. The same layout takes keys,
  encoders, pots and faders, and which of them are fitted decides the module
  (see the [presets](../firmware/README.md#module-presets)). It carries an
  STM32G030C8T6 and the RJ45 jacks for power and the RS-485 bus.
- **Hub PCB.** Carries the Raspberry Pi Pico that polls the modules and connects
  to the computer over USB.
