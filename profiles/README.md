# Macropad profile library

1,300 **draft profile packages** for Macropads 1–5:

- 50 applications × 5 workflow themes × 5 hardware layouts = 1,250.
- 10 general themes × 5 hardware layouts = 50.
- 450 native-shortcut packages, 800 custom-shortcut packages, 50 general native-action packages.
- 2,300 explicit Windows/macOS variants. A platform variant is not counted as another profile.

**These are not 1,300 plug-and-play, application-tested presets.** The 800 custom-shortcut
packages send concrete supplied chords, but those chords must first be assigned to
the named commands in the target application. Command names, assignability, editor
contexts, app identifiers and version availability still need local verification.
Reference links are research/setup references, not a certification of every mapping.
Native-shortcut packages also need an application smoke test against the user's keymap.
All packages are explicitly tagged `draft`, `applicationTested: false`, `hardwareTested: false`.

Some proposed themes were narrowed to functions the current macro engine can express.
For example, Lightroom Classic provides tool access, rating, comparison, settings
transfer and export-dialog commands, not continuous Develop-slider automation.
There are no executable shell/AppleScript payloads, credentials, HTTP requests, or
machine-specific paths in this collection. Nothing installs into the live app automatically.

## Find a profile

From the repository root (Python 3, standard library only):

```sh
python3 -B profiles/query.py query --app lightroom-classic --module 5
python3 -B profiles/query.py query --category cad --platform windows --json
python3 -B profiles/query.py query --platform macos --no-app-setup --module 2
python3 -B profiles/query.py query --search 'photoshop retouching'
python3 -B profiles/query.py show photoshop.retouching.m2 --platform macos
python3 -B profiles/query.py show kicad.routing.m4 --platform windows
```

Filters are ANDed. App/theme/category filters use exact slugs; `--search` matches
case-insensitive words across metadata. `--no-app-setup` excludes custom shortcut
assignments, but does not certify app testing or remove MIDI/device setup requirements.

- `apps.json`: all 50 app names, five themes each, platforms, setup editors and references.
- `catalog.json`: `{schemaVersion, count, profiles}`; metadata with relative file paths and SHA-256 hashes.
- `catalog.jsonl`: one identical metadata record per line, for streaming queries.
- `bindings.jsonl`: one control/layer/platform record per line, including gestures and analog targets.
- `library/<category>/<app>/<theme>/m<N>.json`: one self-contained profile package.

Examples with jq:

```sh
jq '.profiles[] | select(.app == "kicad" and .module == 4) | {id, themeName, mode, path}' profiles/catalog.json
jq -c 'select(.module == 5 and .kind == "encoder" and .layer == "" and .app == "lightroom-classic")' profiles/bindings.jsonl
```

IDs are stable: `<app-slug>.<theme-slug>.m<module>`. Package JSON is compact generated
data to keep its size down; `query.py show` pretty-prints the metadata and control guide.

## Export for the app

The library wrapper is **not itself an app import file**. Export a selected platform:

```sh
# New marketplace pack format: import the resulting file in the app's Marketplace.
python3 -B profiles/query.py export photoshop.retouching.m2 --platform macos --format pack

# Existing whole-configuration import dialog:
python3 -B profiles/query.py export photoshop.retouching.m2 --platform macos --format config

# Preserve a previously exported setup while replacing this module in its app profile:
python3 -B profiles/query.py export photoshop.retouching.m2 --platform macos --base profiles/exports/my-setup.json --out profiles/exports/merged.json

# Match the installed app identity and actual hardware bus address:
python3 -B profiles/query.py export ableton-live.arrangement.m4 --platform windows --format pack --app-id 'Ableton Live 12 Standard.exe' --address 7
```

Output defaults to `profiles/exports/ID.PLATFORM.FORMAT.json`. Existing files are never
overwritten. Export does not change the desktop application's saved configuration.
The configuration importer replaces the whole app setup; use an exported baseline
with `--base` to preserve other profiles/modules/settings. Baseline merge refuses
ambiguous multiple profiles matching the same app. It replaces **all layers at the
selected module address** in the matching profile, rather than merging gestures.

Marketplace exports follow the app's pack format
(`website/src-tauri/resources/packs/README.md`): dashes in pack IDs, no `addr` per
binding, default fields left out, and one file per platform. Both platform files of
a profile share its `id` and say which system they are for in `platforms`; each
matches its app only on that system, and the Marketplace lists only packs for the
system it runs on. `name` is "App · Theme" (just the theme for general packs),
`theme` groups an app's five Macropad variants together, `status` is `draft`,
`setup` lists the shortcuts to assign (written as that system's shortcut editor
shows them) and other setup steps, and `links` holds the sources.

The app no longer ships these: its Marketplace carries a small set of
hand-written workflows built from `website/scripts/packs/`. Export the drafts
to a folder of their own and import the ones you want in the Marketplace:

```sh
python3 -B profiles/query.py export-all --out /path/to/folder
```

Choose one theme per app/module. Installing multiple overlapping themes is not a way
to stack them simultaneously. In a pack, the auxiliary layers are named `Navigation`
and `System`, shared by every pack (whole-configuration exports keep the namespaced
names). The engine's `set`/`clear` operations are global, so an analog layer selector
also switches other modules to their Navigation or System layer. The control guide
calls this out.

## Physical layouts and controls

Rows are viewed from the front, top to bottom; controls within each group are numbered
left to right, top to bottom. Encoders include their pushbutton on the same control ID.

