import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { LEVEL_RADII, MASCOTS } from './game-content.ts';
import { StickerPhysicsWorld } from './sticker-physics.ts';
import { extractAlphaCollisionRects } from './sticker-shape.ts';

const STEP = 1 / 120;

async function readCollisionShape(src) {
  const relativeSource = src.replace(/^\.?\//, '');
  const file = fileURLToPath(new URL(`../public/${relativeSource}`, import.meta.url));
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return extractAlphaCollisionRects(data, info.width, info.height);
}

test('all 11 source stickers produce detailed, strictly increasing rigid bodies', async () => {
  const shapes = await Promise.all(MASCOTS.map((mascot) => readCollisionShape(mascot.src)));
  const auditWorld = new StickerPhysicsWorld({ left: 0, right: 600, top: 0, bottom: 800 });
  let previousMass = 0;
  for (let level = 0; level < MASCOTS.length; level += 1) {
    if (level > 0) assert.ok(LEVEL_RADII[level] > LEVEL_RADII[level - 1]);
    assert.ok(shapes[level].length >= 20, `level ${level} contour is too coarse`);
    assert.ok(shapes[level].length <= 64, `level ${level} contour is needlessly expensive`);
    assert.deepEqual(MASCOTS[level].collision, shapes[level], `level ${level} must use the build-time collision contour`);
    const sticker = auditWorld.createSticker({
      level,
      mascot: level,
      radius: LEVEL_RADII[level],
      collision: shapes[level],
      x: 300,
      y: 200,
    });
    assert.ok(sticker.mass > previousMass, `level ${level} mass must exceed level ${level - 1}`);
    previousMass = sticker.mass;
    auditWorld.removeSticker(sticker);
  }
  auditWorld.destroy();

  const simulation = new StickerPhysicsWorld({ left: 0, right: 1900, top: 0, bottom: 620 });
  for (let level = 0; level < MASCOTS.length; level += 1) {
    simulation.createSticker({
      level,
      mascot: level,
      radius: LEVEL_RADII[level],
      collision: shapes[level],
      x: 110 + level * 168,
      y: 70,
      angle: (level % 3 - 1) * .08,
    });
  }
  for (let step = 0; step < Math.round(7 / STEP); step += 1) simulation.step(STEP);
  assert.equal(simulation.stateRecoveries, 0);
  for (const sticker of simulation.stickers) {
    assert.ok(Number.isFinite(sticker.x) && Number.isFinite(sticker.y));
    assert.ok(sticker.rigid.bounds.max.y <= 620.08);
    assert.ok(sticker.sleeping);
  }
  simulation.destroy();
});
