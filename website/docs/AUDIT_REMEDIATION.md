# Website audit remediation

Implemented on `fix/website-audit-remediation`, following the corrected fact check rather than the original drop-in snippets. Each audit ID has its own commit; follow-up fixes retain the same ID. Human Git authorship is preserved with `Codex GPT-6.1 Sol <noreply@openai.com>` as co-author.

## Implementation boundaries

- Models, textures, antialiasing, DPR cap, shadow resolution/filtering, normal precision and default particle density are unchanged. Shadows continue to follow animated casters. P2-06 removes duplicate scene traversal; it does not freeze accurate shadows to claim zero idle shadow passes.
- P3-09 retains full particle density and adds opt-in profiling and incremental sampling. Device-specific fill-rate claims remain unproven; no automatic Retina quality reduction was introduced.
- P1-04 retains Three.js context handling and restores the application-generated environment map. Forced context loss/restoration passed Chromium testing.
- P1-03 handles the interrupted audio state, but incoming-call/Siri recovery still needs real iPhone/iPad testing.
- P5-03 pins the CLI and generates validated, separate candidates. It does not replace source assets. Normal precision cannot be recovered from an already quantized input. Visual approval is still required before adopting any candidate.
- P5-04 uses the developer-confirmed **60 mm** fader stroke. Both manifest sources now agree with the public parts data and pipeline template.
- The prior roadmap's hardware/AR/PWA expansion and arbitrary vendor chunk size goals are outside this remediation. First-model loading and background warming improve the actual loading path without relying on chunk-size claims.

## Verification

`npm test` passes two control-value regressions. `npm run test:browser` passes 17 real-asset Chromium scenarios covering startup, overlapping navigation, cancelled touch, part-to-pinch handoff, modal focus, shortcut disabling, scrubber recovery, preview ownership, hub cancellation, audio cleanup, reduced motion, short viewports, local module navigation, context restoration, blocked storage, independent asset failure and fifth-module color persistence after manifest reorder.

To rerun:

```sh
cd website
npm ci
npx playwright install chromium
npm test
npm run test:browser
npm run test:ui
npm run build
```

The UI suite adds nine scenarios for key tooltip content/dismissal and viewport bounds, grouped control inputs/readouts, short-screen layout, glow settings with legacy preference migration and keyboard synchronization, Debug mode defaults/cleanup, preference persistence and Settings help on hover/keyboard focus, and stable info-icon hover transitions without changing the switch. Model tooltips and controls now live behind Settings → Developer → Debug mode (default off). The saved setting takes priority over the legacy `?debug` opt-in.

The browser suite starts and closes its own isolated Vite server and browser. Its state assertions use development modules; a separate production startup sample is recorded in [validation/startup.json](validation/startup.json). Those local, unthrottled, three-run samples are not a deployed-network, mobile GPU or battery benchmark. The ready-overlay marker measures initial viewer readiness, not completion of background work.

[validation/visual.json](validation/visual.json) records exact model-region equality against the original branch in twelve fixed views (modules 1 and 5, light/dark, hero/top/side). New accessible controls and deliberate UI repairs are outside that pixel comparison. Raw captures remain in the local `/tmp/macropad-visual/` directory. Animated dissolve, every palette choice, extreme zoom and physical Safari device comparisons still need broader review.

The production build passes with Vite's existing large-chunk warning. Asset candidate generation and structural validation passed for Macropad 1 using:

```sh
npm run optimize -- "Macropad 1 Assembly" /tmp/macropad-validated-candidate.glb
```

The candidate remains separate; all checked-in model assets are unchanged. Validation checks interactive names, named hierarchy, protected mesh vertex counts, attribute semantics, material names and bounds. It is not a substitute for visual review of normals, UV seams and knurling.

## Audit-to-commit index

| Audit ID | Commits |
| --- | --- |
| P1-01 | `5678254` |
| P1-02 | `ff0f5e0`, `1740dc8` |
| P1-03 | `28f9b7c` |
| P1-04 | `59766b9` |
| P1-05 | `2ffc073` |
| P2-01 | `2212aa3`, `243a95f` |
| P2-02 | `5c5d071` |
| P2-03 | `c8ba460` |
| P2-04 | `1af5fdd` |
| P2-05 | `95b67e9` |
| P2-06 | `221ad19` |
| P2-07 | `8682c02` |
| P2-08 | `f62c3d3` |
| P2-09 | `bba43fc` |
| P3-01 | `e58292f` |
| P3-02 | `08f6784` |
| P3-03 | `520502f` |
| P3-04 | `d1b9332` |
| P3-05 | `1cefa39`, `5bc9aa0`, `eb5b5a3` |
| P3-06 | `0d906af` |
| P3-07 | `0698944` |
| P3-08 | `5517c18` |
| P3-09 | `9a60315`, `56cc3e7` |
| P4-01 | `4c823cf` |
| P4-02 | `13d1995` |
| P4-03 | `eba6ea8` |
| P4-04 | `b5e245b` |
| P4-05 | `88d126a` |
| P5-01 | `0d88856` |
| P5-02 | `2a41ae6` |
| P5-03 | `db8d4fb` |
| P5-04 | `b927d71` |
