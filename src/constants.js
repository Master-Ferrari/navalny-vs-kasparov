export const BOARD_SIZE = 8;

export const PLAYERS = {
  BLUE: 'blue', // Player 1 (bottom, ranks 1-3 -> rows 5-7, moves UP: dr = -1)
  RED: 'red',   // Player 2 / AI (top, ranks 8-6 -> rows 0-2, moves DOWN: dr = +1)
};

export const PLAYER_META = {
  blue: {
    id: 'blue',
    name: 'Северный флот',
    short: 'Синие',
    forward: -1,
    deployRows: [5, 6, 7],
    promoRow: 0,
    accent: '#38bdf8',
  },
  red: {
    id: 'red',
    name: 'Багровая эскадра',
    short: 'Красные',
    forward: 1,
    deployRows: [0, 1, 2],
    promoRow: 7,
    accent: '#fb7185',
  },
};

export const SHIP_TYPES = {
  flagship: {
    type: 'flagship',
    chess: 'Король',
    chessSymbol: '♔',
    name: 'Флагман',
    maxHp: 3,
    damage: 1,
    value: 1000,
    moveDesc: '1 клетка в любом направлении (как Король)',
    fireDesc: 'Ближний залп: 1 клетка на дистанции до 2 (1 урон)',
    special: 'Цель игры. Потеря Флагмана — мгновенное поражение.',
    stealth: false,
  },
  carrier: {
    type: 'carrier',
    chess: 'Ферзь',
    chessSymbol: '♕',
    name: 'Авианосец',
    maxHp: 3,
    damage: 1,
    value: 95,
    moveDesc: 'Любое расстояние по прямой или диагонали (как Ферзь)',
    fireDesc: 'Авиаудар (дистанция до 5): 1 урон + разведка крестом (+)',
    special: 'Раскрывает 5 клеток крестом на 1 ход. Главная ударная сила.',
    stealth: false,
  },
  battleship: {
    type: 'battleship',
    chess: 'Ладья',
    chessSymbol: '♖',
    name: 'Линкор',
    maxHp: 2,
    damage: 1,
    value: 55,
    moveDesc: 'Любое расстояние по вертикали и горизонтали (как Ладья)',
    fireDesc: 'Линейный залп по прямой: бьёт 2 клетки подряд (по 1 урону)',
    special: 'Пробивает 2 палубных сектора вдоль линии выстрела.',
    stealth: false,
  },
  cruiser: {
    type: 'cruiser',
    chess: 'Слон',
    chessSymbol: '♗',
    name: 'Крейсер',
    maxHp: 2,
    damage: 1,
    value: 45,
    moveDesc: 'Любое расстояние по диагонали (как Слон)',
    fireDesc: 'Сонарный залп по диагонали: 1 урон + радарная вспышка 3×3',
    special: 'Засвечивает весь квадрат 3×3 вокруг точки попадания на 1 ход.',
    stealth: false,
  },
  submarine: {
    type: 'submarine',
    chess: 'Конь',
    chessSymbol: '♘',
    name: 'Подлодка',
    maxHp: 1,
    damage: 2,
    value: 50,
    moveDesc: 'Прыжок буквой «Г» (как Конь), перепрыгивает корабли и мины',
    fireDesc: 'Бронебойная торпеда на ход Коня: 2 урона + СТЕЛС',
    special: 'Не даёт вспышку выстрела! Топит Линкор и Крейсер с 1 залпа.',
    stealth: true,
  },
  destroyer: {
    type: 'destroyer',
    chess: 'Пешка',
    chessSymbol: '♙',
    name: 'Эсминец',
    maxHp: 1,
    damage: 1,
    value: 24,
    moveDesc: '1 клетка вперёд или по диагонали вперёд. На краю — повышение!',
    fireDesc: 'Залп/Мина в конус на 2 клетки вперёд (1 урон или скрытая мина)',
    special: 'Дальний радар на 2 клетки вперёд. Промах ставит скрытую мину (до 2).',
    stealth: false,
  },
};

export const FLEET_ROSTER = [
  'flagship',
  'carrier',
  'battleship',
  'battleship',
  'cruiser',
  'cruiser',
  'submarine',
  'submarine',
  'destroyer',
  'destroyer',
];

