import {
  BOARD_WIDTH,
  Brick,
  Ball,
  MAX_BALLS,
  MAX_LIVES,
  Paddle,
  PowerUpType,
} from './types';

export interface BrickHitResult {
  hit: boolean;
  normalX: number;
  normalY: number;
  penetrationX: number;
  penetrationY: number;
}

export interface DamageOutcome {
  destroyedBricks: Brick[];
  damagedBricks: Brick[];
  pointsEarned: number;
  triggeredExplosion: boolean;
  hitIron: boolean;
}

const MIN_VERTICAL_RATIO = 0.28;
const MAX_PADDLE_BOUNCE_ANGLE = (64 * Math.PI) / 180;

/**
 * Ensures the ball never gets trapped bouncing horizontally between walls or bricks.
 */
export function enforceMinVerticalVelocity(
  vx: number,
  vy: number,
  speed: number
): { vx: number; vy: number } {
  const safeSpeed = Math.max(120, speed);
  const mag = Math.hypot(vx, vy) || safeSpeed;
  let nx = (vx / mag) * safeSpeed;
  let ny = (vy / mag) * safeSpeed;

  const minVy = safeSpeed * MIN_VERTICAL_RATIO;
  if (Math.abs(ny) < minVy) {
    const signY = ny < 0 ? -1 : 1;
    const signX = nx < 0 ? -1 : 1;
    ny = signY * minVy;
    nx = signX * Math.sqrt(Math.max(0, safeSpeed * safeSpeed - ny * ny));
  }

  return { vx: nx, vy: ny };
}

/**
 * Computes ball bounce velocity off the paddle based on horizontal hit offset.
 */
export function computePaddleBounce(
  ballX: number,
  paddle: Pick<Paddle, 'x' | 'w'>,
  speed: number
): { vx: number; vy: number } {
  const center = paddle.x + paddle.w * 0.5;
  const rawOffset = (ballX - center) / (paddle.w * 0.5);
  const clamped = Math.max(-1, Math.min(1, rawOffset));
  const angle = clamped * MAX_PADDLE_BOUNCE_ANGLE;
  const vx = Math.sin(angle) * speed;
  const vy = -Math.cos(angle) * speed;
  return enforceMinVerticalVelocity(vx, vy, speed);
}

/**
 * Circle vs Axis-Aligned Bounding Box collision test with pushout vector & normal.
 */
export function detectBallRectCollision(
  bx: number,
  by: number,
  radius: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): BrickHitResult {
  const closestX = Math.max(rx, Math.min(bx, rx + rw));
  const closestY = Math.max(ry, Math.min(by, ry + rh));

  const dx = bx - closestX;
  const dy = by - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq > radius * radius) {
    return { hit: false, normalX: 0, normalY: 0, penetrationX: 0, penetrationY: 0 };
  }

  const dist = Math.sqrt(distSq);

  if (dist > 0.0001) {
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = radius - dist;
    return {
      hit: true,
      normalX: nx,
      normalY: ny,
      penetrationX: nx * overlap,
      penetrationY: ny * overlap,
    };
  }

  // Ball center is strictly inside the rect — push out along shallowest axis
  const leftOverlap = bx - rx;
  const rightOverlap = rx + rw - bx;
  const topOverlap = by - ry;
  const bottomOverlap = ry + rh - by;
  const minOverlap = Math.min(leftOverlap, rightOverlap, topOverlap, bottomOverlap);

  if (minOverlap === topOverlap) {
    return { hit: true, normalX: 0, normalY: -1, penetrationX: 0, penetrationY: -(topOverlap + radius) };
  }
  if (minOverlap === bottomOverlap) {
    return { hit: true, normalX: 0, normalY: 1, penetrationX: 0, penetrationY: bottomOverlap + radius };
  }
  if (minOverlap === leftOverlap) {
    return { hit: true, normalX: -1, normalY: 0, penetrationX: -(leftOverlap + radius), penetrationY: 0 };
  }
  return { hit: true, normalX: 1, normalY: 0, penetrationX: rightOverlap + radius, penetrationY: 0 };
}

/**
 * Reflects velocity along unit collision normal while preserving target speed.
 */
export function reflectVelocity(
  vx: number,
  vy: number,
  normalX: number,
  normalY: number,
  speed: number
): { vx: number; vy: number } {
  const dot = vx * normalX + vy * normalY;
  const rvx = vx - 2 * dot * normalX;
  const rvy = vy - 2 * dot * normalY;
  return enforceMinVerticalVelocity(rvx, rvy, speed);
}

/**
 * Combo multiplier: scales smoothly every 3 hits up to x4.
 */
export function getComboMultiplier(combo: number): number {
  if (combo <= 1) return 1;
  return Math.min(4, 1 + Math.floor((combo - 1) / 3) * 0.5);
}

/**
 * Computes score earned for destroying a brick at a given combo streak.
 */
export function calculateBrickScore(basePoints: number, combo: number): number {
  return Math.round(basePoints * getComboMultiplier(combo));
}

/**
 * Applies damage to a target brick and resolves explosive chain reactions cleanly.
 */
