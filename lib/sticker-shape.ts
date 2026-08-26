import type { CollisionRect } from './sticker-physics';

const DEFAULT_ALPHA_THRESHOLD = 20;
const DEFAULT_BANDS = 34;

/**
 * Converts a transparent sticker into horizontal convex collision bands.
 * Transparent regions enclosed by the sticker are filled, so facial details
 * never become physical holes, while exterior gaps between feet or props stay
 * open. The result is normalized to the image's largest dimension.
 */
export function extractAlphaCollisionRects(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bands = DEFAULT_BANDS,
  alphaThreshold = DEFAULT_ALPHA_THRESHOLD,
) {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return [[-.65, -.65, .65, .65] as CollisionRect];
  }

  const pixelCount = width * height;
  const exterior = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);
  let head = 0;
  let tail = 0;
  const transparent = (index: number) => rgba[index * 4 + 3] < alphaThreshold;
  const enqueue = (index: number) => {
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
  const rectangles: CollisionRect[] = [];
  for (let band = 0; band < bands; band += 1) {
    const y0 = Math.round(band * height / bands);
    const y1 = Math.max(y0 + 1, Math.round((band + 1) * height / bands));
    const minimumHits = Math.max(1, Math.floor((y1 - y0) * .12));
    let runStart = -1;
    for (let x = 0; x <= width; x += 1) {
      let hits = 0;
      if (x < width) {
        for (let y = y0; y < y1; y += 1) {
          const index = y * width + x;
          if (!exterior[index]) hits += 1;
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
  return rectangles.length > 0 ? rectangles : [[-.65, -.65, .65, .65] as CollisionRect];
}
