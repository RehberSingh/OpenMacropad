"""
Main_Hub case v2 - base tray + display lid.

Changes from ../Case/hub_case.py:
  * The hub PCB screws straight down onto four floor standoffs with M2 heat-set
    inserts (same boss and insert hole as the module Base Case: OD 6.48, hole
    d3.2 x 4.5 deep). The lid no longer clamps the PCB, so its corner posts are gone.
  * The lid is held by four M2 screws through the left and right walls into
    sideways heat-set inserts in tabs under the lid.
  * Display pockets come from the real drawings of the 8-pin red ST7735 module
    (LCDWiki MSP1803) and its panel (QDTECH QDTFT1801). The old pocket was
    34.6 wide for a 34.7 panel, the hole pitch was 29 x 51 instead of 28.5 x 52,
    and the window was centred although the visible area is not.
  * The displays screw on from inside: M2 heat-set inserts in the lid underside
    at the module's four holes.
  * Ethernet: the thin 9 x 3 flat-cable slot is replaced by a 16 mm wide U-slot
    in the FRONT wall (the RJ45 side, opposite the USB), in line with the jack,
    that carries on as an open notch into the lid. A normal round patch cable
    drops in from above with the plug already in the jack.

Run:  python hub_case_v2.py      (needs build123d)
Out:  Hub_Base_v2 / Hub_Lid_v2 .step + .stl next to this file.

Frame: origin = centre of the Main_Hub PCB (78 x 78 mm), +Y = back (the Pico
micro-USB edge, KiCad's top edge), +Z up, z = 0 is the bottom of the case.
"""
from pathlib import Path
from build123d import *

# ----------------------------------------------------------------- PARAMETERS
# Main_Hub PCB (Main_Hub.kicad_pcb): 78 x 78, M2 holes 5 mm in from each edge
PCB = 78.0
PCB_T = 1.6
PCB_HOLE = 34.0

# Module-case style (measured from Base Case.stl)
WALL = 3.6
FLOOR = 2.5
R_IN = 3.8
CHAMFER_BOTTOM = 0.8
LIP = 1.2
LID_GAP = 0.2
CLR_SIDE = 1.5
CLR_BACK = 2.0

# Heat-set inserts: the module Base Case boss and hole (OD 6.48, d3.2 x 4.5 deep).
# Kit inserts are M2 x L x 3.2 OD; use L <= 4 here.
INSERT_D = 3.2
INSERT_DEPTH = 4.5
BOSS_D = 6.48

# PCB standoffs. The Pico sits on male headers whose pins + solder poke up to
# ~5 mm out of the bottom of the hub PCB, so the PCB stays 7 mm off the floor.
STANDOFF_H = 7.0
PIN_BELOW_PCB = 5.0
PAD_D, PAD_DEPTH = 10.1, 1.0          # silicone feet under the corners (solid floor above)

CLEAR_ABOVE_PCB = 34.0                # vertical RJ45 + plug + cable bend (as v1)
LID_T = 5.0                           # 3.0 display pocket + 2.0 bezel

# micro-USB and flat Ethernet openings: as v1
PICO_SPACER = 2.5
USB_W, USB_H = 14.0, 10.5
USB_RECESS_W, USB_RECESS_H = 22.0, 16.0
USB_WALL = 1.2
USB_Z_ABOVE_PCB_TOP = 2.3 + PICO_SPACER
# Ethernet: U-slot in the back wall, open at the top and carried on into the lid
ETH_W = 16.0                          # round Cat5e/6 is 5.5-7.5; room for the boot and a bend
ETH_BELOW_LID = 14.0                  # slot bottom this far below the lid underside
ETH_LID_CUT = 9.5                     # notch reaches this far into the lid past the inner wall
ETH_X = 114.2175 - 118.545           # in line with the RJ45 jack (KiCad J1 x minus board centre)
ETH_R_LID = 3.0                       # rounded inner corners of the lid notch

# Lid screws: M2 through the side walls into sideways inserts in tabs under the lid.
SIDE_SCREW_Y = (-34.0, 34.0)          # clear of the display boards (their ends are at +/-29)
TAB_T = 6.5                           # tab depth into the case (4.5 insert + 2 behind it)
TAB_W = 6.5
TAB_H = 9.0
SCREW_CLR = 2.4
CBORE_D, CBORE_DEPTH = 4.4, 1.6       # pan head 3.8 x 1.3 sits below the wall surface

