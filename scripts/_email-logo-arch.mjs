/**
 * Rasterises the Turaen "arch" brand mark into a jimp image.
 *
 * The mark is a single stroked arch: a cubic Bézier from (112,348) through the
 * apex near (256,168) to (400,348) in a 512x512 viewBox, stroked at width 76
 * with round caps. We reproduce it by sampling the curve densely and filling
 * every pixel whose distance to the polyline is within half the stroke width —
 * giving a smooth, anti-aliased arch at any size without a vector renderer.
 */

const VB = 512;

/** Cubic Bézier point at t. */
function cubic(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/** Distance from a point to a line segment. */
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * Blits the arch mark into `img` inside the box (bx, by, bw, bh).
 * @param {import('jimp').Jimp} img
 */
export function blitRoundedArch(img, bx, by, bw, bh, colorRGBA) {
  // Build a dense polyline approximating the two mirrored cubic segments.
  const pts = [];
  const s = bw / VB; // uniform scale from the 512 viewBox to the target box
  const segs = [
    [{ x: 112, y: 348 }, { x: 138, y: 282 }, { x: 163, y: 168 }, { x: 256, y: 168 }],
    [{ x: 256, y: 168 }, { x: 349, y: 168 }, { x: 374, y: 282 }, { x: 400, y: 348 }],
  ];
  for (const [p0, p1, p2, p3] of segs) {
    for (let i = 0; i <= 96; i++) pts.push(cubic(p0, p1, p2, p3, i / 96));
  }
  const half = (76 / 2) * s;

  // Map the 512 viewBox into the target box, centred vertically.
  const offX = bx;
  const offY = by + (bh - VB * s) / 2;

  const r = (colorRGBA >>> 24) & 0xff;
  const g = (colorRGBA >>> 16) & 0xff;
  const b = (colorRGBA >>> 8) & 0xff;
  const aMax = colorRGBA & 0xff;

  for (let py = 0; py < img.bitmap.height; py++) {
    for (let px = 0; px < img.bitmap.width; px++) {
      // Only consider pixels inside the mark's bounding box (with padding).
      if (px < offX - 2 || px > offX + VB * s + 2) continue;
      if (py < offY - 2 || py > offY + VB * s + 2) continue;

      const ux = (px - offX) / s;
      const uy = (py - offY) / s;

      let min = Infinity;
      for (let i = 1; i < pts.length; i++) {
        const d = distToSegment(ux, uy, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
        if (d < min) min = d;
      }
      // Anti-aliased coverage across a 1-unit edge band.
      const halfU = 76 / 2;
      let cov = (halfU + 0.75 - min) / 1.5;
      if (cov <= 0) continue;
      if (cov > 1) cov = 1;

      const idx = (img.bitmap.width * py + px) * 4;
      const aa = Math.round(aMax * cov);
      // Source-over composite onto the (transparent) canvas.
      img.bitmap.data[idx] = r;
      img.bitmap.data[idx + 1] = g;
      img.bitmap.data[idx + 2] = b;
      img.bitmap.data[idx + 3] = aa;
    }
  }
}
