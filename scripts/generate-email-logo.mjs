/**
 * Generates public/turaen-logo-email.png — a crisp, transparent-background
 * Turaen wordmark (arch mark + "Turaen") for transactional email headers.
 *
 * Email clients (Gmail in particular) strip SVG, so the email template must
 * reference a PNG via an absolute URL. This script renders the mark and the
 * wordmark into a single bitmap using jimp (a devDependency) so the asset is
 * reproducible and never depends on a design tool.
 *
 * Run: node scripts/generate-email-logo.mjs
 */
import { Jimp, loadFont, measureText } from "jimp";
import { methods as printMethods } from "@jimp/plugin-print";
import { blitRoundedArch } from "./_email-logo-arch.mjs";

const FONT_PATH =
  "node_modules/@jimp/plugin-print/fonts/open-sans/open-sans-128-black/open-sans-128-black.fnt";

const SCALE = 3; // 3x for retina crispness; the template displays it at 1x.
const MARK_W = 78 * SCALE;
const GAP = 20 * SCALE;
const PAD_X = 4 * SCALE;
const H = 96 * SCALE;

// 1. Render the "Turaen" wordmark from the bundled Open Sans 128pt (heaviest)
//    bitmap font at its native size, then tint to near-black ink (#0b0b0e).
const font = await loadFont(FONT_PATH);
const wordWidth = measureText(font, "Turaen");
const wordImg = new Jimp({ width: wordWidth + 12, height: 210, color: 0x00000000 });
printMethods.print(wordImg, { font, x: 6, y: 18, text: "Turaen" });

const inkR = 0x0b;
const inkG = 0x0b;
const inkB = 0x0e;
wordImg.scan((x, y, idx) => {
  const a = wordImg.bitmap.data[idx + 3];
  if (a > 0) {
    wordImg.bitmap.data[idx] = inkR;
    wordImg.bitmap.data[idx + 1] = inkG;
    wordImg.bitmap.data[idx + 2] = inkB;
  }
});

// 2. Compose the arch mark + wordmark onto the transparent canvas.
const totalW = PAD_X + MARK_W + GAP + wordImg.bitmap.width + PAD_X;
const canvas = new Jimp({ width: totalW, height: H, color: 0x00000000 });

// Arch mark (indigo-violet brand accent, #6e54b5).
blitRoundedArch(canvas, PAD_X, 8 * SCALE, MARK_W, H - 16 * SCALE, 0x6e54b5ff);
canvas.composite(wordImg, PAD_X + MARK_W + GAP, Math.round((H - wordImg.bitmap.height) / 2));

await canvas.write("public/turaen-logo-email.png");
console.log(`Wrote public/turaen-logo-email.png (${canvas.bitmap.width}x${canvas.bitmap.height})`);
