import Matter from 'matter-js';
import type {
  Body as MatterBody,
  Engine as MatterEngine,
  IBodyDefinition,
  Vector,
} from 'matter-js';

const { Axes, Bodies, Body, Bounds, Composite, Engine, Sleeping } = Matter;

export type CollisionRect = [number, number, number, number];

export type PhysicsBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type StickerDefinition = {
  level: number;
  mascot: number;
  radius: number;
  collision: CollisionRect[];
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  angle?: number;
  angularVelocity?: number;
};

export type MergeCandidate = {
  first: StickerRigidBody;
  second: StickerRigidBody;
  depth: number;
};

const BASE_FPS = 60;
const GRAVITY_SCALE = .00092;
const BODY_DENSITY = .001;
const DYNAMIC_FRICTION = .42;
const STATIC_FRICTION = 1.9;
const AIR_FRICTION = .008;
const RESTITUTION = .025;
const CONTACT_SLOP = .015;
const SLEEP_THRESHOLD = 34;
const INERTIA_SCALE = 2.6;
const MAX_LINEAR_SPEED = 760;
const MAX_ANGULAR_SPEED = 1.8;
const MERGE_GROWTH_SECONDS = .18;
const INTERNAL_SUBSTEPS = 2;
const RECOVERY_MARGIN = 12;

const DYNAMIC_MATERIAL: IBodyDefinition = {
  density: BODY_DENSITY,
  friction: DYNAMIC_FRICTION,
  frictionStatic: STATIC_FRICTION,
  frictionAir: AIR_FRICTION,
  restitution: RESTITUTION,
  slop: CONTACT_SLOP,
  sleepThreshold: SLEEP_THRESHOLD,
};

function clampMagnitude(x: number, y: number, maximum: number) {
  const magnitude = Math.hypot(x, y);
  if (magnitude <= maximum || magnitude === 0) return { x, y };
  const scale = maximum / magnitude;
  return { x: x * scale, y: y * scale };
}

function normalizedShapeBound(rectangles: CollisionRect[]) {
  let bound = 0;
  for (const [x0, y0, x1, y1] of rectangles) {
    bound = Math.max(
      bound,
      Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(y0), Math.abs(y1))),
    );
  }
  return Math.max(.5, bound);
}

function rotate(vector: Vector, angle: number) {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return {
    x: vector.x * cosine - vector.y * sine,
    y: vector.x * sine + vector.y * cosine,
  };
}

type PartSnapshot = {
  position: Vector;
  positionPrev: Vector;
  angle: number;
  anglePrev: number;
  vertices: Vector[];
};

type RigidSnapshot = {
  position: Vector;
  positionPrev: Vector;
  angle: number;
  anglePrev: number;
  parts: PartSnapshot[];
};

// Matter keeps the previous pose on bodies at runtime for Verlet integration,
// although the public type declarations omit these two internal fields.
type StatefulMatterBody = MatterBody & {
  positionPrev: Vector;
  anglePrev: number;
};

export class StickerRigidBody {
  readonly id: number;
  readonly level: number;
  readonly mascot: number;
  readonly rigid: MatterBody;
  readonly shapeBound: number;
  radius: number;
  targetRadius: number;
  age = 0;
  mergePulse = 0;
  removed = false;
  private originOffset: Vector;
  private growthStartRadius: number;
  private growthElapsed = 0;
  private growthDuration = 0;
  private safeState: RigidSnapshot | null = null;

