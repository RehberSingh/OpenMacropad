# OpenMacropad — Interactive 3D Hardware Viewer

A static website showcasing Fusion 360 macropad assemblies as interactive 3D models using three.js.

## Features

- **4 Macropad models** with different configurations:
  - Macropad 1: 16 keys
  - Macropad 2: 12 keys + 4 encoders (top row)
  - Macropad 3: 12 keys + 4 potentiometers (bottom row)
  - Macropad 5: 4 encoders (top row) + 3 faders
- **Realistic interactions**:
  - Keys: Press down with spring-back animation (MX switch travel ~3.5mm)
  - Encoders: Smooth infinite rotation with an off-centre amber indicator dot
  - Potentiometers: Limited 0-270° rotation with the same indicator dot
  - Faders: 60mm linear travel; the cap and its slider handle move together
- **Production materials**:
  - Case and faceplate: Bambu Lab PLA Matte Ivory White (`#EBEBE3`)
  - Keycaps, knobs, fader caps, and switch housings: black resin
  - PCB, pins, springs, and fader rails keep their metal/soldermask finishes
- **Mouse & touch support** - works on desktop and mobile
- **Orbit controls** - pan, zoom, rotate camera
- **Debug mode** - `?debug` shows part names, pivots, axes

## Quick Start

```bash
# Install dependencies
npm install

# Development server
npm run dev

# Production build
npm run build
# Output in dist/
```

## Pipeline (for developers)

The `pipeline/` folder contains scripts to process Fusion 360 exports:

> Export each assembly from Fusion 360 as **FBX (binary)** into `Models/` first.
> `Models/` is git-ignored because the source exports are large and user-owned;
> only the processed GLBs in `public/models/` and `dist/models/` are committed.

```
Models/                 # Input: FBX exports from Fusion 360 (read-only)
pipeline/
  inspect.py           # Blender headless: dump hierarchy, detect units/pivots
  process.py           # Blender headless: set pivots, name parts, merge static, export GLB
  optimize.sh          # Safe meshopt optimisation (keeps every node separate)
  parts/*.json         # Per-model part table (interactive parts, pivots, motion)
  materials.json       # Material roles + per-node overrides
reports/               # Hierarchy reports, manifests, preview images
public/models/         # Output GLB + parts JSON for website
src/                   # Three.js viewer
```

### Phase 1: Inspect
```bash
blender --background --python pipeline/inspect.py -- "Models/Macropad 1 Assembly.fbx"
# Outputs: reports/*.hierarchy.json, pipeline/parts/*.json (draft)
```

### Phase 2: Process
```bash
blender --background --python pipeline/process.py -- "Macropad 1 Assembly"
# Outputs: public/models/*.glb, reports/*.manifest.json, reports/previews/*.png
```

### Phase 3: Optimize
```bash
./pipeline/optimize.sh "Macropad 1 Assembly"
# dedup + prune + meshopt; keeps all Key_/Enc_/Pot_/Fader_ nodes intact.
# Do NOT use `gltf-transform optimize` with default options: it flattens the
# scene and joins named meshes, which breaks every interaction.
```

### Phase 4: Website
```bash
npm run dev   # Development
npm run build # Production (outputs to dist/)
```

## Deployment

Deploy the `dist/` folder to any static hosting:
- GitHub Pages
- Netlify
- Cloudflare Pages
- Any web server

## Requirements

- **Blender** (for pipeline): `brew install --cask blender`
- **Node.js** (for website): `brew install node`
- **gltf-transform** (for optimization): `npm install -g @gltf-transform/cli`

## License

MIT