import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from query import ROOT, export_config, export_pack, get_package


class ProfileWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.package = get_package('photoshop.retouching.m2')

    def test_platform_specific_shortcuts(self):
        p = get_package('zoom.meeting-controls.m1')
        windows = p['configs']['windows']['profiles'][-1]['bindings'][0]['triggers'][0]['actions'][0]
        mac = p['configs']['macos']['profiles'][-1]['bindings'][0]['triggers'][0]['actions'][0]
        self.assertEqual(windows['modifiers'], ['alt'])
        self.assertEqual(mac['modifiers'], ['primary', 'shift'])

    def test_merge_preserves_other_modules_settings_and_input(self):
        baseline = export_config(get_package('photoshop.digital-painting.m1'), 'macos')
        baseline['settings']['hud']['enabled'] = False
        baseline['settings']['midiOutPort'] = 'My MIDI'
        before = copy.deepcopy(baseline)
        merged = export_config(self.package, 'macos', baseline)
        self.assertEqual(baseline, before)
        self.assertEqual(merged['settings'], baseline['settings'])
        self.assertEqual(len(merged['profiles']), 2)
        bindings = merged['profiles'][-1]['bindings']
        self.assertEqual([b for b in bindings if b['addr'] == 1], baseline['profiles'][-1]['bindings'])
        self.assertEqual({b['addr'] for b in bindings}, {1, 2})

    def test_merge_replaces_only_selected_module(self):
        baseline = export_config(self.package, 'windows')
        merged = export_config(get_package('photoshop.selections-and-masks.m2'), 'windows', baseline)
        self.assertEqual(len(merged['profiles'][-1]['bindings']), 48)
        self.assertEqual(merged['profiles'][-1]['bindings'][0]['name'], 'Lasso tool')

    def test_ambiguous_app_match_rejected(self):
        baseline = export_config(self.package, 'macos')
        duplicate = copy.deepcopy(baseline['profiles'][-1])
        duplicate['id'] = 'another-profile'
        baseline['profiles'].append(duplicate)
        with self.assertRaisesRegex(ValueError, 'Multiple profiles'):
            export_config(self.package, 'macos', baseline)

    def test_unsupported_platform_and_address_rejected(self):
        with self.assertRaises(ValueError):
            export_config(get_package('solidworks.parts.m1'), 'macos')
        with self.assertRaises(ValueError):
            export_config(self.package, 'macos', address=17)

    def test_app_identity_and_address_override(self):
        cfg = export_config(self.package, 'windows', app_id='CustomPhotoshop.exe', address=7)
        p = cfg['profiles'][-1]
        self.assertEqual(p['apps'][0]['win'], 'CustomPhotoshop.exe')
        self.assertEqual({b['addr'] for b in p['bindings']}, {7})
        self.assertEqual(self.package['configs']['windows']['profiles'][-1]['bindings'][0]['addr'], 2)

    def test_pack_scopes_platform_and_contains_setup(self):
        p = export_pack(get_package('kicad.routing.m4'), 'windows')
        self.assertEqual(p['format'], 1)
        self.assertEqual(p['platforms'], ['windows'])
        self.assertEqual((p['id'], p['name'], p['theme'], p['status']), ('kicad-routing-m4', 'KiCad · Routing', 'Routing', 'draft'))
        self.assertEqual(p['apps'][0]['mac'], '')
        self.assertTrue(p['apps'][0]['win'])
        self.assertNotIn('addr', p['bindings'][0])
        self.assertIn('Assign Ctrl+Alt+F1 to “Route Single Track”', p['setup'])
        self.assertEqual(export_pack(get_package('kicad.routing.m4'), 'macos')['setup'][1], 'Assign ⌃⌥F1 to “Route Single Track”')
        self.assertNotIn('--app-id', p['description'])
        self.assertTrue(p['links'])
        self.assertEqual(len(p['tags']), len(set(p['tags'])))

    def test_pack_layers_are_short_and_every_use_follows(self):
        p = export_pack(get_package('ableton-live.arrangement.m4'), 'macos')
        self.assertEqual(p['layers'], ['Navigation', 'System'])
        text = json.dumps(p['bindings'])
        self.assertNotIn('ableton-live.arrangement.m4/', text)
        self.assertTrue({b.get('layer', '') for b in p['bindings']} <= {'', *p['layers']})

    def test_pack_leaves_out_defaults_and_general_packs_match_no_app(self):
        p = export_pack(get_package('general.audio-console.m5'), 'windows')
        self.assertEqual((p['apps'], p['name'], p['category']), ([], 'Audio Console', 'general'))
        self.assertTrue(all('addr' not in b and b.get('holdMs', 0) != 400 for b in p['bindings']))
        for b in p['bindings']:
            for t in b.get('triggers', []):
                self.assertNotIn('with', t)

    def test_cli_filter(self):
        result = subprocess.run([sys.executable, '-B', str(ROOT / 'query.py'), 'query', '--app', 'lightroom-classic', '--module', '5', '--json'], check=True, capture_output=True, text=True)
        rows = json.loads(result.stdout)
        self.assertEqual(len(rows), 5)
        self.assertTrue(all(r['app'] == 'lightroom-classic' and r['module'] == 5 for r in rows))

    def test_cli_export_does_not_overwrite(self):
        with tempfile.TemporaryDirectory(dir=ROOT) as directory:
            out = Path(directory) / 'export.json'
            args = [sys.executable, '-B', str(ROOT / 'query.py'), 'export', 'photoshop.retouching.m2', '--platform', 'macos', '--format', 'pack', '--out', str(out)]
            result = subprocess.run(args, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            original = out.read_bytes()
            result = subprocess.run(args, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(out.read_bytes(), original)


if __name__ == '__main__':
    unittest.main()
