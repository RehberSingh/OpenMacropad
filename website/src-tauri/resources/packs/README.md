# Marketplace packs

A pack is ready-made macros for one Macropad, either for any app (a general
pack) or for named apps. Each pack is one JSON file in this folder; the app
ships every `*.json` here and lists it in the Macros panel's **Marketplace**
view. Users can also import a pack file there.

The files here are built, not edited: each workflow is written once in
`website/scripts/packs/` (one module per kind of app, with the building
blocks in `src/device/macros/pack-kit.js`, which the demo macros use too),
for each Macropad it suits, and comes out as a file per Macropad, or one per
system where the shortcuts differ by more than Cmd and Ctrl. After changing a
workflow, build and check:

```sh
cd website && npm run packs                                   # writes this folder, removes packs no longer built
cd website/src-tauri && cargo test bundled_packs_are_valid   # the JSON shape, every action
cd website && npm test                                        # fits its Macropad, built and tidy, more than shortcuts
```

The bundled packs are a few workflows done well rather than every app: each
uses the app's default shortcuts where it has them, and shows something a row
of shortcut keys can't (holds and double taps, combos, sequences, toggles and
cycles, per-app levels, zones, MIDI). `npm test` holds every pack to at least
a third of its controls doing more than one shortcut.

A folder of packs not yet in the app can be checked, and its listing timed, with
`PACKS_DIR=/path/to/folder cargo test --release packs_in_dir -- --ignored --nocapture`.

The Marketplace lists packs without their bindings and reads one in full when
it is opened, so even thousands of packs (imported ones) list in well under a
second.

## The file

```json
{
  "format": 1,
  "id": "figma-essentials",
  "name": "Figma essentials",
  "version": "1.0.0",
  "author": "OpenMacropad",
  "summary": "Tools, grouping and zoom on twelve keys; the pots set opacity and zoom.",
  "description": "A longer description. Plain text, blank lines between paragraphs.",
  "category": "Design",
  "tags": ["design", "ui"],
  "macropad": 3,
  "apps": [{ "name": "Figma", "mac": "com.figma.Desktop", "win": "Figma.exe" }],
  "layers": [],
  "bindings": [ ... ]
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `format` | yes | Always `1`. |
| `id` | yes | 2–64 lowercase letters, digits and dashes. Stays the same in every version: the app tells installs and updates apart by it. |
| `name` | yes | Shown on the card. |
| `version` | yes | e.g. `"1.0.0"`. A higher one offers an update to people who installed an older one. |
| `author`, `summary`, `description`, `category`, `tags` | no | `summary` is one line on the card; `description` is shown on the pack's page. Categories in use: General, Productivity, Design, Development, Video, Audio, Streaming, Meetings. |
| `macropad` | yes | Which Macropad, 1–16 (see the layouts below). Every binding is on it. |
| `apps` | no | The apps it is for. Leave it out (or `[]`) for a general pack. Each app has a `name` and its macOS bundle ID (`mac`) and/or Windows program file (`win`); give both so it works on both systems. |
| `platforms` | no | `["macos"]`, `["windows"]`, or both; leave it out for both. The Marketplace only lists packs for the system it runs on. A Mac and a Windows variant may share one `id`. |
| `theme` | no | The workflow within its app (e.g. `"Arrangement"`), or a general theme. The Marketplace shows an app's packs by theme, each with the Macropads it comes for, so give every Macropad variant of a workflow the same `theme`. Without it, the `name` is used. |
| `status` | no | `"draft"` until it has been tried in the app and on a Macropad: the card says Draft. |
| `setup` | no | What to do in the app first, one step per string, e.g. `"In Edit > Keyboard Shortcuts, assign ⌥⌘1 to Split"`. Shown as a numbered list above Install. |
| `links` | no | URLs its shortcuts come from (the app's documentation). |
| `layers` | no | Layer names the bindings use besides the base layer. Keep them short: they show in the layer bar. |
| `bindings` | yes | One per control (per layer), as below. |

The card shows `theme` (or `name`) under the app's name, so `name` need not
repeat the app, the Macropad or the system: the Marketplace shows those itself.

Installing puts a general pack in **All apps**, and an app pack in that app's
profile (made if there is none). Where the user already has a macro on a
control, they choose to replace it or keep theirs.

## Layouts: control IDs

Controls are numbered keys first, then pots or faders, then encoders, each
group left to right and top to bottom (as seen from the front).

| Macropad | Rows, top to bottom | Keys | Pots / faders | Encoders |
| --- | --- | --- | --- | --- |
| 1 | 4 rows of keys | 0–15 | – | – |
| 2 | encoders, 3 rows of keys | 0–11 | – | 12–15 |
| 3 | 3 rows of keys, pots | 0–11 | pots 12–15 | – |
| 4 | encoders, 2 rows of keys, fader | 0–7 | fader 8 | 9–12 |
| 5 | encoders, 3 faders | – | faders 0–2 | 3–6 |

An encoder's push uses the same control ID as its turns.

## Bindings

The same shape the app saves in `macros.json`
(`src-tauri/src/macros/config.rs`, `Binding`), without `addr`:

```json
{
  "control": 0,
  "kind": "key",
  "name": "Frame tool",
  "layer": "",
  "holdMs": 400,
  "doubleTapMs": 250,
  "triggers": [
    { "on": "press", "actions": [{ "type": "keys", "modifiers": [], "key": "f" }] },
    { "on": "hold", "actions": [{ "type": "keys", "modifiers": ["shift"], "key": "f" }] }
  ]
}
```

- `kind` must match the layout: `key`, `encoder`, `pot` or `fader`.
- `name` is optional but recommended: it is what the card and the model show.
- Keys and encoders have `triggers`; pots and faders have a `value` instead.
- `layer`, `holdMs`, `doubleTapMs` and `overlap` are optional.

### Triggers

`on` is one of `press`, `release`, `hold`, `doubleTap` (keys and an encoder's
push), `turnCw`, `turnCcw`, `pushTurnCw`, `pushTurnCcw` (encoders). Optional:
`"overlap"`: `queue` (default), `restart`, `ignore` or `parallel`; on `press`,
`"repeat": { "delayMs": 400, "intervalMs": 80 }` to repeat while held; and on
`press`, `"with": { "addr": 2, "control": 0 }` for a combo: it runs when this
control is pressed while that one (on the pack's own Macropad) is held, and
neither does its own thing.

How they combine (the app handles this, but it shapes good packs):

- With a `hold` or `doubleTap` on the same control, `press` waits for the
  release (a short press), and can't repeat while held.
- `press` with `release` (push to talk) runs on the way down and up; don't add
  `hold` or `doubleTap` to such a control.
- An encoder's `turnCw`/`turnCcw` run once per click; for a level, use
  `"mode": "change"` steps (see the dial example below).

### Pot or fader

```json
{ "control": 8, "kind": "fader", "name": "Volume", "value": { "type": "volume" }, "invert": false, "takeover": "pickup" }
```

`value.type`: `volume`, `micVolume`, `appVolume` (with `"app"`, empty fields
for the app in front), `brightness`, `midiCc` (`"channel"` 1–16, `"cc"`
0–127) or `zones` (`"zones": [{ "from": 0, "to": 63, "actions": [...] }]`,
positions 0–127). `takeover`: `pickup` (default), `scale` or `jump`.

### Actions

Every action is an object with a `type`. Modifiers are `primary` (Cmd on a
Mac, Ctrl on Windows: use this for shortcuts that differ only by that key),
`ctrl`, `alt`, `shift`, `meta`. Key names: letters and digits as themselves,
`F1`–`F20`, `Enter`, `Escape`, `Tab`, `Space`, `Backspace`, `Delete`,
`ArrowUp`/`Down`/`Left`/`Right`, `Home`, `End`, `PageUp`, `PageDown`, and
symbols such as `[`, `]`, `/`, `` ` ``, `=`, `-`.

