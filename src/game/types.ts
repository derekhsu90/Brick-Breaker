export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type BrickKind =
  | 'terracotta' // 1 HP - warm vermilion
  | 'amber'      // 1 HP - ochre gold
  | 'celadon'    // 1 HP - sage teal
  | 'cobalt'     // 1 HP - deep slate blue
  | 'plum'       // 1 HP - dusty plum
  | 'ceramic'    // 2 HP - glazed ivory armor
  | 'brass'      // 3 HP - hammered brass vault
  | 'explosive'  // 1 HP - ember core, destroys neighbors
  | 'iron';      // Indestructible rivet block

export type PowerUpType = 'expand' | 'multi' | 'pierce' | 'magnet' | 'slow' | 'life';

export interface Brick {
  id: number;
  row: number;
  col: number;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: BrickKind;
  hp: number;
  maxHp: number;
  points: number;
  alive: boolean;
  flashTimer: number;
  shatterPowerUp?: PowerUpType;
}

export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  speed: number;
  stuckToPaddle: boolean;
  stuckOffsetX: number;
  piercing: boolean;
  trail: Array<{ x: number; y: number }>;
}

export interface Paddle {
  x: number; // left edge
  y: number;
  w: number;
  baseW: number;
  h: number;
  vx: number;
  tilt: number; // visual banking angle
  squashX: number;
  squashY: number;
  magnetActive: boolean;
}

export interface PowerUpDrop {
  id: number;
  type: PowerUpType;
  x: number;
  y: number;
  vy: number;
  size: number;
  rotation: number;
  alive: boolean;
}

export interface ActiveEffect {
  type: Exclude<PowerUpType, 'multi' | 'life'>;
  remaining: number;
  duration: number;
}

export interface LevelDef {
  id: number;
  name: string;
  subtitle: string;
  baseSpeed: number;
  rows: string[];
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'shard' | 'spark' | 'ring';
  rotation: number;
  vRot: number;
}

export interface FloatingText {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  lives: number;
  maxLives: number;
  combo: number;
  maxCombo: number;
  levelIndex: number;
  levelCount: number;
  levelName: string;
  bricksRemaining: number;
  bricksTotal: number;
  bricksBroken: number;
  elapsedSeconds: number;
  ballReadyToLaunch: boolean;
  muted: boolean;
  highestUnlockedLevel: number;
  effects: ActiveEffect[];
  isFinalLevel: boolean;
}

export interface PersistedProgress {
  bestScore: number;
  highestUnlockedLevel: number;
  muted: boolean;
}

export const BOARD_WIDTH = 960;
export const BOARD_HEIGHT = 720;
export const BRICK_COLS = 12;
export const BRICK_GAP = 6;
export const BRICK_SIDE_MARGIN = 48;
export const BRICK_TOP_MARGIN = 84;
export const BRICK_HEIGHT = 28;
export const PADDLE_BASE_WIDTH = 136;
export const PADDLE_HEIGHT = 18;
export const PADDLE_BOTTOM_MARGIN = 42;
export const BALL_RADIUS = 9;
export const MAX_LIVES = 5;
export const STARTING_LIVES = 3;
export const MAX_BALLS = 8;

export const POWERUP_META: Record<
  PowerUpType,
  { label: string; short: string; color: string; duration: number; glyph: string }
> = {
  expand: { label: '加寬擋板', short: '寬板', color: '#4F9D8F', duration: 12, glyph: '↔' },
  multi: { label: '分裂多球', short: '多球', color: '#5B8DEF', duration: 0, glyph: '⋮' },
  pierce: { label: '貫穿火球', short: '貫穿', color: '#E05A47', duration: 8, glyph: '✦' },
  magnet: { label: '磁吸捕球', short: '磁吸', color: '#B86B9D', duration: 12, glyph: '∩' },
  slow: { label: '緩速時間', short: '緩速', color: '#E8A838', duration: 9, glyph: '◷' },
  life: { label: '增加生命', short: '＋命', color: '#65B87B', duration: 0, glyph: '+' },
};

export const BRICK_PALETTE: Record<
  BrickKind,
  { fill: string; top: string; shade: string; stroke: string; hp: number; points: number }
> = {
  terracotta: {
    fill: '#D95745',
    top: '#EC7E6D',
    shade: '#9E3426',
    stroke: '#6B1F16',
    hp: 1,
    points: 100,
  },
  amber: {
    fill: '#DF9B35',
    top: '#F2BE68',
    shade: '#A36B19',
    stroke: '#6F460B',
    hp: 1,
    points: 120,
  },
  celadon: {
    fill: '#469A8A',
    top: '#71BCAD',
    shade: '#2B6E62',
    stroke: '#1B4940',
    hp: 1,
    points: 100,
  },
  cobalt: {
    fill: '#4D7FD6',
    top: '#7AA3EA',
    shade: '#2E569E',
    stroke: '#1D396B',
    hp: 1,
    points: 110,
  },
  plum: {
    fill: '#A75E8E',
    top: '#CA89B3',
    shade: '#753961',
    stroke: '#4C223E',
    hp: 1,
    points: 130,
  },
  ceramic: {
    fill: '#D9D2C5',
    top: '#F2ECE0',
    shade: '#9C9486',
    stroke: '#5C554A',
    hp: 2,
    points: 240,
  },
  brass: {
    fill: '#C49647',
    top: '#E3BF76',
    shade: '#825E21',
    stroke: '#4D360E',
    hp: 3,
    points: 380,
  },
  explosive: {
    fill: '#F06A2F',
    top: '#FFAA6E',
    shade: '#B03D10',
    stroke: '#611D05',
    hp: 1,
    points: 180,
  },
  iron: {
    fill: '#4D586B',
    top: '#738097',
    shade: '#2B3240',
    stroke: '#171C26',
    hp: 9999,
    points: 0,
  },
};
