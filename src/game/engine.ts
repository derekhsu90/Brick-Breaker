import { SoundEngine } from './audio';
import { buildLevelBricks, countBreakableBricks, LEVELS } from './levels';
import {
  applyBrickDamage,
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
import { loadProgress, saveProgress } from './storage';
import {
  ActiveEffect,
  BALL_RADIUS,
  Ball,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BRICK_PALETTE,
  Brick,
  FloatingText,
  GamePhase,
  HudSnapshot,
  MAX_LIVES,
  PADDLE_BASE_WIDTH,
  PADDLE_BOTTOM_MARGIN,
  PADDLE_HEIGHT,
  POWERUP_META,
  Paddle,
  Particle,
  PowerUpDrop,
  PowerUpType,
  STARTING_LIVES,
} from './types';

const PARTICLE_POOL_SIZE = 200;
const FLOAT_TEXT_POOL_SIZE = 24;
const PADDLE_KEYBOARD_SPEED = 690;

export class BrickBreakerEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private sound: SoundEngine;

  // Offscreen cached cabinet texture for zero per-frame noise overhead
  private boardBackdrop: HTMLCanvasElement;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private ambientTime = 0;
  private hitstopTimer = 0;
  private trauma = 0;
  private defeatDelayTimer = 0;

  // Viewport transform from BOARD_WIDTH x BOARD_HEIGHT into actual CSS canvas size
  private viewScale = 1;
  private viewOffsetX = 0;
  private viewOffsetY = 0;
  private cssWidth = BOARD_WIDTH;
  private cssHeight = BOARD_HEIGHT;
  private resizeObserver: ResizeObserver | null = null;

  // Game state
  private phase: GamePhase = 'title';
  private levelIndex = 0;
  private score = 0;
  private bestScore = 0;
  private highestUnlockedLevel = 0;
  private lives = STARTING_LIVES;
  private combo = 0;
  private maxCombo = 0;
  private bricksTotal = 0;
  private bricksBroken = 0;
  private elapsedSeconds = 0;
  private ballIdSeq = 1;
  private dropIdSeq = 1;

  private bricks: Brick[] = [];
  private balls: Ball[] = [];
  private drops: PowerUpDrop[] = [];
  private activeEffects: Map<Exclude<PowerUpType, 'multi' | 'life'>, ActiveEffect> = new Map();
  private paddle: Paddle;

  // Zero-GC fixed pools
  private particles: Particle[];
  private particleCursor = 0;
  private floatTexts: FloatingText[];
  private floatCursor = 0;

  // Input state
  private keysPressed = new Set<string>();
  private pointerActive = false;
  private targetPointerBoardX: number | null = null;
  private hudDirty = true;
  private lastHudPushTime = 0;

  // Bound listeners for clean unmount
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handlePointerMoveBound: (e: PointerEvent) => void;
  private handlePointerDownBound: (e: PointerEvent) => void;
  private handlePointerUpBound: () => void;
  private handleWindowBlurBound: () => void;
  private handleVisibilityChangeBound: () => void;
  private handleResizeBound: () => void;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D rendering context');
    }
    this.ctx = context;
    this.onHudUpdate = onHudUpdate;

    const saved = loadProgress();
    this.bestScore = saved.bestScore;
    this.highestUnlockedLevel = Math.min(LEVELS.length - 1, saved.highestUnlockedLevel);
    this.sound = new SoundEngine(saved.muted);

    this.paddle = {
      x: (BOARD_WIDTH - PADDLE_BASE_WIDTH) * 0.5,
      y: BOARD_HEIGHT - PADDLE_BOTTOM_MARGIN - PADDLE_HEIGHT,
      w: PADDLE_BASE_WIDTH,
      baseW: PADDLE_BASE_WIDTH,
      h: PADDLE_HEIGHT,
      vx: 0,
      tilt: 0,
      squashX: 1,
      squashY: 1,
      magnetActive: false,
    };

    this.particles = Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 4,
      color: '#ffffff',
      life: 0,
      maxLife: 1,
      gravity: 0,
      shape: 'shard',
      rotation: 0,
      vRot: 0,
    }));

    this.floatTexts = Array.from({ length: FLOAT_TEXT_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: 0,
      vy: -50,
      text: '',
      color: '#ffffff',
      life: 0,
      maxLife: 0.75,
      scale: 1,
    }));

    this.boardBackdrop = this.bakeBoardBackdrop();

    this.loadLevel(0, true);
    this.syncBodyDataset();

    this.handleKeyDownBound = this.onKeyDown.bind(this);
    this.handleKeyUpBound = this.onKeyUp.bind(this);
    this.handlePointerMoveBound = this.onPointerMove.bind(this);
    this.handlePointerDownBound = this.onPointerDown.bind(this);
    this.handlePointerUpBound = this.onPointerUp.bind(this);
    this.handleWindowBlurBound = this.clearInputs.bind(this);
    this.handleVisibilityChangeBound = this.onVisibilityChange.bind(this);
    this.handleResizeBound = this.handleResize.bind(this);

    this.attachEvents();
    this.handleResize();
    this.pushHud(true);

    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private bakeBoardBackdrop(): HTMLCanvasElement {
    const off = document.createElement('canvas');
    off.width = BOARD_WIDTH;
    off.height = BOARD_HEIGHT;
    const g = off.getContext('2d');
    if (!g) return off;

    // Deep slate playfield gradient with warm top lantern sheen
    const bg = g.createLinearGradient(0, 0, 0, BOARD_HEIGHT);
    bg.addColorStop(0, '#1C263B');
    bg.addColorStop(0.45, '#151E30');
    bg.addColorStop(1, '#101726');
    g.fillStyle = bg;
    g.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Subtle radial spotlight behind the brick array
    const glow = g.createRadialGradient(
      BOARD_WIDTH * 0.5,
      200,
      40,
      BOARD_WIDTH * 0.5,
      240,
      540
    );
    glow.addColorStop(0, 'rgba(220, 178, 108, 0.08)');
    glow.addColorStop(0.55, 'rgba(91, 130, 194, 0.04)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Faint architectural tile grid
    g.strokeStyle = 'rgba(241, 236, 226, 0.028)';
    g.lineWidth = 1;
    for (let x = 48; x < BOARD_WIDTH; x += 48) {
      g.beginPath();
      g.moveTo(x + 0.5, 0);
      g.lineTo(x + 0.5, BOARD_HEIGHT);
      g.stroke();
    }
    for (let y = 48; y < BOARD_HEIGHT; y += 48) {
      g.beginPath();
      g.moveTo(0, y + 0.5);
      g.lineTo(BOARD_WIDTH, y + 0.5);
      g.stroke();
    }

    // Subtle danger lane rule under paddle line
    g.strokeStyle = 'rgba(224, 90, 71, 0.16)';
    g.setLineDash([8, 8]);
    g.beginPath();
    g.moveTo(24, BOARD_HEIGHT - 22);
    g.lineTo(BOARD_WIDTH - 24, BOARD_HEIGHT - 22);
    g.stroke();
    g.setLineDash([]);

    // Inner brass corner brackets
    g.strokeStyle = 'rgba(201, 154, 78, 0.35)';
    g.lineWidth = 2;
    const bl = 22;
    const m = 12;
    const corners: Array<[number, number, number, number]> = [
      [m, m, 1, 1],
      [BOARD_WIDTH - m, m, -1, 1],
      [m, BOARD_HEIGHT - m, 1, -1],
      [BOARD_WIDTH - m, BOARD_HEIGHT - m, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      g.beginPath();
      g.moveTo(cx, cy + dy * bl);
      g.lineTo(cx, cy);
      g.lineTo(cx + dx * bl, cy);
      g.stroke();
    }

    // Gentle vignette border
    g.strokeStyle = 'rgba(8, 12, 20, 0.6)';
    g.lineWidth = 24;
    g.strokeRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    return off;
  }

  private attachEvents(): void {
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    window.addEventListener('blur', this.handleWindowBlurBound);
    document.addEventListener('visibilitychange', this.handleVisibilityChangeBound);

    this.canvas.addEventListener('pointermove', this.handlePointerMoveBound);
    this.canvas.addEventListener('pointerdown', this.handlePointerDownBound);
    window.addEventListener('pointerup', this.handlePointerUpBound);
    window.addEventListener('pointercancel', this.handlePointerUpBound);

    window.addEventListener('resize', this.handleResizeBound);
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(this.handleResizeBound);
      this.resizeObserver.observe(this.canvas.parentElement);
    }
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    window.removeEventListener('blur', this.handleWindowBlurBound);
    document.removeEventListener('visibilitychange', this.handleVisibilityChangeBound);
    window.removeEventListener('resize', this.handleResizeBound);
    this.canvas.removeEventListener('pointermove', this.handlePointerMoveBound);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDownBound);
    window.removeEventListener('pointerup', this.handlePointerUpBound);
    window.removeEventListener('pointercancel', this.handlePointerUpBound);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }

  private handleResize(): void {
    const parent = this.canvas.parentElement;
    const width = parent ? parent.getBoundingClientRect().width || window.innerWidth : window.innerWidth;
    const height = parent ? parent.getBoundingClientRect().height || window.innerHeight : window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.cssWidth = Math.max(1, Math.round(width));
    this.cssHeight = Math.max(1, Math.round(height));
    this.canvas.width = Math.round(this.cssWidth * dpr);
    this.canvas.height = Math.round(this.cssHeight * dpr);

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Reserve breathing room for compact corner HUD on desktop & mobile
    const padX = this.cssWidth < 640 ? 12 : 28;
    const padTop = this.cssWidth < 640 ? 68 : 68;
    const padBottom = this.cssWidth < 640 ? 28 : 28;
    const availW = Math.max(100, this.cssWidth - padX * 2);
    const availH = Math.max(100, this.cssHeight - padTop - padBottom);

    this.viewScale = Math.min(availW / BOARD_WIDTH, availH / BOARD_HEIGHT);
    const renderW = BOARD_WIDTH * this.viewScale;
    const renderH = BOARD_HEIGHT * this.viewScale;
    this.viewOffsetX = (this.cssWidth - renderW) * 0.5;
    this.viewOffsetY = padTop + (availH - renderH) * 0.5;
  }

  private screenToBoardX(clientX: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    return (localX - this.viewOffsetX) / this.viewScale;
  }

  private syncBodyDataset(): void {
    if (typeof document === 'undefined') return;
    if (this.phase === 'victory' || this.phase === 'gameover') {
      document.body.dataset.state = 'gameover';
      document.body.dataset.outcome = this.phase;
    } else {
      document.body.dataset.state = this.phase;
      delete document.body.dataset.outcome;
    }
  }

  private clearInputs(): void {
    this.keysPressed.clear();
    this.pointerActive = false;
    this.targetPointerBoardX = null;
  }

  private onVisibilityChange(): void {
    if (document.hidden) {
      this.clearInputs();
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (['ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (code === 'KeyM' && !e.repeat) {
      this.toggleMute();
      return;
    }

    if (this.phase === 'title') {
      if ((code === 'Enter' || code === 'Space') && !e.repeat) {
        this.startGame(this.levelIndex);
      }
      return;
    }

    if (this.phase === 'victory' || this.phase === 'gameover') {
      if ((code === 'Enter' || code === 'Space') && !e.repeat) {
        if (this.phase === 'victory' && this.levelIndex < LEVELS.length - 1) {
          this.startNextLevel();
        } else {
          this.startGame(this.phase === 'victory' ? 0 : this.levelIndex);
        }
      }
      return;
    }

    if ((code === 'Escape' || code === 'KeyP') && !e.repeat) {
      this.togglePause();
      return;
    }

    if (code === 'KeyR' && !e.repeat && (this.phase === 'playing' || this.phase === 'paused')) {
      this.restartCurrentLevel();
      return;
    }

    if (this.phase === 'playing') {
      this.keysPressed.add(code);
      if (code === 'Space' && !e.repeat) {
        this.sound.unlock();
        this.launchStuckBalls();
      }
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keysPressed.delete(e.code);
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.phase !== 'playing') return;
    this.targetPointerBoardX = this.screenToBoardX(e.clientX);
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    this.pointerActive = true;
    this.targetPointerBoardX = this.screenToBoardX(e.clientX);
    this.launchStuckBalls();
  }

  private onPointerUp(): void {
    this.pointerActive = false;
  }

  // Public API for React UI controls
  public selectLevel(idx: number): void {
    if (idx < 0 || idx >= LEVELS.length) return;
    if (idx > this.highestUnlockedLevel) return;
    this.levelIndex = idx;
    this.loadLevel(idx, true);
    this.pushHud(true);
  }

  public startGame(levelIdx = this.levelIndex): void {
    this.sound.unlock();
    this.clearInputs();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, levelIdx));
    this.score = 0;
    this.lives = STARTING_LIVES;
    this.maxCombo = 0;
    this.bricksBroken = 0;
    this.elapsedSeconds = 0;
    this.defeatDelayTimer = 0;
    this.loadLevel(this.levelIndex, false);
    this.phase = 'playing';
    this.syncBodyDataset();
    this.pushHud(true);
  }

  public startNextLevel(): void {
    this.sound.unlock();
    this.clearInputs();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const nextIdx = Math.min(LEVELS.length - 1, this.levelIndex + 1);
    this.levelIndex = nextIdx;
    this.lives = Math.min(MAX_LIVES, this.lives + 1);
    this.defeatDelayTimer = 0;
    this.loadLevel(nextIdx, false);
    this.phase = 'playing';
    this.syncBodyDataset();
    this.pushHud(true);
  }

  public restartCurrentLevel(): void {
    this.sound.unlock();
    this.clearInputs();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.score = 0;
    this.lives = STARTING_LIVES;
    this.maxCombo = 0;
    this.bricksBroken = 0;
    this.elapsedSeconds = 0;
    this.defeatDelayTimer = 0;
    this.loadLevel(this.levelIndex, false);
    this.phase = 'playing';
    this.syncBodyDataset();
    this.pushHud(true);
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.clearInputs();
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.lastTimestamp = performance.now();
    }
    this.syncBodyDataset();
    this.pushHud(true);
  }

  public returnToTitle(): void {
    this.clearInputs();
    this.phase = 'title';
    this.defeatDelayTimer = 0;
    this.loadLevel(this.levelIndex, true);
    this.syncBodyDataset();
    this.pushHud(true);
  }

  public toggleMute(): void {
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    if (!next) this.sound.unlock();
    saveProgress({
      bestScore: this.bestScore,
      highestUnlockedLevel: this.highestUnlockedLevel,
      muted: next,
    });
    this.pushHud(true);
  }

  private loadLevel(levelIdx: number, isPreview: boolean): void {
    this.bricks = buildLevelBricks(levelIdx);
    this.bricksTotal = countBreakableBricks(this.bricks);
    this.combo = 0;
    this.drops = [];
    this.activeEffects.clear();
    this.hitstopTimer = 0;
    this.trauma = 0;

    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].active = false;
    }
    for (let i = 0; i < this.floatTexts.length; i++) {
      this.floatTexts[i].active = false;
    }

    this.paddle.w = this.paddle.baseW;
    this.paddle.x = (BOARD_WIDTH - this.paddle.w) * 0.5;
    this.paddle.vx = 0;
    this.paddle.tilt = 0;
    this.paddle.squashX = 1;
    this.paddle.squashY = 1;
    this.paddle.magnetActive = false;

    this.spawnRestingBall();
    if (!isPreview) {
      this.hudDirty = true;
    }
  }

  private spawnRestingBall(): void {
    const baseSpeed = LEVELS[this.levelIndex].baseSpeed;
    const speedMult = this.activeEffects.has('slow') ? 0.72 : 1;
    this.balls = [
      {
        id: this.ballIdSeq++,
        x: this.paddle.x + this.paddle.w * 0.5,
        y: this.paddle.y - BALL_RADIUS - 1,
        vx: 0,
        vy: -baseSpeed * speedMult,
        radius: BALL_RADIUS,
        speed: baseSpeed * speedMult,
        stuckToPaddle: true,
        stuckOffsetX: 0,
        piercing: this.activeEffects.has('pierce'),
        trail: [],
      },
    ];
    this.hudDirty = true;
  }

  private launchStuckBalls(): void {
    let launchedAny = false;
    for (const ball of this.balls) {
      if (!ball.stuckToPaddle) continue;
      ball.stuckToPaddle = false;
      const offsetRatio = ball.stuckOffsetX / (this.paddle.w * 0.5);
      // Slight right/left launch angle for lively opening arc
      const angle = Math.abs(offsetRatio) < 0.08 ? 0.24 : offsetRatio * 0.75;
      const vel = enforceMinVerticalVelocity(
        Math.sin(angle) * ball.speed,
        -Math.cos(angle) * ball.speed,
        ball.speed
      );
      ball.vx = vel.vx;
      ball.vy = vel.vy;
      launchedAny = true;
    }
    if (launchedAny) {
      this.paddle.squashX = 1.12;
      this.paddle.squashY = 0.88;
      this.sound.playPaddleHit();
      this.hudDirty = true;
    }
  }

  private emitParticles(
    x: number,
    y: number,
    color: string,
    count: number,
    shape: Particle['shape'] = 'shard',
    speedScale = 1
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;

      const angle = Math.random() * Math.PI * 2;
      const speed = (65 + Math.random() * 210) * speedScale;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - (shape === 'shard' ? 40 : 0);
      p.size = shape === 'ring' ? 12 : shape === 'shard' ? 4 + Math.random() * 5 : 2.5 + Math.random() * 3;
      p.color = color;
      p.maxLife = shape === 'ring' ? 0.34 : 0.32 + Math.random() * 0.32;
      p.life = p.maxLife;
      p.gravity = shape === 'shard' ? 480 : shape === 'spark' ? 160 : 0;
      p.shape = shape;
      p.rotation = Math.random() * Math.PI * 2;
      p.vRot = (Math.random() - 0.5) * 14;
    }
  }

  private emitRing(x: number, y: number, color: string, size = 18): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.size = size;
    p.color = color;
    p.maxLife = 0.32;
    p.life = p.maxLife;
    p.gravity = 0;
    p.shape = 'ring';
    p.rotation = 0;
    p.vRot = 0;
  }

  private emitFloatingText(x: number, y: number, text: string, color: string, scale = 1): void {
    const ft = this.floatTexts[this.floatCursor];
    this.floatCursor = (this.floatCursor + 1) % FLOAT_TEXT_POOL_SIZE;
    ft.active = true;
    ft.x = Math.max(48, Math.min(BOARD_WIDTH - 48, x));
    ft.y = Math.max(36, y);
    ft.vy = -58;
    ft.text = text;
    ft.color = color;
    ft.maxLife = 0.72;
    ft.life = ft.maxLife;
    ft.scale = scale;
  }

  private addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  private loop = (timestamp: number): void => {
    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);

    this.ambientTime += dt;
    this.updateVisualFX(dt);

    if (this.phase === 'playing') {
      if (this.defeatDelayTimer > 0) {
        this.defeatDelayTimer -= dt;
        if (this.defeatDelayTimer <= 0) {
          this.phase = 'gameover';
          this.syncBodyDataset();
          this.pushHud(true);
        }
      } else if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.updateSimulation(dt);
      }

      // Throttled discrete HUD push (~10Hz max unless dirty)
      if (this.hudDirty || timestamp - this.lastHudPushTime > 120) {
        this.pushHud(false, timestamp);
      }
    } else if (this.phase === 'title') {
      // Gentle idle ball tracking on title showcase
      const previewX = (BOARD_WIDTH - this.paddle.w) * 0.5 + Math.sin(this.ambientTime * 0.85) * 90;
      this.paddle.x = previewX;
      if (this.balls[0]) {
        this.balls[0].x = this.paddle.x + this.paddle.w * 0.5;
        this.balls[0].y = this.paddle.y - BALL_RADIUS - 1;
      }
    }

    this.render();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private updateVisualFX(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 2.2);

    // Smooth paddle squash/stretch & tilt recovery
    const damp = 1 - Math.exp(-16 * dt);
    this.paddle.squashX += (1 - this.paddle.squashX) * damp;
    this.paddle.squashY += (1 - this.paddle.squashY) * damp;

    // Brick hit flash decay
    for (let i = 0; i < this.bricks.length; i++) {
      if (this.bricks[i].flashTimer > 0) {
        this.bricks[i].flashTimer = Math.max(0, this.bricks[i].flashTimer - dt);
      }
    }

    // Update pooled particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;
      if (p.shape === 'ring') {
        p.size += dt * 165;
      }
    }

    // Update floating score popups
    for (let i = 0; i < this.floatTexts.length; i++) {
      const ft = this.floatTexts[i];
      if (!ft.active) continue;
      ft.life -= dt;
      if (ft.life <= 0) {
        ft.active = false;
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
    }
  }

  private updateSimulation(dt: number): void {
    this.elapsedSeconds += dt;
    this.updateActiveEffects(dt);
    this.updatePaddle(dt);
    this.updateBalls(dt);
    this.updateDrops(dt);

    // Check win condition
    if (isStageCleared(this.bricks)) {
      this.score += 500 + this.lives * 150;
      this.updateBestRecords(true);
      this.sound.playVictory();
      this.phase = 'victory';
      this.clearInputs();
      this.syncBodyDataset();
      this.pushHud(true);
    }
  }

  private updateActiveEffects(dt: number): void {
    let changed = false;
    for (const [type, eff] of this.activeEffects.entries()) {
      eff.remaining -= dt;
      if (eff.remaining <= 0) {
        this.activeEffects.delete(type);
        this.removeEffect(type);
        changed = true;
      }
    }
    if (changed) {
      this.hudDirty = true;
    }
  }

  private applyPowerUp(type: PowerUpType, dropX: number, dropY: number): void {
    const meta = POWERUP_META[type];
    this.sound.playPowerUp();
    this.emitRing(dropX, dropY, meta.color, 16);
    this.emitFloatingText(dropX, dropY - 12, meta.label, meta.color, 1.05);

    if (type === 'life') {
      if (this.lives < MAX_LIVES) {
        this.lives++;
      } else {
        this.score += 300;
      }
      this.updateBestRecords(false);
      this.hudDirty = true;
      return;
    }

    if (type === 'multi') {
      const added = spawnMultiBalls(this.balls, () => this.ballIdSeq++);
      for (const b of added) {
        this.balls.push(b);
      }
      this.hudDirty = true;
      return;
    }

    this.activeEffects.set(type, {
      type,
      remaining: meta.duration,
      duration: meta.duration,
    });

    if (type === 'expand') {
      const center = this.paddle.x + this.paddle.w * 0.5;
      this.paddle.w = Math.round(this.paddle.baseW * 1.46);
      this.paddle.x = clampPaddleX(center - this.paddle.w * 0.5, this.paddle.w);
      this.paddle.squashX = 1.16;
      this.paddle.squashY = 0.86;
    } else if (type === 'pierce') {
      for (const b of this.balls) b.piercing = true;
    } else if (type === 'magnet') {
      this.paddle.magnetActive = true;
    } else if (type === 'slow') {
      this.syncBallSpeeds();
    }

    this.hudDirty = true;
  }

  private removeEffect(type: Exclude<PowerUpType, 'multi' | 'life'>): void {
    if (type === 'expand') {
      const center = this.paddle.x + this.paddle.w * 0.5;
      this.paddle.w = this.paddle.baseW;
      this.paddle.x = clampPaddleX(center - this.paddle.w * 0.5, this.paddle.w);
    } else if (type === 'pierce') {
      for (const b of this.balls) b.piercing = false;
    } else if (type === 'magnet') {
      this.paddle.magnetActive = false;
      this.launchStuckBalls();
    } else if (type === 'slow') {
      this.syncBallSpeeds();
    }
  }

  private syncBallSpeeds(): void {
    const baseSpeed = LEVELS[this.levelIndex].baseSpeed;
    const mult = this.activeEffects.has('slow') ? 0.72 : 1;
    const targetSpeed = baseSpeed * mult;
    for (const b of this.balls) {
      b.speed = targetSpeed;
      if (!b.stuckToPaddle) {
        const adj = enforceMinVerticalVelocity(b.vx, b.vy, targetSpeed);
        b.vx = adj.vx;
        b.vy = adj.vy;
      }
    }
  }

  private updatePaddle(dt: number): void {
    const prevX = this.paddle.x;
    const moveLeft = this.keysPressed.has('ArrowLeft') || this.keysPressed.has('KeyA');
    const moveRight = this.keysPressed.has('ArrowRight') || this.keysPressed.has('KeyD');

    if (moveLeft || moveRight) {
      // Keyboard overrides pointer smoothly
      this.targetPointerBoardX = null;
      const dir = (moveRight ? 1 : 0) - (moveLeft ? 1 : 0);
      this.paddle.x = clampPaddleX(this.paddle.x + dir * PADDLE_KEYBOARD_SPEED * dt, this.paddle.w);
    } else if (this.targetPointerBoardX !== null) {
      const desired = clampPaddleX(this.targetPointerBoardX - this.paddle.w * 0.5, this.paddle.w);
      const followRate = this.pointerActive ? 1 - Math.exp(-36 * dt) : 1 - Math.exp(-22 * dt);
      this.paddle.x += (desired - this.paddle.x) * followRate;
    }

    this.paddle.vx = dt > 0 ? (this.paddle.x - prevX) / dt : 0;
    const targetTilt = Math.max(-0.08, Math.min(0.08, this.paddle.vx / 2600));
    this.paddle.tilt += (targetTilt - this.paddle.tilt) * (1 - Math.exp(-16 * dt));
  }

  private updateBalls(dt: number): void {
    // Sub-stepping prevents tunneling at high speeds
    const subSteps = 2;
    const subDt = dt / subSteps;

    for (let step = 0; step < subSteps; step++) {
      for (let i = this.balls.length - 1; i >= 0; i--) {
        const ball = this.balls[i];

        if (ball.stuckToPaddle) {
          ball.x = this.paddle.x + this.paddle.w * 0.5 + ball.stuckOffsetX;
          ball.y = this.paddle.y - ball.radius - 1;
          ball.trail.length = 0;
          continue;
        }

        ball.x += ball.vx * subDt;
        ball.y += ball.vy * subDt;

        // Left / right walls
        if (ball.x - ball.radius < 12) {
          ball.x = 12 + ball.radius;
          ball.vx = Math.abs(ball.vx);
          this.sound.playWallHit();
          this.emitParticles(ball.x - ball.radius, ball.y, '#E8C587', 3, 'spark', 0.45);
        } else if (ball.x + ball.radius > BOARD_WIDTH - 12) {
          ball.x = BOARD_WIDTH - 12 - ball.radius;
          ball.vx = -Math.abs(ball.vx);
          this.sound.playWallHit();
          this.emitParticles(ball.x + ball.radius, ball.y, '#E8C587', 3, 'spark', 0.45);
        }

        // Top wall
        if (ball.y - ball.radius < 12) {
          ball.y = 12 + ball.radius;
          ball.vy = Math.abs(ball.vy);
          this.sound.playWallHit();
          this.emitParticles(ball.x, ball.y - ball.radius, '#E8C587', 3, 'spark', 0.45);
        }

        // Paddle collision (only when moving downward)
        if (ball.vy > 0) {
          const hitPaddle = detectBallRectCollision(
            ball.x,
            ball.y,
            ball.radius,
            this.paddle.x,
            this.paddle.y,
            this.paddle.w,
            this.paddle.h
          );
          if (hitPaddle.hit && ball.y - ball.vy * subDt <= this.paddle.y + this.paddle.h * 0.65) {
            ball.y = this.paddle.y - ball.radius - 0.5;
            this.combo = 0;
            this.paddle.squashX = 1.14;
            this.paddle.squashY = 0.84;

            if (this.paddle.magnetActive) {
              ball.stuckToPaddle = true;
              ball.stuckOffsetX = Math.max(
                -this.paddle.w * 0.42,
                Math.min(this.paddle.w * 0.42, ball.x - (this.paddle.x + this.paddle.w * 0.5))
              );
              ball.vx = 0;
              ball.vy = -ball.speed;
              this.sound.playPaddleHit();
              this.hudDirty = true;
              continue;
            }

            const bounce = computePaddleBounce(ball.x, this.paddle, ball.speed);
            ball.vx = bounce.vx;
            ball.vy = bounce.vy;
            this.sound.playPaddleHit();
            this.emitParticles(ball.x, this.paddle.y, '#F0C778', 5, 'spark', 0.55);
          }
        }

        // Brick collisions
        for (let bIdx = 0; bIdx < this.bricks.length; bIdx++) {
          const brick = this.bricks[bIdx];
          if (!brick.alive) continue;

          const col = detectBallRectCollision(
            ball.x,
            ball.y,
            ball.radius,
            brick.x,
            brick.y,
            brick.w,
            brick.h
          );
          if (!col.hit) continue;

          const isPierceBreak = ball.piercing && brick.kind !== 'iron';
          if (!isPierceBreak) {
            ball.x += col.penetrationX;
            ball.y += col.penetrationY;
            const refl = reflectVelocity(ball.vx, ball.vy, col.normalX, col.normalY, ball.speed);
            ball.vx = refl.vx;
            ball.vy = refl.vy;
          }

          const outcome = applyBrickDamage(
            this.bricks,
            brick,
            ball.piercing ? 2 : 1,
            this.combo
          );

          if (outcome.hitIron) {
            this.sound.playIronClink();
            this.emitParticles(ball.x, ball.y, '#CBD5E1', 5, 'spark', 0.65);
            this.addTrauma(0.08);
            break;
          }

          if (outcome.pointsEarned > 0) {
            this.score += outcome.pointsEarned;
            this.updateBestRecords(false);
          }

          if (outcome.damagedBricks.length > 0) {
            this.sound.playArmorCrack();
            for (const db of outcome.damagedBricks) {
              this.emitParticles(
                db.x + db.w * 0.5,
                db.y + db.h * 0.5,
                BRICK_PALETTE[db.kind].top,
                6,
                'shard',
                0.75
              );
            }
          }

          if (outcome.destroyedBricks.length > 0) {
            this.combo += outcome.destroyedBricks.length;
            this.maxCombo = Math.max(this.maxCombo, this.combo);
            this.bricksBroken += outcome.destroyedBricks.length;

            if (outcome.triggeredExplosion) {
              this.sound.playExplosion();
              this.hitstopTimer = 0.045;
              this.addTrauma(0.45);
              this.emitRing(brick.x + brick.w * 0.5, brick.y + brick.h * 0.5, '#FF9B54', 28);
            } else {
              this.sound.playBrickBreak(this.combo);
              this.addTrauma(outcome.destroyedBricks.length > 1 ? 0.22 : 0.1);
            }

            for (const db of outcome.destroyedBricks) {
              const cx = db.x + db.w * 0.5;
              const cy = db.y + db.h * 0.5;
              const pal = BRICK_PALETTE[db.kind];
              this.emitParticles(cx, cy, pal.fill, outcome.triggeredExplosion ? 16 : 11, 'shard', outcome.triggeredExplosion ? 1.25 : 0.95);
              this.emitParticles(cx, cy, pal.top, 4, 'spark', 0.8);

              // Chance to drop a power-up capsule
              const dropType = rollPowerUpDrop(Math.random, 0.23, this.lives);
              if (dropType) {
                this.drops.push({
                  id: this.dropIdSeq++,
                  type: dropType,
                  x: cx,
                  y: cy,
                  vy: 155,
                  size: 16,
                  rotation: 0,
                  alive: true,
                });
              }
            }

            const mult = getComboMultiplier(this.combo);
            const label =
              mult > 1
                ? `+${outcome.pointsEarned} ×${mult.toFixed(1).replace(/\.0$/, '')}`
                : `+${outcome.pointsEarned}`;
            this.emitFloatingText(
              brick.x + brick.w * 0.5,
              brick.y + brick.h * 0.5,
              label,
              outcome.triggeredExplosion ? '#FFBE7B' : mult >= 2 ? '#F5D07E' : '#F1ECE2',
              outcome.triggeredExplosion ? 1.2 : 1
            );

            this.hudDirty = true;
          }

          if (!isPierceBreak) {
            break; // One reflection per substep keeps bounce crisp and predictable
          }
        }

        // Bottom out
        if (ball.y - ball.radius > BOARD_HEIGHT + 16) {
          this.balls.splice(i, 1);
          continue;
        }
      }
    }

    // Update trails once per frame
    for (const ball of this.balls) {
      if (ball.stuckToPaddle) continue;
      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 9) {
        ball.trail.shift();
      }
    }

    // Check if all balls lost
    if (this.balls.length === 0) {
      this.lives--;
      this.combo = 0;
      this.drops = [];
      this.activeEffects.clear();
      this.paddle.w = this.paddle.baseW;
      this.paddle.magnetActive = false;
      this.sound.playLoseLife();
      this.addTrauma(0.5);
      this.hudDirty = true;

      if (this.lives <= 0) {
        this.lives = 0;
        this.updateBestRecords(false);
        this.defeatDelayTimer = 0.55;
      } else {
        this.spawnRestingBall();
      }
    }
  }

  private updateDrops(dt: number): void {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (!d.alive) {
        this.drops.splice(i, 1);
        continue;
      }
      d.y += d.vy * dt;
      d.rotation = Math.sin(this.ambientTime * 4 + d.id) * 0.12;

      const caught = detectBallRectCollision(
        d.x,
        d.y,
        d.size,
        this.paddle.x - 4,
        this.paddle.y - 4,
        this.paddle.w + 8,
        this.paddle.h + 8
      ).hit;

      if (caught) {
        d.alive = false;
        this.applyPowerUp(d.type, d.x, this.paddle.y);
        this.drops.splice(i, 1);
        continue;
      }

      if (d.y > BOARD_HEIGHT + 32) {
        this.drops.splice(i, 1);
      }
    }
  }

  private updateBestRecords(unlockedNext: boolean): void {
    let changed = false;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      changed = true;
    }
    if (unlockedNext && this.levelIndex + 1 > this.highestUnlockedLevel && this.levelIndex + 1 < LEVELS.length) {
      this.highestUnlockedLevel = this.levelIndex + 1;
      changed = true;
    }
    if (changed) {
      saveProgress({
        bestScore: this.bestScore,
        highestUnlockedLevel: this.highestUnlockedLevel,
        muted: this.sound.isMuted(),
      });
    }
  }

  private pushHud(force: boolean, now = performance.now()): void {
    if (!force && !this.hudDirty && now - this.lastHudPushTime < 120) return;
    this.hudDirty = false;
    this.lastHudPushTime = now;

    this.onHudUpdate({
      phase: this.phase,
      score: Math.round(this.score),
      bestScore: Math.round(this.bestScore),
      lives: this.lives,
      maxLives: MAX_LIVES,
      combo: this.combo,
      maxCombo: this.maxCombo,
      levelIndex: this.levelIndex,
      levelCount: LEVELS.length,
      levelName: LEVELS[this.levelIndex].name,
      bricksRemaining: countBreakableBricks(this.bricks),
      bricksTotal: this.bricksTotal,
      bricksBroken: this.bricksBroken,
      elapsedSeconds: this.elapsedSeconds,
      ballReadyToLaunch: this.balls.some((b) => b.stuckToPaddle),
      muted: this.sound.isMuted(),
      highestUnlockedLevel: this.highestUnlockedLevel,
      effects: Array.from(this.activeEffects.values()).map((e) => ({ ...e })),
      isFinalLevel: this.levelIndex >= LEVELS.length - 1,
    });
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);

    // Outer cabinet surround
    const outerGrad = ctx.createRadialGradient(
      this.cssWidth * 0.5,
      this.cssHeight * 0.35,
      80,
      this.cssWidth * 0.5,
      this.cssHeight * 0.5,
      Math.max(this.cssWidth, this.cssHeight) * 0.78
    );
    outerGrad.addColorStop(0, '#182133');
    outerGrad.addColorStop(1, '#0A0F18');
    ctx.fillStyle = outerGrad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // Trauma-squared screen shake
    const shake = this.trauma * this.trauma;
    const shakeX = (Math.random() - 0.5) * 14 * shake;
    const shakeY = (Math.random() - 0.5) * 14 * shake;

    ctx.save();
    ctx.translate(this.viewOffsetX + shakeX, this.viewOffsetY + shakeY);
    ctx.scale(this.viewScale, this.viewScale);

    // Layered outer cabinet shadow (fast on both GPU and CPU canvas renderers)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    this.roundRect(ctx, -18, -10, BOARD_WIDTH + 36, BOARD_HEIGHT + 34, 22);
    ctx.fill();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    this.roundRect(ctx, -13, -8, BOARD_WIDTH + 26, BOARD_HEIGHT + 24, 18);
    ctx.fill();
    ctx.fillStyle = '#0D1320';
    this.roundRect(ctx, -8, -8, BOARD_WIDTH + 16, BOARD_HEIGHT + 16, 14);
    ctx.fill();

    // Brass trim line
    const bezelGrad = ctx.createLinearGradient(0, -8, BOARD_WIDTH, BOARD_HEIGHT + 8);
    bezelGrad.addColorStop(0, '#9E7839');
    bezelGrad.addColorStop(0.35, '#DFBC77');
    bezelGrad.addColorStop(0.65, '#8A662D');
    bezelGrad.addColorStop(1, '#C49A4D');
    ctx.strokeStyle = bezelGrad;
    ctx.lineWidth = 3;
    this.roundRect(ctx, -4, -4, BOARD_WIDTH + 8, BOARD_HEIGHT + 8, 12);
    ctx.stroke();

    // Clip to playfield
    ctx.save();
    this.roundRect(ctx, 0, 0, BOARD_WIDTH, BOARD_HEIGHT, 10);
    ctx.clip();

    // Cached slate board background
    ctx.drawImage(this.boardBackdrop, 0, 0);

    // Render bricks
    for (let i = 0; i < this.bricks.length; i++) {
      const b = this.bricks[i];
      if (!b.alive) continue;
      this.drawBrick(ctx, b);
    }

    // Subtle idle sheen wave on Title showcase
    if (this.phase === 'title') {
      const sweepX = ((this.ambientTime * 190) % (BOARD_WIDTH + 460)) - 230;
      const sheen = ctx.createLinearGradient(sweepX - 80, 0, sweepX + 80, 120);
      sheen.addColorStop(0, 'rgba(255, 240, 200, 0)');
      sheen.addColorStop(0.5, 'rgba(255, 240, 200, 0.06)');
      sheen.addColorStop(1, 'rgba(255, 240, 200, 0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 60, BOARD_WIDTH, 280);
    }

    // Render falling power-up capsules
    for (let i = 0; i < this.drops.length; i++) {
      this.drawPowerUpDrop(ctx, this.drops[i]);
    }

    // Render aim guide dots when ball is waiting on paddle during active play
    if (this.phase === 'playing') {
      for (const ball of this.balls) {
        if (ball.stuckToPaddle) {
          this.drawAimGuide(ctx, ball);
        }
      }
    }

    // Render paddle with grounded shadow
    this.drawPaddle(ctx);

    // Render ball trails & balls
    for (let i = 0; i < this.balls.length; i++) {
      this.drawBall(ctx, this.balls[i]);
    }

    // Render pooled particles
    this.drawParticles(ctx);

    // Render floating score popups
    this.drawFloatingTexts(ctx);

    ctx.restore(); // end playfield clip
    ctx.restore(); // end board transform
  }

  private drawBrick(ctx: CanvasRenderingContext2D, b: Brick): void {
    const pal = BRICK_PALETTE[b.kind];
    const r = 5;

    // Grounded drop shadow
    ctx.fillStyle = 'rgba(4, 8, 16, 0.42)';
    this.roundRect(ctx, b.x + 2, b.y + 4, b.w, b.h, r);
    ctx.fill();

    // Base brick body
    ctx.fillStyle = b.flashTimer > 0 ? '#FFF7E8' : pal.fill;
    this.roundRect(ctx, b.x, b.y, b.w, b.h, r);
    ctx.fill();

    if (b.flashTimer <= 0) {
      // Lower bevel shade
      ctx.fillStyle = pal.shade;
      this.roundRect(ctx, b.x, b.y + b.h - 6, b.w, 6, 3);
      ctx.fill();

      // Top enamel specular highlight
      ctx.fillStyle = pal.top;
      this.roundRect(ctx, b.x + 3, b.y + 2, b.w - 6, 6, 2);
      ctx.fill();

      // Glossy ceramic micro-edge
      ctx.strokeStyle = pal.stroke;
      ctx.lineWidth = 1.25;
      this.roundRect(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, r);
      ctx.stroke();

      // Material-specific markings
      if (b.kind === 'explosive') {
        const pulse = 0.65 + 0.35 * Math.sin(this.ambientTime * 6 + b.id);
        ctx.fillStyle = `rgba(255, 240, 195, ${pulse})`;
        const cx = b.x + b.w * 0.5;
        const cy = b.y + b.h * 0.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 7);
        ctx.lineTo(cx + 6, cy);
        ctx.lineTo(cx, cy + 7);
        ctx.lineTo(cx - 6, cy);
        ctx.closePath();
        ctx.fill();
      } else if (b.kind === 'iron') {
        // Rivets on all four corners
        ctx.fillStyle = '#252C38';
        const rxOff = 7;
        const ryOff = 7;
        const pts = [
          [b.x + rxOff, b.y + ryOff],
          [b.x + b.w - rxOff, b.y + ryOff],
          [b.x + rxOff, b.y + b.h - ryOff],
          [b.x + b.w - rxOff, b.y + b.h - ryOff],
        ];
        for (const [px, py] of pts) {
          ctx.beginPath();
          ctx.arc(px, py, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (b.maxHp > 1) {
        // Show durability pips or fracture cracks
        if (b.hp === b.maxHp) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
          ctx.lineWidth = 1;
          ctx.strokeRect(b.x + 6, b.y + 6, b.w - 12, b.h - 12);
        } else {
          // Hand-drawn ceramic cracks proportional to damage taken
          ctx.strokeStyle = 'rgba(28, 22, 16, 0.72)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          const midX = b.x + b.w * 0.5;
          ctx.moveTo(midX - 6, b.y + 2);
          ctx.lineTo(midX - 2, b.y + b.h * 0.45);
          ctx.lineTo(midX + 8, b.y + b.h * 0.62);
          ctx.lineTo(midX + 3, b.y + b.h - 2);
          if (b.maxHp >= 3 && b.hp === 1) {
            ctx.moveTo(midX - 2, b.y + b.h * 0.45);
            ctx.lineTo(midX - 18, b.y + b.h * 0.78);
            ctx.moveTo(midX + 12, b.y + 3);
            ctx.lineTo(midX + 6, b.y + b.h * 0.5);
          }
          ctx.stroke();
        }
      }
    }
  }

  private drawPaddle(ctx: CanvasRenderingContext2D): void {
    const cx = this.paddle.x + this.paddle.w * 0.5;
    const cy = this.paddle.y + this.paddle.h * 0.5;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.paddle.tilt);
    ctx.scale(this.paddle.squashX, this.paddle.squashY);

    const hw = this.paddle.w * 0.5;
    const hh = this.paddle.h * 0.5;

    // Grounded shadow
    ctx.fillStyle = 'rgba(4, 8, 16, 0.52)';
    this.roundRect(ctx, -hw + 2, -hh + 6, this.paddle.w, this.paddle.h, hh);
    ctx.fill();

    // Brushed steel/ivory paddle body clipped so end caps sit flush
    ctx.save();
    this.roundRect(ctx, -hw, -hh, this.paddle.w, this.paddle.h, hh);
    ctx.clip();

    const bodyGrad = ctx.createLinearGradient(0, -hh, 0, hh);
    bodyGrad.addColorStop(0, '#F4EFE4');
    bodyGrad.addColorStop(0.45, '#CEC6B7');
    bodyGrad.addColorStop(1, '#7D776C');
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(-hw, -hh, this.paddle.w, this.paddle.h);

    // Machined end caps (brass or magnet plum tint) with crisp inner seams
    const capGrad = ctx.createLinearGradient(0, -hh, 0, hh);
    if (this.paddle.magnetActive) {
      capGrad.addColorStop(0, '#D489B9');
      capGrad.addColorStop(1, '#7A3D65');
    } else {
      capGrad.addColorStop(0, '#E3BE72');
      capGrad.addColorStop(1, '#8F6722');
    }
    ctx.fillStyle = capGrad;
    ctx.fillRect(-hw, -hh, 22, this.paddle.h);
    ctx.fillRect(hw - 22, -hh, 22, this.paddle.h);

    ctx.fillStyle = 'rgba(28, 22, 16, 0.35)';
    ctx.fillRect(-hw + 22, -hh, 1.5, this.paddle.h);
    ctx.fillRect(hw - 23.5, -hh, 1.5, this.paddle.h);

    // Center inlay indicator
    ctx.fillStyle = this.activeEffects.has('expand') ? '#4F9D8F' : '#D95745';
    this.roundRect(ctx, -18, -3, 36, 6, 3);
    ctx.fill();

    // Top specular highlight
    ctx.strokeStyle = 'rgba(255, 252, 244, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-hw + 10, -hh + 2.5);
    ctx.lineTo(hw - 10, -hh + 2.5);
    ctx.stroke();

    ctx.restore();

    // Subtle capsule outline
    ctx.strokeStyle = 'rgba(24, 20, 14, 0.65)';
    ctx.lineWidth = 1.25;
    this.roundRect(ctx, -hw, -hh, this.paddle.w, this.paddle.h, hh);
    ctx.stroke();

    // Subtle magnet arc cue above paddle when active
    if (this.paddle.magnetActive) {
      ctx.strokeStyle = 'rgba(184, 107, 157, 0.6)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(-hw + 10, -hh - 6);
      ctx.lineTo(hw - 10, -hh - 6);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawAimGuide(ctx: CanvasRenderingContext2D, ball: Ball): void {
    const offsetRatio = ball.stuckOffsetX / (this.paddle.w * 0.5);
    const angle = Math.abs(offsetRatio) < 0.08 ? 0.24 : offsetRatio * 0.75;
    const dx = Math.sin(angle);
    const dy = -Math.cos(angle);
    const pulse = (this.ambientTime * 40) % 22;

    ctx.fillStyle = 'rgba(241, 220, 172, 0.55)';
    for (let i = 1; i <= 5; i++) {
      const dist = i * 22 + pulse * 0.3;
      const px = ball.x + dx * dist;
      const py = ball.y + dy * dist;
      if (px < 16 || px > BOARD_WIDTH - 16 || py < 16) break;
      ctx.globalAlpha = 0.7 - i * 0.11;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1.8, 3.6 - i * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawBall(ctx: CanvasRenderingContext2D, ball: Ball): void {
    // Motion trail
    for (let i = 0; i < ball.trail.length; i++) {
      const pt = ball.trail[i];
      const t = (i + 1) / (ball.trail.length + 1);
      ctx.fillStyle = ball.piercing
        ? `rgba(224, 90, 71, ${t * 0.42})`
        : `rgba(239, 227, 198, ${t * 0.32})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, ball.radius * (0.4 + t * 0.48), 0, Math.PI * 2);
      ctx.fill();
    }

    // Drop shadow
    ctx.fillStyle = 'rgba(4, 8, 16, 0.45)';
    ctx.beginPath();
    ctx.arc(ball.x + 2, ball.y + 4, ball.radius, 0, Math.PI * 2);
    ctx.fill();

    // Porcelain / Ember sphere gradient
    const g = ctx.createRadialGradient(
      ball.x - ball.radius * 0.32,
      ball.y - ball.radius * 0.32,
      1.5,
      ball.x,
      ball.y,
      ball.radius
    );
    if (ball.piercing) {
      g.addColorStop(0, '#FFF1D6');
      g.addColorStop(0.55, '#F06A3E');
      g.addColorStop(1, '#9E2A14');
    } else {
      g.addColorStop(0, '#FFFFFF');
      g.addColorStop(0.6, '#ECE4D3');
      g.addColorStop(1, '#A49B8B');
    }

    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ball.piercing ? '#59160A' : '#4E473D';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private drawPowerUpDrop(ctx: CanvasRenderingContext2D, d: PowerUpDrop): void {
    const meta = POWERUP_META[d.type];
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rotation);

    // Shadow
    ctx.fillStyle = 'rgba(4, 8, 16, 0.48)';
    this.roundRect(ctx, -23, -10, 48, 24, 12);
    ctx.fill();

    // Capsule body
    ctx.fillStyle = meta.color;
    this.roundRect(ctx, -24, -12, 48, 24, 12);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 252, 244, 0.72)';
    ctx.lineWidth = 1.5;
    this.roundRect(ctx, -23.5, -11.5, 47, 23, 11.5);
    ctx.stroke();

    // Crisp Chinese short label (non-hue-only affordance)
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 12px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.short, 0, 0.5);

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);

      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.shape === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, 3.5 * alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'shard') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.floatTexts.length; i++) {
      const ft = this.floatTexts[i];
      if (!ft.active) continue;
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(16 * ft.scale)}px "JetBrains Mono", "Noto Sans TC", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(10, 15, 24, 0.85)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }
}