# ---- ST7735 1.8" 128x160, 8-pin red module (LCDWiki MSP1803 drawing) ----
DISP_PCB = (34.5, 58.0)               # W x L, portrait: long side front-to-back
DISP_HOLE_PITCH = (28.5, 52.0)        # d3.2 holes, 3.0 in from every edge
# Panel QDTFT1801 (QDTECH drawing): backlight outline 34.70 x 46.70 (+/-0.2) x 2.40 (+/-0.1)
# plus tape. Visible area 28.03 x 35.04: centred across, 3.00 from the panel end
# away from the flex and 8.66 from the flex end. On the MSP1803 the flex folds round
# the panel end next to the 8-pin header (its pads are under the panel near that end).
PANEL = (34.7, 46.7)
PANEL_CLR = 0.35                      # per side: 35.4 x 47.4 pocket
PANEL_POCKET_DEPTH = 3.0              # 2.4 panel + up to ~0.5 of tape, so the board seats flat
FLEX_RELIEF = (22.0, 1.2)             # room for the flex fold at the header end
AA = (28.03, 35.04)
AA_FROM_FAR_END, AA_FROM_FLEX_END = 3.00, 8.66
WINDOW_MARGIN = 0.4                   # per side, beyond the visible area
WINDOW_CHAMFER = 1.2
HEADER_END = +1                       # +1: 8-pin header end towards the back (USB side)
# Solder joints on the front of the module board under the two pin rows
J2_RELIEF = (21.0, 3.6, 1.5)          # 8-pin row: W x L x depth, row 2.5 from the header end
J4_RELIEF = (11.0, 3.6, 1.5)          # 4-pin SD row at the other end
DISP_INSERT_DEPTH = 3.6               # M2 x 3 insert; leaves 1.4 mm on top
DISP_GAP = 10.0                       # between the two module boards

# ------------------------------------------------------------- DERIVED VALUES
IN_X0, IN_X1 = -PCB / 2 - CLR_SIDE, PCB / 2 + CLR_SIDE
IN_Y0, IN_Y1 = -PCB / 2 - CLR_SIDE, PCB / 2 + CLR_BACK
IN_W, IN_L = IN_X1 - IN_X0, IN_Y1 - IN_Y0
IN_CY = (IN_Y0 + IN_Y1) / 2

Z_PCB_BOT = FLOOR + STANDOFF_H
Z_PCB_TOP = Z_PCB_BOT + PCB_T
Z_LID_BOT = Z_PCB_TOP + CLEAR_ABOVE_PCB
Z_TOP = Z_LID_BOT + LID_T
Z_LEDGE = Z_LID_BOT - 0.3
Y_OUT_FRONT = IN_Y0 - WALL
Z_ETH_BOT = Z_LID_BOT - ETH_BELOW_LID
Z_SIDE_SCREW = Z_LID_BOT - TAB_H / 2
X_TAB_FACE = IN_X1 - LID_GAP          # tab outer face, 0.2 off the inner wall

CORNERS = [(sx * PCB_HOLE, sy * PCB_HOLE) for sx in (-1, 1) for sy in (-1, 1)]
DISP_X = DISP_PCB[0] / 2 + DISP_GAP / 2
DISP_Y = 0.0
# visible area centre relative to the board centre (panel assumed centred on the board)
AA_DY = -HEADER_END * (AA_FROM_FLEX_END - AA_FROM_FAR_END) / 2
WINDOW = (AA[0] + 2 * WINDOW_MARGIN, AA[1] + 2 * WINDOW_MARGIN)

assert FLOOR + STANDOFF_H - INSERT_DEPTH >= PAD_DEPTH + 1.0, "insert hole too close to the foot pocket"
assert STANDOFF_H - PIN_BELOW_PCB >= 2.0
assert LID_T - DISP_INSERT_DEPTH >= 1.2
assert DISP_X + PANEL[0] / 2 + PANEL_CLR < IN_X1 - 0.3, "display pocket runs into the wall"
assert DISP_PCB[1] / 2 + 1.0 < abs(SIDE_SCREW_Y[0]) - TAB_W / 2, "lid tab hits a display board"
assert X_TAB_FACE - TAB_T > DISP_X + DISP_PCB[0] / 2 - 6, "sanity"
assert -(IN_Y0 + ETH_LID_CUT) >= DISP_PCB[1] / 2 + 2.0, "lid notch runs into the display boards"


def rrect(off, z0, h):
    return Pos(0, IN_CY, z0) * extrude(
        RectangleRounded(IN_W + 2 * off, IN_L + 2 * off, R_IN + off), h)


def cyl(d, z0, h, x=0, y=0):
    return Pos(x, y, z0) * Cylinder(d / 2, h, align=(Align.CENTER, Align.CENTER, Align.MIN))