  constructor(id: number, definition: StickerDefinition) {
    this.id = id;
    this.level = definition.level;
    this.mascot = definition.mascot;
    this.radius = definition.radius;
    this.targetRadius = definition.radius;
    this.growthStartRadius = definition.radius;
    const rectangles = definition.collision.length > 0
      ? definition.collision
      : [[-.65, -.65, .65, .65] as CollisionRect];
    this.shapeBound = normalizedShapeBound(rectangles);

    const parts = rectangles.map(([x0, y0, x1, y1], partIndex) => {
      const width = Math.max(.35, (x1 - x0) * definition.radius);
      const height = Math.max(.35, (y1 - y0) * definition.radius);
      return Bodies.rectangle(
        definition.x + (x0 + x1) * definition.radius / 2,
        definition.y + (y0 + y1) * definition.radius / 2,
        width,
        height,
        { label: `sticker-part:${id}:${partIndex}` },
      );
    });
    this.rigid = Body.create({
      ...DYNAMIC_MATERIAL,
      label: `sticker:${id}`,
      parts,
      plugin: { stickerId: id },
    });
    this.originOffset = {
      x: definition.x - this.rigid.position.x,
      y: definition.y - this.rigid.position.y,
    };
    Body.setInertia(this.rigid, this.rigid.inertia * INERTIA_SCALE);
    Body.setAngle(this.rigid, definition.angle ?? 0);
    const rotatedOriginOffset = rotate(this.originOffset, this.rigid.angle);
    Body.setPosition(this.rigid, {
      x: definition.x - rotatedOriginOffset.x,
      y: definition.y - rotatedOriginOffset.y,
    });
    Body.setVelocity(this.rigid, {
      x: (definition.vx ?? 0) / BASE_FPS,
      y: (definition.vy ?? 0) / BASE_FPS,
    });
    Body.setAngularVelocity(this.rigid, (definition.angularVelocity ?? 0) / BASE_FPS);
    this.captureSafeState();
  }

  get x() {
    const offset = rotate(this.originOffset, this.rigid.angle);
    return this.rigid.position.x + offset.x;
  }

  get y() {
    const offset = rotate(this.originOffset, this.rigid.angle);
    return this.rigid.position.y + offset.y;
  }

  get vx() {
    return this.rigid.velocity.x * BASE_FPS;
  }

  get vy() {
    return this.rigid.velocity.y * BASE_FPS;
  }

  get angle() {
    return this.rigid.angle;
  }

  get angularVelocity() {
    return this.rigid.angularVelocity * BASE_FPS;
  }

  get mass() {
    return this.rigid.mass;
  }

  get bound() {
    return this.shapeBound * this.radius;
  }

  get sleeping() {
    return this.rigid.isSleeping;
  }

  get speed() {
    return this.rigid.speed * BASE_FPS;
  }

  wake() {
    Sleeping.set(this.rigid, false);
  }

  beginGrowth(targetRadius: number, duration = MERGE_GROWTH_SECONDS) {
    this.targetRadius = Math.max(this.radius, targetRadius);
    this.growthStartRadius = this.radius;
    this.growthElapsed = 0;
    this.growthDuration = Math.max(0, duration);
    if (duration <= 0 || this.targetRadius <= this.radius + 1e-6) {
      this.scaleTo(this.targetRadius);
      this.growthDuration = 0;
    }
    this.wake();
  }

  advanceGrowth(deltaSeconds: number) {
    if (this.growthDuration <= 0) return;
    this.growthElapsed = Math.min(this.growthDuration, this.growthElapsed + deltaSeconds);
    const progress = this.growthElapsed / this.growthDuration;
    const eased = progress * progress * (3 - 2 * progress);
    const nextRadius = this.growthStartRadius
      + (this.targetRadius - this.growthStartRadius) * eased;
    this.scaleTo(nextRadius);
    if (progress >= 1) {
      this.scaleTo(this.targetRadius);
      this.growthDuration = 0;
    }
    this.wake();
  }

  validateOrRestore(bounds: PhysicsBounds) {
    if (this.hasValidState(bounds)) {
      this.captureSafeState();
      return true;
    }
    this.restoreSafeState();
    return false;
  }