export const MAX_MINES_PER_PLAYER = 2;

export const PROMOTION_CHOICES = ['battleship', 'cruiser', 'submarine'];

export const DIFFICULTIES = {
  easy: { id: 'easy', name: 'Матрос', desc: 'Спокойная игра для знакомства с правилами' },
  medium: { id: 'medium', name: 'Капитан', desc: 'Умный сонар, фланговые манёвры и засады' },
  hard: { id: 'hard', name: 'Адмирал', desc: 'Байесовская дедукция, вилки подлодок и охота на Флагман' },
};

// Deployment presets defined in relative coordinates:
// rowOffset: 0 = front line (closest to enemy), 1 = middle line, 2 = back line
export const DEPLOY_PRESETS = [
  {
    id: 'classic',
    name: 'Классический ордер',
    slots: [
      { type: 'flagship', ro: 2, col: 4 },
      { type: 'carrier', ro: 2, col: 3 },
      { type: 'battleship', ro: 2, col: 0 },
      { type: 'battleship', ro: 2, col: 7 },
      { type: 'cruiser', ro: 1, col: 2 },
      { type: 'cruiser', ro: 1, col: 5 },
      { type: 'submarine', ro: 1, col: 1 },
      { type: 'submarine', ro: 1, col: 6 },
      { type: 'destroyer', ro: 0, col: 3 },
      { type: 'destroyer', ro: 0, col: 4 },
    ],
  },
  {
    id: 'wedge',
    name: 'Ударный клин',
    slots: [
      { type: 'flagship', ro: 2, col: 1 },
      { type: 'carrier', ro: 1, col: 4 },
      { type: 'battleship', ro: 2, col: 3 },
      { type: 'battleship', ro: 2, col: 5 },
      { type: 'cruiser', ro: 0, col: 1 },
      { type: 'cruiser', ro: 0, col: 6 },
      { type: 'submarine', ro: 0, col: 3 },
      { type: 'submarine', ro: 0, col: 4 },
      { type: 'destroyer', ro: 0, col: 2 },
      { type: 'destroyer', ro: 0, col: 5 },
    ],
  },
  {
    id: 'fortress',
    name: 'Скрытая цитадель',
    slots: [
      { type: 'flagship', ro: 2, col: 6 },
      { type: 'carrier', ro: 2, col: 1 },
      { type: 'battleship', ro: 1, col: 5 },
      { type: 'battleship', ro: 1, col: 7 },
      { type: 'cruiser', ro: 2, col: 4 },
      { type: 'cruiser', ro: 1, col: 2 },
      { type: 'submarine', ro: 1, col: 0 },
      { type: 'submarine', ro: 0, col: 5 },
      { type: 'destroyer', ro: 0, col: 2 },
      { type: 'destroyer', ro: 0, col: 6 },
    ],
  },
  {
    id: 'ambush',
    name: 'Фланговая засада',
    slots: [
      { type: 'flagship', ro: 2, col: 3 },
      { type: 'carrier', ro: 2, col: 6 },
      { type: 'battleship', ro: 1, col: 0 },
      { type: 'battleship', ro: 1, col: 7 },
      { type: 'cruiser', ro: 1, col: 3 },
      { type: 'cruiser', ro: 2, col: 1 },
      { type: 'submarine', ro: 0, col: 1 },
      { type: 'submarine', ro: 0, col: 6 },
      { type: 'destroyer', ro: 0, col: 0 },
      { type: 'destroyer', ro: 0, col: 7 },
    ],
  },
];

export const FILES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export function coordToLabel(r, c) {
  return `${FILES[c]}${BOARD_SIZE - r}`;
}

export function inBounds(r, c) {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

export function chebyshev(r1, c1, r2, c2) {
  return Math.max(Math.abs(r1 - r2), Math.abs(c1 - c2));
}

export function isKnightStep(r1, c1, r2, c2) {
  const dr = Math.abs(r1 - r2);
  const dc = Math.abs(c1 - c2);
  return (dr === 2 && dc === 1) || (dr === 1 && dc === 2);
}

export const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

export const ORTHO_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
export const DIAG_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
export const ALL_DIRS = [...ORTHO_DIRS, ...DIAG_DIRS];
