'use client';

/* eslint-disable @next/next/no-img-element -- transparent sticker assets are rendered as exact source pixels */

import { PointerEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  StickerPhysicsWorld,
  type CollisionRect,
  type StickerRigidBody,
} from '@/lib/sticker-physics';
import { LEVEL_RADII, MASCOTS } from '@/lib/game-content';
import { GameAudio } from '@/lib/game-audio';
import { readBestScore, recordBestScore, type ScoreStorage } from '@/lib/score-record';

const WORLD_W = 640;
const WORLD_H = 720;
const CX = 320;
const FIXED_STEP = 1 / 120;
const CONTAINER_LEFT = 82;
const CONTAINER_RIGHT = 558;
const CONTAINER_TOP = 160;
const CONTAINER_BOTTOM = 660;
const OPENING_LEFT = CONTAINER_LEFT;
const OPENING_RIGHT = CONTAINER_RIGHT;
const DROP_Y = 96;
const DANGER_LINE_Y = CONTAINER_TOP + 30;
type Point = { x: number; y: number };
type Body = StickerRigidBody;

type Spark = Point & { vx: number; vy: number; life: number; maxLife: number; color: string; size: number };
type Burst = Point & { life: number; maxLife: number; color: string; level: number };
type CachedSprite = { canvas: HTMLCanvasElement; worldWidth: number; worldHeight: number; baseRadius: number };

type GameState = {
  bodies: Body[];
  sparks: Spark[];
  bursts: Burst[];
  order: number[];
  score: number;
  best: number;
  currentLevel: number;
  highest: number;
  time: number;
  cooldown: number;
  canLaunch: boolean;
  dropX: number;
  danger: number;
  gameOver: boolean;
  paused: boolean;
  emperorDialog: boolean;
  emperorCelebrated: boolean;
  lastMergeAt: number;
  combo: number;
  shake: number;
  assetsReady: boolean;
};

type UiState = {
  score: number;
  best: number;
  highestMascot: number;
  gameOver: boolean;
  emperorDialog: boolean;
};

const defaultUi: UiState = {
  score: 0, best: 0, highestMascot: 0, gameOver: false, emperorDialog: false,
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function randomSpawnLevel(highestLevel: number) {
  const maximum = Math.min(MASCOTS.length - 1, Math.ceil(.6 * highestLevel));
  return Math.floor(Math.random() * (maximum + 1));
}

function getScoreStorage(): ScoreStorage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function readBest() {
  return readBestScore(getScoreStorage());
}

function makeInitialState(assetsReady = false, best = typeof window === 'undefined' ? 0 : readBest()): GameState {
  const order = MASCOTS.map((_, index) => index);
  return {
    bodies: [], sparks: [], bursts: [], order, score: 0, best, currentLevel: 0, highest: 0,
    time: 0, cooldown: 0, canLaunch: assetsReady, dropX: CX,
    danger: 0, gameOver: false, paused: false, emperorDialog: false, emperorCelebrated: false,
    lastMergeAt: -10, combo: 0, shake: 0, assetsReady,
  };
}

function addSparks(game: GameState, x: number, y: number, color: string, count: number) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.PI * 2 * i / count + Math.random() * .35;
    const speed = 70 + Math.random() * 190;
    const life = .35 + Math.random() * .45;
    game.sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life, maxLife: life, color, size: 1.4 + Math.random() * 3.4 });
  }
  if (game.sparks.length > 220) game.sparks.splice(0, game.sparks.length - 220);
}

