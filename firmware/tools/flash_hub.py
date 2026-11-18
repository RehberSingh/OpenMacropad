#!/usr/bin/env python3
"""Reboot a running Macropad Hub (1209:0001) into BOOTSEL and flash it.

Works whether the Pico is currently running the hub firmware or is already in
BOOTSEL mode. Uses only the Python standard library.
"""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

HUB_VID = 0x1209
HUB_PID = 0x0001


def find_hub_serial_ports():
    """Return serial device paths belonging to a running Macropad Hub (1209:0001)."""
    ports = []
    if sys.platform == "darwin":
        try:
            out = subprocess.check_output(
                ["ioreg", "-r", "-c", "IOUSBHostDevice", "-l", "-w", "0"],
                text=True,
                stderr=subprocess.DEVNULL,
            )
            # Split into top-level IOUSBHostDevice blocks and match VID/PID.
            for block in out.split("+-o "):
                if f'"idVendor" = {HUB_VID}\n' in block and f'"idProduct" = {HUB_PID}\n' in block:
                    for match in re.finditer(r'"IOCalloutDevice"\s*=\s*"([^"]+)"', block):
                        ports.append(match.group(1))
        except Exception:
            pass
    elif sys.platform.startswith("linux"):
        tty_root = Path("/sys/class/tty")
        if tty_root.is_dir():
            for tty in sorted(tty_root.glob("ttyACM*")):
                dev = tty / "device"
                if not dev.exists():
                    continue
                cur = dev.resolve()
                for _ in range(5):
                    vid_file = cur / "idVendor"
                    pid_file = cur / "idProduct"
                    if vid_file.is_file() and pid_file.is_file():
                        try:
                            vid = int(vid_file.read_text().strip(), 16)
                            pid = int(pid_file.read_text().strip(), 16)
                            if (vid, pid) == (HUB_VID, HUB_PID):
                                ports.append(f"/dev/{tty.name}")
                        except ValueError:
                            pass
                        break
                    cur = cur.parent
    elif sys.platform == "win32":
        try:
            out = subprocess.check_output(
                [
                    "powershell",
                    "-NoProfile",
                    "-Command",
                    "Get-CimInstance Win32_SerialPort | "
                    "Where-Object { $_.PNPDeviceID -match 'VID_1209&PID_0001' } | "
                    "Select-Object -ExpandProperty DeviceID",
                ],
                text=True,
                stderr=subprocess.DEVNULL,
            )
            ports.extend(line.strip() for line in out.splitlines() if line.strip())
        except Exception:
            pass
    return ports


def trigger_bootsel(port):
    """Ask a running hub on `port` to enter BOOTSEL via 1200-baud touch and command."""
    print(f"Hub running on {port}; requesting reboot into BOOTSEL...")
    if sys.platform == "win32":
        subprocess.run(
            ["mode", port, "BAUD=1200", "PARITY=N", "DATA=8"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
        return

    import termios

    fd = os.open(port, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
    try:
        try:
            os.write(fd, b"\r\nbootsel\r\n")
        except OSError:
            pass
        attrs = termios.tcgetattr(fd)
        attrs[4] = termios.B1200
        attrs[5] = termios.B1200
        termios.tcsetattr(fd, termios.TCSANOW, attrs)
        time.sleep(0.1)
    finally:
        os.close(fd)


def find_rp2_drive():
    """Return the mounted RPI-RP2 Path if present, else None."""
    candidates = []
    if sys.platform == "darwin":
        volumes = Path("/Volumes")
        if volumes.is_dir():
            candidates.extend(volumes.iterdir())
    elif sys.platform == "win32":
        for code in range(ord("D"), ord("Z") + 1):
            candidates.append(Path(f"{chr(code)}:\\"))
    else:
        for base in (Path("/media"), Path("/run/media")):
            if base.is_dir():
                for child in base.iterdir():
                    candidates.append(child)
                    if child.is_dir():
                        try:
                            candidates.extend(child.iterdir())
                        except OSError:
                            pass
    for root in candidates:
        try:
            info = (root / "INFO_UF2.TXT").read_text(errors="ignore")
            if "RPI-RP2" in info:
                return root
        except OSError:
            continue
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--elf", type=Path, required=True, help="Built hub .elf path")
    parser.add_argument("--uf2", type=Path, help="Built hub .uf2 path (defaults to <elf>.uf2)")
    parser.add_argument("--picotool", type=str, help="Path to picotool executable")
    args = parser.parse_args()

    uf2 = args.uf2 or args.elf.with_suffix(".uf2")
    picotool = args.picotool or shutil.which("picotool")

    ports = find_hub_serial_ports()
    if ports:
        for port in ports:
            try:
                trigger_bootsel(port)
            except OSError as exc:
                print(f"Warning: could not touch {port}: {exc}", file=sys.stderr)
        # Wait up to 8 seconds for the BOOTSEL drive or USB device to appear.
        deadline = time.monotonic() + 8.0
        while time.monotonic() < deadline:
            if find_rp2_drive() is not None:
                break
            if picotool:
                res = subprocess.run(
                    [picotool, "info"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=False,
                )
                if res.returncode == 0:
                    break
            time.sleep(0.2)

    if picotool:
        res = subprocess.run([picotool, "load", "-x", str(args.elf)], check=False)
        if res.returncode == 0:
            return 0

    drive = find_rp2_drive()
    if drive is not None and uf2.is_file():
        dest = drive / uf2.name
        print(f"Copying {uf2.name} to {drive}...")
        shutil.copyfile(uf2, dest)
        return 0

    print(
        "No Pico found in BOOTSEL or running hub firmware.\n"
        "If the Pico is running older firmware without 1200-baud reboot support, "
        "hold BOOTSEL once while plugging it in and run this command again.",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
