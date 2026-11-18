#!/usr/bin/env python3
"""Query profile metadata, inspect controls, or export one current-engine config."""
import argparse
import copy
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent


def catalog():
    return json.loads((ROOT / 'catalog.json').read_text())['profiles']


def get_package(ident):
    row = next((p for p in catalog() if p['id'] == ident), None)
    if not row:
        raise ValueError(f'Unknown profile: {ident}')
    return json.loads((ROOT / row['path']).read_text())


def query(args):
    rows = catalog()
    for attr in ['app', 'category', 'theme', 'module', 'mode', 'status']:
        value = getattr(args, attr)
        if value is not None:
            rows = [r for r in rows if r[attr] == value]
    if args.platform:
        rows = [r for r in rows if args.platform in r['platforms']]
    if args.search:
        terms = args.search.casefold().split()
        rows = [r for r in rows if all(t in json.dumps(r, ensure_ascii=False).casefold() for t in terms)]
    if args.no_app_setup:
        rows = [r for r in rows if 'assign-app-shortcuts' not in r['setup']]
    if args.json:
        print(json.dumps(rows, indent=2, ensure_ascii=False))
    else:
        for row in rows:
            print(f'{row["id"]}\t{row["mode"]}\t{",".join(row["platforms"])}')
        print(f'{len(rows)} profile(s)', file=sys.stderr)


def export_config(package, platform, baseline=None, app_id=None, address=None):
    if platform not in package['configs']:
        raise ValueError(f'No {platform} variant; available: {", ".join(package["configs"])}')
    incoming = copy.deepcopy(package['configs'][platform])
    profile = incoming['profiles'][-1]
    if app_id:
        if not profile['apps']:
            raise ValueError('--app-id is only valid for app-specific profiles')
        profile['apps'][0]['mac' if platform == 'macos' else 'win'] = app_id
    if address is not None:
        if not 1 <= address <= 16:
            raise ValueError('Address must be between 1 and 16')
        for b in profile['bindings']:
            b['addr'] = address
    if baseline is None:
        return incoming
    result = copy.deepcopy(baseline)
    if result.get('version') != 1 or not isinstance(result.get('profiles'), list):
        raise ValueError('Baseline must be a version 1 app configuration with a profiles array')
    key = 'mac' if platform == 'macos' else 'win'
    def matches(p):
        if profile['id'] == 'default':
            return p['id'] == 'default'
        refs = {a[key].casefold() for a in profile['apps'] if a.get(key)}
        return p['id'] == profile['id'] or any(a.get(key, '').casefold() in refs for a in p.get('apps', []))
    matches_ = [p for p in result['profiles'] if matches(p)]
    if len(matches_) > 1:
        raise ValueError('Multiple profiles match this app in the baseline. Resolve the ambiguity before merging.')
    if matches_:
        dest = matches_[0]
        addresses = {b['addr'] for b in profile['bindings']}
        dest['bindings'] = [b for b in dest.get('bindings', []) if b['addr'] not in addresses] + profile['bindings']
        dest['name'] = profile['name'] if not any(b['addr'] not in addresses for b in dest['bindings']) else dest['name']
    else:
        result['profiles'].append(profile)
    if not any(p['id'] == 'default' for p in result['profiles']):
        result['profiles'].insert(0, {'id': 'default', 'name': 'All apps', 'apps': [], 'titleContains': '', 'enabled': True, 'bindings': []})
    result['layers'] = list(dict.fromkeys(result.get('layers', []) + incoming['layers']))
    return result


# Binding and trigger fields the app fills in when a pack leaves them out
# (website/src-tauri/src/macros/config.rs defaults)
BINDING_DEFAULTS = {'layer': '', 'holdMs': 400, 'doubleTapMs': 250, 'acceleration': False, 'value': None, 'invert': False, 'takeover': 'pickup', 'triggers': []}
TRIGGER_DEFAULTS = {'overlap': 'queue', 'repeat': None, 'with': None}
MAC_KEYS = {'ctrl': '⌃', 'alt': '⌥', 'shift': '⇧', 'cmd': '⌘', 'meta': '⌘'}
SETUP_NOTES = {
    'review-analog-behavior': 'The {analog} are system controls, not app sliders: the first picks the layer (this workflow, Navigation, System); any others set system volume, display brightness and mic level.',
    'configure-midi-receiver': 'Set the app receiving MIDI to relative (two\'s complement) mode for the encoders, or their values jump.',
    'select-midi-output-on-windows': 'Choose a MIDI output port in Macro settings (loopMIDI makes one).',
}


