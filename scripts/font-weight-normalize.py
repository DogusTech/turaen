#!/usr/bin/env python3
"""Mathematically equalize stroke thickness across the Turaen Sans face.

Reference: uppercase ``I``'s real stroke thickness (measured, unchanged) is the
"light, clean" weight target. Every other A-Z / a-z glyph is thinned so its
strokes come down to that reference weight, without ever making a glyph heavier
and while preserving its baseline / cap-height alignment.

Method (repeatable, pure outline math, no AI):

  1. Measure ``I`` -> ``ref`` via a raster distance transform (medial-axis
     thickness, orientation-independent, so diagonals like W/V/A/Z are measured
     by their true perpendicular stroke, not their horizontal run).
  2. For each glyph, erode the filled outline inward by ``delta = (thickness -
     ref) / 2`` using the distance transform, then trace the eroded boundary
     with marching squares and simplify it with Douglas-Peucker. Erosion removes
     ``delta`` from every side -- vertical stems, diagonals and curves alike --
     so the total stroke drops uniformly by exactly ``2*delta``.
  3. Re-pin the vertical extent so the cap-height and baseline stay put, write
     the new contour back into ``glyf`` and save in place.
     ``OS/2.usWeightClass`` stays 400 and ``font-synthesis-weight: none`` is
     untouched in CSS because the face stays a single 400-weight static font.

Run:  python scripts/font-weight-normalize.py            # rewrite the face
      python scripts/font-weight-normalize.py --dry-run  # report only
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
BACKUP_PATH = FONT_PATH.with_name("TuraenSans.orig.ttf")

UPPER = [chr(c) for c in range(ord("A"), ord("Z") + 1)]
LOWER = [chr(c) for c in range(ord("a"), ord("z") + 1)]
LETTER_ORDER = UPPER + LOWER

# Maximum fraction of a glyph's own thickness we will ever erode away.
MAX_ERODE_FRACTION = 0.40
# Raster oversample used by the distance-transform thickness measurement.
RASTER_SCALE = 2
# Douglas-Peucker tolerance (raster px) for simplifying traced contours.
SIMPLIFY_TOL = 3.0


class FlattenPen(BasePen):
    """Flatten outlines into straight-segment polygons for scanline sampling."""

    def __init__(self, glyphSet, steps: int = 22):
        super().__init__(glyphSet)
        self.contours: list[list[tuple[float, float]]] = []
        self._cur: list[tuple[float, float]] = []
        self._steps = steps
        self._last: tuple[float, float] | None = None

    def _moveTo(self, pt):  # noqa: N802
        self._flush()
        self._cur = [(float(pt[0]), float(pt[1]))]
        self._last = self._cur[0]

    def _lineTo(self, pt):  # noqa: N802
        pt = (float(pt[0]), float(pt[1]))
        self._cur.append(pt)
        self._last = pt

    def _curveToOne(self, p1, p2, p3):  # noqa: N802
        for i in range(1, self._steps + 1):
            t = i / self._steps
            mt = 1 - t
            x = (mt**3 * self._last[0] + 3 * mt * mt * t * p1[0]
                 + 3 * mt * t * t * p2[0] + t**3 * p3[0])
            y = (mt**3 * self._last[1] + 3 * mt * mt * t * p1[1]
                 + 3 * mt * t * t * p2[1] + t**3 * p3[1])
            self._cur.append((float(x), float(y)))
        self._last = (float(p3[0]), float(p3[1]))

    def _qCurveToOne(self, p1, p2):  # noqa: N802
        for i in range(1, self._steps + 1):
            t = i / self._steps
            mt = 1 - t
            x = mt * mt * self._last[0] + 2 * mt * t * p1[0] + t * t * p2[0]
            y = mt * mt * self._last[1] + 2 * mt * t * p1[1] + t * t * p2[1]
            self._cur.append((float(x), float(y)))
        self._last = (float(p2[0]), float(p2[1]))

    def _closePath(self):  # noqa: N802
        self._flush()

    def _endPath(self):  # noqa: N802
        self._flush()

    def _flush(self):
        if len(self._cur) >= 3:
            self.contours.append(self._cur)
        self._cur = []
        self._last = None


def flatten(font: TTFont, gname: str) -> list[list[tuple[float, float]]]:
    pen = FlattenPen(font.getGlyphSet())
    font.getGlyphSet()[gname].draw(pen)
    return pen.contours


def _rasterize(contours, pad: int = 6) -> np.ndarray:
    """Boolean ink mask at RASTER_SCALE oversample (even-odd, vectorised)."""
    xs = [p[0] for poly in contours for p in poly]
    ys = [p[1] for poly in contours for p in poly]
    x0, x1 = min(xs) - pad, max(xs) + pad
    y0, y1 = min(ys) - pad, max(ys) + pad
    w = int((x1 - x0) * RASTER_SCALE) + 1
    h = int((y1 - y0) * RASTER_SCALE) + 1
    if w <= 0 or h <= 0:
        return np.zeros((1, 1), dtype=bool)

    yc = np.arange(h) + 0.5
    row_xs: list[np.ndarray] = []
    for poly in contours:
        n = len(poly)
        ax = np.array([p[0] for p in poly], dtype=float)
        ay = np.array([p[1] for p in poly], dtype=float)
        bx = np.roll(ax, -1)
        by = np.roll(ay, -1)
        ax = (ax - x0) * RASTER_SCALE
        bx = (bx - x0) * RASTER_SCALE
        ay = (ay - y0) * RASTER_SCALE
        by = (by - y0) * RASTER_SCALE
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
            xs_line = ax[i] + t * (bx[i] - ax[i])
            row_xs.append(np.stack([np.arange(r0, r1 + 1), xs_line], axis=1))

    mask = np.zeros((h, w), dtype=bool)
    if row_xs:
        packed = np.concatenate(row_xs, axis=0)
        packed = packed[np.lexsort((packed[:, 1], packed[:, 0]))]
        rows = packed[:, 0].astype(np.int64)
        xs_all = packed[:, 1]
        idx = np.arange(len(rows))
        row_start = np.searchsorted(rows, rows, side="left")
        prev = np.where((idx - row_start) % 2 == 1)[0]
        xa = np.clip(np.ceil(xs_all[prev - 1] - 0.5).astype(np.int64), 0, w)
        xb = np.clip(np.floor(xs_all[prev] - 0.5).astype(np.int64), 0, w)
        for r, a, b in zip(rows[prev], xa, xb):
            if b >= a:
                mask[r, a:b + 1] = True
    return mask


def true_stroke(contours, percentile: float = 75.0) -> float:
    """Orientation-independent stroke thickness = 2 x ridge-radius percentile.

    Uses a high percentile of the medial-axis radius so the *dominant* (thickest)
    stroke of a glyph sets its value -- important for letters like B/C/G whose
    stem is noticeably heavier than their bowls. ASCII ``I`` is a single uniform
    stroke, so its value is identical at any percentile.
    """
    mask = _rasterize(contours)
    if not mask.any():
        return 0.0
    dist = ndimage.distance_transform_edt(mask) / RASTER_SCALE
    mx = ndimage.maximum_filter(dist, size=3)
    ridge = dist[(dist >= mx) & (dist > 1.0)]
    if ridge.size == 0:
        return 0.0
    return float(2.0 * np.percentile(ridge, percentile))


def erode_to_contours(contours, delta: float, pad: int = 24, iso: float = None,
                      simplify_tol: float = 3.0, repin_axis: str = "y"):
    """Erode the filled glyph inward by ``delta`` font units and re-extract contours.

    This is the exact, orientation-independent weight reduction: render the
    glyph, compute the interior distance transform, keep the sub-level set
    ``distance >= delta`` (a morphological erosion by ``delta``), then trace the
    boundary of that set with marching squares and simplify with Douglas-Peucker.
    Vertical stems, diagonals and curves all lose ``delta`` on each side, so
    total thickness drops by ``2*delta`` uniformly.

    When ``repin`` is set the simplified outline is linearly rescaled about its
    bounding-box centre so its bbox matches the original glyph's bbox, keeping
    xMin/xMax/yMin/yMax (and therefore advance, sidebearings and baseline/cap
    alignment) identical to the untouched glyph.

    Returns a list of closed polygons (font-unit coordinates), or None if the
    shape vanished (delta too large for this glyph).
    """
    mask = _rasterize(contours, pad=pad)
    if not mask.any():
        return None
    dist = ndimage.distance_transform_edt(mask)  # in raster pixels
    level = delta * RASTER_SCALE
    eroded = dist >= (level if iso is None else iso)
    if not eroded.any():
        return None

    xs = [p[0] for poly in contours for p in poly]
    ys = [p[1] for poly in contours for p in poly]
    x0, y0 = min(xs) - pad, min(ys) - pad

    polys = marching_squares(eroded)
    out: list[list[tuple[float, float]]] = []
    for poly in polys:
        if len(poly) < 3:
            continue
        simp = rdp(poly, simplify_tol)
        if len(simp) < 3:
            continue
        out.append([
            (x0 + px / RASTER_SCALE, y0 + py / RASTER_SCALE) for (px, py) in simp
        ])
    if not out:
        return None

    if repin_axis:
        out = _repin_bbox(out, (min(xs), min(ys), max(xs), max(ys)), repin_axis)
    return out


def _repin_bbox(polygons, target, axis: str = "y"):
    """Scale about bbox centre on the chosen axis so ``polygons`` match ``target``.

    ``axis='y'`` preserves the cap-height / baseline (top & bottom) extremes so
    letters keep their vertical alignment, while horizontal stroke thinning is
    untouched. ``axis='xy'`` preserves both dimensions (used only for glyphs
    whose width is not a stroke, e.g. setting width for a few shapes).
    """
    tx0, ty0, tx1, ty1 = target
    xs = [p[0] for poly in polygons for p in poly]
    ys = [p[1] for poly in polygons for p in poly]
    cx0, cy0, cx1, cy1 = min(xs), min(ys), max(xs), max(ys)
    sx = (tx1 - tx0) / (cx1 - cx0) if (axis in ("xy", "x") and cx1 > cx0) else 1.0
    sy = (ty1 - ty0) / (cy1 - cy0) if (axis in ("xy", "y") and cy1 > cy0) else 1.0
    ccx, ccy = (cx0 + cx1) / 2.0, (cy0 + cy1) / 2.0
    tcx, tcy = (tx0 + tx1) / 2.0, (ty0 + ty1) / 2.0
    return [
        [((px - ccx) * sx + tcx, (py - ccy) * sy + tcy) for (px, py) in poly]
        for poly in polygons
    ]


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

    # Treat the closed loop as an open one anchored at two extreme points.
    start = min(range(n), key=lambda i: (pts[i][0], pts[i][1]))
    rotated = pts[start:] + pts[:start] + [pts[start]]
    result = simplify(rotated)
    if result and result[0] == result[-1]:
        result = result[:-1]
    return result


def marching_squares(inside: np.ndarray, level: float = 0.5):
    """Extract closed contours from a boolean mask via vectorised marching squares."""
    h, w = inside.shape
    if h < 2 or w < 2:
        return []
    F = inside.astype(np.uint8)
    # 2x2 corner values in cell layout: v0=bl, v1=br, v2=tr, v3=tl
    v0 = F[:-1, :-1]
    v1 = F[:-1, 1:]
    v2 = F[1:, 1:]
    v3 = F[1:, :-1]
    idx = v0 | (v1 << 1) | (v2 << 2) | (v3 << 3)

    ys, xs = np.nonzero((idx != 0) & (idx != 15))
    codes = idx[ys, xs]

    ys_f = ys.astype(float)
    xs_f = xs.astype(float)
    # Crossing for edge 0 (bl-br): bottom row y=row; x depends on which of v0/v1.
    e0 = np.stack([xs_f + 0.5, ys_f], axis=1)            # bottom edge midpoint
    e1 = np.stack([xs_f + 1.0, ys_f + 0.5], axis=1)      # right edge midpoint
    e2 = np.stack([xs_f + 0.5, ys_f + 1.0], axis=1)      # top edge midpoint
    e3 = np.stack([xs_f, ys_f + 0.5], axis=1)            # left edge midpoint
    edges = [e0, e1, e2, e3]

    # Case table: list of (edge_a, edge_b) segments per case index.
    table = {
        1: [(3, 0)], 2: [(0, 1)], 3: [(3, 1)], 4: [(1, 2)],
        5: [(3, 2), (0, 1)], 6: [(0, 2)], 7: [(3, 2)],
        8: [(2, 3)], 9: [(2, 0)], 10: [(0, 2), (2, 3)], 11: [(2, 1)],
        12: [(1, 3)], 13: [(1, 0)], 14: [(0, 3)],
    }
    segments: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for code in range(1, 15):
        sel = codes == code
        if not sel.any():
            continue
        n = int(sel.sum())
        for a, b in table[code]:
            pa = edges[a][sel]
            pb = edges[b][sel]
            for k in range(n):
                segments.append(
                    ((float(pa[k, 0]), float(pa[k, 1])),
                     (float(pb[k, 0]), float(pb[k, 1])))
                )
    return _stitch(segments)


def _stitch(segments):
    """Stitch unordered marching-squares segments into closed polygons."""
    from collections import defaultdict
    adj: dict[tuple[int, int], list[tuple[int, int]]] = defaultdict(list)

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


def _write_polygon_glyph(glyph, glyf, polygons) -> None:
    """Replace ``glyph`` outlines with straight-line ``polygons`` (all on-curve).

    Uses ``TTGlyphPen`` so the resulting ``glyf`` entry has correct endPts,
    flags and coordinates; every vertex is an on-curve point, which is a valid
    simple TrueType outline.
    """
    from fontTools.pens.ttGlyphPen import TTGlyphPen

    pen = TTGlyphPen(None)
    for poly in polygons:
        # Round + de-duplicate consecutive identical points.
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


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true",
                    help="measure and report, do not write the font")
    args = ap.parse_args()

    if not FONT_PATH.exists():
        print(f"FONT NOT FOUND: {FONT_PATH}")
        return 2

    font = TTFont(str(FONT_PATH))
    upem = font["head"].unitsPerEm
    glyf = font["glyf"]
    cmap = font.getBestCmap()

    # 1. Reference = uppercase I's measured stroke (never modified).
    i_contours = flatten(font, "I")
    ref = true_stroke(i_contours)
    print(f"reference stroke (uppercase I) = {ref:.1f} u  (upem={upem})")

    before: dict[str, float] = {}
    after: dict[str, float] = {}

    # 2. Thin every letter glyph (skip I itself and anything already light).
    for ch in LETTER_ORDER:
        gname = cmap.get(ord(ch))
        if gname is None or gname not in glyf:
            continue
        contours = flatten(font, gname)
        w = true_stroke(contours)
        before[ch] = w
        glyph = glyf[gname]
        if w <= 0 or ch == "I" or w <= ref or glyph.isComposite():
            continue
        delta = min(0.5 * (w - ref), w * MAX_ERODE_FRACTION)
        eroded = erode_to_contours(contours, delta, simplify_tol=SIMPLIFY_TOL)
        if eroded is None:
            continue
        _write_polygon_glyph(glyph, glyf, eroded)

    # 3. Re-measure with the same orientation-independent metric.
    for ch in LETTER_ORDER:
        gname = cmap.get(ord(ch))
        if gname is None or gname not in glyf:
            continue
        after[ch] = true_stroke(flatten(font, gname))

    print(f"\n{'glyph':<6}{'before':<10}{'after':<10}{'ratio_after/I':<14}")
    print("-" * 42)
    worst = 0.0
    for ch in LETTER_ORDER:
        if ch not in before:
            continue
        b = before[ch]
        a = after.get(ch, b)
        ratio = (a / ref) if ref else 0.0
        worst = max(worst, ratio)
        flag = "  <== still heavy" if ratio > 1.10 else ""
        print(f"{ch:<6}{b:<10.1f}{a:<10.1f}{ratio:<14.3f}{flag}")
    print(f"\nworst post-normalization ratio to I: {worst:.3f}")

    if args.dry_run:
        print("\n[dry-run] font not written.")
        font.close()
        return 0

    if not BACKUP_PATH.exists():
        import shutil
        shutil.copy2(FONT_PATH, BACKUP_PATH)
        print(f"backup written: {BACKUP_PATH}")
    font.save(str(FONT_PATH))
    font.close()
    print(f"\nwritten: {FONT_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
