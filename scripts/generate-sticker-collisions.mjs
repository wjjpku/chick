import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

const stickerFiles = [
  '05-egg.png', '07-flying.png', '02-sideeye.png', '01-shy.png',
  '06-dizzy.png', '10-panic.png', '11-blue.png', '08-proud.png',
  '03-flowers.png', '04-scholar.png', '09-king.png',
];
const output = process.argv[2];

if (!output) throw new Error('Usage: node --experimental-strip-types scripts/generate-sticker-collisions.mjs <output-file>');

// Keep this generator dependency-free so collision geometry is identical in
// Node and the browser. Transparent interior details are intentionally filled;
// only the sticker's exterior contour affects the rigid body.
function extractAlphaCollisionRects(rgba, width, height, bands = 34, alphaThreshold = 20) {
  const pixelCount = width * height;
  const exterior = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);
  let head = 0;
  let tail = 0;
  const transparent = (index) => rgba[index * 4 + 3] < alphaThreshold;
  const enqueue = (index) => {
    if (exterior[index] || !transparent(index)) return;
    exterior[index] = 1;
    queue[tail++] = index;
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = Math.floor(index / width);
    if (x > 0) enqueue(index - 1);
    if (x + 1 < width) enqueue(index + 1);
    if (y > 0) enqueue(index - width);
    if (y + 1 < height) enqueue(index + width);
  }

  const maximumDimension = Math.max(width, height);
  const rectangles = [];
  for (let band = 0; band < bands; band += 1) {
    const y0 = Math.round(band * height / bands);
    const y1 = Math.max(y0 + 1, Math.round((band + 1) * height / bands));
    const minimumHits = Math.max(1, Math.floor((y1 - y0) * .12));
    let runStart = -1;
    for (let x = 0; x <= width; x += 1) {
      let hits = 0;
      if (x < width) {
        for (let y = y0; y < y1; y += 1) {
          if (!exterior[y * width + x]) hits += 1;
        }
      }
      const occupied = x < width && hits >= minimumHits;
      if (occupied && runStart < 0) runStart = x;
      if (!occupied && runStart >= 0) {
        if (x - runStart >= 2) {
          rectangles.push([
            (runStart - width / 2) * 2 / maximumDimension,
            (y0 - height / 2) * 2 / maximumDimension,
            (x - width / 2) * 2 / maximumDimension,
            (y1 - height / 2) * 2 / maximumDimension,
          ]);
        }
        runStart = -1;
      }
    }
  }
  return rectangles.length > 0 ? rectangles : [[-.65, -.65, .65, .65]];
}

const allRects = [];
for (const file of stickerFiles) {
  const input = await readFile(resolve('public/stickers', file));
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  allRects.push(extractAlphaCollisionRects(data, info.width, info.height));
}

const source = `import type { CollisionRect } from './sticker-physics';\n\n// Generated from the transparent exterior of each original sticker.\n// Run \`npm run generate:collisions\` after replacing an asset.\nexport const STICKER_COLLISIONS: CollisionRect[][] = ${JSON.stringify(allRects)};\n`;
await writeFile(output, source);
