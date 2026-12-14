"""
Rebuild the Turaen Sans Web-TT web fonts from the complete Variable-TT source.

Why: the shipped Web-TT build had empty (zero-contour) outlines for every
lowercase glyph a-z, so only A-Z rendered on /turaen. The Variable-TT
TuraenSans.ttf carries the full set of outlines with identical glyph order,
cmap, unitsPerEm and advance widths, so we re-emit TTF/WOFF/WOFF2 from it.

Run from the repository root:
    python scripts/rebuild-web-tt.py
"""

from pathlib import Path

from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "public/fonts/OpenType-TT/TuraenSansRegular/Variable-TT/TuraenSans.ttf"
OUT_DIR = ROOT / "public/fonts/OpenType-TT/TuraenSansRegular/Web-TT"


def main() -> None:
    font = TTFont(str(SRC))

    # Recompute bounding boxes / metrics so the rebuilt web fonts are clean.
    font["head"].modified = 0
    if "glyf" in font:
        font["glyf"].compile(font)

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    ttf_path = OUT_DIR / "TuraenSans.ttf"
    woff_path = OUT_DIR / "TuraenSans.woff"
    woff2_path = OUT_DIR / "TuraenSans.woff2"

    font.save(str(ttf_path))

    font.flavor = "woff"
    font.save(str(woff_path))

    font.flavor = "woff2"
    font.save(str(woff2_path))

    print("Wrote:")
    for p in (ttf_path, woff_path, woff2_path):
        print(f"  {p.relative_to(ROOT)} ({p.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