  capVelocity() {
    const velocity = clampMagnitude(this.vx, this.vy, MAX_LINEAR_SPEED);
    if (velocity.x !== this.vx || velocity.y !== this.vy) {
      Body.setVelocity(this.rigid, { x: velocity.x / BASE_FPS, y: velocity.y / BASE_FPS });
    }
    if (Math.abs(this.angularVelocity) > MAX_ANGULAR_SPEED) {
      Body.setAngularVelocity(
        this.rigid,
        Math.sign(this.angularVelocity) * MAX_ANGULAR_SPEED / BASE_FPS,
      );
    }
  }

  private scaleTo(radius: number) {
    if (radius <= 0 || Math.abs(radius - this.radius) < 1e-6) return;
    const scale = radius / this.radius;
    const origin = { x: this.x, y: this.y };
    const velocity = { x: this.rigid.velocity.x, y: this.rigid.velocity.y };
    const angularVelocity = this.rigid.angularVelocity;
    Body.scale(this.rigid, scale, scale, origin);
    this.originOffset.x *= scale;
    this.originOffset.y *= scale;
    this.radius = radius;
    Body.setInertia(this.rigid, this.rigid.inertia * INERTIA_SCALE);
    // Scaling about the visual origin moves the centre of mass. Restore the
    // pre-growth velocity so that this geometric change cannot inject energy.
    Body.setVelocity(this.rigid, velocity);
    Body.setAngularVelocity(this.rigid, angularVelocity);
  }

  private hasValidState(bounds: PhysicsBounds) {
    const rigid = this.rigid as StatefulMatterBody;
    const scalarValues = [
      rigid.position.x,
      rigid.position.y,
      rigid.positionPrev.x,
      rigid.positionPrev.y,
      rigid.velocity.x,
      rigid.velocity.y,
      rigid.angle,
      rigid.anglePrev,
      rigid.angularVelocity,
      rigid.bounds.min.x,
      rigid.bounds.min.y,
      rigid.bounds.max.x,
      rigid.bounds.max.y,
    ];
    if (!scalarValues.every(Number.isFinite)) return false;
    for (const originalPart of rigid.parts) {
      const part = originalPart as StatefulMatterBody;
      if (!Number.isFinite(part.position.x) || !Number.isFinite(part.position.y)
        || !Number.isFinite(part.angle)
        || part.vertices.some((vertex) => !Number.isFinite(vertex.x) || !Number.isFinite(vertex.y))) {
        return false;
      }
    }
    const upperAllowance = Math.max(180, this.bound * 3);
    return this.rigid.bounds.min.x >= bounds.left - RECOVERY_MARGIN
      && this.rigid.bounds.max.x <= bounds.right + RECOVERY_MARGIN
      && this.rigid.bounds.min.y >= bounds.top - upperAllowance
      && this.rigid.bounds.max.y <= bounds.bottom + RECOVERY_MARGIN;
  }

  private captureSafeState() {
    const rigid = this.rigid as StatefulMatterBody;
    if (!this.safeState || this.safeState.parts.length !== rigid.parts.length) {
      this.safeState = {
        position: { x: 0, y: 0 },
        positionPrev: { x: 0, y: 0 },
        angle: 0,
        anglePrev: 0,
        parts: rigid.parts.map((part) => ({
          position: { x: 0, y: 0 },
          positionPrev: { x: 0, y: 0 },
          angle: 0,
          anglePrev: 0,
          vertices: part.vertices.map(() => ({ x: 0, y: 0 })),
        })),
      };
    }
    const safe = this.safeState;
    safe.position.x = rigid.position.x;
    safe.position.y = rigid.position.y;
    safe.positionPrev.x = rigid.positionPrev.x;
    safe.positionPrev.y = rigid.positionPrev.y;
    safe.angle = rigid.angle;
    safe.anglePrev = rigid.anglePrev;
    for (let partIndex = 0; partIndex < rigid.parts.length; partIndex += 1) {
      const part = rigid.parts[partIndex] as StatefulMatterBody;
      const snapshot = safe.parts[partIndex];
      snapshot.position.x = part.position.x;
      snapshot.position.y = part.position.y;
      snapshot.positionPrev.x = part.positionPrev.x;
      snapshot.positionPrev.y = part.positionPrev.y;
      snapshot.angle = part.angle;
      snapshot.anglePrev = part.anglePrev;
      if (snapshot.vertices.length !== part.vertices.length) {
        snapshot.vertices = part.vertices.map(() => ({ x: 0, y: 0 }));
      }
      for (let vertexIndex = 0; vertexIndex < part.vertices.length; vertexIndex += 1) {
        snapshot.vertices[vertexIndex].x = part.vertices[vertexIndex].x;
        snapshot.vertices[vertexIndex].y = part.vertices[vertexIndex].y;
      }
    }
  }

