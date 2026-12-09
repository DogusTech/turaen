#!/usr/bin/env python3
"""Measure per-glyph true stroke thickness of the Turaen Sans face.

Reports A-Z, a-z and 0-9 with an orientation-independent distance-transform
metric so diagonals (W/V/A/Z) are measured by their true perpendicular stroke.
Prints the median lowercase stroke (the visual baseline) and each glyph's ratio
to that baseline.

Run:  python scripts/font-balance-measure.py
"""

from __future__ import annotations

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

UPPER = [chr(c) for c in range(ord("A"), ord("Z") + 1)]
LOWER = [chr(c) for c in range(ord("a"), ord("z") + 1)]
DIGITS = [str(d) for d in range(10)]
RASTER_SCALE = 2
STROKE_PERCENTILE = 75.0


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


def _rasterize(contours, pad: int = 6) -> np.ndarray:
    xs = [p[0] for poly in contours for p in poly]
    ys = [p[1] for poly in contours for p in poly]
    x0, x1 = min(xs) - pad, max(xs) + pad
    y0, y1 = min(ys) - pad, max(ys) + pad
    w = int((x1 - x0) * RASTER_SCALE) + 1
    h = int((y1 - y0) * RASTER_SCALE) + 1
    if w <= 0 or h <= 0:
        return np.zeros((1, 1), dtype=bool)

    yc = np.arange(h) + 0.5
    row_xs = []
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
            row_xs.append(np.stack(
                [np.arange(r0, r1 + 1), ax[i] + t * (bx[i] - ax[i])], axis=1))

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
        good = xb >= xa
        rows_g = rows[prev][good]
        xa_g = xa[good]
        xb_g = xb[good]
        if rows_g.size:
            # Vectorised span fill via a flat difference array.
            diff = np.zeros(h * (w + 1) + 1, dtype=np.int32)
            base = rows_g * (w + 1)
            np.add.at(diff, base + xa_g, 1)
            np.add.at(diff, base + xb_g + 1, -1)
            filled = np.cumsum(diff)[: h * (w + 1)].reshape(h, w + 1)[:, :w] > 0
            mask |= filled
    return mask


def true_stroke(contours, percentile: float = STROKE_PERCENTILE) -> float:
    mask = _rasterize(contours)
    if not mask.any():
        return 0.0
    dist = ndimage.distance_transform_edt(mask) / RASTER_SCALE
    mx = ndimage.maximum_filter(dist, size=3)
    ridge = dist[(dist >= mx) & (dist > 1.0)]
    if ridge.size == 0:
        return 0.0
    return float(2.0 * np.percentile(ridge, percentile))


def main() -> int:
    font = TTFont(str(FONT_PATH))
    upem = font["head"].unitsPerEm
    cmap = font.getBestCmap()

    def measure(ch):
        g = cmap.get(ord(ch))
        if g is None:
            return None
        return true_stroke(flatten(font, g))

    low = {c: measure(c) for c in LOWER}
    low = {k: v for k, v in low.items() if v}
    base = float(np.median(list(low.values())))
    print(f"upem={upem}  usWeightClass={font['OS/2'].usWeightClass}")
    print(f"lowercase baseline (median a-z stroke) = {base:.1f} u "
          f"({base / upem * 1000:.1f} per-mille-em)\n")

    for label, chars in (("A-Z", UPPER), ("a-z", LOWER), ("0-9", DIGITS)):
        print(f"== {label} ==")
        vals = []
        for c in chars:
            s = measure(c)
            if s is None:
                continue
            vals.append(s)
            print(f"  {c:<3} stroke={s:<8.1f} ratio_to_a-z={s / base:<7.3f}")
        if vals:
            print(f"  mean={np.mean(vals):.1f}  median={np.median(vals):.1f}  "
                  f"min={min(vals):.1f}  max={max(vals):.1f}\n")
    font.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