def shortcut_label(shortcut, platform):
    """ctrl+alt+F1 as the system's shortcut editor shows it."""
    *mods, key = shortcut.split('+')
    key = key.upper() if len(key) == 1 else key
    if platform == 'macos':
        order = ['ctrl', 'alt', 'shift', 'cmd', 'meta']
        return ''.join(MAC_KEYS[m] for m in sorted(mods, key=order.index)) + key
    return '+'.join([m.capitalize() for m in mods] + [key])


def compact(bindings):
    """Leaves out what the app would fill in anyway, to keep packs small."""
    out = []
    for b in bindings:
        b = {k: v for k, v in b.items() if BINDING_DEFAULTS.get(k, object()) != v}
        if 'triggers' in b:
            b['triggers'] = [{k: v for k, v in t.items() if TRIGGER_DEFAULTS.get(k, object()) != v} for t in b['triggers']]
        out.append(b)
    return out


def rename(value, names):
    """Every string equal to a key of `names` replaced, all the way down."""
    if isinstance(value, dict):
        return {k: rename(v, names) for k, v in value.items()}
    if isinstance(value, list):
        return [rename(v, names) for v in value]
    return names.get(value, value) if isinstance(value, str) else value


def sentence_list(items):
    return items[0] if len(items) == 1 else ', '.join(items[:-1]) + ' and ' + items[-1]


def export_pack(package, platform, app_id=None, address=None):
    """The marketplace pack for one platform (website/src-tauri/resources/packs/README.md)."""
    config = export_config(package, platform, app_id=app_id, address=address)
    profile = config['profiles'][-1]
    meta = package['metadata']
    # Layers by what they are; namespacing them per profile only filled the layer bar
    names = {layer: layer.rsplit('/', 1)[-1].replace('-', ' ').capitalize() for layer in config['layers']}
    if len(set(names.values())) != len(names):
        names = {layer: layer for layer in config['layers']}
    bindings = compact(rename(copy.deepcopy(profile['bindings']), names))
    for b in bindings:
        b.pop('addr')
    # Each platform's pack matches the app only on that platform
    refs = copy.deepcopy(profile['apps'])
    for ref in refs:
        ref['win' if platform == 'macos' else 'mac'] = ''
    setup = []
    assignments = package['shortcutAssignments'][platform]
    if assignments:
        setup.append(f'Open {meta["setupEditor"]}. These shortcuts are not the app\'s defaults:')
        setup += [f'Assign {shortcut_label(a["shortcut"], platform)} to “{a["command"]}”' for a in assignments]
    kinds = {b['kind'] for b in bindings if b['kind'] in ('pot', 'fader')}
    analog = sentence_list(sorted(k + 's' for k in kinds)) if kinds else 'analog controls'
    setup += [SETUP_NOTES[s].format(analog=analog) for s in meta['setup'] if s in SETUP_NOTES]
    general = not refs
    mode = {'native-shortcuts': 'Uses the app\'s own shortcuts.', 'custom-shortcuts': 'Uses shortcuts you assign in the app first (see below).',
            'native-actions': 'Uses system actions, so it works in any app.'}.get(meta['mode'], '')
    # Notes about the command-line exporter mean nothing in the app
    notes = ' '.join(s for s in re.split(r'(?<=[.!?])\s+', meta['notes']) if not re.search(r'(^|\s)--[a-z]', s))
    description = [p for p in [notes, mode] if p]
    commands = meta.get('commandNames') or []
    return {
        'format': 1,
        'id': meta['id'].replace('.', '-'),
        'name': meta['themeName'] if general else f'{meta["appName"]} · {meta["themeName"]}',
        'version': '0.1.0',
        'author': 'OpenMacropad',
        'summary': sentence_list(commands) + '.' if commands else '',
        'description': '\n\n'.join(description),
        'category': meta['category'],
        'tags': list(dict.fromkeys([t for t in meta['tags'] if not t.startswith('macropad-')] + [meta['mode']])),
        'macropad': address or meta['module'],
        'apps': refs,
        'platforms': [platform],
        'theme': meta['themeName'],
        'status': meta['status'],
        'setup': setup,
        'links': meta['sources'],
        'layers': [names[layer] for layer in config['layers']],
        'bindings': bindings,
    }


