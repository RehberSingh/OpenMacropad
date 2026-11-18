#!/usr/bin/env python3
"""Deterministically build the standalone profile library; stdlib only."""
import copy
import hashlib
import json
from pathlib import Path
import re

from catalog_source import APPS

ROOT = Path(__file__).resolve().parent
LAYOUTS = {
    1: [('key', 4)] * 4,
    2: [('encoder', 4), ('key', 4), ('key', 4), ('key', 4)],
    3: [('key', 4), ('key', 4), ('key', 4), ('pot', 4)],
    4: [('encoder', 4), ('key', 4), ('key', 4), ('fader', 1)],
    5: [('encoder', 4), ('fader', 1), ('fader', 1), ('fader', 1)],
}
PRESETS = ['keys16', 'keys12_enc4', 'keys12_pot4', 'keys8_fader1_enc4', 'enc4_fader3']


def slug(text):
    return re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Packages are generated data; query.py show pretty-prints them on demand.
    opts = {'separators': (',', ':')} if 'library' in path.parts else {'indent': 2}
    path.write_text(json.dumps(value, ensure_ascii=False, **opts) + '\n')


def key(chord):
    parts = [s.strip() for s in chord.split('+')]
    return {'type': 'keys', 'modifiers': parts[:-1], 'key': parts[-1]}


def command(label, action, **extra):
    return {'label': label, 'actions': [action], **extra}


def k(label, chord):
    return command(label, key(chord))


NAV = [k('Move left in focused control', 'ArrowLeft'), k('Move right in focused control', 'ArrowRight'),
       k('Move up in focused control', 'ArrowUp'), k('Move down in focused control', 'ArrowDown'),
       k('Previous focus target', 'shift+Tab'), k('Next focus target', 'Tab'),
       k('Page up', 'PageUp'), k('Page down', 'PageDown'),
       k('Cancel / Escape', 'Escape'), k('Confirm / Enter', 'Enter'),
       k('Home in focused control', 'Home'), k('End in focused control', 'End'),
       k('Extend selection left', 'shift+ArrowLeft'), k('Extend selection right', 'shift+ArrowRight'),
       k('Extend selection up', 'shift+ArrowUp'), k('Extend selection down', 'shift+ArrowDown')]


def level(label, type_, mode, value=0):
    return command(label, {'type': type_, 'mode': mode, 'value': value})


UTILITY = [
    level('System volume down', 'volume', 'change', -3), level('System volume up', 'volume', 'change', 3),
    level('System mute toggle', 'volume', 'toggleMute'), level('Microphone mute toggle', 'mic', 'toggleMute'),
    command('Media play/pause', {'type': 'media', 'key': 'playPause'}),
    command('Media next track', {'type': 'media', 'key': 'next'}),
    command('Media previous track', {'type': 'media', 'key': 'previous'}),
    level('Brightness down', 'brightness', 'change', -5), level('Brightness up', 'brightness', 'change', 5),
    command('Window left half', {'type': 'window', 'op': 'leftHalf', 'frame': None}),
    command('Window right half', {'type': 'window', 'op': 'rightHalf', 'frame': None}),
    command('Window maximize', {'type': 'window', 'op': 'maximize', 'frame': None}),
    command('Window restore', {'type': 'window', 'op': 'restore', 'frame': None}),
    command('Window next display', {'type': 'window', 'op': 'nextDisplay', 'frame': None}),
    command('Stop running macros', {'type': 'stopAll'}),
]


def controls(module):
    rows = LAYOUTS[module]
    cells = [(kind, row, col) for row, (kind, count) in enumerate(rows) for col in range(count)]
    order = {'key': 0, 'pot': 1, 'fader': 1, 'encoder': 2}
    cells.sort(key=lambda c: (order[c[0]], c[1], c[2]))
    counts = {}
    out = []
    for ident, (kind, row, col) in enumerate(cells):
        counts[kind] = counts.get(kind, 0) + 1
        label = {'key': 'K', 'pot': 'P', 'fader': 'F', 'encoder': 'E'}[kind] + str(counts[kind])
        out.append(dict(control=ident, kind=kind, label=label, row=row, column=col))
    return out


def trigger(on, entry, overlap='queue'):
    return dict(on=on, actions=copy.deepcopy(entry['actions']), overlap=overlap, repeat=None, with_=None)


def trig(on, entry, overlap='queue'):
    t = trigger(on, entry, overlap)
    t['with'] = t.pop('with_')
    return t


