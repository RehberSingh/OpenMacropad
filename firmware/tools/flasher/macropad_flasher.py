#!/usr/bin/env python3
# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""Macropad module flasher: build a module preset and flash it with st-flash.

A small bench helper (plan decision log, 2026-11-04). It runs the same CMake
preset commands as the CLI, then writes the preset's .bin to flash through an
ST-Link with st-flash. The module is picked by hand; the full flasher with DIP
auto-detect is still Phase 9 (plan §13).

Run:  uv run firmware/tools/flasher/macropad_flasher.py
  or  python3 firmware/tools/flasher/macropad_flasher.py
"""

from __future__ import annotations

import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional, Sequence

FIRMWARE_DIR = Path(__file__).resolve().parents[2]
STM32_DIR = FIRMWARE_DIR / "stm32"

FLASH_BASE = "0x08000000"  # STM32G0 main flash (RM0454)
CONFIGS = ("Release", "Debug")
SETTINGS_PATH = Path.home() / ".config" / "macropad-flasher" / "settings.json"

# Tools the build and flash steps need, looked up on the search path.
BUILD_TOOLS = ("cmake", "ninja", "arm-none-eabi-gcc")
FLASH_TOOLS = ("st-flash", "st-info")


@dataclass(frozen=True)
class Preset:
    number: int
    name: str
    display_name: str


# ---------------------------------------------------------------------------
# Pure helpers (unit-tested in test_macropad_flasher.py)
# ---------------------------------------------------------------------------


def load_presets(presets_json: Path) -> list[Preset]:
    """Module presets from the STM32 CMakePresets.json, the single source of truth.

    Every visible configure preset with a numeric MODULE_PRESET is a module;
    hidden presets and the "all" aggregate are skipped."""
    data = json.loads(presets_json.read_text(encoding="utf-8"))
    presets = []
    for entry in data.get("configurePresets", []):
        number = str(entry.get("cacheVariables", {}).get("MODULE_PRESET", ""))
        if entry.get("hidden") or not re.fullmatch(r"[1-9][0-9]*", number):
            continue
        presets.append(
            Preset(int(number), entry["name"], entry.get("displayName", entry["name"]))
        )
    return sorted(presets, key=lambda p: p.number)


def read_version(firmware_dir: Path) -> str:
    version = (firmware_dir / "VERSION").read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError(f"firmware/VERSION must be MAJOR.MINOR.PATCH, got {version!r}")
    return version


def image_path(stm32_dir: Path, preset_name: str, config: str, version: str) -> Path:
    """The .bin the STM32 CMake project writes for one preset and configuration."""
    return stm32_dir / "build" / preset_name / config / f"macropad_{preset_name}_v{version}.bin"


def configure_command(preset_name: str) -> list[str]:
    return ["cmake", "--preset", preset_name]


def build_command(preset_name: str, config: str) -> list[str]:
    return ["cmake", "--build", "--preset", f"{preset_name}-{config.lower()}"]


def flash_command(st_flash: str, image: Path) -> list[str]:
    return [st_flash, "--reset", "write", str(image), FLASH_BASE]


def probe_command(st_info: str) -> list[str]:
    return [st_info, "--probe"]


def parse_probe(output: str) -> tuple[bool, str]:
    """Summarises `st-info --probe` output. Returns (ready_to_flash, message)."""
    found = re.search(r"Found (\d+) stlink programmers?", output)
    if not found or int(found.group(1)) == 0:
        return False, "No ST-Link found"
    if int(found.group(1)) > 1:
        return False, f"{found.group(1)} ST-Links found: unplug all but one"

    dev_type = re.search(r"dev-type:\s*(\S+)", output)
    flash = re.search(r"flash:\s*(\d+)", output)
    if not dev_type or dev_type.group(1).lower() == "unknown":
        return False, "ST-Link found, but no target answers (power? SWD wiring?)"

    message = f"ST-Link found, target {dev_type.group(1)}"
    if flash and int(flash.group(1)) > 0:
        message += f" ({int(flash.group(1)) // 1024} KB flash)"
    if "G03" not in dev_type.group(1):
        return False, message + ": not an STM32G030"
    return True, message


def _natural_key(text: str) -> list:
    return [int(part) if part.isdigit() else part for part in re.split(r"(\d+)", text)]


def detect_pico_sdk_tool_dirs(home: Path) -> list[str]:
    """Tool folders installed by the Raspberry Pi Pico VS Code extension in ~/.pico-sdk.

    The extension installs official CMake, Ninja and Arm GNU Toolchain builds there
    without putting them on PATH. Newest version of each wins.
    """
    root = home / ".pico-sdk"
    candidates = [
        ("cmake", ["cmake/*/CMake.app/Contents/bin", "cmake/*/bin"]),
        ("ninja", ["ninja/*"]),
        ("arm-none-eabi-gcc", ["toolchain/*/bin"]),
    ]
    found = []
    for exe, patterns in candidates:
        dirs = [d for pattern in patterns for d in root.glob(pattern) if d.is_dir()]
        dirs = [d for d in dirs if shutil.which(exe, path=str(d))]
        if dirs:
            found.append(str(max(dirs, key=lambda d: _natural_key(str(d)))))
    return found


def search_path(extra_dirs: Sequence[str]) -> str:
    """Extra tool folders first, then the normal PATH."""
    parts = [d for d in extra_dirs if d] + [os.environ.get("PATH", "")]
    return os.pathsep.join(parts)


def split_dirs(text: str) -> list[str]:
    return [d.strip() for d in text.split(os.pathsep) if d.strip()]


def load_settings(path: Optional[Path] = None) -> dict:
    try:
        return json.loads((path or SETTINGS_PATH).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_settings(settings: dict, path: Optional[Path] = None) -> None:
    path = path or SETTINGS_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(settings, indent=2) + "\n", encoding="utf-8")


# ---------------------------------------------------------------------------
# Process runner: commands run on a worker thread, output goes to a queue
# ---------------------------------------------------------------------------


class Runner:
    def __init__(self, out: "queue.Queue[tuple[str, object]]") -> None:
        self._out = out
        self._proc: Optional[subprocess.Popen] = None
        self._thread: Optional[threading.Thread] = None

    @property
    def busy(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def run(self, steps: Sequence[list[str]], cwd: Path, path: str, tag: str) -> None:
        """Runs steps in order, stopping at the first failure. Posts ("done", (tag, ok, text))."""
        self._thread = threading.Thread(
            target=self._worker, args=(list(steps), cwd, path, tag), daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        if self._proc and self._proc.poll() is None:
            self._proc.terminate()

    def _worker(self, steps: list[list[str]], cwd: Path, path: str, tag: str) -> None:
        env = dict(os.environ, PATH=path)
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        captured = []
        for command in steps:
            self._out.put(("log", "$ " + " ".join(command) + "\n"))
            try:
                self._proc = subprocess.Popen(
                    command,
                    cwd=cwd,
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    errors="replace",
                    creationflags=flags,
                )
            except OSError as exc:
                self._out.put(("log", f"Could not start {command[0]}: {exc}\n"))
                self._out.put(("done", (tag, False, "")))
                return
            assert self._proc.stdout is not None
            for line in self._proc.stdout:
                captured.append(line)
                self._out.put(("log", line))
            if self._proc.wait() != 0:
                self._out.put(("log", f"Failed with exit code {self._proc.returncode}\n"))
                self._out.put(("done", (tag, False, "".join(captured))))
                return
        self._out.put(("done", (tag, True, "".join(captured))))


# ---------------------------------------------------------------------------
# GUI
# ---------------------------------------------------------------------------


def main() -> int:
    import tkinter as tk
    from tkinter import ttk
    from tkinter.scrolledtext import ScrolledText

    presets = load_presets(STM32_DIR / "CMakePresets.json")
    version = read_version(FIRMWARE_DIR)
    settings = load_settings()

    if "tool_dirs" not in settings:
        # First run: offer the Pico extension's tools when they aren't on PATH.
        on_path = all(shutil.which(t) for t in BUILD_TOOLS)
        settings["tool_dirs"] = [] if on_path else detect_pico_sdk_tool_dirs(Path.home())

    events: "queue.Queue[tuple[str, object]]" = queue.Queue()
    runner = Runner(events)

    root = tk.Tk()
    root.title(f"Macropad Flasher (firmware v{version})")
    root.minsize(720, 480)

    labels = [f"{p.number} · {p.display_name.split(': ', 1)[-1]}  ({p.name})" for p in presets]
    preset_var = tk.StringVar()
    config_var = tk.StringVar(value=settings.get("config", "Release"))
    tools_var = tk.StringVar(value=os.pathsep.join(settings.get("tool_dirs", [])))
    probe_var = tk.StringVar(value="ST-Link not checked yet")
    image_var = tk.StringVar()
    status_var = tk.StringVar(value="Ready")

    last = settings.get("preset")
    preset_var.set(next((l for l, p in zip(labels, presets) if p.name == last), labels[0]))

    def selected() -> Preset:
        return presets[labels.index(preset_var.get())]

    def current_image() -> Path:
        return image_path(STM32_DIR, selected().name, config_var.get(), version)

    def current_path() -> str:
        return search_path(split_dirs(tools_var.get()))

    def remember() -> None:
        settings.update(
            preset=selected().name, config=config_var.get(), tool_dirs=split_dirs(tools_var.get())
        )
        try:
            save_settings(settings)
        except OSError:
            pass

    def refresh_image(*_: object) -> None:
        image = current_image()
        state = "built" if image.exists() else "not built yet"
        image_var.set(f"{image.relative_to(FIRMWARE_DIR.parent)}  [{state}]")

    def log(text: str) -> None:
        log_box.configure(state="normal")
        log_box.insert("end", text)
        log_box.see("end")
        log_box.configure(state="disabled")

    def missing_tools(names: Sequence[str]) -> list[str]:
        path = current_path()
        return [n for n in names if not shutil.which(n, path=path)]

    def start(steps: list[list[str]], tag: str, status: str) -> None:
        remember()
        set_busy(True)
        status_var.set(status)
        runner.run(steps, STM32_DIR, current_path(), tag)

    # ---- actions ----

    def do_probe() -> None:
        if missing_tools(["st-info"]):
            probe_var.set("st-info not found: install stlink (stlink-org)")
            return
        start([probe_command(shutil.which("st-info", path=current_path()))], "probe", "Checking ST-Link…")

    def build_steps() -> list[list[str]]:
        preset = selected()
        return [configure_command(preset.name), build_command(preset.name, config_var.get())]

    def flash_step() -> list[str]:
        return flash_command(shutil.which("st-flash", path=current_path()), current_image())

    def do_build() -> None:
        missing = missing_tools(BUILD_TOOLS)
        if missing:
            log(f"Not found: {', '.join(missing)}. Add their folders under Tool folders.\n")
            return
        log(f"\n=== Build {selected().name} ({config_var.get()}) ===\n")
        start(build_steps(), "build", "Building…")

    def do_flash() -> None:
        if missing_tools(["st-flash"]):
            log("st-flash not found: install stlink (stlink-org) or add its folder.\n")
            return
        if not current_image().exists():
            log(f"{current_image().name} is not built yet. Use Build & Flash.\n")
            return
        log(f"\n=== Flash {current_image().name} ===\n")
        start([flash_step()], "flash", "Flashing…")

    def do_build_and_flash() -> None:
        missing = missing_tools(list(BUILD_TOOLS) + ["st-flash"])
        if missing:
            log(f"Not found: {', '.join(missing)}. Add their folders under Tool folders.\n")
            return
        log(f"\n=== Build + flash {selected().name} ({config_var.get()}) ===\n")
        # The flash command names the image path up front; the build step creates it.
        start(build_steps() + [flash_step()], "flash", "Building and flashing…")

    def set_busy(busy: bool) -> None:
        for widget in action_buttons:
            widget.configure(state="disabled" if busy else "normal")
        preset_box.configure(state="disabled" if busy else "readonly")

    def poll_events() -> None:
        try:
            while True:
                kind, payload = events.get_nowait()
                if kind == "log":
                    log(str(payload))
                    continue
                tag, ok, output = payload  # type: ignore[misc]
                set_busy(False)
                refresh_image()
                if tag == "probe":
                    _, message = parse_probe(output)
                    probe_var.set(message)
                    status_var.set("Ready")
                elif tag == "build":
                    status_var.set("Build OK" if ok else "Build FAILED")
                elif tag == "flash":
                    if ok:
                        status_var.set(f"Flashed {selected().name} ({config_var.get()})")
                        log(
                            "Done. First flash of a blank chip? Power-cycle the module "
                            "(G0 empty-check), or it may stay in the bootloader.\n"
                        )
                    else:
                        status_var.set("FAILED, see log")
        except queue.Empty:
            pass
        root.after(50, poll_events)

    def on_close() -> None:
        runner.stop()
        remember()
        root.destroy()

    # ---- layout ----

    frame = ttk.Frame(root, padding=10)
    frame.pack(fill="both", expand=True)
    frame.columnconfigure(1, weight=1)

    ttk.Label(frame, text="Module").grid(row=0, column=0, sticky="w", pady=2)
    preset_box = ttk.Combobox(frame, textvariable=preset_var, values=labels, state="readonly", width=40)
    preset_box.grid(row=0, column=1, sticky="w", pady=2)
    preset_box.bind("<<ComboboxSelected>>", refresh_image)

    config_frame = ttk.Frame(frame)
    config_frame.grid(row=0, column=2, sticky="e")
    for config in CONFIGS:
        ttk.Radiobutton(
            config_frame, text=config, value=config, variable=config_var, command=refresh_image
        ).pack(side="left", padx=4)

    ttk.Label(frame, text="Image").grid(row=1, column=0, sticky="w", pady=2)
    ttk.Label(frame, textvariable=image_var).grid(row=1, column=1, columnspan=2, sticky="w")

    ttk.Label(frame, text="ST-Link").grid(row=2, column=0, sticky="w", pady=2)
    ttk.Label(frame, textvariable=probe_var).grid(row=2, column=1, sticky="w")
    probe_button = ttk.Button(frame, text="Check", command=do_probe)
    probe_button.grid(row=2, column=2, sticky="e")

    ttk.Label(frame, text="Tool folders").grid(row=3, column=0, sticky="w", pady=2)
    ttk.Entry(frame, textvariable=tools_var).grid(row=3, column=1, columnspan=2, sticky="ew")
    ttk.Label(
        frame,
        text=f"Searched before PATH, separated by '{os.pathsep}'. Saved between runs.",
        foreground="gray",
    ).grid(row=4, column=1, columnspan=2, sticky="w")

    buttons = ttk.Frame(frame)
    buttons.grid(row=5, column=0, columnspan=3, sticky="w", pady=(8, 6))
    build_button = ttk.Button(buttons, text="Build", command=do_build)
    flash_button = ttk.Button(buttons, text="Flash", command=do_flash)
    both_button = ttk.Button(buttons, text="Build & Flash", command=do_build_and_flash)
    for b in (both_button, build_button, flash_button):
        b.pack(side="left", padx=(0, 6))
    action_buttons = [probe_button, build_button, flash_button, both_button]

    log_box = ScrolledText(frame, height=18, state="disabled", font="TkFixedFont")
    log_box.grid(row=6, column=0, columnspan=3, sticky="nsew")
    frame.rowconfigure(6, weight=1)

    ttk.Label(frame, textvariable=status_var, anchor="w").grid(
        row=7, column=0, columnspan=3, sticky="ew", pady=(6, 0)
    )

    refresh_image()
    root.protocol("WM_DELETE_WINDOW", on_close)
    root.after(50, poll_events)
    root.mainloop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
