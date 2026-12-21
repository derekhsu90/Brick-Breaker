import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBrickDamage,
  calculateBrickScore,
  clampPaddleX,
  computePaddleBounce,
  detectBallRectCollision,
  enforceMinVerticalVelocity,
  getComboMultiplier,
  isStageCleared,
  reflectVelocity,
  rollPowerUpDrop,
  spawnMultiBalls,
} from './physics';
import { Ball, Brick, MAX_BALLS } from './types';

function makeBrick(overrides: Partial<Brick> = {}): Brick {
  return {
    id: 1,
    row: 0,
    col: 0,
    x: 100,
    y: 100,
    w: 70,
    h: 28,
    kind: 'terracotta',
    hp: 1,
    maxHp: 1,
    points: 100,
    alive: true,
    flashTimer: 0,
    ...overrides,
  };
}

test('computePaddleBounce maps center straight up and edges symmetrically angled', () => {
  const paddle = { x: 400, w: 120 };
  const center = computePaddleBounce(460, paddle, 500);
  assert.ok(Math.abs(center.vx) < 1e-6);
  assert.ok(center.vy < -499);

  const left = computePaddleBounce(400, paddle, 500);
  const right = computePaddleBounce(520, paddle, 500);
  assert.ok(left.vx < -300);
  assert.ok(right.vx > 300);
  assert.ok(Math.abs(left.vx + right.vx) < 1e-6);
  assert.ok(Math.abs(left.vy - right.vy) < 1e-6);
  assert.ok(Math.abs(Math.hypot(left.vx, left.vy) - 500) < 1e-4);
});

test('enforceMinVerticalVelocity prevents horizontal stall loops', () => {
  const adjusted = enforceMinVerticalVelocity(499, 2, 500);
  assert.ok(Math.abs(adjusted.vy) >= 500 * 0.27);
  assert.ok(Math.abs(Math.hypot(adjusted.vx, adjusted.vy) - 500) < 1e-4);
  assert.equal(Math.sign(adjusted.vx), 1);
  assert.equal(Math.sign(adjusted.vy), 1);
});

test('detectBallRectCollision detects top, side, and miss accurately', () => {
  const miss = detectBallRectCollision(50, 50, 9, 100, 100, 70, 28);
  assert.equal(miss.hit, false);

  const topHit = detectBallRectCollision(135, 94, 9, 100, 100, 70, 28);
  assert.equal(topHit.hit, true);
  assert.equal(topHit.normalY, -1);
  assert.ok(topHit.penetrationY < 0);

  const leftHit = detectBallRectCollision(95, 114, 9, 100, 100, 70, 28);
  assert.equal(leftHit.hit, true);
  assert.equal(leftHit.normalX, -1);
  assert.ok(leftHit.penetrationX < 0);
});

test('reflectVelocity reverses vertical component on bottom face hit', () => {
  const res = reflectVelocity(200, -400, 0, 1, Math.hypot(200, 400));
  assert.ok(res.vx > 0);
  assert.ok(res.vy > 0);
  assert.ok(Math.abs(Math.hypot(res.vx, res.vy) - Math.hypot(200, 400)) < 1e-4);
});

test('applyBrickDamage handles multi-hit, iron immunity, and explosive chain reactions', () => {
  const iron = makeBrick({ id: 1, kind: 'iron', hp: 9999, points: 0 });
  const ironRes = applyBrickDamage([iron], iron, 1, 0);
  assert.equal(ironRes.hitIron, true);
  assert.equal(iron.alive, true);
  assert.equal(ironRes.pointsEarned, 0);

  const armor = makeBrick({ id: 2, kind: 'ceramic', hp: 2, maxHp: 2, points: 240 });
  const firstHit = applyBrickDamage([armor], armor, 1, 0);
  assert.equal(armor.alive, true);
  assert.equal(armor.hp, 1);
  assert.equal(firstHit.damagedBricks.length, 1);

  const secondHit = applyBrickDamage([armor], armor, 1, 1);
  assert.equal(armor.alive, false);
  assert.equal(secondHit.destroyedBricks.length, 1);
  assert.ok(secondHit.pointsEarned >= 240);

  const centerBoom = makeBrick({ id: 10, row: 1, col: 1, kind: 'explosive', hp: 1, points: 180 });
  const adjA = makeBrick({ id: 11, row: 1, col: 2, kind: 'terracotta', hp: 1, points: 100 });
  const adjIron = makeBrick({ id: 12, row: 0, col: 1, kind: 'iron', hp: 9999, points: 0 });
  const far = makeBrick({ id: 13, row: 4, col: 4, kind: 'amber', hp: 1, points: 120 });

  const boomRes = applyBrickDamage([centerBoom, adjA, adjIron, far], centerBoom, 1, 0);
  assert.equal(boomRes.triggeredExplosion, true);
  assert.equal(centerBoom.alive, false);
  assert.equal(adjA.alive, false);
  assert.equal(adjIron.alive, true);
  assert.equal(far.alive, true);
});

test('scoring and combo multiplier scale up and cap at x4', () => {
  assert.equal(getComboMultiplier(1), 1);
  assert.equal(getComboMultiplier(4), 1.5);
  assert.equal(getComboMultiplier(19), 4);
  assert.equal(calculateBrickScore(100, 1), 100);
  assert.equal(calculateBrickScore(100, 4), 150);
  assert.equal(calculateBrickScore(100, 25), 400);
});

test('isStageCleared ignores indestructible iron bricks', () => {
  const onlyIron = [makeBrick({ id: 1, kind: 'iron', alive: true })];
  assert.equal(isStageCleared(onlyIron), true);

  const withAlive = [
    makeBrick({ id: 1, kind: 'iron', alive: true }),
    makeBrick({ id: 2, kind: 'celadon', alive: true }),
  ];
  assert.equal(isStageCleared(withAlive), false);
});

test('clampPaddleX keeps paddle inside board margins', () => {
  assert.equal(clampPaddleX(-50, 120, 960), 10);
  assert.equal(clampPaddleX(950, 120, 960), 830);
  assert.equal(clampPaddleX(300, 120, 960), 300);
});

test('rollPowerUpDrop respects dropChance and max-lives filter', () => {
  assert.equal(rollPowerUpDrop(() => 0.9, 0.25, 3), null);
  const dropped = rollPowerUpDrop(() => 0.05, 0.25, 3);
  assert.ok(dropped !== null);

  // At max lives, rolling near end of distribution should never return life
  const values = [0.01, 0.9999];
  let idx = 0;
  const maxed = rollPowerUpDrop(() => values[idx++], 0.5, 5);
  assert.notEqual(maxed, 'life');
});

test('spawnMultiBalls respects MAX_BALLS limit', () => {
  const baseBall: Ball = {
    id: 1,
    x: 400,
    y: 400,
    vx: 100,
    vy: -450,
    radius: 9,
    speed: 460,
    stuckToPaddle: false,
    stuckOffsetX: 0,
    piercing: false,
    trail: [],
  };
  let idSeq = 2;
  const added = spawnMultiBalls([baseBall], () => idSeq++);
  assert.equal(added.length, 2);

  const fullList = Array.from({ length: MAX_BALLS }, (_, i) => ({ ...baseBall, id: i + 1 }));
  assert.equal(spawnMultiBalls(fullList, () => idSeq++).length, 0);
});
