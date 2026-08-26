import assert from 'node:assert/strict';
import test from 'node:test';
import Matter from 'matter-js';
import { LEVEL_RADII, MASCOTS } from './game-content.ts';
import { StickerPhysicsWorld } from './sticker-physics.ts';
import { extractAlphaCollisionRects } from './sticker-shape.ts';

const STEP = 1 / 120;
const BOX = [[-.8, -.8, .8, .8]];
const COMPOUND = [
  [-.78, -.72, .72, -.18],
  [-.9, -.18, .82, .34],
  [-.64, .34, .58, .78],
];

function run(world, seconds) {
  for (let index = 0; index < Math.round(seconds / STEP); index += 1) world.step(STEP);
}

function assertFinite(sticker) {
  for (const value of [sticker.x, sticker.y, sticker.vx, sticker.vy, sticker.angle, sticker.angularVelocity]) {
    assert.ok(Number.isFinite(value), `expected finite rigid-body state, received ${value}`);
  }
}

test('a falling rigid body settles on the floor without sinking', () => {
  const world = new StickerPhysicsWorld({ left: 0, right: 300, top: 0, bottom: 400 });
  const sticker = world.createSticker({ level: 0, mascot: 0, radius: 20, collision: BOX, x: 150, y: 40 });
  run(world, 4);
  assertFinite(sticker);
  assert.ok(sticker.rigid.bounds.max.y <= 400.08);
  assert.ok(sticker.sleeping);
  assert.equal(sticker.speed, 0);
  world.destroy();
});

test('a dense compound-body pile converges to a quiet sleeping state', () => {
  const world = new StickerPhysicsWorld({ left: 0, right: 360, top: 0, bottom: 460 });
  for (let row = 0; row < 5; row += 1) {
    for (let column = 0; column < 5; column += 1) {
      world.createSticker({
        level: (row + column) % 3,
        mascot: 0,
        radius: 18 + ((row + column) % 3) * 2,
        collision: COMPOUND,
        x: 92 + column * 43 + (row % 2) * 8,
        y: 80 + row * 42,
        angle: (column - 2) * .045,
      });
    }
  }
  run(world, 9);
  const sleeping = world.stickers.filter((sticker) => sticker.sleeping).length;
  assert.ok(sleeping >= 20, `${sleeping}/25 bodies reached sleep`);
  for (const sticker of world.stickers) {
    assertFinite(sticker);
    assert.ok(sticker.rigid.bounds.min.x >= -.08);
    assert.ok(sticker.rigid.bounds.max.x <= 360.08);
    assert.ok(sticker.rigid.bounds.max.y <= 460.16);
  }
  world.destroy();
});

test('the fixed step prevents a maximum-speed body from tunnelling through the floor', () => {
  const world = new StickerPhysicsWorld({ left: 0, right: 300, top: 0, bottom: 400 });
  const sticker = world.createSticker({
    level: 0,
    mascot: 0,
    radius: 16,
    collision: COMPOUND,
    x: 150,
    y: 55,
    vy: 760,
    angle: .17,
  });
  run(world, 1.5);
  assertFinite(sticker);
  assert.ok(sticker.rigid.bounds.max.y <= 400.08);
  world.destroy();
});

test('merge growth changes geometry without injecting runaway energy', () => {
  const world = new StickerPhysicsWorld({ left: 0, right: 360, top: 0, bottom: 420 });
  const growing = world.createSticker({ level: 4, mascot: 0, radius: 30, collision: COMPOUND, x: 180, y: 320 });
  world.createSticker({ level: 2, mascot: 0, radius: 30, collision: COMPOUND, x: 125, y: 325 });
  world.createSticker({ level: 3, mascot: 0, radius: 30, collision: COMPOUND, x: 235, y: 325 });
  growing.beginGrowth(70);
  run(world, 4);
  assert.equal(growing.radius, 70);
  for (const sticker of world.stickers) {
    assertFinite(sticker);
    assert.ok(sticker.rigid.bounds.min.x >= -.08);
    assert.ok(sticker.rigid.bounds.max.x <= 360.08);
    assert.ok(sticker.rigid.bounds.max.y <= 420.16);
  }
  world.destroy();
});