| `type` | Fields |
| --- | --- |
| `keys` | `modifiers` [], `key` |
| `holdKeys` | `modifiers` [], `key`: held while the control is held |
| `keyDown`, `keyUp` | `key` |
| `text` | `text`, `paste` (bool) |
| `media` | `key`: `playPause`, `next`, `previous`, `stop`, `volumeUp`, `volumeDown`, `mute` |
| `mouseClick` | `button`: `left`/`right`/`middle`, `count` |
| `mouseScroll` | `x`, `y` (lines; a positive `y` scrolls down, a positive `x` right) |
| `mouseMove` | `x`, `y`, `relative` |
| `open` | `target`: a URL, file or folder |
| `launchApp` | `app` {name, mac, win}, optional `window` (a window layout) |
| `shell` | `command`, `shell`: `default`, `zsh`, `bash`, `powershell`, `cmd` |
| `appleScript` | `script` (macOS only) |
| `appleShortcut` | `name`, `input` (macOS only) |
| `http` | `method`, `url`, `body`, `headers` [{name, value}] |
| `midi` | `kind`: `note`/`cc`/`program`, `channel` 1–16, `number`, `value` |
| `delay` | `ms` |
| `repeat` | `count`, `actions` [] |
| `toggle` | `a` [], `b` []: alternates |
| `cycle` | `steps` [[...], [...]]: the next one each time |
| `layer` | `mode`: `hold`/`toggle`/`set`/`clear`, `name` |
| `volume`, `mic`, `brightness` | `mode`: `set`/`change`/`mute`/`unmute`/`toggleMute`, `value` (percent) |
| `appVolume` | as `volume`, plus `app` (empty fields: the app in front) |
| `window` | `op`: `leftHalf`, `rightHalf`, `topHalf`, `bottomHalf`, `leftThird`, `centerThird`, `rightThird`, `leftTwoThirds`, `rightTwoThirds`, `topLeft`, `topRight`, `bottomLeft`, `bottomRight`, `maximize`, `almostMaximize`, `center`, `restore`, `nextDisplay`, `previousDisplay`, `minimize`, `fullScreen`, `close` |
| `app` | `op`: `quit`/`hide`/`toggle`/`hideOthers`, `app` (empty: the app in front) |
| `system` | `op`: `lockScreen`, `sleep`, `displaySleep`, `screenSaver`, `showDesktop`, `missionControl`, `darkMode`, `emptyTrash`, `screenshotArea`, `screenshotWindow`, `screenshotScreen`, `screenshotTools`, `keepAwake` |
| `audioDevice` | `input` (bool), `name` (empty: the next one) |
| `notify` | `title`, `message` |
| `clipboard` | `text` |
| `stopAll`, `toggleMacros` | none |

Prefer actions that work on both systems; `appleScript` and `appleShortcut`
only run on macOS.

### A volume dial on an encoder

```json
{
  "control": 12, "kind": "encoder", "name": "Volume", "acceleration": true,
  "triggers": [
    { "on": "turnCw", "actions": [{ "type": "volume", "mode": "change", "value": 3 }] },
    { "on": "turnCcw", "actions": [{ "type": "volume", "mode": "change", "value": -3 }] },
    { "on": "press", "actions": [{ "type": "volume", "mode": "toggleMute", "value": 0 }] }
  ]
}
```