def export_all(out, replace=False):
    """Every profile's pack for every platform it has, as OUT/<id>.<platform>.json."""
    out.mkdir(parents=True, exist_ok=True)
    count = 0
    for row in catalog():
        package = json.loads((ROOT / row['path']).read_text())
        for platform in package['configs']:
            pack = export_pack(package, platform)
            path = out / f'{pack["id"]}.{platform}.json'
            text = json.dumps(pack, ensure_ascii=False, separators=(',', ':')) + '\n'
            if path.exists() and not replace and path.read_text() != text:
                raise ValueError(f'{path} exists and differs; pass --replace to write over the packs there')
            path.write_text(text)
            count += 1
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    q = sub.add_parser('query', help='AND filters; exact slugs except --search')
    for field in ['app', 'category', 'theme', 'mode', 'status', 'search']:
        q.add_argument('--' + field)
    q.add_argument('--module', type=int, choices=range(1, 6))
    q.add_argument('--platform', choices=['windows', 'macos'])
    q.add_argument('--no-app-setup', action='store_true', help='Exclude custom-shortcut assignment profiles')
    q.add_argument('--json', action='store_true')
    s = sub.add_parser('show', help='Show metadata, required assignments and control guide')
    s.add_argument('id')
    s.add_argument('--platform', choices=['windows', 'macos'])
    e = sub.add_parser('export', help='Write an importable current-engine config; never edits the running app')
    e.add_argument('id')
    e.add_argument('--platform', choices=['windows', 'macos'], required=True)
    e.add_argument('--out', type=Path, help='New JSON file, defaults to profiles/exports/ID.PLATFORM.json')
    e.add_argument('--base', type=Path, help='Existing exported config to preserve; replaces bindings at the selected module address in its matching app profile')
    e.add_argument('--app-id', help='Installed bundle ID on macOS / executable filename on Windows')
    e.add_argument('--address', type=int, help='Remap to an actual module bus address, 1–16')
    e.add_argument('--format', choices=['config', 'pack'], default='config', help='Whole setup or the new marketplace pack format')
    a = sub.add_parser('export-all', help='Write every profile as marketplace packs, one per platform')
    a.add_argument('--out', type=Path, required=True, help='Folder, e.g. website/src-tauri/resources/packs')
    a.add_argument('--replace', action='store_true', help='Write over packs already there')
    args = parser.parse_args()
    try:
        if args.command == 'query':
            query(args)
            return
        if args.command == 'export-all':
            print(f'{export_all(args.out, args.replace)} packs in {args.out.resolve()}')
            print('Drafts: check them with `cargo test bundled_packs_are_valid` and `npm test` in website/.', file=sys.stderr)
            return
        package = get_package(args.id)
        if args.command == 'show':
            if args.platform and args.platform not in package['configs']:
                raise ValueError('Platform not available for this profile')
            result = {'metadata': package['metadata'], 'shortcutAssignments': package['shortcutAssignments'], 'controlGuide': package['controlGuide']}
            if args.platform:
                result['shortcutAssignments'] = result['shortcutAssignments'][args.platform]
                result['controlGuide'] = result['controlGuide'][args.platform]
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return
        baseline = json.loads(args.base.read_text()) if args.base else None
        if args.format == 'pack' and args.base:
            raise ValueError('--base only applies to configuration export; the app installs packs itself')
        result = export_pack(package, args.platform, args.app_id, args.address) if args.format == 'pack' else export_config(package, args.platform, baseline, args.app_id, args.address)
        out = args.out or ROOT / 'exports' / f'{args.id}.{args.platform}.{args.format}.json'
        if out.exists():
            raise ValueError(f'Output exists; choose a new path: {out}')
        out.parent.mkdir(parents=True, exist_ok=True)
        with out.open('x') as file:
            file.write(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
        print(out.resolve())
        print('Draft: inspect control guide and setup before importing.', file=sys.stderr)
        if args.format == 'config':
            print('Configuration import replaces the app setup; use --base to preserve an exported setup.', file=sys.stderr)
        if package['metadata']['mode'] == 'custom-shortcuts':
            print('Assign the supplied shortcuts inside the target application first. These are NOT default shortcuts.', file=sys.stderr)
    except (ValueError, OSError, KeyError) as error:
        parser.exit(2, f'Error: {error}\n')


if __name__ == '__main__':
    main()
