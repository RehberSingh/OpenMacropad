# PLAN: Fusion 360 assemblies → interactive three.js website

Inputs live in `./Models/`. Each model is an assembly: PCB, electronic parts, keycaps, knobs, encoders, switches, etc.
Goal: a static website where each assembly is shown in 3D and the user can press keys and turn knobs.
Interaction is **visual only** (no sound, MIDI or other output).

---

## 0. Ground rules for the agent

1. **Never modify anything in `./Models/`.** All outputs go elsewhere.
2. **Work phase by phase and STOP at every CHECKPOINT** for my confirmation. Do not run the whole pipeline in one go.
3. **Do not guess ambiguous pivots, axes, units or part roles.** Propose a value, mark it `"confirmed": false`, and ask.
4. Every script must be re-runnable (idempotent) and write to its own output folder.
5. Check which tools exist before using them (`blender --version`, `node -v`, `npx gltf-transform --version`). Install missing ones if possible, otherwise tell me what to install.
6. Keep dependencies minimal: three.js + Vite, vanilla JS (no framework), GSAP optional.
7. If git is present, commit at the end of each phase.

---

## 1. Recommended Fusion export format

**Primary: binary FBX, one file per assembly, component hierarchy kept.**

| Format | Verdict | Why |
|---|---|---|
| **FBX** | **Use this** | Keeps the assembly/component structure in one file, so keycaps and knobs arrive as separate named nodes. Exports triangulated meshes and carries basic colours/materials. |
| OBJ | Fallback only | Tends to arrive as one merged object unless each component is exported separately (show one, hide the rest, export, repeat). Drops appearances and decals. |
| STEP | Keep as archive | Not importable into Blender directly. Source of truth, not a web format. |
| STL | No | One mesh, no names, no colours. |
| GLB/glTF | Optional | Not native in Fusion; needs a paid add-in. Blender produces the final GLB anyway. |

Known limits of Fusion FBX: no control over mesh resolution (so we decimate in Blender), and appearances/legends/decals may not survive (so we reassign materials, see Phase 2).

### Export checklist (in Fusion, before exporting each assembly)
- All components that should appear are **visible**; sketches, construction planes, joint origins and canvases are **hidden**.
- Interactive parts are **their own components** (not merged bodies) so they stay separate nodes: every keycap, knob, encoder shaft/cap, pot cap, button, switch stem.
- Preferred names (the pipeline can also remap by regex if the names differ):
  `Key_<id>`, `Knob_<id>`, `Enc_<id>`, `Pot_<id>`, `Btn_<id>`, `PCB`, everything else free-form.
- Export one assembly per file: `Models/<AssemblyName>.fbx`. Keep the `.f3d`/`.step` next to it if you like, the pipeline ignores them.
- Note the unit you modelled in (mm/cm). Fusion FBX is often centimetres, so Phase 1 verifies scale against the PCB.

---

## 2. Target layout

```
Models/                 # inputs, read-only
pipeline/
  inspect.py            # Blender headless: dump hierarchy + bboxes + tri counts
  process.py            # Blender headless: separate, rename, pivot, merge, export GLB
  parts/<Model>.json    # per-model part table (see §3), human-editable
  materials.json        # material map by name/colour
reports/                # inventory.md, <Model>.hierarchy.json, <Model>.manifest.json, previews
public/models/<Model>.glb
src/                    # three.js viewer
index.html
package.json
README.md
```

---

## 3. Part table schema (`pipeline/parts/<Model>.json`)

```json
{
  "model": "Example",
  "source": "Models/Example.fbx",
  "sourceUnits": "cm",
  "upAxis": "auto",
  "parts": [
    {
      "match": "^Key_.*",
      "type": "key",
      "pivot": "bbox_bottom_center",
      "motion": { "kind": "translate", "axis": "-up", "travel_mm": 3.5, "duration": 0.08 },
      "confirmed": false
    },
    {
      "match": "^(Knob|Enc)_.*",
      "type": "knob",
      "pivot": "bbox_center_xy",
      "motion": { "kind": "rotate", "axis": "up", "mode": "drag", "limit_deg": null },
      "confirmed": false
    },
    {
      "match": "^Pot_.*",
      "type": "pot",
      "pivot": "bbox_center_xy",
      "motion": { "kind": "rotate", "axis": "up", "mode": "drag", "limit_deg": [0, 270] },
      "confirmed": false
    }
  ],
  "static": { "merge_by_material": true }
}
```

Pivot rules the pipeline must support: `bbox_center`, `bbox_center_xy`, `bbox_bottom_center`, `bbox_top_center`, `cursor:<x,y,z>` (explicit), `edge:<front|back|left|right>_bottom` (for tilting parts).
`up` means the board normal. **Detect it from the PCB: its thinnest bounding-box dimension is the vertical axis.** Normalise so `up` = +Y in the final GLB.

---

## 4. Phases

### Phase 0: Recon
- List `./Models/` (file names, types, sizes). Write `reports/inventory.md`.
- If only native Fusion files (`.f3d`, `.f3z`) are present and no FBX/OBJ, **stop**: those cannot be meshed outside Fusion. Tell me to export per §1.
- Verify tools (Blender, Node, gltf-transform).
- **CHECKPOINT:** show me the inventory and tool status.

### Phase 1: Inspect (read-only)
- `pipeline/inspect.py`, run headless: `blender --background --python pipeline/inspect.py -- <fbx>`
- Per model output `reports/<Model>.hierarchy.json`: node tree, names, bbox (min/max/size), triangle count, material names, parent/child links.
- Detect: units/scale (compare PCB size to a plausible real board size and state the assumption), vertical axis, whether interactive parts are separate nodes, which are merged blobs.
- Auto-draft `pipeline/parts/<Model>.json` from naming patterns, everything uncertain gets `"confirmed": false`.
- **CHECKPOINT:** present, per model: part count, interactive-part candidates, ambiguous items, unit assumption. I edit/confirm the part tables.