  private restoreSafeState() {
    const safe = this.safeState;
    if (!safe) return;
    const rigid = this.rigid as StatefulMatterBody;
    rigid.position.x = safe.position.x;
    rigid.position.y = safe.position.y;
    rigid.positionPrev.x = safe.positionPrev.x;
    rigid.positionPrev.y = safe.positionPrev.y;
    rigid.angle = safe.angle;
    rigid.anglePrev = safe.anglePrev;
    for (let partIndex = 0; partIndex < rigid.parts.length; partIndex += 1) {
      const part = rigid.parts[partIndex] as StatefulMatterBody;
      const snapshot = safe.parts[partIndex];
      part.position.x = snapshot.position.x;
      part.position.y = snapshot.position.y;
      part.positionPrev.x = snapshot.positionPrev.x;
      part.positionPrev.y = snapshot.positionPrev.y;
      part.angle = snapshot.angle;
      part.anglePrev = snapshot.anglePrev;
      for (let vertexIndex = 0; vertexIndex < part.vertices.length; vertexIndex += 1) {
        part.vertices[vertexIndex].x = snapshot.vertices[vertexIndex].x;
        part.vertices[vertexIndex].y = snapshot.vertices[vertexIndex].y;
      }
      part.axes = Axes.fromVertices(part.vertices);
      Bounds.update(part.bounds, part.vertices, { x: 0, y: 0 });
    }
    Body.setVelocity(this.rigid, { x: 0, y: 0 });
    Body.setAngularVelocity(this.rigid, 0);
    this.rigid.force.x = 0;
    this.rigid.force.y = 0;
    this.rigid.torque = 0;
    this.wake();
  }
}

export class StickerPhysicsWorld {
  readonly engine: MatterEngine;
  readonly bounds: PhysicsBounds;
  readonly stickers: StickerRigidBody[] = [];
  stateRecoveries = 0;
  private readonly byMatterBody = new Map<number, StickerRigidBody>();
  private nextId = 1;

  constructor(bounds: PhysicsBounds) {
    this.bounds = bounds;
    this.engine = Engine.create({
      enableSleeping: true,
      positionIterations: 12,
      velocityIterations: 8,
      constraintIterations: 2,
      gravity: { x: 0, y: 1, scale: GRAVITY_SCALE },
    });
    Composite.add(this.engine.world, this.createContainer());
  }

  createSticker(definition: StickerDefinition) {
    const sticker = new StickerRigidBody(this.nextId++, definition);
    this.stickers.push(sticker);
    this.byMatterBody.set(sticker.rigid.id, sticker);
    Composite.add(this.engine.world, sticker.rigid);
    return sticker;
  }

  removeSticker(sticker: StickerRigidBody) {
    if (sticker.removed) return;
    sticker.removed = true;
    this.byMatterBody.delete(sticker.rigid.id);
    const index = this.stickers.indexOf(sticker);
    if (index >= 0) this.stickers.splice(index, 1);
    Composite.remove(this.engine.world, sticker.rigid, true);
  }

