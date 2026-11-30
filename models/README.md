# 3D Print Files

The printable parts of the modules and the hub. Each module is a **base case**,
a **faceplate** cut for its controls, and the knobs, fader handles and keycaps
it needs. Every module shares one footprint (92.2 × 107.2 mm) and one PCB.

The website's **Hardware Downloads** pane zips the files each module needs, with
its parts list (`website/scripts/downloads/`).

| Folder | Files |
|---|---|
| `case/` | `Base Case.stl` (every module), `Backplate.stl` (optional 20° stand, already in print orientation) and `Plate clamp (print 4).stl` |
| `faceplates/` | `Module 1–16 Faceplate.stl` |
| `knobs/` | Encoder and pot knobs for ABS (`*.3mf` two-colour, or `*.stl` with a separate `*_indicator.stl` inlay), made by `make_knobs.py`; see [`knobs/README.md`](knobs/README.md) |
| `fader/` | `Fader handle.3mf` (two-colour) or `Fader handle (one colour).stl` |
| `keycaps/` | MX keycaps in three accent styles (two-colour 3MF) |
| `hub/` | Hub case base and lid (STL and STEP) and its build123d source, `hub_case_v2.py` |

## Printing

- **Faceplates** lie face down: the top skin is the first 0.5 mm, and the magnet
  notches and pockets are on the side facing up. Turned over onto the case, the
  plate is mirrored left to right, so in a slicer the asymmetric ones
  (Macropads 14 and 15) look mirrored against the website. That is right.
- **Faceplates 6–16** come from `faceplates/make_faceplates.py`, which splices
  them from the rows of 1–5. Those five have been printed and fitted, and
  `--check` shows the script rebuilds them exactly. 6–16 have not been printed yet.
- **Magnets:** 2 × 1 mm discs, 16 per module. Eight sit in closed pockets in
  the case walls (z 14.6–15.6 mm), so pause the print at 15.6 mm to drop them
  in. The other eight are glued into the faceplate's edge notches. Check the
  polarity so the plate pulls onto the case.
- **Heat-set inserts:** M2 (Ø3.2 hole, 4.5 mm deep) in the case's four PCB
  standoffs. The stand takes four more for the plate clamps.
- **Stand:** prints without supports in the orientation it is saved in. It
  holds a 3 × 4 in × 4 mm steel plate, clamped by four plate clamps (M2 × 6).

The `.glb` models the website shows are a separate thing and live in
[`website/public/models/`](../website/public/models/). They are made for
viewing, not for printing.