def binding(module, control, layer, name):
    return dict(addr=module, control=control['control'], kind=control['kind'], layer=layer,
                name=name, triggers=[], holdMs=400, doubleTapMs=250,
                acceleration=False, value=None, invert=False, takeover='pickup')


def layer_action(label, mode, name=''):
    return command(label, {'type': 'layer', 'mode': mode, 'name': name})


def theme_commands(app, theme, platform):
    _, ids = theme
    if app['mode'] == 'native-shortcuts':
        return [k(app['commands'][ident]['label'], app['commands'][ident][platform]) for ident in ids]
    # Stable across all five themes: one command always receives the same chord.
    unique = list(dict.fromkeys(c for _, cs in app['themes'] for c in cs))
    result = []
    for label in ids:
        i = unique.index(label)
        # Six modifier banks, twelve function keys each. No F21+ on macOS.
        mods = ['ctrl+alt+shift', 'ctrl+alt', 'alt+shift', 'ctrl+shift', 'primary+alt+shift', 'primary+alt'][i // 12]
        chord = f'{mods}+F{i % 12 + 1}'
        result.append(command(label, key(chord), requiresAssignment=True, chord=chord))
    return result


def dial_pairs(app, theme, entries):
    """Only substitute a real thematic pair when both directions are present."""
    pairs = [(NAV[1], NAV[0]), (NAV[3], NAV[2]), (NAV[7], NAV[6]), (NAV[5], NAV[4])]
    ids = theme[1]
    candidates = [('large', 'small'), ('next', 'prev'), ('up', 'down'), ('zoom', 'unzoom'),
                  ('nextsheet', 'prevsheet'), ('shortf', 'shortb'), ('longf', 'longb'),
                  ('octup', 'octdown'), ('sublate', 'subearly'), ('audiolate', 'audioearly')]
    chosen = []
    if app['mode'] == 'native-shortcuts':
        for plus, minus in candidates:
            if plus in ids and minus in ids:
                chosen.append((entries[ids.index(plus)], entries[ids.index(minus)]))
    else:
        # Only explicit matched navigation/size pairs, never arbitrary destructive operations.
        known = [('Next Image', 'Previous Image'), ('Next Frame', 'Previous Frame'),
                 ('Next Keyframe', 'Previous Keyframe'), ('Zoom In', 'Zoom Out'),
                 ('Increase Brush Size', 'Decrease Brush Size'), ('Go to Next Keyframe', 'Go to Previous Keyframe')]
        for plus, minus in known:
            if plus in ids and minus in ids:
                chosen.append((entries[ids.index(plus)], entries[ids.index(minus)]))
    return (chosen + pairs)[:4]


def make_bindings(module, namespace, entries, pairs, midi=False):
    cs = controls(module)
    layers = [namespace + '/navigation', namespace + '/system']
    result, guide = [], []
    keys = [c for c in cs if c['kind'] == 'key']
    for layer in ['', *layers]:
        bank = entries + NAV if not layer else NAV if layer == layers[0] else UTILITY + NAV
        for index, control in enumerate(keys):
            selector = index >= len(keys) - 2
            if selector:
                # Press/release lifetime belongs to the engine's Layer::Hold action.
                nav = index == len(keys) - 1
                target = layers[0] if nav else layers[1]
                title = 'Navigation' if nav else 'System'
                b = binding(module, control, layer, f'Hold: {title.lower()} layer; release: return')
                b['triggers'] = [trig('press', layer_action(title + ' while held', 'hold', target))]
                labels = {'press': title + ' layer while held', 'release': 'Automatic release of held layer'}
            else:
                entry = bank[index]
                b = binding(module, control, layer, entry['label'])
                b['triggers'] = [trig('press', entry)]
                labels = {'press': entry['label']}
            result.append(b)
            guide.append(dict(**control, layer=layer, name=b['name'], gestures=labels))
        for index, control in enumerate(c for c in cs if c['kind'] == 'encoder'):
            pair = pairs[index] if not layer else [(NAV[1], NAV[0]), (NAV[3], NAV[2]), (NAV[7], NAV[6]), (NAV[5], NAV[4])][index]
            if layer == layers[1]:
                pair = [(UTILITY[1], UTILITY[0]), (UTILITY[8], UTILITY[7]),
                        (UTILITY[5], UTILITY[6]), (NAV[5], NAV[4])][index]
            cw, ccw = pair
            # Pushed turns are explicit selection/navigation, never advertised as fine app parameters.
            fine = [(NAV[13], NAV[12]), (NAV[15], NAV[14]), (NAV[11], NAV[10]),
                    (level('Volume +1%', 'volume', 'change', 1), level('Volume -1%', 'volume', 'change', -1))][index]
            b = binding(module, control, layer, f'{cw["label"]} / {ccw["label"]}')
            b['triggers'] = [trig('turnCw', cw), trig('turnCcw', ccw),
                             trig('pushTurnCw', fine[0]), trig('pushTurnCcw', fine[1])]
            labels = {'turnCw': cw['label'], 'turnCcw': ccw['label'],
                      'pushTurnCw': fine[0]['label'], 'pushTurnCcw': fine[1]['label']}
            if index < 3:
                a, other = bank[index * 2:index * 2 + 2]
                b['triggers'] += [trig('tap', a), trig('doubleTap', other)]
                labels.update(tap=a['label'], doubleTap=other['label'])
            else:
                # A plain E4 click changes navigation; a long hold toggles system controls.
                a = layer_action('Toggle navigation layer', 'toggle', layers[0])
                other = layer_action('Toggle system layer', 'toggle', layers[1])
                b['triggers'] += [trig('tap', a), trig('hold', other)]
                labels.update(tap=a['label'], hold=other['label'])
            result.append(b)
            guide.append(dict(**control, layer=layer, name=b['name'], gestures=labels))
    for index, control in enumerate(c for c in cs if c['kind'] in ('pot', 'fader')):
        b = binding(module, control, '', '')
        if midi:
            b['name'] = f'MIDI CC {20 + index} (channel {module})'
            b['value'] = dict(type='midiCc', channel=module, cc=20 + index)
        elif index == 0:
            b['name'] = 'Layer selector: workflow / navigation / system'
            b['value'] = {'type': 'zones', 'zones': [
                {'from': 0, 'to': 39, 'actions': layer_action('', 'clear')['actions']},
                {'from': 44, 'to': 83, 'actions': layer_action('', 'set', layers[0])['actions']},
                {'from': 88, 'to': 127, 'actions': layer_action('', 'set', layers[1])['actions']},
            ]}
        else:
            # Explicit system utility fallback; no imaginary Lightroom/Photoshop parameter.
            target, title = [('volume', 'System volume'), ('brightness', 'Display brightness'),
                             ('micVolume', 'Microphone level')][index - 1]
            b['name'], b['value'] = title, {'type': target}
        # Same analog binding on each layer prevents zone-state resets on every movement.
        for layer in ['', *layers]:
            clone = copy.deepcopy(b)
            clone['layer'] = layer
            result.append(clone)
            guide.append(dict(**control, layer=layer, name=b['name'], value=b['value'], gestures={}))
    return layers, result, guide


GENERAL = [
    ('Everyday Editing', [k('Copy', 'primary+c'), k('Paste', 'primary+v'), k('Cut', 'primary+x'), k('Undo', 'primary+z'), k('Select all', 'primary+a'), k('Find', 'primary+f')]),
    ('Window Management', [command(label, {'type': 'window', 'op': op, 'frame': None}) for label, op in [('Left half', 'leftHalf'), ('Right half', 'rightHalf'), ('Maximize', 'maximize'), ('Restore', 'restore'), ('Next display', 'nextDisplay'), ('Center', 'center')]]),
    ('Media Playback', [command(label, {'type': 'media', 'key': action}) for label, action in [('Play/pause', 'playPause'), ('Next track', 'next'), ('Previous track', 'previous'), ('Mute', 'mute'), ('Volume up', 'volumeUp'), ('Volume down', 'volumeDown')]]),
    ('Audio Console', [*UTILITY[:4], level('Microphone level up', 'mic', 'change', 3), level('Microphone level down', 'mic', 'change', -3)]),
    ('Web Launchpad', [command(label, {'type': 'open', 'target': url}) for label, url in [('Wikipedia', 'https://www.wikipedia.org/'), ('GitHub', 'https://github.com/'), ('YouTube', 'https://www.youtube.com/'), ('OpenStreetMap', 'https://www.openstreetmap.org/'), ('MDN', 'https://developer.mozilla.org/'), ('Internet Archive', 'https://archive.org/')]]),
    ('Reading and Scrolling', [k('Page down', 'PageDown'), k('Page up', 'PageUp'), k('Home', 'Home'), k('End', 'End'), k('Find', 'primary+f'), k('Escape', 'Escape')]),
    ('Writing Snippets', [command(label, {'type': 'text', 'text': text, 'paste': True}) for label, text in [('Meeting notes', 'Meeting notes\nDate: \nAttendees: \nDecisions: \nNext steps: \n'), ('Task brief', 'Goal: \nScope: \nAcceptance criteria: \n'), ('Bug report', 'Expected: \nActual: \nSteps to reproduce: \n'), ('Daily review', 'Completed: \nIn progress: \nBlocked: \n'), ('Follow-up', 'Following up on our discussion. The next steps are:\n'), ('Decision record', 'Decision: \nContext: \nAlternatives: \nConsequences: \n')]]),
    ('Presentation Navigation', [k('Next', 'ArrowRight'), k('Previous', 'ArrowLeft'), k('First', 'Home'), k('Last', 'End'), k('Exit', 'Escape'), level('Microphone mute', 'mic', 'toggleMute')]),
    ('Focus and Display', [command(label, {'type': 'system', 'op': op}) for label, op in [('Show desktop', 'showDesktop'), ('Task overview', 'missionControl'), ('Toggle keep awake', 'keepAwake'), ('Toggle dark mode', 'darkMode')]] + [UTILITY[7], UTILITY[8]]),
    ('MIDI Control', [command(f'MIDI CC {number} = {value}', {'type': 'midi', 'kind': 'cc', 'channel': 1, 'number': number, 'value': value}) for number, value in [(64, 127), (64, 0), (65, 127), (65, 0), (66, 127), (66, 0)]]),
]


def build_package(app, theme, module, general_entries=None):
    title = theme[0]
    ident = f'{app["slug"]}.{slug(title)}.m{module}'
    configs, guides, assignments = {}, {}, {}
    for platform in app['platforms']:
        entries = copy.deepcopy(general_entries) if general_entries is not None else theme_commands(app, theme, platform)
        pairs = dial_pairs(app, theme, entries) if general_entries is None else [(NAV[1], NAV[0]), (NAV[3], NAV[2]), (NAV[7], NAV[6]), (NAV[5], NAV[4])]
        layers, bindings, guide = make_bindings(module, ident, entries, pairs, title == 'MIDI Control')
        if title == 'MIDI Control':
            for b in bindings:
                for t in b['triggers']:
                    for a in t['actions']:
                        if a['type'] == 'midi':
                            a['channel'] = module
            # CC encoder values are explicit relative MIDI messages; receiver must be configured.
            for b in bindings:
                if b['kind'] == 'encoder' and not b['layer']:
                    enc_index = next(i for i, c in enumerate(c for c in controls(module) if c['kind'] == 'encoder') if c['control'] == b['control'])
                    for t in b['triggers']:
                        if t['on'] in ('turnCw', 'turnCcw', 'pushTurnCw', 'pushTurnCcw'):
                            cc = 30 + enc_index + (4 if t['on'].startswith('push') else 0)
                            value = 1 if t['on'].endswith('Cw') else 127
                            t['actions'] = [{'type': 'midi', 'kind': 'cc', 'channel': module, 'number': cc, 'value': value}]
                            g = next(g for g in guide if g['control'] == b['control'] and not g['layer'])
                            g['gestures'][t['on']] = f'Relative MIDI CC {cc}, value {value}, channel {module}'
                    b['name'] = f'Relative MIDI CC {30 + enc_index}'
        general = app['slug'] == 'general'
        ref = {'name': app['name'], 'mac': app['mac'], 'win': app['win'], 'path': ''}
        if app['slug'] == 'kicad' and title == 'Schematic Capture':
            ref['win'] = 'eeschema.exe'
        profile = {'id': 'default' if general else ident, 'name': f'{app["name"]} — {title} — M{module}',
                   'apps': [] if general else [ref], 'titleContains': '', 'enabled': True, 'bindings': bindings}
        default = {'id': 'default', 'name': 'All apps', 'apps': [], 'titleContains': '', 'enabled': True, 'bindings': []}
        configs[platform] = {'version': 1, 'enabled': True, 'packs': [], 'profiles': [profile] if general else [default, profile],
                             'layers': layers, 'settings': {'closeToTray': True, 'midiPassthrough': False, 'midiOutPort': '',
                             'hud': {'enabled': True, 'actions': True, 'position': 'auto'}}}
        guides[platform] = guide
        assignments[platform] = [{'command': e['label'], 'shortcut': e['chord']} for e in entries if e.get('requiresAssignment')]
    analog = any(c['kind'] in ('pot', 'fader') for c in controls(module))
    setup = []
    if app['mode'] == 'custom-shortcuts':
        setup.append('assign-app-shortcuts')
    if analog:
        setup.append('review-analog-behavior')
    if title == 'MIDI Control':
        setup += ['configure-midi-receiver', 'select-midi-output-on-windows']
    metadata = dict(id=ident, name=f'{app["name"]} / {title} / Macropad {module}', app=app['slug'],
                    appName=app['name'], category=app['category'], theme=slug(title), themeName=title,
                    module=module, preset=PRESETS[module - 1], platforms=app['platforms'],
                    mode=app['mode'], status='draft', applicationTested=False, hardwareTested=False,
                    setup=setup, setupEditor=app.get('editor', ''), notes=app.get('notes', ''),
                    sources=[app['source']] if app.get('source') else [],
                    verification='Schema/structure checked; command availability, shortcuts and app matching require local verification.',
                    analogPolicy='midi-cc' if title == 'MIDI Control' else 'layer-zones-and-system-utilities' if analog else 'none',
                    tags=[app['category'], app['slug'], slug(title), f'macropad-{module}', app['mode']],
                    physicalControls=controls(module), commandNames=[e['label'] for e in entries],
                    limitations=[
                        'No direct application slider integration or application-state feedback.',
                        'All app commands require the appropriate foreground application/editor context.',
                        'Unassigned gestures do nothing; press/tap/hold/doubleTap are not independent simultaneous slots.',
                        'Analog layer selectors use global set/clear; changing them clears other active layers.',
                        'Analog volume/brightness/mic controls are system utilities, not application parameters. Pickup requires an engine version implementing takeover.',
                        'Profiles are drafts; a linked reference is not proof that each command was verified in that release.',
                    ])
    return {'packageVersion': 1, 'metadata': metadata, 'shortcutAssignments': assignments,
            'controlGuide': guides, 'configs': configs}


def generate():
    assert len(APPS) == 50, len(APPS)
    assert len({a['slug'] for a in APPS}) == 50
    library = []
    for app in sorted(APPS, key=lambda a: a['slug']):
        assert len(app['themes']) == 5
        for theme in app['themes']:
            assert len(theme[1]) == 6 and len(set(theme[1])) == 6, (app['slug'], theme)
            for module in range(1, 6):
                library.append(build_package(app, theme, module))
    general = dict(slug='general', name='General', category='general', mode='native-actions',
                   win='', mac='', platforms=['windows', 'macos'], source='',
                   notes='General profiles are foreground-agnostic. Context-sensitive text/navigation shortcuts still require the correct focused control.')
    for title, entries in GENERAL:
        for module in range(1, 6):
            library.append(build_package(general, (title, []), module, entries))
    catalog = []
    with (ROOT / 'bindings.jsonl').open('w') as binding_file:
        for package in sorted(library, key=lambda p: p['metadata']['id']):
            meta = package['metadata']
            relative = f'library/{meta["category"]}/{meta["app"]}/{meta["theme"]}/m{meta["module"]}.json'
            dump(ROOT / relative, package)
            row = dict(meta, path=relative, sha256=hashlib.sha256((ROOT / relative).read_bytes()).hexdigest())
            row.pop('physicalControls')
            row.pop('limitations')
            catalog.append(row)
            for platform, guide in package['controlGuide'].items():
                for control in guide:
                    binding_file.write(json.dumps(dict(profileId=meta['id'], app=meta['app'], theme=meta['theme'],
                                                       module=meta['module'], platform=platform, **control), ensure_ascii=False) + '\n')
    dump(ROOT / 'catalog.json', {'schemaVersion': 1, 'count': len(catalog), 'profiles': catalog})
    (ROOT / 'catalog.jsonl').write_text(''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in catalog))
    dump(ROOT / 'apps.json', [{'id': a['slug'], 'name': a['name'], 'category': a['category'], 'mode': a['mode'],
                             'platforms': a['platforms'], 'themes': [t[0] for t in a['themes']],
                             'source': a['source'], 'setupEditor': a['editor'], 'notes': a['notes']} for a in APPS])
    print(f'Generated {len(catalog)} packages for 50 applications + 10 general themes.')


if __name__ == '__main__':
    generate()