  step(deltaSeconds: number) {
    for (const sticker of this.stickers) {
      sticker.age += deltaSeconds;
      sticker.mergePulse = Math.max(0, sticker.mergePulse - deltaSeconds * 5.5);
    }
    const candidates = new Map<string, MergeCandidate>();
    const substepSeconds = deltaSeconds / INTERNAL_SUBSTEPS;
    for (let substep = 0; substep < INTERNAL_SUBSTEPS; substep += 1) {
      for (const sticker of this.stickers) {
        sticker.advanceGrowth(substepSeconds);
        sticker.capVelocity();
        if (!sticker.validateOrRestore(this.bounds)) this.stateRecoveries += 1;
      }
      Engine.update(this.engine, substepSeconds * 1000);
      for (const sticker of this.stickers) {
        sticker.capVelocity();
        if (!sticker.validateOrRestore(this.bounds)) this.stateRecoveries += 1;
      }
      for (const candidate of this.mergeCandidates()) {
        const low = Math.min(candidate.first.id, candidate.second.id);
        const high = Math.max(candidate.first.id, candidate.second.id);
        const key = `${low}:${high}`;
        const previous = candidates.get(key);
        if (!previous || candidate.depth > previous.depth) candidates.set(key, candidate);
      }
    }
    return [...candidates.values()].sort((a, b) => b.depth - a.depth || a.first.id - b.first.id);
  }

  reset() {
    for (const sticker of [...this.stickers]) this.removeSticker(sticker);
    this.byMatterBody.clear();
    this.nextId = 1;
    this.stateRecoveries = 0;
    Engine.clear(this.engine);
  }

  destroy() {
    Composite.clear(this.engine.world, false, true);
    this.stickers.length = 0;
    this.byMatterBody.clear();
    Engine.clear(this.engine);
  }

  private mergeCandidates() {
    const candidates = new Map<string, MergeCandidate>();
    for (const pair of this.engine.pairs.list) {
      if (!pair.isActive || !pair.collision.collided) continue;
      const first = this.byMatterBody.get(pair.bodyA.parent.id);
      const second = this.byMatterBody.get(pair.bodyB.parent.id);
      if (!first || !second || first === second || first.removed || second.removed) continue;
      if (first.level !== second.level) continue;
      const low = Math.min(first.id, second.id);
      const high = Math.max(first.id, second.id);
      const key = `${low}:${high}`;
      const previous = candidates.get(key);
      const depth = pair.collision.depth;
      if (!previous || depth > previous.depth) candidates.set(key, { first, second, depth });
    }
    return [...candidates.values()].sort((a, b) => b.depth - a.depth || a.first.id - b.first.id);
  }

  private createContainer() {
    const { left, right, top, bottom } = this.bounds;
    const wallThickness = 80;
    const wallHeight = bottom - top;
    // Keep the floor grippy so settled piles sleep, but make the vertical
    // rails deliberately slick. A compound sticker pressed against a rough
    // wall can otherwise turn static friction into an invisible shelf.
    const wallMaterial = {
      friction: .045,
      frictionStatic: .25,
      restitution: .015,
    };
    const floorMaterial = {
      friction: .5,
      frictionStatic: 2.2,
      restitution: .015,
    };
    const makeSurface = (
      x: number,
      y: number,
      width: number,
      height: number,
      label: string,
      material: typeof wallMaterial,
    ) => {
      const surface = Bodies.rectangle(x, y, width, height, {
        isStatic: true,
        label,
        slop: CONTACT_SLOP,
      });
      // Matter resets material values while turning a body static. Assign the
      // final values afterwards so rail contacts really are low-friction.
      surface.friction = material.friction;
      surface.frictionStatic = material.frictionStatic;
      surface.restitution = material.restitution;
      return surface;
    };
    return [
      makeSurface(left - wallThickness / 2, top + wallHeight / 2, wallThickness, wallHeight, 'container:left', wallMaterial),
      makeSurface(right + wallThickness / 2, top + wallHeight / 2, wallThickness, wallHeight, 'container:right', wallMaterial),
      makeSurface((left + right) / 2, bottom + wallThickness / 2, right - left + wallThickness * 2, wallThickness, 'container:floor', floorMaterial),
    ];
  }
}