export function applyBrickDamage(
  bricks: Brick[],
  targetBrick: Brick,
  damage: number,
  currentCombo: number
): DamageOutcome {
  if (!targetBrick.alive) {
    return {
      destroyedBricks: [],
      damagedBricks: [],
      pointsEarned: 0,
      triggeredExplosion: false,
      hitIron: false,
    };
  }

  if (targetBrick.kind === 'iron') {
    targetBrick.flashTimer = 0.09;
    return {
      destroyedBricks: [],
      damagedBricks: [],
      pointsEarned: 0,
      triggeredExplosion: false,
      hitIron: true,
    };
  }

  const destroyedBricks: Brick[] = [];
  const damagedBricks: Brick[] = [];
  let pointsEarned = 0;
  let triggeredExplosion = false;
  let comboCursor = currentCombo;

  const queue: Array<{ brick: Brick; dmg: number }> = [{ brick: targetBrick, dmg: damage }];
  const processedExplosions = new Set<number>();

  while (queue.length > 0) {
    const { brick, dmg } = queue.shift()!;
    if (!brick.alive || brick.kind === 'iron') continue;

    brick.hp -= dmg;
    brick.flashTimer = 0.08;

    if (brick.hp <= 0) {
      brick.alive = false;
      brick.hp = 0;
      destroyedBricks.push(brick);
      comboCursor++;
      pointsEarned += calculateBrickScore(brick.points, comboCursor);

      if (brick.kind === 'explosive' && !processedExplosions.has(brick.id)) {
        processedExplosions.add(brick.id);
        triggeredExplosion = true;
        // Blast neighbors in 3x3 grid radius
        for (let i = 0; i < bricks.length; i++) {
          const other = bricks[i];
          if (!other.alive || other.id === brick.id || other.kind === 'iron') continue;
          const dRow = Math.abs(other.row - brick.row);
          const dCol = Math.abs(other.col - brick.col);
          if (dRow <= 1 && dCol <= 1) {
            queue.push({ brick: other, dmg: 2 });
          }
        }
      }
    } else {
      damagedBricks.push(brick);
      pointsEarned += 20;
    }
  }

  return {
    destroyedBricks,
    damagedBricks,
    pointsEarned,
    triggeredExplosion,
    hitIron: false,
  };
}

/**
 * Checks whether the stage is cleared (all non-iron bricks destroyed).
 */
export function isStageCleared(bricks: readonly Brick[]): boolean {
  for (let i = 0; i < bricks.length; i++) {
    if (bricks[i].alive && bricks[i].kind !== 'iron') {
      return false;
    }
  }
  return true;
}

/**
 * Clamps paddle horizontal position strictly within the board bounds.
 */
export function clampPaddleX(x: number, paddleWidth: number, boardWidth = BOARD_WIDTH): number {
  return Math.max(10, Math.min(boardWidth - paddleWidth - 10, x));
}

/**
 * Deterministic power-up roll helper (accepts injected rng for unit tests).
 */
const POWERUP_WEIGHTS: Array<{ type: PowerUpType; weight: number }> = [
  { type: 'expand', weight: 24 },
  { type: 'multi', weight: 22 },
  { type: 'slow', weight: 16 },
  { type: 'pierce', weight: 16 },
  { type: 'magnet', weight: 14 },
  { type: 'life', weight: 8 },
];

export function rollPowerUpDrop(
  rng: () => number = Math.random,
  dropChance = 0.25,
  currentLives = 3
): PowerUpType | null {
  if (rng() > dropChance) return null;

  const eligible =
    currentLives >= MAX_LIVES
      ? POWERUP_WEIGHTS.filter((p) => p.type !== 'life')
      : POWERUP_WEIGHTS;

  const totalWeight = eligible.reduce((sum, p) => sum + p.weight, 0);
  let pick = rng() * totalWeight;

  for (const item of eligible) {
    pick -= item.weight;
    if (pick <= 0) return item.type;
  }

  return eligible[0].type;
}

/**
 * Spawns additional balls for the multiball power-up without exceeding MAX_BALLS.
 */
export function spawnMultiBalls(
  existingBalls: readonly Ball[],
  nextBallId: () => number
): Ball[] {
  if (existingBalls.length === 0 || existingBalls.length >= MAX_BALLS) return [];
  const source = existingBalls[0];
  const created: Ball[] = [];
  const offsets = [-0.42, 0.42];
  const baseAngle = Math.atan2(source.vx, -source.vy);

  for (const offset of offsets) {
    if (existingBalls.length + created.length >= MAX_BALLS) break;
    const angle = Math.max(-1.08, Math.min(1.08, baseAngle + offset));
    const speed = source.speed;
    const vel = enforceMinVerticalVelocity(Math.sin(angle) * speed, -Math.cos(angle) * speed, speed);
    created.push({
      id: nextBallId(),
      x: source.x,
      y: source.y,
      vx: vel.vx,
      vy: vel.vy,
      radius: source.radius,
      speed,
      stuckToPaddle: false,
      stuckOffsetX: 0,
      piercing: source.piercing,
      trail: [],
    });
  }
  return created;
}