def xcyl(d, x0, x1, y, z):
    """Cylinder along X from x0 to x1."""
    return Pos(min(x0, x1), y, z) * Rot(0, 90, 0) * Cylinder(
        d / 2, abs(x1 - x0), align=(Align.CENTER, Align.CENTER, Align.MIN))


def box(x0, x1, y0, y1, z0, z1):
    return Pos(x0, y0, z0) * Box(x1 - x0, y1 - y0, z1 - z0, align=Align.MIN)


# ------------------------------------------------------------------------ BASE
def make_base():
    shell = rrect(WALL, 0, Z_TOP)
    shell = chamfer(shell.edges().group_by(Axis.Z)[0], CHAMFER_BOTTOM)
    shell -= rrect(0, FLOOR, Z_TOP)
    shell -= rrect(WALL - LIP, Z_LEDGE, Z_TOP)

    for x, y in CORNERS:
        shell += cyl(BOSS_D, FLOOR - 0.01, STANDOFF_H + 0.01, x, y)
        shell -= cyl(INSERT_D, Z_PCB_BOT - INSERT_DEPTH, INSERT_DEPTH + 1, x, y)   # blind insert hole
        shell -= cyl(PAD_D, -1, PAD_DEPTH + 1, x, y)

    # lid screws: clearance hole + outside counterbore through both side walls
    for sx in (-1, 1):
        x_in, x_out = sx * IN_X1, sx * (IN_X1 + WALL)
        for y in SIDE_SCREW_Y:
            shell -= xcyl(SCREW_CLR, x_in - sx * 1, x_out + sx * 1, y, Z_SIDE_SCREW)
            shell -= xcyl(CBORE_D, x_out - sx * CBORE_DEPTH, x_out + sx * 1, y, Z_SIDE_SCREW)

    usb_z = Z_PCB_TOP + USB_Z_ABOVE_PCB_TOP
    usb = Plane.XZ.offset(-(IN_Y1 - 1)) * Pos(0, usb_z) * RectangleRounded(USB_W, USB_H, 1.5)
    shell -= extrude(usb, amount=WALL + 2, dir=(0, 1, 0))
    recess = Plane.XZ.offset(-(IN_Y1 + USB_WALL)) * Pos(0, usb_z) * \
        RectangleRounded(USB_RECESS_W, USB_RECESS_H, 3.0)
    shell -= extrude(recess, amount=WALL, dir=(0, 1, 0))

    # Ethernet U-slot through the front wall: round bottom, open to the top
    y0, y1 = Y_OUT_FRONT - 1, IN_Y0 + 1
    r = ETH_W / 2
    shell -= Pos(ETH_X, y0, Z_ETH_BOT + r) * Rot(-90, 0, 0) * Cylinder(
        r, y1 - y0, align=(Align.CENTER, Align.CENTER, Align.MIN))
    shell -= box(ETH_X - r, ETH_X + r, y0, y1, Z_ETH_BOT + r, Z_TOP + 1)
    return shell