| Module | Rows | Firmware IDs |
| --- | --- | --- |
| 1 | keys / keys / keys / keys | K1–K16: 0–15 |
| 2 | encoders / keys / keys / keys | K1–K12: 0–11; E1–E4: 12–15 |
| 3 | keys / keys / keys / pots | K1–K12: 0–11; P1–P4: 12–15 |
| 4 | encoders / keys / keys / fader | K1–K8: 0–7; F1: 8; E1–E4: 9–12 |
| 5 | encoders / fader / fader / fader | F1–F3: 0–2; E1–E4: 3–6 |

Each workflow has **six application commands**. Key boards put these on K1–K6.
Additional keys provide explicit focused-control navigation. The last two physical
keys are momentary System and Navigation layer selectors: press and hold to enter,
release to return. This is an immediate `press` + `layer:hold`, not the timed `hold`
gesture. Their bindings stay reachable on both auxiliary layers.

On encoder boards, E1–E3 tap/double-tap expose command pairs 1/2, 3/4 and 5/6. Therefore
all six commands are accessible on keyless Macropad 5. E4 tap toggles Navigation;
E4 timed hold toggles System. Tap waits for the 250 ms double-tap window when applicable;
timed hold uses 400 ms. Push-turn consumes an ordinary tap as the engine specifies.
No release command is attached to encoder pushes, to avoid accidental actions after turning.
Unassigned gestures are intentionally unused; raw press and tap are not counted twice.

Plain encoder turns use an explicit thematic directional pair when the workflow has
one, such as smaller/larger brush or previous/next image. Otherwise they navigate the
focused control: horizontal, vertical, pages, focus targets. Pushed turns extend an
arrow selection, use Home/End, or adjust system volume by 1%, as specified per control.
They are **not** described as precision Lightroom/Photoshop parameter adjustment.
Acceleration is off. No assumed mouse location or screen coordinates are used.

Analog controls, except the generic MIDI theme:

- First pot/fader: layer zones, workflow 0–39, Navigation 44–83, System 88–127.
  The gaps reduce adjacent-zone chatter but are not true hysteresis. Moving out of
  a gap into a zone retriggers it. The physical selector does not track an E4 toggle;
  move into another zone and back to reassert it.
- Second analog control: system output volume.
- Third: display brightness, subject to hardware/OS support.
- Fourth, where present: system microphone level.

Thus M4's single fader is a layer selector. M5 has selector, system volume and display
brightness. M3 adds microphone level on its fourth pot. These are deliberately labeled
system utilities, not fake application sliders. Bindings request `takeover: pickup`;
older engines may ignore that newer field. This does not add app-state feedback.

The MIDI theme instead uses analog CC20 onward, channel equal to the module number.
Base-layer encoders use CC30–33; pushed turns use CC34–37. Values 1/127 represent
relative +1/-1 in two's-complement relative MIDI mode. Configure the receiver for
that mode; a normal absolute CC mapping will jump. The six command buttons send
CC64/65/66 on/off. MIDI output routing is required, especially a selected Windows
output port. Auxiliary Navigation/System layers remain ordinary desktop controls.

## Setup and compatibility

Native profiles assume the documented default keymap and a suitable focused editor.
Some variants are intentionally Windows-only (Excel, Word, PowerPoint, classic Outlook,
Teams, FL Studio, VLC, SOLIDWORKS, Visual Studio and this Kdenlive draft); Final Cut Pro
and Logic Pro are macOS-only. Other packages include both variants, with explicit
native shortcut differences where authored. Do not infer Linux support.

For `custom-shortcuts`, inspect `shortcutAssignments[platform]` and `metadata.setupEditor`.
Assign each concrete chord to its named command in the app. The generator keeps a
command's chord stable across that app's five workflows. These are **our assignments**,
not claims about the application's default shortcuts. If a command cannot be assigned
in that edition/editor, or a chord conflicts with the OS, the draft needs revision:
change the assignment and action together and regenerate. A renamed or unavailable
command is not silently replaced by a notification or a dummy action.

Check the installed executable/bundle ID; candidates vary by edition and version.
Use `--app-id`, or select the installed app through the desktop app picker. KiCad
Schematic Capture matches `eeschema.exe` on Windows, other KiCad themes `pcbnew.exe`.
The macOS KiCad application identity needs verification for the installed bundle.

OBS/Streamlabs scene and source names are explicit setup dependencies, not discovered
automatically. Obsidian Daily Notes needs its built-in Daily Notes/Templates plugins.
No profile performs direct account/API operations. App shortcuts can still change
documents, start recording or alter selections, so smoke-test against a disposable
document/session before using the profile for real work.

## Rebuild and verify

```sh
python3 -B profiles/generate.py
python3 -B profiles/validate.py
python3 -B -m unittest discover -s profiles -p 'test_*.py'
node profiles/check_editor.mjs
CARGO_TARGET_DIR=profiles/.validation-target cargo run --offline --quiet --manifest-path profiles/validator/Cargo.toml
python3 -B profiles/check_packs.py | CARGO_TARGET_DIR=profiles/.validation-target cargo run --offline --quiet --manifest-path profiles/validator/Cargo.toml -- --packs
```

Python checks IDs, hardware layouts, full control coverage, reachable commands/layers,
gesture conflicts, action/key legality, custom assignments, hashes, and both indexes.
The small Rust validator directly compiles the repository's actual `config.rs` and
`marketplace.rs` to check deserialization/round-trip and every exported pack. It never
calls their load/save/install functions. Cargo offline requires cached serde crates;
omit `--offline` if those dependencies are not already cached.

`catalog_source.py` holds authored themes and app references. `generate.py` adapts them
to each board. `query.py` provides queries, inspection and config/pack export. To revise
the collection, edit the authored sources and regenerate, not individual generated files.
`VALIDATION.json` records the completed checks and their actual limits.
