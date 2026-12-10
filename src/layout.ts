/**
 * A free layout of the overview. The page is a matrix: 12 columns, and as many rows as the cards need (a row is as tall
 * as the tallest single-row card in it). Each card is a box of cells in it. Pure: no DOM.
 */
export const COLUMNS = 12;
export const MIN_WIDTH = 3;
export const MAX_ROWS = 12;
/** The last row a card can start in. */
export const MAX_ROW = 50;

/** A card's place: `x` and `y` are its first column and row (counted from 1), `w` and `h` how many it takes. */
export type Box = { x: number; y: number; w: number; h: number };
export type Layout<K extends string = string> = Partial<Record<K, Box>>;

const entries = <K extends string>(layout: Layout<K>) => Object.entries(layout) as [K, Box][];
const byPlace = ([, a]: [string, Box], [, b]: [string, Box]) => a.y - b.y || a.x - b.x;

export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** `box` kept on the page: at least a quarter wide, whole cells, and never off the right edge. */
export function clampBox(box: Box): Box {
  const w = Math.min(COLUMNS, Math.max(MIN_WIDTH, Math.round(box.w)));
  const h = Math.min(MAX_ROWS, Math.max(1, Math.round(box.h)));
  return { w, h, x: Math.min(COLUMNS - w + 1, Math.max(1, Math.round(box.x))), y: Math.max(1, Math.round(box.y)) };
}

/** The cards in reading order: top to bottom, then left to right. */
export const readingOrder = <K extends string>(layout: Layout<K>): K[] => entries(layout).sort(byPlace).map(([key]) => key);

/** How many rows the layout uses. */
export const rowsUsed = (layout: Layout) => Object.values<Box>(layout as Record<string, Box>).reduce((rows, b) => Math.max(rows, b.y + b.h - 1), 0);

/** Rows no card is in are taken out, so moving a card away leaves no gap. */
export function tidy<K extends string>(layout: Layout<K>): Layout<K> {
  const used = new Set<number>();
  for (const [, b] of entries(layout)) for (let row = b.y; row < b.y + b.h; row++) used.add(row);
  const to = new Map([...used].sort((a, b) => a - b).map((row, i) => [row, i + 1]));
  const out: Layout<K> = {};
  for (const [key, b] of entries(layout)) out[key] = { ...b, y: to.get(b.y)! };
  return out;
}

/** Boxes that overlap are pushed down below the one that was there first (reading order), and gaps closed. */
export function settle<K extends string>(layout: Layout<K>): Layout<K> {
  const placed: Box[] = [];
  const out: Layout<K> = {};
  for (const [key, box] of entries(layout).sort(byPlace)) {
    let b = clampBox(box);
    for (let moved = true; moved;) {
      moved = false;
      for (const p of placed) if (overlaps(b, p)) { b = { ...b, y: p.y + p.h }; moved = true; }
    }
    placed.push(b);
    out[key] = b;
  }
  return tidy(out);
}

/**
 * `key` moved or resized (`change` is any of x, y, w, h). Whatever it now lies over is pushed down below it, and what
 * that lies over below that in turn; everything else stays where it is.
 */
export function place<K extends string>(layout: Layout<K>, key: K, change: Partial<Box>): Layout<K> {
  const current = layout[key];
  if (!current) return layout;
  const next: Layout<K> = { ...layout, [key]: clampBox({ ...current, ...change }) };
  const queue: K[] = [key];
  while (queue.length) {
    const a = next[queue.shift()!]!;
    const lower = entries(next).filter(([other, b]) => next[other] !== a && overlaps(a, b)).sort(byPlace);
    for (const [other, b] of lower) { next[other] = { ...b, y: a.y + a.h }; queue.push(other); }
  }
  return tidy(next);
}

/** Where a card is drawn, in pixels from the grid's top-left corner. */
export type Placed<K extends string> = { key: K; left: number; top: number; width: number };

/**
 * The layout a page is in now, from where its cards are drawn (`grid` is the width and column gap of the page's grid).
 * Cards whose tops agree to a few pixels are in the same row. Every card is one row tall.
 */
export function measureLayout<K extends string>(cards: Placed<K>[], grid: { width: number; gap: number }): Layout<K> {
  const unit = (grid.width - grid.gap * (COLUMNS - 1)) / COLUMNS + grid.gap;
  // A page that isn't drawn has no places to read: the cards go one under the other.
  if (!(unit > 0)) return settle(Object.fromEntries(cards.map(c => [c.key, { x: 1, y: 1, w: 4, h: 1 }])) as Layout<K>);
  const rows: number[] = [];
  for (const top of cards.map(c => c.top).sort((a, b) => a - b)) if (!rows.length || top - rows[rows.length - 1] > 4) rows.push(top);
  const out: Layout<K> = {};
  for (const c of cards) {
    out[c.key] = { x: Math.round(c.left / unit) + 1, y: rows.findIndex(top => c.top - top <= 4 && top - c.top <= 4) + 1, w: Math.round((c.width + grid.gap) / unit), h: 1 };
  }
  return settle(out);
}