# ------------------------------------------------------------------------- LID
def make_lid():
    lid = rrect(WALL - LIP - LID_GAP, Z_LID_BOT, LID_T)
    # Ethernet notch in the front edge, lined up with the wall slot
    n_len = ETH_LID_CUT + WALL + 2                      # from the notch end to past the lid edge
    notch = Pos(ETH_X, IN_Y0 + ETH_LID_CUT - n_len / 2, Z_LID_BOT - 1) * extrude(
        RectangleRounded(ETH_W, n_len, ETH_R_LID), LID_T + 2)
    lid -= notch

    # screw tabs, each with a sideways insert hole facing its wall
    for sx in (-1, 1):
        face = sx * X_TAB_FACE
        for y in SIDE_SCREW_Y:
            xa, xb = sorted((face, face - sx * TAB_T))
            lid += box(xa, xb, y - TAB_W / 2, y + TAB_W / 2, Z_LID_BOT - TAB_H, Z_LID_BOT + 0.01)
            lid -= xcyl(INSERT_D, face + sx * 1, face - sx * INSERT_DEPTH, y, Z_SIDE_SCREW)

    for sx in (-1, 1):
        cx, cy = sx * DISP_X, DISP_Y
        zp = Z_LID_BOT + PANEL_POCKET_DEPTH
        pw, pl = PANEL[0] + 2 * PANEL_CLR, PANEL[1] + 2 * PANEL_CLR
        lid -= box(cx - pw / 2, cx + pw / 2, cy - pl / 2, cy + pl / 2, Z_LID_BOT - 1, zp)
        # flex fold relief at the header end
        fy = cy + HEADER_END * pl / 2
        lid -= box(cx - FLEX_RELIEF[0] / 2, cx + FLEX_RELIEF[0] / 2,
                   min(fy, fy + HEADER_END * FLEX_RELIEF[1]), max(fy, fy + HEADER_END * FLEX_RELIEF[1]),
                   Z_LID_BOT - 1, zp)
        # solder joints of the two pin rows (2.5 mm in from each board end)
        for sgn, (rw, rl, rd) in ((HEADER_END, J2_RELIEF), (-HEADER_END, J4_RELIEF)):
            ry = cy + sgn * (DISP_PCB[1] / 2 - 2.5)
            lid -= box(cx - rw / 2, cx + rw / 2, ry - rl / 2, ry + rl / 2, Z_LID_BOT - 1, Z_LID_BOT + rd)
        # viewing window over the visible area, chamfered on top
        wy = cy + AA_DY
        lid -= box(cx - WINDOW[0] / 2, cx + WINDOW[0] / 2, wy - WINDOW[1] / 2, wy + WINDOW[1] / 2,
                   Z_LID_BOT, Z_TOP + 1)
        top_edges = [e for e in lid.edges().filter_by(Axis.Z, reverse=True)
                     .filter_by_position(Axis.Z, Z_TOP - 0.01, Z_TOP + 0.01)
                     if abs(e.center().X - cx) <= WINDOW[0] / 2 + 0.01
                     and abs(e.center().Y - wy) <= WINDOW[1] / 2 + 0.01]
        lid = chamfer(top_edges, WINDOW_CHAMFER)
        # display inserts, blind from the underside at the module's holes
        for hx in (-1, 1):
            for hy in (-1, 1):
                lid -= cyl(INSERT_D, Z_LID_BOT - 1, DISP_INSERT_DEPTH + 1,
                           cx + hx * DISP_HOLE_PITCH[0] / 2, cy + hy * DISP_HOLE_PITCH[1] / 2)
    return lid


# ------------------------------------------------------ reference parts (checks)
def make_refs():
    """Display boards + panels in place, and the hub PCB, for clearance checks/renders."""
    refs = {}
    refs['hub_pcb'] = box(-PCB / 2, PCB / 2, -PCB / 2, PCB / 2, Z_PCB_BOT, Z_PCB_TOP)
    boards, panels, aas = [], [], []
    for sx in (-1, 1):
        cx = sx * DISP_X
        boards.append(box(cx - DISP_PCB[0] / 2, cx + DISP_PCB[0] / 2, -DISP_PCB[1] / 2, DISP_PCB[1] / 2,
                          Z_LID_BOT - PCB_T, Z_LID_BOT))
        panels.append(box(cx - PANEL[0] / 2, cx + PANEL[0] / 2, -PANEL[1] / 2, PANEL[1] / 2,
                          Z_LID_BOT, Z_LID_BOT + 2.5))
        aas.append(box(cx - AA[0] / 2, cx + AA[0] / 2, AA_DY - AA[1] / 2, AA_DY + AA[1] / 2,
                       Z_LID_BOT + 2.5, Z_LID_BOT + 2.55))
    refs['disp_boards'] = boards[0] + boards[1]
    refs['disp_panels'] = panels[0] + panels[1]
    refs['disp_aa'] = aas[0] + aas[1]
    return refs


if __name__ == "__main__":
    out = Path(__file__).parent
    base, lid = make_base(), make_lid()
    for name, part in (("Hub_Base_v2", base), ("Hub_Lid_v2", lid)):
        export_step(part, str(out / f"{name}.step"))
        export_stl(part, str(out / f"{name}.stl"), tolerance=0.02, angular_tolerance=0.2)
        bb = part.bounding_box()
        print(f"{name}: {bb.size.X:.1f} x {bb.size.Y:.1f} x {bb.size.Z:.1f} mm, "
              f"volume {part.volume / 1000:.1f} cm3, valid={part.is_valid}")
    refdir = out / "refs"
    refdir.mkdir(exist_ok=True)
    for k, v in make_refs().items():
        export_stl(v, str(refdir / f"{k}.stl"))
    print(f"PCB bottom z={Z_PCB_BOT:.1f} top z={Z_PCB_TOP:.1f}, lid underside z={Z_LID_BOT:.1f}, top {Z_TOP:.1f}")
    print(f"side screws at z={Z_SIDE_SCREW:.2f}, y={SIDE_SCREW_Y}; display window {WINDOW[0]:.2f} x {WINDOW[1]:.2f}, "
          f"offset {AA_DY:+.2f} from the board centre")