function GameCanvas({
  onUi,
  onRestartReady,
  onEmperorContinueReady,
}: {
  onUi: (ui: UiState) => void;
  onRestartReady: (restart: () => void) => void;
  onEmperorContinueReady: (continueGame: () => void) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<GameState>(makeInitialState());
  const physicsRef = useRef<StickerPhysicsWorld | null>(null);
  const audioRef = useRef<GameAudio | null>(null);
  const assetsReadyRef = useRef(false);
  const [loadingAssets, setLoadingAssets] = useState(true);

  const clampDropX = useCallback((game: GameState, x: number) => {
    const level = game.currentLevel;
    const mascot = MASCOTS[game.order[level]];
    const rects = mascot.collision.length > 0 ? mascot.collision : [[-1, -1, 1, 1] as CollisionRect];
    const horizontalExtent = LEVEL_RADII[level] * Math.max(...rects.flatMap(([x0, , x1]) => [Math.abs(x0), Math.abs(x1)]));
    return clamp(x, OPENING_LEFT + horizontalExtent + 5, OPENING_RIGHT - horizontalExtent - 5);
  }, []);

  const syncUi = useCallback(() => {
    const game = gameRef.current;
    onUi({
      score: game.score,
      best: game.best,
      highestMascot: game.order[game.highest],
      gameOver: game.gameOver,
      emperorDialog: game.emperorDialog,
    });
  }, [onUi]);

  const recordBest = useCallback((game: GameState) => {
    game.best = recordBestScore(getScoreStorage(), game.best, game.score);
    return game.best;
  }, []);

  const unlockAudio = useCallback(() => {
    if (!audioRef.current) audioRef.current = new GameAudio();
    audioRef.current.unlock();
  }, []);

  const reset = useCallback(() => {
    const best = recordBest(gameRef.current);
    physicsRef.current?.reset();
    gameRef.current = makeInitialState(assetsReadyRef.current, best);
    if (physicsRef.current) gameRef.current.bodies = physicsRef.current.stickers;
    syncUi();
  }, [recordBest, syncUi]);

  useEffect(() => {
    onRestartReady(reset);
  }, [onRestartReady, reset]);

  const continueAfterEmperor = useCallback(() => {
    const game = gameRef.current;
    if (!game.emperorDialog || game.gameOver) return;
    game.emperorDialog = false;
    game.paused = false;
    game.canLaunch = game.cooldown <= 0;
    syncUi();
  }, [syncUi]);

  useEffect(() => {
    onEmperorContinueReady(continueAfterEmperor);
  }, [continueAfterEmperor, onEmperorContinueReady]);

  const launch = useCallback(() => {
    const game = gameRef.current;
    const physics = physicsRef.current;
    if (!physics || !game.canLaunch || game.gameOver || game.paused) return;
    unlockAudio();
    const level = game.currentLevel;
    game.dropX = clampDropX(game, game.dropX);
    const mascot = game.order[level];
    const body = physics.createSticker({
      level,
      mascot,
      radius: LEVEL_RADII[level],
      collision: MASCOTS[mascot].collision,
      x: game.dropX,
      y: DROP_Y,
    });
    game.bodies = physics.stickers;
    addSparks(game, game.dropX, DROP_Y + body.radius * .7, MASCOTS[game.order[level]].accent, 7);
    game.highest = Math.max(game.highest, level);
    game.currentLevel = randomSpawnLevel(game.highest);
    game.dropX = clampDropX(game, game.dropX);
    game.canLaunch = false;
    game.cooldown = .48;
    syncUi();
  }, [clampDropX, syncUi, unlockAudio]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    let cancelled = false;
    const images = new Map<string, HTMLImageElement>();
    const sprites = new Map<number, CachedSprite>();
    const backgroundCanvas = document.createElement('canvas');
    backgroundCanvas.width = WORLD_W;
    backgroundCanvas.height = WORLD_H;
    const backgroundContext = backgroundCanvas.getContext('2d');
    if (backgroundContext) {
      const gradient = backgroundContext.createLinearGradient(0, 0, 0, WORLD_H);
      gradient.addColorStop(0, '#d9f4ff');
      gradient.addColorStop(.48, '#eef9dc');
      gradient.addColorStop(1, '#fff0bd');
      backgroundContext.fillStyle = gradient;
      backgroundContext.fillRect(0, 0, WORLD_W, WORLD_H);
    }

    const backgroundLoad = new Promise<void>((resolve) => {
      const backgroundImage = new Image();
      backgroundImage.onload = () => {
        if (backgroundContext) {
          const scale = Math.max(WORLD_W / backgroundImage.naturalWidth, WORLD_H / backgroundImage.naturalHeight);
          const width = backgroundImage.naturalWidth * scale;
          const height = backgroundImage.naturalHeight * scale;
          backgroundContext.drawImage(
            backgroundImage,
            (WORLD_W - width) / 2,
            (WORLD_H - height) / 2,
            width,
            height,
          );
        }
        resolve();
      };
      backgroundImage.onerror = () => resolve();
      backgroundImage.src = './game-background.webp';
    });

    const cacheSprite = (image: HTMLImageElement, mascotIndex: number) => {
      const radius = LEVEL_RADII[mascotIndex];
      const maxDimension = Math.max(image.naturalWidth, image.naturalHeight);
      const contentWidth = radius * 2 * image.naturalWidth / maxDimension;
      const contentHeight = radius * 2 * image.naturalHeight / maxDimension;
      const padding = Math.max(9, radius * .32);
      const worldWidth = contentWidth + padding * 2;
      const worldHeight = contentHeight + padding * 2;
      const cacheScale = 2;
      const spriteCanvas = document.createElement('canvas');
      spriteCanvas.width = Math.ceil(worldWidth * cacheScale);
      spriteCanvas.height = Math.ceil(worldHeight * cacheScale);
      const spriteContext = spriteCanvas.getContext('2d');
      if (!spriteContext) return;
      spriteContext.scale(cacheScale, cacheScale);
      spriteContext.shadowColor = MASCOTS[mascotIndex].accent;
      spriteContext.shadowBlur = Math.max(6, radius * .22) * cacheScale;
      spriteContext.drawImage(image, padding, padding, contentWidth, contentHeight);
      sprites.set(mascotIndex, { canvas: spriteCanvas, worldWidth, worldHeight, baseRadius: radius });
    };

    // Physics is ready before any network image settles. Collision shapes are
    // generated at build time, so a first mobile tap never waits on 11 PNGs.
    const physics = new StickerPhysicsWorld({
      left: CONTAINER_LEFT,
      right: CONTAINER_RIGHT,
      top: CONTAINER_TOP,
      bottom: CONTAINER_BOTTOM,
    });
    physicsRef.current?.destroy();
    physicsRef.current = physics;
    assetsReadyRef.current = true;
    gameRef.current = makeInitialState(true);
    gameRef.current.bodies = physics.stickers;
    syncUi();

    let fullFirstSpriteReady = false;
    const initialPreview = new Image();
    const revealPlayableCanvas = () => {
      if (!cancelled) setLoadingAssets(false);
    };
    initialPreview.onload = () => {
      if (!fullFirstSpriteReady) {
        images.set(MASCOTS[0].src, initialPreview);
        cacheSprite(initialPreview, 0);
      }
      revealPlayableCanvas();
    };
    initialPreview.onerror = revealPlayableCanvas;
    initialPreview.src = './initial-chicken.webp';

    const stickerLoads = MASCOTS.map((mascot, mascotIndex) => new Promise<void>((resolve) => {
      const image = new Image();
      images.set(mascot.src, image);
      image.onload = () => {
        mascot.sourceSize = [image.naturalWidth, image.naturalHeight];
        if (mascotIndex === 0) fullFirstSpriteReady = true;
        cacheSprite(image, mascotIndex);
        resolve();
      };
      image.onerror = () => {
        resolve();
      };
      image.src = mascot.src;
    }));

    // Background and high-resolution sprites deliberately continue in the
    // background. They improve rendering only; neither can block interaction.
    void Promise.all([...stickerLoads, backgroundLoad]);

    let animationId = 0;
    let last = performance.now();
    let accumulator = 0;
    let lastUiSync = 0;

    const sizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    };

    const finishGame = (game: GameState) => {
      if (game.gameOver) return;
      game.gameOver = true;
      game.paused = false;
      game.emperorDialog = false;
      game.canLaunch = false;
      game.shake = 10;
      addSparks(game, CX, DANGER_LINE_Y, '#ff4c60', 52);
      recordBest(game);
      syncUi();
    };

    const mergeBodies = (game: GameState, first: Body, second: Body) => {
      const physics = physicsRef.current;
      if (!physics || first.level >= MASCOTS.length - 1) return;
      const totalMass = first.mass + second.mass;
      const level = first.level + 1;
      const x = (first.x * first.mass + second.x * second.mass) / totalMass;
      const y = (first.y * first.mass + second.y * second.mass) / totalMass;
      const vx = (first.vx * first.mass + second.vx * second.mass) / totalMass * .42;
      const vy = (first.vy * first.mass + second.vy * second.mass) / totalMass * .42;
      const mascot = game.order[level];
      const targetRadius = LEVEL_RADII[level];
      const startRadius = Math.min(targetRadius, Math.max(first.radius, second.radius) + 1.25);
      const merged = physics.createSticker({
        level,
        mascot,
        radius: startRadius,
        collision: MASCOTS[mascot].collision,
        x,
        y,
        vx,
        vy,
        angle: (first.angle + second.angle) / 2,
        angularVelocity: (first.angularVelocity + second.angularVelocity) * .2,
      });
      merged.beginGrowth(targetRadius);
      merged.mergePulse = 1;
      for (const body of physics.stickers) {
        if (body === merged) continue;
        const targetBound = merged.targetRadius * merged.shapeBound;
        const wakeDistance = body.bound + targetBound + 48;
        const dx = body.x - x;
        const dy = body.y - y;
        if (dx * dx + dy * dy < wakeDistance * wakeDistance) body.wake();
      }
      game.bodies = physics.stickers;
      if (level > game.highest) {
        game.highest = level;
        game.currentLevel = randomSpawnLevel(game.highest);
        game.dropX = clampDropX(game, game.dropX);
      }
      const chained = game.time - game.lastMergeAt < .72;
      game.combo = chained ? game.combo + 1 : 1;
      game.lastMergeAt = game.time;
      game.score += Math.round(18 * 2 ** level * (1 + Math.min(4, game.combo - 1) * .25));
      recordBest(game);
      audioRef.current?.playMerge(level, game.combo);
      if (level === MASCOTS.length - 1 && !game.emperorCelebrated) {
        game.emperorCelebrated = true;
        game.emperorDialog = true;
        game.paused = true;
        game.canLaunch = false;
      }
      const accent = MASCOTS[game.order[level]].accent;
      game.shake = Math.min(12, 4.5 + level * .72 + Math.min(3, game.combo - 1) * .7);
      game.bursts.push({ x, y, life: .42, maxLife: .42, color: accent, level });
      addSparks(game, x, y, accent, 22 + level * 3);
      return merged;
    };

    const step = (dt: number) => {
      const game = gameRef.current;
      if (game.gameOver || game.paused) {
        if (game.paused) return;
        for (const spark of game.sparks) {
          spark.life -= dt;
          spark.x += spark.vx * dt;
          spark.y += spark.vy * dt;
          spark.vx *= .985;
          spark.vy *= .985;
        }
        game.sparks = game.sparks.filter((spark) => spark.life > 0);
        return;
      }

      game.time += dt;
      game.cooldown -= dt;
      if (!game.canLaunch && game.cooldown <= 0) game.canLaunch = true;
      const physics = physicsRef.current;
      if (!physics) return;
      const candidates = physics.step(dt);
      const consumed = new Set<number>();
      for (const { first, second } of candidates) {
        if (first.level >= MASCOTS.length - 1) continue;
        if (consumed.has(first.id) || consumed.has(second.id)) continue;
        consumed.add(first.id);
        consumed.add(second.id);
        physics.removeSticker(first);
        physics.removeSticker(second);
        mergeBodies(game, first, second);
        if (game.paused) break;
      }
      game.bodies = physics.stickers;

      if (game.paused) return;

      const launchBlocked = game.bodies.some((body) => body.age > 1.2 && body.y < DANGER_LINE_Y && body.speed < 85);
      game.danger = launchBlocked ? Math.min(1, game.danger + dt / 1.2) : Math.max(0, game.danger - dt * 2.4);
      if (game.danger >= 1) finishGame(game);

      for (const spark of game.sparks) {
        spark.life -= dt;
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        spark.vx *= Math.pow(.984, dt * 60);
        spark.vy *= Math.pow(.984, dt * 60);
      }
      game.sparks = game.sparks.filter((spark) => spark.life > 0);
      for (const burst of game.bursts) burst.life -= dt;
      game.bursts = game.bursts.filter((burst) => burst.life > 0);

    };

    const drawMascot = (ctx: CanvasRenderingContext2D, body: Pick<Body, 'mascot' | 'x' | 'y' | 'radius' | 'angle'> & { mergePulse?: number }, alpha = 1) => {
      const mascot = MASCOTS[body.mascot];
      const image = images.get(mascot.src);
      const sprite = sprites.get(body.mascot);
      const [sourceWidth, sourceHeight] = mascot.sourceSize;
      const maxDimension = Math.max(sourceWidth, sourceHeight);
      // Visual pixels and collision parts always share the same rigid scale.
      // Merge feedback uses light/rings rather than deforming the sticker.
      const drawWidth = body.radius * 2 * sourceWidth / maxDimension;
      const drawHeight = body.radius * 2 * sourceHeight / maxDimension;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(body.x, body.y);
      ctx.rotate(body.angle);
      if ((body.mergePulse ?? 0) > 0) {
        ctx.globalAlpha = alpha * (body.mergePulse ?? 0) * .22;
        ctx.fillStyle = mascot.accent;
        ctx.beginPath();
        ctx.arc(0, 0, body.radius * 1.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = alpha;
      }
      if (sprite) {
        const scale = body.radius / sprite.baseRadius;
        ctx.drawImage(sprite.canvas, -sprite.worldWidth * scale / 2, -sprite.worldHeight * scale / 2, sprite.worldWidth * scale, sprite.worldHeight * scale);
      }
      else if (image?.complete && image.naturalWidth > 0) ctx.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
      else {
        ctx.fillStyle = mascot.accent;
        ctx.beginPath();
        ctx.arc(0, 0, body.radius * .72, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const draw = () => {
      const game = gameRef.current;
      context.setTransform(canvas.width / WORLD_W, 0, 0, canvas.height / WORLD_H, 0, 0);
      context.clearRect(0, 0, WORLD_W, WORLD_H);
      context.save();
      if (game.shake > .1) {
        context.translate((Math.random() - .5) * game.shake, (Math.random() - .5) * game.shake);
        game.shake *= .88;
      } else game.shake = 0;

      context.drawImage(backgroundCanvas, 0, 0, WORLD_W, WORLD_H);

      context.fillStyle = 'rgba(255,255,255,.28)';
      context.fillRect(CONTAINER_LEFT, CONTAINER_TOP, CONTAINER_RIGHT - CONTAINER_LEFT, CONTAINER_BOTTOM - CONTAINER_TOP);
      context.save();
      context.shadowColor = game.danger > 0 ? '#ff3d59' : '#57bea0';
      context.shadowBlur = game.danger > 0 ? 22 : 13;
      context.strokeStyle = game.danger > 0 ? `rgba(255,82,105,${.72 + game.danger * .26})` : 'rgba(48,143,121,.9)';
      context.lineWidth = 4;
      context.lineJoin = 'round';
      context.beginPath();
      context.moveTo(CONTAINER_LEFT, CONTAINER_TOP);
      context.lineTo(CONTAINER_LEFT, CONTAINER_BOTTOM);
      context.lineTo(CONTAINER_RIGHT, CONTAINER_BOTTOM);
      context.lineTo(CONTAINER_RIGHT, CONTAINER_TOP);
      context.stroke();
      context.shadowBlur = 0;
      context.restore();
      context.fillStyle = game.danger > 0 ? '#ff5269' : '#309b80';
      for (const x of [CONTAINER_LEFT, CONTAINER_RIGHT]) {
        context.beginPath();
        context.arc(x, CONTAINER_TOP, 4.5, 0, Math.PI * 2);
        context.fill();
      }

      context.strokeStyle = game.danger > 0 ? `rgba(255,74,98,${.38 + game.danger * .48})` : 'rgba(48,143,121,.2)';
      context.lineWidth = 1.2;
      context.setLineDash([6, 8]);
      context.beginPath();
      context.moveTo(OPENING_LEFT + 8, DANGER_LINE_Y);
      context.lineTo(OPENING_RIGHT - 8, DANGER_LINE_Y);
      context.stroke();
      context.setLineDash([]);

      if (game.danger > 0) {
        context.fillStyle = 'rgba(255,55,95,.16)';
        context.fillRect(CX - 72, 32, 144, 7);
        context.fillStyle = '#ff5a70';
        context.fillRect(CX - 72, 32, 144 * game.danger, 7);
      }

      for (const body of game.bodies) drawMascot(context, body);

      for (const burst of game.bursts) {
        const progress = 1 - burst.life / burst.maxLife;
        const alpha = (1 - progress) ** 2;
        const radius = 12 + progress * (38 + burst.level * 5);
        context.save();
        context.globalAlpha = alpha;
        context.strokeStyle = burst.color;
        context.shadowColor = burst.color;
        context.shadowBlur = 18;
        context.lineWidth = 4 - progress * 2.6;
        context.beginPath();
        context.arc(burst.x, burst.y, radius, 0, Math.PI * 2);
        context.stroke();
        context.globalAlpha = alpha * .34;
        context.fillStyle = '#fff8d6';
        context.beginPath();
        context.arc(burst.x, burst.y, Math.max(2, 18 * (1 - progress)), 0, Math.PI * 2);
        context.fill();
        context.restore();
      }

      if (game.assetsReady && !game.gameOver) {
        const level = game.currentLevel;
        const mascot = game.order[level];
        const radius = LEVEL_RADII[level];
        context.strokeStyle = 'rgba(255,211,123,.42)';
        context.lineWidth = 1.4;
        context.setLineDash([5, 7]);
        context.beginPath();
        context.moveTo(game.dropX, DROP_Y + radius + 5);
        context.lineTo(game.dropX, DANGER_LINE_Y - 10);
        context.stroke();
        context.setLineDash([]);
        drawMascot(context, { mascot, x: game.dropX, y: DROP_Y, radius: radius + 2, angle: 0 }, game.canLaunch ? .98 : .42);
        context.fillStyle = '#309b80';
        context.beginPath();
        context.moveTo(game.dropX, DANGER_LINE_Y - 2);
        context.lineTo(game.dropX - 6, DANGER_LINE_Y - 12);
        context.lineTo(game.dropX + 6, DANGER_LINE_Y - 12);
        context.closePath();
        context.fill();
      }

      for (const spark of game.sparks) {
        context.globalAlpha = clamp(spark.life / spark.maxLife, 0, 1);
        context.fillStyle = spark.color;
        context.beginPath();
        context.arc(spark.x, spark.y, spark.size, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
      context.restore();
    };

    const frame = (now: number) => {
      const elapsed = Math.min(.05, (now - last) / 1000);
      last = now;
      accumulator += elapsed;
      let steps = 0;
      while (accumulator >= FIXED_STEP && steps < 12) {
        step(FIXED_STEP);
        accumulator -= FIXED_STEP;
        steps += 1;
      }
      draw();
      if (now - lastUiSync > 100) {
        syncUi();
        lastUiSync = now;
      }
      animationId = requestAnimationFrame(frame);
    };

    const resizeObserver = new ResizeObserver(sizeCanvas);
    resizeObserver.observe(canvas);
    sizeCanvas();
    syncUi();
    animationId = requestAnimationFrame(frame);
    return () => {
      cancelled = true;
      cancelAnimationFrame(animationId);
      resizeObserver.disconnect();
      physicsRef.current?.destroy();
      physicsRef.current = null;
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, [clampDropX, recordBest, syncUi]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const game = gameRef.current;
      if (game.paused) {
        if (event.key.toLowerCase() === 'r') reset();
        return;
      }
      if (event.key === 'ArrowLeft') {
        game.dropX = clampDropX(game, game.dropX - 14);
        event.preventDefault();
      } else if (event.key === 'ArrowRight') {
        game.dropX = clampDropX(game, game.dropX + 14);
        event.preventDefault();
      } else if (event.code === 'Space') {
        launch();
        event.preventDefault();
      } else if (event.key.toLowerCase() === 'r') reset();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clampDropX, launch, reset]);

  const worldX = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return (event.clientX - rect.left) / rect.width * WORLD_W;
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const game = gameRef.current;
    if (game.gameOver || game.paused) return;
    game.dropX = clampDropX(game, worldX(event));
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const game = gameRef.current;
    if (game.gameOver || game.paused) return;
    game.dropX = clampDropX(game, worldX(event));
    launch();
  };

  return (
    <div className="canvas-shell">
      <canvas
        ref={canvasRef}
        className="game-canvas"
        role="img"
        aria-label="合成识数鸡。在矩形容器顶部选择水平落点，贴纸在正常重力下竖直落入。"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
      />
      {loadingAssets && (
        <div className="canvas-loading" aria-hidden="true">
          <img src="./initial-chicken.webp" alt="" />
        </div>
      )}
      <button className="canvas-reset" type="button" onClick={reset} aria-label="重新开始">↻</button>
    </div>
  );
}

export default function Home() {
  const [ui, setUi] = useState<UiState>(defaultUi);
  const restartRef = useRef<() => void>(() => {});
  const emperorContinueRef = useRef<() => void>(() => {});
  const onUi = useCallback((next: UiState) => setUi((previous) => (
    previous.score === next.score && previous.best === next.best
      && previous.highestMascot === next.highestMascot
      && previous.gameOver === next.gameOver
      && previous.emperorDialog === next.emperorDialog
      ? previous : next
  )), []);
  const onRestartReady = useCallback((restart: () => void) => {
    restartRef.current = restart;
  }, []);
  const onEmperorContinueReady = useCallback((continueGame: () => void) => {
    emperorContinueRef.current = continueGame;
  }, []);
  return (
    <main className="site-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-mark"><img src={MASCOTS[10].src} alt="" /></span>
          <h1>合成识数鸡</h1>
        </div>
        <div className="score-strip" aria-label="本局分数与历史最高">
          <div><span>得分</span><strong>{ui.score.toLocaleString('zh-CN')}</strong></div>
          <div><span>最高</span><strong>{ui.best.toLocaleString('zh-CN')}</strong></div>
        </div>
      </header>

      <section className="play-stage">
        <GameCanvas
          onUi={onUi}
          onRestartReady={onRestartReady}
          onEmperorContinueReady={onEmperorContinueReady}
        />
      </section>

      {ui.gameOver && (
        <div className="gameover" role="dialog" aria-modal="true" aria-label="游戏结算">
          <div className="gameover-card">
            <img className="gameover-mascot" src={MASCOTS[ui.highestMascot].src} alt="" />
            <p>最终分数：</p>
            <strong className="gameover-score">{ui.score.toLocaleString('zh-CN')}</strong>
            <button type="button" onClick={() => restartRef.current()}>重新开始</button>
          </div>
        </div>
      )}
      {ui.emperorDialog && !ui.gameOver && (
        <div className="gameover emperor-easter-egg" role="dialog" aria-modal="true" aria-label="数学皇帝彩蛋">
          <div className="gameover-card">
            <img className="gameover-mascot" src={MASCOTS[10].src} alt="" />
            <p className="emperor-message">好了，不要再討論這件事了，花點時間去研究有趣的數學問題吧</p>
            <div className="dialog-actions">
              <button type="button" onClick={() => emperorContinueRef.current()}>继续</button>
              <button className="secondary-action" type="button" onClick={() => restartRef.current()}>重来</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
