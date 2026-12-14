#!/usr/bin/env python3
"""Render the Turaen Sans face (current vs. the ``.orig.ttf`` backup) to a PNG.

Draws a sample uppercase/lowercase pangram with each face into a stacked image so
the weight equalisation can be eyeballed (before on top, after below). Uses only
fontTools + PIL -- no font installation required.

Run:  python scripts/font-render-compare.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen

HERE = Path(__file__).resolve().parent
FONT_DIR = (
    HERE.parent / "public" / "fonts" / "OpenType-TT" / "TuraenSansRegular"
    / "Variable-TT"
)
AFTER = FONT_DIR / "TuraenSans.ttf"
BEFORE = FONT_DIR / "TuraenSans.orig.ttf"

SAMPLE = "Welcome back. Where should we pick up?\nHNWMVXYZABDOKQRST - uppercase weight check"
PX = 34  # pixels per em


class Pen(BasePen):
    """Collect outlines as polylines (flattened) for PIL drawing."""

    def __init__(self, glyphSet, steps: int = 16):
        super().__init__(glyphSet)
        self.polys: list[list[tuple[float, float]]] = []
        self._cur: list[tuple[float, float]] = []
        self._steps = steps
        self._last = None

    def _moveTo(self, pt):  # noqa: N802
        self._flush()
        self._cur = [pt]
        self._last = pt

    def _lineTo(self, pt):  # noqa: N802
        self._cur.append(pt)
        self._last = pt

    def _curveToOne(self, p1, p2, p3):  # noqa: N802
        for i in range(1, self._steps + 1):
            t = i / self._steps
            mt = 1 - t
            self._cur.append((
                mt**3 * self._last[0] + 3 * mt**2 * t * p1[0]
                + 3 * mt * t**2 * p2[0] + t**3 * p3[0],
                mt**3 * self._last[1] + 3 * mt**2 * t * p1[1]
                + 3 * mt * t**2 * p2[1] + t**3 * p3[1],
            ))
        self._last = p3

    def _qCurveToOne(self, p1, p2):  # noqa: N802
        for i in range(1, self._steps + 1):
            t = i / self._steps
            mt = 1 - t
            self._cur.append((
                mt**2 * self._last[0] + 2 * mt * t * p1[0] + t**2 * p2[0],
                mt**2 * self._last[1] + 2 * mt * t * p1[1] + t**2 * p2[1],
            ))
        self._last = p2

    def _closePath(self):  # noqa: N802
        self._flush()

    def _endPath(self):  # noqa: N802
        self._flush()

    def _flush(self):
        if len(self._cur) >= 3:
            self.polys.append(self._cur)
        self._cur = []
        self._last = None


def render(font_path: Path, lines: list[str]) -> Image.Image:
    font = TTFont(str(font_path))
    upem = font["head"].unitsPerEm
    cmap = font.getBestCmap()
    hmtx = font["hmtx"].metrics
    gs = font.getGlyphSet()
    scale = PX / upem

    lines = SAMPLE.split("\n")
    pad, gap = 20, 26
    line_h = int(1.25 * PX)
    width = 980
    height = pad * 2 + line_h * len(lines) + gap
    img = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(img)

    y = pad
    for line in lines:
        pen_x = pad
        baseline = y + line_h - 6
        for ch in line:
            g = cmap.get(ord(ch))
            if g is None:
                pen_x += int(0.5 * PX)
                continue
            pen = Pen(gs)
            gs[g].draw(pen)
            for poly in pen.polys:
                pts = [(pen_x + px * scale, baseline - py * scale)
                       for (px, py) in poly]
                draw.polygon(pts, fill="#111827")
            pen_x += int(hmtx[g][0] * scale)
        y += line_h
    return img


def main() -> int:
    if not AFTER.exists() or not BEFORE.exists():
        print("missing font(s):", AFTER, BEFORE)
        return 2
    before = render(BEFORE, [])
    after = render(AFTER, [])
    combined = Image.new("RGB", (before.width, before.height + after.height + 30),
                         "white")
    combined.paste(before, (0, 0))
    combined.paste(after, (0, before.height + 30))
    out = HERE / "font-compare.png"
    combined.save(out)
    print("wrote", out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
