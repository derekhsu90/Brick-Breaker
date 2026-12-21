import {
  BOARD_WIDTH,
  BRICK_COLS,
  BRICK_GAP,
  BRICK_HEIGHT,
  BRICK_PALETTE,
  BRICK_SIDE_MARGIN,
  BRICK_TOP_MARGIN,
  Brick,
  BrickKind,
  LevelDef,
} from './types';

// Legend:
// . = empty
// T = terracotta (1 HP)
// A = amber (1 HP)
// C = celadon (1 HP)
// B = cobalt (1 HP)
// P = plum (1 HP)
// W = ceramic (2 HP)
// G = brass (3 HP)
// E = explosive (1 HP, blasts adjacent)
// I = iron (indestructible)

const CHAR_TO_KIND: Record<string, BrickKind | null> = {
  '.': null,
  T: 'terracotta',
  A: 'amber',
  C: 'celadon',
  B: 'cobalt',
  P: 'plum',
  W: 'ceramic',
  G: 'brass',
  E: 'explosive',
  I: 'iron',
};

export const LEVELS: LevelDef[] = [
  {
    id: 1,
    name: '晨曦磚牆',
    subtitle: '基礎暖身',
    baseSpeed: 470,
    rows: [
      '............',
      '.TTAAEEAATT.',
      '.CCWWBBWWCC.',
      '.BBCCWWCCBB.',
      '.AATTCCTTAA.',
      '..CCC..CCC..',
    ],
  },
  {
    id: 2,
    name: '雙翼迴廊',
    subtitle: '爆破連動',
    baseSpeed: 505,
    rows: [
      'WW..AAAA..WW',
      'WB..TGGT..BW',
      'WBE.CCCC.EBW',
      'WB..BWWB..BW',
      'AA..T..T..AA',
      '.CCC.EE.CCC.',
      '..PPP..PPP..',
    ],
  },
  {
    id: 3,
    name: '菱格曜陣',
    subtitle: '厚甲核心',
    baseSpeed: 535,
    rows: [
      '.....GG.....',
      '....GWWG....',
      '...GCEECG...',
      '..GBBWWBBG..',
      '.GTTTGGTTTG.',
      '..GAAEEAAG..',
      '...GPPPPG...',
      '....CCCC....',
    ],
  },
  {
    id: 4,
    name: '鐵閘迷陣',
    subtitle: '繞柱精射',
    baseSpeed: 560,
    rows: [
      'GGGGG..GGGGG',
      'GWWWA..AWWWG',
      'I..BE..EB..I',
      'TCCCWWWWCCCT',
      'I..PAGGAP..I',
      '.AA.TBBT.AA.',
      '..II.EE.II..',
      'TTT..CC..TTT',
    ],
  },
  {
    id: 5,
    name: '皇冠熔爐',
    subtitle: '終極試煉',
    baseSpeed: 590,
    rows: [
      'G..G.GG.G..G',
      'GGWGEGGEGWGG',
      'GTTWWWWWWTTG',
      'I.BEGWWGEB.I',
      '.CCWAAAAWCC.',
      '.PPTEEEETPP.',
      '..BGG..GGB..',
      '..TTT..TTT..',
    ],
  },
];

export function buildLevelBricks(levelIndex: number): Brick[] {
  const safeIdx = Math.max(0, Math.min(LEVELS.length - 1, levelIndex));
  const level = LEVELS[safeIdx];
  const usableWidth = BOARD_WIDTH - BRICK_SIDE_MARGIN * 2;
  const brickWidth = (usableWidth - BRICK_GAP * (BRICK_COLS - 1)) / BRICK_COLS;

  const bricks: Brick[] = [];
  let idCounter = 1;

  level.rows.forEach((rowStr, row) => {
    const trimmed = rowStr.padEnd(BRICK_COLS, '.').slice(0, BRICK_COLS);
    for (let col = 0; col < BRICK_COLS; col++) {
      const ch = trimmed[col];
      const kind = CHAR_TO_KIND[ch] ?? null;
      if (!kind) continue;
      const palette = BRICK_PALETTE[kind];
      bricks.push({
        id: idCounter++,
        row,
        col,
        x: BRICK_SIDE_MARGIN + col * (brickWidth + BRICK_GAP),
        y: BRICK_TOP_MARGIN + row * (BRICK_HEIGHT + BRICK_GAP),
        w: brickWidth,
        h: BRICK_HEIGHT,
        kind,
        hp: palette.hp,
        maxHp: palette.hp,
        points: palette.points,
        alive: true,
        flashTimer: 0,
      });
    }
  });

  return bricks;
}

export function countBreakableBricks(bricks: readonly Brick[]): number {
  let count = 0;
  for (let i = 0; i < bricks.length; i++) {
    if (bricks[i].alive && bricks[i].kind !== 'iron') {
      count++;
    }
  }
  return count;
}
