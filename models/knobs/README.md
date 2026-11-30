# Encoder and potentiometer knobs

| File | Use | Size |
|---|---|---|
| `encoder_knob.3mf` | EC11 encoders, two colours, ready for Bambu Studio | Ø16.0 × 16.8 mm, 36-ridge knurl |
| `pot_knob.3mf` | RK09K pots, two colours, ready for Bambu Studio | Ø15.0 × 16.8 mm, 32-ridge knurl |
| `encoder_knob.stl`, `pot_knob.stl` | The knob alone, with an open indicator groove | |
| `*_indicator.stl` | The inlay that fills the groove | 1.2 mm wide, 0.6 mm deep |
| `bore_test.stl` | Fit check before printing a full set | three D-holes, −0.1 / 0 / +0.1 mm |

`make_knobs.py` makes all of these files. Every dimension is a named constant at the top
of the file.

## How they fit

Both knobs have a flat top. An indicator inlay fills the pointer groove flush,
so the top stays flat and the line shows in a second colour. The inlay carries
on over the edge chamfer. On the encoder knob it sits on the same side as the
shaft's flat; on the pot knob it sits opposite the flat, so it points to
7 o'clock at the pot's zero and 5 o'clock at full.

The shaft tip bears on the top of the bore, which sets the knob's height and
carries an encoder push straight to the shaft.

Heights are measured from the floor of the Base Case:

| | Encoder | Pot |
|---|---|---|
| Faceplate top | 17.10 | 17.10 |
| Knob bottom (1.6 mm gap) | 18.70 | 18.70 |
| Bushing top / recess top | 20.0 / 21.5 | 20.0 / 21.5 |
| D-bore (flat 4.6 mm) | 24.0 – 33.16 | 23.0 – 33.54 |
| Knob top | 35.50 | 35.50 |

The knob is 1 mm narrower than the 6 mm part of the D-shaft at each end, so it
never reaches the round section below the flat. The Ø12.4 / Ø12.0 recess
under the knob clears the M7 bushing and a 2 mm panel nut.

## Clearances, checked against the Fusion part meshes

| | Encoder | Pot |
|---|---|---|
| Nearest keycap edge, key at rest | 1.64 mm | 1.11 mm |
| Nearest keycap edge, key pressed | 1.75 mm | 1.23 mm |
| Neighbouring knob (19.05 mm pitch) | 3.05 mm | 4.05 mm |
| Travel before the knob touches the bushing | 2.8 mm | 2.0 mm |

On Macropad_PCB_1, a pot shaft is 17.57 mm from the next key row and an
encoder shaft is 18.6 mm from it. That is why the pot knob is the narrower one.

## Two colours

Open `encoder_knob.3mf` or `pot_knob.3mf` in Bambu Studio or Orca. Each one is
a single object with two parts. The knob is on filament 1 and the indicator on
filament 2. The inlay is 0.6 mm deep, so it is only the first three 0.2 mm
layers when the knob prints top-down. The colour changes happen only there.

In another slicer, import `pot_knob.stl` and `pot_knob_indicator.stl`
together as one object with multiple parts, then give the indicator its own
filament. The two files share their origin, so they line up without moving.

With a single colour, print `encoder_knob.stl` or `pot_knob.stl` on its own.
The open groove still works as the indicator, and you can fill it with paint
afterwards.

## Printing in ABS

- Print with the flat top on the bed. It needs no supports. The top chamfer
  takes up elephant's foot.
- Print `bore_test.stl` first and push it onto a real shaft. Hole 2 is the
  nominal size. If hole 1 or hole 3 fits better, set `BORE_ADJUST` to −0.1 or
  +0.1 and run the script again.
- Use 0.2 mm layers, at least 3 walls and 30 % or more infill. The pot knob's
  wall around the nut recess is 0.95 mm, so do not go below 2 walls.
- Use an enclosure or draft shield, as for any ABS print. The knobs are small,
  so warping is unlikely.

## Making them again

```sh
python3 -m venv .venv && .venv/bin/pip install manifold3d numpy
.venv/bin/python make_knobs.py            # writes the STLs next to the script
.venv/bin/python make_knobs.py out/       # or into another folder
```

If your shafts are a different length, change `shaft_top` and `flat_start` for
that knob. Use the height of the shaft tip above the faceplate plus 17.10.
