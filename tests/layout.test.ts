import { describe, expect, test } from 'bun:test';
import { clampBox, measureLayout, overlaps, place, readingOrder, rowsUsed, settle, tidy, type Box, type Layout } from '../src/layout';

const box = (x: number, y: number, w: number, h = 1): Box => ({ x, y, w, h });

/** A weather card with two cards beside it, and two cards below it. */
const example = (): Layout => ({
  weather: box(1, 1, 6), rooms: box(7, 1, 3), vacuum: box(10, 1, 3), media: box(1, 2, 3), car: box(4, 2, 3),
});

describe('boxes', () => {
  test('overlap only when they share a cell', () => {
    expect(overlaps(box(1, 1, 6), box(7, 1, 3))).toBe(false);
    expect(overlaps(box(1, 1, 6), box(6, 1, 3))).toBe(true);
    expect(overlaps(box(1, 1, 3), box(1, 2, 3))).toBe(false);
    expect(overlaps(box(1, 1, 3, 2), box(2, 2, 3))).toBe(true);
  });
  test('are kept on the page: a quarter wide at least, whole cells, never off the right edge', () => {
    expect(clampBox(box(11, 0, 4, 1))).toEqual(box(9, 1, 4));
    expect(clampBox(box(2.4, 1.6, 1.2, 0))).toEqual(box(2, 2, 3));
    expect(clampBox(box(1, 1, 20, 40))).toEqual({ x: 1, y: 1, w: 12, h: 12 });
  });
  test('are read top to bottom, then left to right', () => {
    expect(readingOrder(example())).toEqual(['weather', 'rooms', 'vacuum', 'media', 'car']);
    expect(rowsUsed(example())).toBe(2);
    expect(rowsUsed({ a: box(1, 1, 3, 4) })).toBe(4);
    expect(rowsUsed({})).toBe(0);
  });
});

describe('closing gaps and settling overlaps', () => {
  test('rows nothing is in are taken out, and a spanning box keeps its span', () => {
    expect(tidy({ a: box(1, 1, 4), b: box(5, 4, 4), c: box(1, 6, 4, 2) })).toEqual({ a: box(1, 1, 4), b: box(5, 2, 4), c: box(1, 3, 4, 2) });
    expect(tidy({ a: box(1, 3, 4, 2) })).toEqual({ a: box(1, 1, 4, 2) });
    expect(tidy({})).toEqual({});
  });
  test('boxes that lie over each other are pushed below the one that comes first', () => {
    // In reading order the two at the top left come first, the one further right last.
    expect(settle({ a: box(1, 1, 6), b: box(4, 1, 6), c: box(1, 1, 3) })).toEqual({ a: box(1, 1, 6), b: box(4, 2, 6), c: box(1, 2, 3) });
  });
  test('a layout that is already fine is not changed', () => {
    expect(settle(example())).toEqual(example());
  });
});

describe('placing a card', () => {
  test('a card that is made taller beside its neighbours moves nothing else', () => {
    // The Rooms card takes two rows, so the cards below the weather card sit right under it.
    const taller = place(example(), 'rooms', { h: 2 });
    expect(taller).toEqual({ ...example(), rooms: box(7, 1, 3, 2) });
  });
  test('a card moved into empty cells leaves the others where they are', () => {
    const moved = place(example(), 'vacuum', { x: 10, y: 2 });
    expect(moved.weather).toEqual(box(1, 1, 6));
    expect(moved.rooms).toEqual(box(7, 1, 3));
    expect(moved.vacuum).toEqual(box(10, 2, 3));
    expect(moved.media).toEqual(box(1, 2, 3));
  });
  test('a card put on another pushes it down, and what that lands on in turn', () => {
    const moved = place(example(), 'rooms', { x: 1, y: 1, w: 3 });
    expect(moved.rooms).toEqual(box(1, 1, 3));
    // The weather card goes below it, the cards under that below it in turn, and the vacuum stays.
    expect(moved.weather).toEqual(box(1, 2, 6));
    expect(moved.media).toEqual(box(1, 3, 3));
    expect(moved.car).toEqual(box(4, 3, 3));
    expect(moved.vacuum).toEqual(box(10, 1, 3));
  });
  test('a card made wider pushes the one beside it down', () => {
    const wider = place(example(), 'rooms', { w: 6, x: 7 });
    expect(wider.rooms).toEqual(box(7, 1, 6));
    expect(wider.vacuum).toEqual(box(10, 2, 3));
  });
  test('a card moved away closes the gap it leaves', () => {
    const moved = place({ a: box(1, 1, 4), b: box(5, 1, 4), c: box(1, 2, 4) }, 'c', { x: 5, y: 2 });
    expect(moved).toEqual({ a: box(1, 1, 4), b: box(5, 1, 4), c: box(5, 2, 4) });
    expect(place({ a: box(1, 1, 4), b: box(1, 2, 4) }, 'a', { x: 5 })).toEqual({ a: box(5, 1, 4), b: box(1, 2, 4) });
    // Moving the only card of a row away takes the row out.
    expect(place({ a: box(1, 1, 4), b: box(1, 2, 4), c: box(1, 3, 4) }, 'b', { x: 5, y: 1 })).toEqual({ a: box(1, 1, 4), b: box(5, 1, 4), c: box(1, 2, 4) });
  });
  test('a card is kept on the page, and an unknown card changes nothing', () => {
    expect(place(example(), 'vacuum', { x: 12 }).vacuum).toEqual(box(10, 1, 3));
    expect(place(example(), 'media', { w: 1 }).media).toEqual(box(1, 2, 3));
    const same = example();
    expect(place(same, 'nothing', { x: 5 })).toBe(same);
  });
  test('does not change the layout it was given', () => {
    const layout = example();
    place(layout, 'rooms', { x: 1, y: 1 });
    expect(layout).toEqual(example());
  });
});

describe('measuring the layout a page has now', () => {
  // A 1256px page: 12 columns of 86.33px and 20px gaps, so a third of the row is 405.3px and a half 618px.
  const grid = { width: 1256, gap: 20 };
  const left = (columns: number) => (columns - 1) * (86.33 + 20);
  test('columns and rows come from where the cards are drawn', () => {
    const layout = measureLayout([
      { key: 'weather', left: 0, top: 0, width: 831 },
      { key: 'rooms', left: left(9), top: 0, width: 405.3 },
      { key: 'media', left: 0, top: 431, width: 405.3 },
      { key: 'car', left: left(5), top: 431, width: 405.3 },
      { key: 'lights', left: 0, top: 902, width: 1256 },
    ], grid);
    expect(layout).toEqual({ weather: box(1, 1, 8), rooms: box(9, 1, 4), media: box(1, 2, 4), car: box(5, 2, 4), lights: box(1, 3, 12) });
  });
  test('cards whose tops differ by a pixel or two are in the same row', () => {
    const layout = measureLayout([
      { key: 'a', left: 0, top: 0, width: 405.3 }, { key: 'b', left: left(5), top: 1.2, width: 405.3 }, { key: 'c', left: left(9), top: 3.4, width: 405.3 },
    ], grid);
    expect(Object.values(layout).map(b => b.y)).toEqual([1, 1, 1]);
  });
  test('a page with nothing on it has no layout', () => {
    expect(measureLayout([], grid)).toEqual({});
  });
});