test('a corrupted or escaped body is restored instead of disappearing', () => {
  const world = new StickerPhysicsWorld({ left: 0, right: 300, top: 0, bottom: 400 });
  const sticker = world.createSticker({ level: 0, mascot: 0, radius: 20, collision: COMPOUND, x: 150, y: 80 });
  run(world, .2);
  Matter.Body.setPosition(sticker.rigid, { x: 900, y: 900 });
  world.step(STEP);
  assert.ok(world.stateRecoveries >= 1);
  assert.equal(world.stickers.includes(sticker), true);
  assertFinite(sticker);
  assert.ok(sticker.rigid.bounds.max.y <= 400.08);

  sticker.rigid.position.x = Number.NaN;
  world.step(STEP);
  assert.ok(world.stateRecoveries >= 2);
  assert.equal(world.stickers.includes(sticker), true);
  assertFinite(sticker);
  world.destroy();
});

test('40 detailed stickers remain stable within the fixed-step frame budget', () => {
  const bands = Array.from({ length: 34 }, (_, index) => {
    const y0 = -.9 + index * 1.8 / 34;
    const y1 = -.9 + (index + 1) * 1.8 / 34;
    const halfWidth = .55 + .35 * Math.sin(Math.PI * (index + .5) / 34);
    return [-halfWidth, y0, halfWidth, y1];
  });
  const world = new StickerPhysicsWorld({ left: 0, right: 476, top: 0, bottom: 480 });
  for (let index = 0; index < 40; index += 1) {
    world.createSticker({
      level: index % 4,
      mascot: 0,
      radius: 18 + (index % 4) * 3,
      collision: bands,
      x: 38 + (index % 8) * 56,
      y: 40 + Math.floor(index / 8) * 52,
      angle: (index % 5 - 2) * .03,
    });
  }
  const started = performance.now();
  run(world, 6);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 2_000, `720 detailed physics steps took ${elapsed.toFixed(1)}ms`);
  assert.equal(world.stickers.filter((sticker) => sticker.sleeping).length, 40);
  for (const sticker of world.stickers) assertFinite(sticker);
  world.destroy();
});

test('a sticker pressed against a side wall still slides to the floor', () => {
  const world = new StickerPhysicsWorld({ left: 0, right: 360, top: 0, bottom: 460 });
  const blue = world.createSticker({
    level: 6,
    mascot: 6,
    radius: LEVEL_RADII[6],
    collision: MASCOTS[6].collision,
    x: 296,
    y: 110,
    angle: -.16,
  });
  for (let step = 0; step < Math.round(5 / STEP); step += 1) {
    // A dense pile can press a sticker sideways. This must not create enough
    // wall friction to suspend it above the floor.
    Matter.Body.applyForce(blue.rigid, blue.rigid.position, { x: .015, y: 0 });
    world.step(STEP);
  }
  assertFinite(blue);
  assert.ok(blue.rigid.bounds.max.y > 458, `wall-pinned sticker stopped at y=${blue.rigid.bounds.max.y.toFixed(1)}`);
  const sidePair = world.engine.pairs.list.find(({ bodyA, bodyB }) => (
    bodyA.parent.label === 'container:right' || bodyB.parent.label === 'container:right'
  ));
  assert.ok(sidePair, 'expected the pressed sticker to contact the right wall');
  assert.ok(
    sidePair.friction <= .06,
    `side-wall friction must stay low, received ${sidePair.friction} from ${sidePair.bodyA.parent.friction}/${sidePair.bodyB.parent.friction}`,
  );
  world.destroy();
});

test('alpha preprocessing fills enclosed facial holes but keeps the outer contour', () => {
  const width = 12;
  const height = 12;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 2; y <= 9; y += 1) {
    for (let x = 2; x <= 9; x += 1) {
      if (x === 2 || x === 9 || y === 2 || y === 9) pixels[(y * width + x) * 4 + 3] = 255;
    }
  }
  const rectangles = extractAlphaCollisionRects(pixels, width, height, 6);
  const middle = rectangles.find(([, y0, , y1]) => y0 <= 0 && y1 >= 0);
  assert.ok(middle);
  assert.ok(middle[2] - middle[0] > 1);
});
