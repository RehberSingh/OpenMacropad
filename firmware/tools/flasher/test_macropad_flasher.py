"""Unit tests for the non-GUI parts of macropad_flasher.

Run: python3 -m unittest discover -s firmware/tools/flasher
"""

import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import macropad_flasher as mf  # noqa: E402

PROBE_NONE = "Found 0 stlink programmers\n"
PROBE_G030 = """Found 1 stlink programmers
  version:    V2J37S7
  serial:     0123456789ABCDEF
  flash:      65536 (pagesize: 2048)
  sram:       8192
  chipid:     0x466
  dev-type:   STM32G03x_G04x
"""
PROBE_NO_TARGET = """Found 1 stlink programmers
  version:    V2J37S7
  serial:     0123456789ABCDEF
  flash:      0 (pagesize: 0)
  sram:       0
  chipid:     0x000
  dev-type:   unknown
"""


class PresetTests(unittest.TestCase):
    def test_reads_the_six_presets_in_order(self):
        presets = mf.load_presets(mf.STM32_DIR / "CMakePresets.json")
        self.assertEqual([p.number for p in presets], [1, 2, 3, 4, 5, 6])
        self.assertEqual(
            [p.name for p in presets],
            [
                "keys16",
                "keys12_enc4",
                "keys12_pot4",
                "keys8_fader1_enc4",
                "enc4_fader3",
                "keys8_pot4_enc4",
            ],
        )

    def test_hidden_and_all_presets_are_skipped(self):
        names = [p.name for p in mf.load_presets(mf.STM32_DIR / "CMakePresets.json")]
        self.assertNotIn("base", names)
        self.assertNotIn("all-presets", names)

    def test_version_matches_file(self):
        self.assertRegex(mf.read_version(mf.FIRMWARE_DIR), r"^\d+\.\d+\.\d+$")


class CommandTests(unittest.TestCase):
    def test_image_path_matches_cmake_output_name(self):
        path = mf.image_path(Path("stm32"), "keys12_enc4", "Release", "0.1.0")
        self.assertEqual(
            path, Path("stm32/build/keys12_enc4/Release/macropad_keys12_enc4_v0.1.0.bin")
        )

    def test_build_commands_use_the_cli_presets(self):
        self.assertEqual(mf.configure_command("keys16"), ["cmake", "--preset", "keys16"])
        self.assertEqual(
            mf.build_command("keys16", "Debug"),
            ["cmake", "--build", "--preset", "keys16-debug"],
        )

    def test_flash_writes_bin_to_flash_base_and_resets(self):
        cmd = mf.flash_command("st-flash", Path("a.bin"))
        self.assertEqual(cmd, ["st-flash", "--reset", "write", "a.bin", "0x08000000"])


class ProbeTests(unittest.TestCase):
    def test_no_programmer(self):
        self.assertEqual(mf.parse_probe(PROBE_NONE), (False, "No ST-Link found"))

    def test_g030_target_is_ready(self):
        ok, message = mf.parse_probe(PROBE_G030)
        self.assertTrue(ok)
        self.assertIn("STM32G03x_G04x", message)
        self.assertIn("64 KB", message)

    def test_programmer_without_target(self):
        ok, message = mf.parse_probe(PROBE_NO_TARGET)
        self.assertFalse(ok)
        self.assertIn("no target", message)

    def test_wrong_chip_is_flagged(self):
        ok, message = mf.parse_probe(PROBE_G030.replace("STM32G03x_G04x", "STM32F1xx_MD"))
        self.assertFalse(ok)
        self.assertIn("not an STM32G030", message)

    def test_several_programmers(self):
        ok, _ = mf.parse_probe("Found 2 stlink programmers\n")
        self.assertFalse(ok)


class ToolDirTests(unittest.TestCase):
    def _exe(self, folder: Path, name: str) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        exe = folder / (name + (".exe" if os.name == "nt" else ""))
        exe.write_text("")
        exe.chmod(exe.stat().st_mode | stat.S_IEXEC)

    def test_detects_newest_pico_sdk_tools(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            self._exe(home / ".pico-sdk/ninja/v1.9.0", "ninja")
            self._exe(home / ".pico-sdk/ninja/v1.13.2", "ninja")
            self._exe(home / ".pico-sdk/toolchain/15_2_Rel1/bin", "arm-none-eabi-gcc")
            self._exe(home / ".pico-sdk/cmake/v4.3.4/bin", "cmake")
            found = mf.detect_pico_sdk_tool_dirs(home)
            self.assertIn(str(home / ".pico-sdk/ninja/v1.13.2"), found)
            self.assertNotIn(str(home / ".pico-sdk/ninja/v1.9.0"), found)
            self.assertIn(str(home / ".pico-sdk/toolchain/15_2_Rel1/bin"), found)
            self.assertIn(str(home / ".pico-sdk/cmake/v4.3.4/bin"), found)

    def test_no_pico_sdk_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(mf.detect_pico_sdk_tool_dirs(Path(tmp)), [])

    def test_extra_dirs_come_before_path(self):
        path = mf.search_path(["/a", "", "/b"])
        self.assertTrue(path.startswith(os.pathsep.join(["/a", "/b"]) + os.pathsep))

    def test_split_dirs_drops_blanks(self):
        text = os.pathsep.join([" /a ", "", "/b"])
        self.assertEqual(mf.split_dirs(text), ["/a", "/b"])

    def test_settings_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sub" / "settings.json"
            self.assertEqual(mf.load_settings(path), {})
            mf.save_settings({"preset": "keys16"}, path)
            self.assertEqual(mf.load_settings(path), {"preset": "keys16"})


if __name__ == "__main__":
    unittest.main()
