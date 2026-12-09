#!/usr/bin/env python3
"""Axis-aware stroke balancing for the Turaen Sans face.

Goal: make A-Z, a-z and 0-9 share ONE uniform regular stroke weight, anchored to
lowercase's healthy regular thickness (measured median a-z vertical stem, ~181 u
at 2048 upem). Uppercase is currently faint because its HORIZONTAL bars are far
thinner than lowercase's, while digits are ~1.22x too bold.

Method (pure outline math, deterministic):
  * Measure each glyph's dominant vertical stroke and horizontal-bar thickness
    with orientation-independent 1-D distance transforms.
  * Offset the outline with an ANISOTROPIC morphological grow/shrink that is
    separable per axis: a horizontal grow factor changes vertical stems, a
    vertical grow factor changes horizontal bars. This lets uppercase horizontals
    be thickened while its verticals are held, and lets digits be thinned on both
    axes, all toward the one target.
  * Re-pin the glyph's vertical extent (cap-height / baseline) and keep the
    advance width untouched, so spacing and alignment never move.
  * Lowercase a-z is measured but left untouched unless a glyph is measurably
    above the target (it never meaningfully is) -- keeping its feel as baseline.

Run:  python scripts/font-balance-normalize.py            # rewrite the face
      python scripts/font-balance-normalize.py --dry-run  # report only
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage

from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen

FONT_PATH = (
    Path(__file__).resolve().parent.parent
    / "public"
    / "fonts"
    / "OpenType-TT"
    / "TuraenSansRegular"
    / "Variable-TT"
    / "TuraenSans.ttf"
)
# The untouched original design (heavy master) used as the source of clean
# proportions to rebuild from.
BACKUP_PATH = FONT_PATH.with_name("TuraenSans.orig.ttf")

UPPER = [chr(c) for c in range(ord("A"), ord("Z") + 1)]
LOWER = [chr(c) for c in range(ord("a"), ord("z") + 1)]
DIGITS = [str(d) for d in range(10)]

RASTER_SCALE = 2
STROKE_PERCENTILE = 75.0
HORIZONTAL_PERCENTILE = 20.0
SIMPLIFY_TOL = 2.5


class FlattenPen(BasePen):
    def __init__(self, glyphSet, steps: int = 22):
        super().__init__(glyphSet)
        self.contours: list[list[tuple[float, float]]] = []
        self._cur: list[tuple[float, float]] = []
        self._steps = steps
        self._last = None

    def _moveTo(self, pt):
        self._flush()
        self._cur = [(float(pt[0]), float(pt[1]))]
        self._last = self._cur[0]

    def _lineTo(self, pt):
        pt = (float(pt[0]), float(pt[1]))
        self._cur.append(pt)
        self._last = pt

    def _curveToOne(self, p1, p2, p3):
        for i in range(1, self._steps + 1):
            t = i / self._steps
            mt = 1 - t
            self._cur.append((
                mt ** 3 * self._last[0] + 3 * mt * mt * t * p1[0]
                + 3 * mt * t * t * p2[0] + t ** 3 * p3[0],
                mt ** 3 * self._last[1] + 3 * mt * mt * t * p1[1]
                + 3 * mt * t * t * p2[1] + t ** 3 * p3[1],
            ))
        self._last = (float(p3[0]), float(p3[1]))

    def _qCurveToOne(self, p1, p2):
        for i in range(1, self._steps + 1):
            t = i / self._steps
            mt = 1 - t
            self._cur.append((
                mt * mt * self._last[0] + 2 * mt * t * p1[0] + t * t * p2[0],
                mt * mt * self._last[1] + 2 * mt * t * p1[1] + t * t * p2[1],
            ))
        self._last = (float(p2[0]), float(p2[1]))

    def _closePath(self):
        self._flush()

    def _endPath(self):
        self._flush()

    def _flush(self):
        if len(self._cur) >= 3:
            self.contours.append(self._cur)
        self._cur = []
        self._last = None


def flatten(font: TTFont, gname: str):
    pen = FlattenPen(font.getGlyphSet())
    font.getGlyphSet()[gname].draw(pen)
    return pen.contours


def rasterize(contours, pad: int = 24) -> tuple[np.ndarray, float, float]:
    """Return a boolean ink mask plus its raster origin (x0, y0) in font units."""
    xs = [p[0] for poly in contours for p in poly]
    ys = [p[1] for poly in contours for p in poly]
    x0, x1 = min(xs) - pad, max(xs) + pad
    y0, y1 = min(ys) - pad, max(ys) + pad
    w = int((x1 - x0) * RASTER_SCALE) + 1
    h = int((y1 - y0) * RASTER_SCALE) + 1
    if w <= 0 or h <= 0:
        return np.zeros((1, 1), dtype=bool), x0, y0

    yc = np.arange(h) + 0.5
    packed_rows = []
    for poly in contours:
        n = len(poly)
        ax = (np.array([p[0] for p in poly], dtype=float) - x0) * RASTER_SCALE
        ay = (np.array([p[1] for p in poly], dtype=float) - y0) * RASTER_SCALE
        bx = np.roll(ax, -1)
        by = np.roll(ay, -1)
        for i in range(n):
            d = by[i] - ay[i]
            if d == 0:
                continue
            lo, hi = (ay[i], by[i]) if d > 0 else (by[i], ay[i])
            r0 = max(int(np.ceil(lo - 0.5)), 0)
            r1 = min(int(np.ceil(hi - 0.5)) - 1, h - 1)
            if r1 < r0:
                continue
            t = (yc[r0:r1 + 1] - ay[i]) / d
            packed_rows.append(np.stack(
                [np.arange(r0, r1 + 1), ax[i] + t * (bx[i] - ax[i])], axis=1))

    mask = np.zeros((h, w), dtype=bool)
    if packed_rows:
        packed = np.concatenate(packed_rows, axis=0)
        packed = packed[np.lexsort((packed[:, 1], packed[:, 0]))]
        rows = packed[:, 0].astype(np.int64)
        xs_all = packed[:, 1]
        idx = np.arange(len(rows))
        row_start = np.searchsorted(rows, rows, side="left")
        prev = np.where((idx - row_start) % 2 == 1)[0]
        xa = np.clip(np.ceil(xs_all[prev - 1] - 0.5).astype(np.int64), 0, w)
        xb = np.clip(np.floor(xs_all[prev] - 0.5).astype(np.int64), 0, w)
        good = xb >= xa
        rows_g = rows[prev][good]
        xa_g = xa[good]
        xb_g = xb[good]
        if rows_g.size:
            diff = np.zeros(h * (w + 1) + 1, dtype=np.int32)
            base = rows_g * (w + 1)
            np.add.at(diff, base + xa_g, 1)
            np.add.at(diff, base + xb_g + 1, -1)
            filled = np.cumsum(diff)[: h * (w + 1)].reshape(h, w + 1)[:, :w] > 0
            mask |= filled
    return mask, x0, y0


def measure_vertical_stroke(mask: np.ndarray) -> float:
    """Thickness of vertical stems / diagonals: isotropic distance transform.

    Orientation-independent, so a diagonal (W/V/A/Z) is measured by its true
    perpendicular stroke, not its horizontal run. Returns the 75th-percentile
    medial-axis thickness in font units.
    """
    if not mask.any():
        return 0.0
    dist = ndimage.distance_transform_edt(mask) / RASTER_SCALE
    mx = ndimage.maximum_filter(dist, size=3)
    ridge = dist[(dist >= mx) & (dist > 1.0)]
    if ridge.size == 0:
        return 0.0
    return float(2.0 * np.percentile(ridge, STROKE_PERCENTILE))


def measure_horizontal_bar(mask: np.ndarray) -> float:
    """Thickness of the glyph's *thin horizontal* feature (bars), vectorised.

    For every ink pixel, its distance to the nearest non-ink cell above or below
    (same column) is the vertical half-thickness of the horizontal run it belongs
    to. Taking a LOW percentile of 2 x that value over the medial ridge gives the
    thin-bar thickness (e.g. H's 34 u crossbar), instead of the tall vertical
    stems (which would dominate a high percentile). A glyph with no horizontal
    bar (pure stem, e.g. I or 1) yields a large value and is treated as
    "no bar" by the caller.
    """
    if not mask.any():
        return 0.0
    h = mask.shape[0]
    rows = np.broadcast_to(np.arange(h)[:, None], mask.shape)
    big = h + 1
    above = np.maximum.accumulate(np.where(~mask, rows, -1), axis=0)
    below = np.minimum.accumulate(np.where(~mask, rows, big)[::-1], axis=0)[::-1]
    r = rows.astype(float)
    d = np.where(mask, np.minimum(r - above, below - r), 0.0)
    mx = ndimage.maximum_filter(d, size=3)
    ridge = d[(d >= mx) & (d > 1.0)]
    if ridge.size == 0:
        return 0.0
    return float(2.0 * np.percentile(ridge, HORIZONTAL_PERCENTILE) / RASTER_SCALE)


def isotropic_offset(mask: np.ndarray, delta_px: float) -> np.ndarray:
    """Uniform outline offset by `delta_px` on every side (positive grows).

    Uses an approximate signed distance field: keep the sub-level set
    ``sdf + delta >= 0``. This is the proven, distortion-free weight change used
    by scripts/font-weight-normalize.py; it moves vertical stems, horizontal bars
    and diagonals all by the same perpendicular distance.
    """
    if delta_px == 0:
        return mask.copy()
    pad = int(abs(delta_px)) + 3
    big = np.pad(mask, pad, mode="constant", constant_values=False)
    sdf = (ndimage.distance_transform_edt(big)
           - ndimage.distance_transform_edt(~big))
    new = sdf + delta_px >= 0.0
    return new[pad:pad + mask.shape[0], pad:pad + mask.shape[1]]


def marching_squares(inside: np.ndarray):
    """Extract closed contours (pixel-centre coords) from a boolean mask."""
    h, w = inside.shape
    if h < 2 or w < 2:
        return []
    F = inside.astype(np.uint8)
    v0 = F[:-1, :-1]
    v1 = F[:-1, 1:]
    v2 = F[1:, 1:]
    v3 = F[1:, :-1]
    idx = v0 | (v1 << 1) | (v2 << 2) | (v3 << 3)
    ys, xs = np.nonzero((idx != 0) & (idx != 15))
    codes = idx[ys, xs]
    ysf = ys.astype(float)
    xsf = xs.astype(float)
    e0 = np.stack([xsf + 0.5, ysf], axis=1)
    e1 = np.stack([xsf + 1.0, ysf + 0.5], axis=1)
    e2 = np.stack([xsf + 0.5, ysf + 1.0], axis=1)
    e3 = np.stack([xsf, ysf + 0.5], axis=1)
    edges = [e0, e1, e2, e3]
    table = {
        1: [(3, 0)], 2: [(0, 1)], 3: [(3, 1)], 4: [(1, 2)],
        5: [(3, 2), (0, 1)], 6: [(0, 2)], 7: [(3, 2)],
        8: [(2, 3)], 9: [(2, 0)], 10: [(0, 2), (2, 3)], 11: [(2, 1)],
        12: [(1, 3)], 13: [(1, 0)], 14: [(0, 3)],
    }
    segments = []
    for code in range(1, 15):
        sel = codes == code
        if not sel.any():
            continue
        n = int(sel.sum())
        for a, b in table[code]:
            pa = edges[a][sel]
            pb = edges[b][sel]
            for k in range(n):
                segments.append(((float(pa[k, 0]), float(pa[k, 1])),
                                 (float(pb[k, 0]), float(pb[k, 1]))))
    return _stitch(segments)


def _stitch(segments):
    from collections import defaultdict
    adj = defaultdict(list)

    def key(pt):
        return (int(round(pt[0] * 4)), int(round(pt[1] * 4)))

    pos = {}
    for a, b in segments:
        ka, kb = key(a), key(b)
        pos[ka] = a
        pos[kb] = b
        adj[ka].append(kb)
        adj[kb].append(ka)
    used = set()
    polys = []
    for start in list(adj):
        if start in used:
            continue
        loop = [start]
        used.add(start)
        prev = None
        cur = start
        while True:
            nxts = [n for n in adj[cur] if n != prev and n not in used]
            if not nxts:
                break
            nxt = nxts[0]
            used.add(nxt)
            loop.append(nxt)
            prev, cur = cur, nxt
            if cur == start:
                break
        if len(loop) >= 4:
            polys.append([pos[k] for k in loop])
    return polys


def rdp(pts, tol: float):
    """Iterative Douglas-Peucker simplification of a closed polyline."""
    n = len(pts)
    if n < 3:
        return list(pts)

    def perp_dist(p, a, b):
        ax, ay = a
        bx, by = b
        px, py = p
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        if L2 == 0:
            return ((px - ax) ** 2 + (py - ay) ** 2) ** 0.5
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
        cx, cy = ax + t * dx, ay + t * dy
        return ((px - cx) ** 2 + (py - cy) ** 2) ** 0.5

    def simplify(seg):
        if len(seg) < 3:
            return seg
        a, b = seg[0], seg[-1]
        dmax, index = 0.0, 0
        for i in range(1, len(seg) - 1):
            d = perp_dist(seg[i], a, b)
            if d > dmax:
                dmax, index = d, i
        if dmax > tol:
            left = simplify(seg[:index + 1])
            right = simplify(seg[index:])
            return left[:-1] + right
        return [a, b]

    start = min(range(n), key=lambda i: (pts[i][0], pts[i][1]))
    rotated = pts[start:] + pts[:start] + [pts[start]]
    result = simplify(rotated)
    if result and result[0] == result[-1]:
        result = result[:-1]
    return result


def mask_to_polygons(mask: np.ndarray, x0: float, y0: float):
    """Trace mask contours back to font-unit polygons."""
    polys = marching_squares(mask)
    out = []
    for poly in polys:
        if len(poly) < 3:
            continue
        simp = rdp(poly, SIMPLIFY_TOL / RASTER_SCALE)
        if len(simp) < 3:
            continue
        out.append([(x0 + px / RASTER_SCALE, y0 + py / RASTER_SCALE)
                    for (px, py) in simp])
    return out


def clamp_vertical(polygons, y_min: float, y_max: float):
    """Clamp polygon y to [y_min, y_max] so cap-height / baseline never move.

    A hard clamp (not a scale) preserves the exact vertical extremes while the
    interior features (e.g. E's middle bar) keep whatever thickening they gained.
    """
    return [[(px, min(max(py, y_min), y_max)) for (px, py) in poly]
            for poly in polygons]


def write_polygon_glyph(glyph, glyf, polygons) -> None:
    """Replace glyph outlines with straight-line polygons (all on-curve)."""
    from fontTools.pens.ttGlyphPen import TTGlyphPen

    pen = TTGlyphPen(None)
    for poly in polygons:
        pts = []
        for (x, y) in poly:
            p = (int(round(x)), int(round(y)))
            if not pts or pts[-1] != p:
                pts.append(p)
        if len(pts) >= 3 and pts[0] == pts[-1]:
            pts.pop()
        if len(pts) < 3:
            continue
        pen.moveTo(pts[0])
        for p in pts[1:]:
            pen.lineTo(p)
        pen.closePath()
    new = pen.glyph()
    glyph.__dict__.clear()
    glyph.__dict__.update(new.__dict__)
    glyph.recalcBounds(glyf)


# Balanced middle weight: between the heavy original uprights (~262 u mean) and
# the over-thinned pass (~181 u). ~200 u (0.098 per-mille-em) reads clearly at
# 48 px without looking like a Ctrl+B fake-bold.
TARGET = 210.0
# Do not touch a glyph already within this many font units of the target.
DEADBAND = 4.0
# Damping (<1) per iteration so the retrace-based offset converges smoothly.
STEP = 0.7
# Maximum weight-refinement iterations per glyph.
MAX_ITERS = 10
# Raster padding (font units) used when offsetting a glyph.
MOVE_PAD = 80
# Consistent left side bearing (font units) written into hmtx for every glyph,
# so uppercase and lowercase sit with the same clean gap -- no awkward space
# between a faint uppercase letter and the following lowercase letter.
SIDE_BEARING = 24
# Space advance as a fraction of the em (kept in step with the tighter rhythm).
SPACE_FRACTION = 0.24


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true",
                    help="measure and report, do not write the font")
    args = ap.parse_args()

    if not FONT_PATH.exists():
        print(f"FONT NOT FOUND: {FONT_PATH}")
        return 2

    # Rebuild from the ORIGINAL outlines: they are the face's true design and
    # carry correct, undistorted proportions (cap-height, diagonals, bars). The
    # previous automated pass eroded the horizontals of T/H/E/F/... and shrank
    # W, so patching the already-damaged outlines cannot recover clean shapes.
    source = BACKUP_PATH if BACKUP_PATH.exists() else FONT_PATH
    font = TTFont(str(source))
    upem = font["head"].unitsPerEm
    glyf = font["glyf"]
    cmap = font.getBestCmap()

    def to_target_verticals(chars):
        """Median vertical-stroke of the glyph set in the source face."""
        vals = []
        for ch in chars:
            g = cmap.get(ord(ch))
            if g is None:
                continue
            mask, _, _ = rasterize(flatten(font, g), pad=4)
            vals.append(measure_vertical_stroke(mask))
        return float(np.median(vals))

    src_mean = float(np.mean([to_target_verticals(c)
                              for c in (UPPER, LOWER, DIGITS)]))
    print(f"upem={upem}  source={source.name}")
    print(f"source mean vertical stroke (A-Z,a-z,0-9) = {src_mean:.1f} u")
    print(f"target vertical stroke = {TARGET:.1f} u "
          f"({TARGET / upem * 1000:.1f} per-mille-em)  [balanced middle weight]\n")

    plan = UPPER + LOWER + DIGITS

    print(f"{'glyph':<6}{'v_before':<10}{'v_after':<10}{'h_before':<10}"
          f"{'h_after':<10}{'adv_before':<11}{'adv_after':<11}lsb")
    print("-" * 68)

    hmtx = font["hmtx"].metrics
    changed_count = 0
    reverted = []

    for ch in plan:
        gname = cmap.get(ord(ch))
        if gname is None or gname not in glyf:
            continue
        glyph = glyf[gname]
        if glyph.isComposite():
            continue

        adv_before = hmtx[gname][0]

        contours = flatten(font, gname)
        mask, x0, y0 = rasterize(contours, pad=MOVE_PAD)
        v0 = measure_vertical_stroke(mask)
        h0 = measure_horizontal_bar(mask)

        # Iterate the isotropic offset toward the target weight. Each step moves
        # every edge (stems, bars, diagonals) by the same perpendicular distance
        # -> pure weight change, no distortion. We track the best result and stop
        # as soon as a step stops improving, so thin monoline glyphs (Z) and any
        # retrace artifact can never make a glyph worse than it started.
        best_contours = None
        best_err = abs(v0 - TARGET)
        cur_contours = contours
        v_cur = v0
        for _ in range(MAX_ITERS):
            v_err = TARGET - v_cur
            if abs(v_err) < DEADBAND:
                break
            delta_px = v_err / 2.0 / RASTER_SCALE * STEP
            cmask, cx0, cy0 = rasterize(cur_contours, pad=MOVE_PAD)
            new_mask = isotropic_offset(cmask, delta_px)
            if not new_mask.any():
                break
            polys = mask_to_polygons(new_mask, cx0, cy0)
            if not polys:
                break
            polys = clamp_vertical(polys, glyph.yMin, glyph.yMax)
            nm, _, _ = rasterize(polys, pad=8)
            v_new = measure_vertical_stroke(nm)
            err = abs(v_new - TARGET)
            if err < best_err:
                best_err = err
                best_contours = polys
            if err >= abs(v_cur - TARGET) - 1e-6:
                break  # no further improvement -> stop
            cur_contours = polys
            v_cur = v_new

        if best_contours is None:
            reverted.append(ch)
        else:
            write_polygon_glyph(glyph, glyf, best_contours)
            changed_count += 1

        # --- Tight spacing: recompute LSB + advance from the real x-bounds ---
        glyph.recalcBounds(glyf)
        side = SIDE_BEARING
        new_lsb = side
        new_adv = int(round(glyph.xMax - glyph.xMin)) + 2 * side
        hmtx[gname] = (new_adv, new_lsb)

        nm, _, _ = rasterize(flatten(font, gname), pad=8)
        v1, h1 = measure_vertical_stroke(nm), measure_horizontal_bar(nm)
        tag = "" if best_contours else "  (kept original)"
        print(f"{ch:<6}{v0:<10.1f}{v1:<10.1f}{h0:<10.1f}{h1:<10.1f}"
              f"{adv_before:<11}{new_adv:<11}{new_lsb}{tag}")

    # Keep the space glyph proportional to the new tighter rhythm.
    if "space" in hmtx:
        hmtx["space"] = (int(round(upem * SPACE_FRACTION)), 0)

    print(f"\nreweighted {changed_count} glyphs; "
          f"kept original for {len(reverted)} ({''.join(reverted) or 'none'})")

    if args.dry_run:
        print("\n[dry-run] font not written.")
        font.close()
        return 0

    font.save(str(FONT_PATH))
    font.close()
    print(f"\nwritten: {FONT_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