### Phase 2: Process in Blender (headless)
`blender --background --python pipeline/process.py -- <Model>`
1. Import FBX with scale handling so final units are metres (or a single documented scene unit).
2. Rename nodes per the part table; delete junk (stray construction geometry, duplicates, empty nodes).
3. If an interactive part is merged into a bigger mesh, separate it (Edit Mode > Separate > Selection) or ask me.
4. **Set each interactive part's origin per the table (pivot rules in §3).** Do this *before* applying transforms, then apply all transforms. Origin moves must not move the geometry.
5. Static parts (PCB, passives, ICs, headers, solder pads, screws): **merge by material** into a few meshes. This is the main performance win. Only interactive parts stay separate.
6. Apply `pipeline/materials.json` (e.g. PCB soldermask green, gold pads, black plastic, keycap colours). Reassign materials if Fusion dropped them.
7. Decimate heavy static parts (Collapse modifier, preserve silhouette). Never decimate keycaps/knobs below a smooth look. Target ratios go in the report.
8. Export `public/models/<Model>.glb`: glTF Binary, +Y up, materials included, apply modifiers.
9. Write `reports/<Model>.manifest.json`: every interactive node, final local position, bbox, pivot point used, tri count.
- Automated assertions (fail loudly): every `match` resolved to ≥1 node; each interactive node's origin is within 0.1 mm of the requested pivot; no non-uniform scale left; PCB normal is +Y; overall PCB length matches the assumed units.
- Render a preview still per model (Blender headless) to `reports/previews/`.
- **CHECKPOINT:** show manifest + preview. I also open the GLB in a glTF viewer to eyeball pivots.

### Phase 3: Optimise
- `npx gltf-transform optimize` or the equivalent steps: dedup, weld, prune, mesh compression (**meshopt** preferred, Draco acceptable), textures to WebP/KTX2 if any.
- Budgets per assembly: **≤ 500k triangles**, **≤ 10 MB GLB** (aim ≤ 5 MB), **≤ 25 draw calls** where practical.
- Report before/after size and triangle counts. Flag any model over budget and propose cuts.
- **CHECKPOINT:** show the size report.

### Phase 4: Website
- Vite + three.js. `GLTFLoader` + `MeshoptDecoder` (and `DRACOLoader` if Draco was used).
- Scene: `OrbitControls` with damping and sensible min/max distance; `RoomEnvironment` for lighting (no external HDRI), ACES tone mapping, soft key light + a simple contact shadow under the model; responsive resize; loading indicator.
- Model switcher if more than one assembly in `public/models/`.
- Interaction driven by the part tables (copy them to `public/models/<Model>.parts.json` at build time):
  - **Key / button:** click or tap translates along `-up` by `travel`, then returns (GSAP timeline or manual lerp). Hold = stays down while pressed.
  - **Knob / encoder / pot:** pointer-drag rotates around its pivot axis (angle from pointer motion around the part's screen-space centre), respects `limit_deg`, optional light detents.
  - Hover: emissive highlight and `cursor: pointer` on interactive parts only.
  - Use **pointer events** so mouse, touch and pen all work. Disable orbit while dragging a knob.
  - Raycast against interactive nodes only (`intersectObjects(list, true)`, then walk up to the named ancestor).
- Debug mode `?debug`: show node names on hover, axes helpers, pivot gizmos.
- **CHECKPOINT:** I test in the browser (desktop and phone) before any polish.

### Phase 5: Polish and ship
- Optional: camera presets per model, subtle idle rotation, exploded-view toggle (offset each part along `up` by its stack order).
- `npm run build` produces a static `dist/`. README covers: re-exporting from Fusion, re-running the pipeline, adding a new model, deploying (GitHub Pages / Netlify / Cloudflare Pages).

---

## 5. Acceptance criteria
- Every assembly in `Models/` has a GLB in `public/models/` within the size and triangle budgets.
- Each interactive part rotates/moves about the correct axis and point (no orbiting around a wrong pivot, no jumping when clicked).
- Keys and knobs work with mouse and touch; orbit and part interaction do not fight each other.
- Pipeline can be re-run from `Models/` with one command per model, and assertions pass.
- `Models/` is byte-for-byte unchanged.

## 6. Risks and fallbacks
| Risk | Fallback |
|---|---|
| FBX scale looks 100× off or tiny | Check Blender FBX import scale options; trust the PCB-size sanity check; ask me. |
| Hierarchy flattened on import | Re-export from Fusion per component as OBJ (show one, hide the rest) or give me the list of nodes that need splitting. |
| Interactive part merged into a larger mesh | Separate by selection in Blender; if boundaries are unclear, ask me. |
| Fusion dropped materials or keycap legends | Apply `materials.json`; legends become optional textures/decals added later. |
| Model too heavy for mobile | Stronger decimation of static parts, merge more, drop tiny parts (e.g. 0402 passives) below a size threshold. |
| Direct Fusion → GLB wanted | Optional paid Fusion add-in; Blender still needed for pivots and merging. |

## 7. Questions the agent should ask me in Phase 1
1. Which parts of each assembly are interactive, and is the naming above right?
2. Key travel distance and whether any keys should tilt instead of plunge.
3. Should knobs be free-spinning, limited (pots), or detented (encoders)?
4. Modelling unit (mm/cm/in) for each assembly.
5. Any parts to hide on the web (screws, tiny passives, wires)?
