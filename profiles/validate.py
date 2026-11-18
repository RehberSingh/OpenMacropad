#!/usr/bin/env python3
"""Validate every generated binding, index, action, layer and workflow reachability."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
EXPECTED = {
    1: ['key'] * 16,
    2: ['key'] * 12 + ['encoder'] * 4,
    3: ['key'] * 12 + ['pot'] * 4,
    4: ['key'] * 8 + ['fader'] + ['encoder'] * 4,
    5: ['fader'] * 3 + ['encoder'] * 4,
}
TRIGGERS = {'press', 'release', 'tap', 'hold', 'doubleTap', 'turnCw', 'turnCcw', 'pushTurnCw', 'pushTurnCcw'}
MODIFIERS = {'primary', 'ctrl', 'alt', 'shift', 'meta'}
KEYS = {'Enter', 'Escape', 'Tab', 'Space', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
        'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'}
KEYS.update('F' + str(n) for n in range(1, 21))


def action(a, layers):
    kind = a['type']
    # Deliberately small allowlist for this collection: no executable scripts, HTTP or file paths.
    assert kind in {'keys', 'layer', 'volume', 'mic', 'brightness', 'media', 'window', 'system', 'stopAll', 'open', 'text', 'midi'}, a
    if kind == 'keys':
        assert set(a['modifiers']) <= MODIFIERS
        assert len(a['modifiers']) == len(set(a['modifiers']))
        assert len(a['key']) == 1 or a['key'] in KEYS, a
    elif kind == 'layer':
        assert a['mode'] in {'hold', 'toggle', 'set', 'clear'}
        assert a['mode'] == 'clear' or a['name'] in layers
    elif kind in {'volume', 'mic', 'brightness'}:
        assert a['mode'] in {'change', 'set', 'toggleMute', 'mute', 'unmute'}
        assert -100 <= a['value'] <= 100
    elif kind == 'midi':
        assert 1 <= a['channel'] <= 16
        assert 0 <= a['number'] <= 127 and 0 <= a['value'] <= 127
        assert a['kind'] == 'cc'
    elif kind == 'open':
        assert a['target'].startswith('https://')
    elif kind == 'media':
        assert a['key'] in {'playPause', 'next', 'previous', 'mute', 'volumeUp', 'volumeDown'}


def validate_package(p):
    meta = p['metadata']
    module = meta['module']
    expected = EXPECTED[module]
    assert meta['status'] == 'draft' and not meta['applicationTested'] and not meta['hardwareTested']
    assert set(p['configs']) == set(meta['platforms'])
    assert len(meta['commandNames']) == 6 and len(set(meta['commandNames'])) == 6
    for platform, config in p['configs'].items():
        assert config['version'] == 1 and config['enabled'] is True
        assert len(config['layers']) == 2 and len(set(config['layers'])) == 2
        profiles = config['profiles']
        assert len({q['id'] for q in profiles}) == len(profiles)
        assert profiles[0]['id'] == 'default' and not profiles[0]['apps']
        profile = profiles[-1]
        if meta['app'] != 'general':
            assert profile['apps'][0]['mac' if platform == 'macos' else 'win']
            assert profile['apps'][0]['path'] == ''
        bindings = profile['bindings']
        assert len(bindings) == 3 * len(expected)
        seen = set()
        base_actions = []
        guide = p['controlGuide'][platform]
        assert len(guide) == len(bindings)
        reached_layers = set()
        for b in bindings:
            location = (b['addr'], b['control'], b['layer'])
            assert location not in seen, location
            seen.add(location)
            assert b['addr'] == module and b['kind'] == expected[b['control']]
            assert b['layer'] in ['', *config['layers']]
            assert b['holdMs'] == 400 and b['doubleTapMs'] == 250
            assert not b['acceleration']
            entry = next(g for g in guide if g['control'] == b['control'] and g['layer'] == b['layer'])
            if b['kind'] in {'pot', 'fader'}:
                assert not b['triggers'] and b['value']
                assert b['value']['type'] in {'volume', 'brightness', 'micVolume', 'zones', 'midiCc'}
                assert b['value'] == entry['value']
                if b['value']['type'] == 'zones':
                    used = set()
                    for z in b['value']['zones']:
                        assert 0 <= z['from'] <= z['to'] <= 127
                        positions = set(range(z['from'], z['to'] + 1))
                        assert not used & positions
                        used |= positions
                        for a in z['actions']:
                            action(a, config['layers'])
                continue
            assert b['value'] is None
            ons = [t['on'] for t in b['triggers']]
            assert len(set(ons)) == len(ons) and set(ons) <= TRIGGERS
            assert not ('press' in ons and 'tap' in ons)
            assert not ('press' in ons and ('doubleTap' in ons or 'hold' in ons))
            if b['kind'] == 'key':
                assert not any('Turn' in on or on.startswith('turn') for on in ons)
            else:
                assert {'turnCw', 'turnCcw', 'pushTurnCw', 'pushTurnCcw'} <= set(ons)
            for t in b['triggers']:
                assert t['on'] in entry['gestures'] and t['actions']
                assert t['repeat'] is None and t['with'] is None
                for a in t['actions']:
                    action(a, config['layers'])
                    if not b['layer']:
                        base_actions.append(a)
                        if a['type'] == 'layer' and a['mode'] in {'hold', 'toggle'}:
                            reached_layers.add(a['name'])
        assert reached_layers == set(config['layers']), (meta['id'], reached_layers)
        for layer in ['', *config['layers']]:
            assert {b['control'] for b in bindings if b['layer'] == layer} == set(range(len(expected)))
        # Each six-command theme must be usable on every module, including keyless M5.
        base_labels = {label for g in guide if not g['layer'] for label in g['gestures'].values()}
        assert set(meta['commandNames']) <= base_labels, (meta['id'], set(meta['commandNames']) - base_labels)
        assignments = p['shortcutAssignments'][platform]
        if meta['mode'] == 'custom-shortcuts':
            assert len(assignments) == 6
            assert {a['command'] for a in assignments} == set(meta['commandNames'])
            assert 'assign-app-shortcuts' in meta['setup']
        else:
            assert not assignments
    return sum(len(c['profiles'][-1]['bindings']) for c in p['configs'].values())


def main():
    data = json.loads((ROOT / 'catalog.json').read_text())
    rows = data['profiles']
    assert data['count'] == len(rows) == 1300
    assert len({r['id'] for r in rows}) == 1300
    assert [json.loads(line) for line in (ROOT / 'catalog.jsonl').read_text().splitlines()] == rows
    counts = Counter((r['app'], r['module']) for r in rows)
    assert len({r['app'] for r in rows if r['app'] != 'general'}) == 50
    assert all(n == (10 if app == 'general' else 5) for (app, _), n in counts.items())
    assert set(counts) == {(app, module) for app, _ in counts for module in range(1, 6)}
    actual = {p.relative_to(ROOT).as_posix() for p in (ROOT / 'library').rglob('*.json')}
    assert actual == {r['path'] for r in rows}
    total = variants = 0
    expected_index = []
    for r in rows:
        path = ROOT / r['path']
        assert hashlib.sha256(path.read_bytes()).hexdigest() == r['sha256'], path
        package = json.loads(path.read_text())
        assert package['metadata']['id'] == r['id']
        total += validate_package(package)
        variants += len(package['configs'])
        for platform, guide in package['controlGuide'].items():
            for entry in guide:
                expected_index.append(dict(profileId=r['id'], app=r['app'], theme=r['theme'], module=r['module'], platform=platform, **entry))
    actual_index = [json.loads(line) for line in (ROOT / 'bindings.jsonl').read_text().splitlines()]
    assert actual_index == expected_index
    report = {'profiles': len(rows), 'applications': 50, 'generalThemes': 10, 'platformVariants': variants,
              'bindingsAcrossVariants': total, 'modeCounts': dict(Counter(r['mode'] for r in rows)),
              'checks': ['counts', 'unique IDs', 'index parity', 'SHA-256', 'hardware control IDs/types',
                         'action allowlist', 'key names', 'gesture conflicts', 'layer reachability',
                         'six workflow commands reachable on every board', 'required custom assignments'],
              'applicationTested': False, 'hardwareTested': False}
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
