# Macropad Flasher (bench helper)

A small window that builds a module preset and flashes it to an STM32G030 module
through an ST-Link with [st-flash](https://github.com/stlink-org/stlink).

It is an early bench helper. You pick the module by hand; nothing reads the DIP
switch. The [desktop app](../../../website/README.md#desktop-app-tauri-2) does the
same job and reads the DIP switch for you.

## Run

```
uv run firmware/tools/flasher/macropad_flasher.py
# or, with any Python 3.9+ that has tkinter:
python3 firmware/tools/flasher/macropad_flasher.py
```

No Python packages are needed (standard library + tkinter only).

## Needs

| Tool | For | Install |
|---|---|---|
| `st-flash`, `st-info` (stlink ≥ 1.7, G0 support) | Flash, ST-Link check | macOS `brew install stlink`, Linux `apt install stlink-tools`, Windows: stlink-org releases |
| `cmake`, `ninja`, `arm-none-eabi-gcc` | Build | Same tools as the [command-line build](../../README.md#build) |

If the build tools are not on `PATH`, put their folders in **Tool folders** (separated by
`:` on macOS/Linux, `;` on Windows). On first run the tool fills this in from
`~/.pico-sdk` (installed by the Raspberry Pi Pico VS Code extension) when the tools
are not on `PATH`. Settings are saved in `~/.config/macropad-flasher/settings.json`.

## Use

1. Pick the **Module** (one of the six module presets) and **Release** or **Debug**.
2. **Check** confirms one ST-Link is connected and an STM32G030 answers.
3. **Build & Flash** runs the same commands as the command-line build in
   `firmware/stm32/`, then writes the image:
   ```
   cmake --preset <preset>
   cmake --build --preset <preset>-<release|debug>
   st-flash --reset write build/<preset>/<Config>/macropad_<preset>_v<ver>.bin 0x08000000
   ```
   **Build** and **Flash** run the two halves on their own.

After the **first** flash of a blank chip, power-cycle the module: the G0 "empty check"
can keep it in the system bootloader until a power-on reset.

## Tests

```
python3 -m unittest discover -s firmware/tools/flasher
```
