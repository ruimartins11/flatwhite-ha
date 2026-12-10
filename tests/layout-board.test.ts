import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
afterEach(() => document.body.replaceChildren());

const { layoutBoard } = await import('../src/layout-board');
type Props = Parameters<typeof layoutBoard>[0];
type Layout = Props['boxes'];

const cards: Props['cards'] = [{ key: 'weather', name: 'Weather' }, { key: 'rooms', name: 'Rooms' }, { key: 'vacuum', name: 'Robot vacuum' }, { key: 'media', name: 'Listening' }, { key: 'tesla', name: 'Car' }];
/** Weather with Rooms and the vacuum beside it, and Listening and the car below it. */
const example = (): Layout => ({
  weather: { x: 1, y: 1, w: 6, h: 1 }, rooms: { x: 7, y: 1, w: 3, h: 1 }, vacuum: { x: 10, y: 1, w: 3, h: 1 },
  media: { x: 1, y: 2, w: 3, h: 1 }, tesla: { x: 4, y: 2, w: 3, h: 1 },
});

function open(over: Partial<Props> = {}) {
  const commits: [Layout | null, string][] = [];
  const picked: (string | undefined)[] = [];
  let closed = 0;
  const board = layoutBoard({
    cards, boxes: example(), free: true, narrow: false,
    select: key => { picked.push(key); }, commit: (boxes, focus) => { commits.push([boxes, focus]); }, close: () => { closed++; },
    ...over,
  });
  document.body.append(board);
  const block = (key: string) => board.querySelector<HTMLElement>(`.board-card[data-id="${key}"]`)!;
  const tool = (cls: string) => board.querySelector<HTMLButtonElement>(`.board-tools .${cls}`)!;
  return { board, commits, picked, closed: () => closed, block, tool };
}

describe('The layout board', () => {
  test('is a block on the matrix for every card, where its cells are', () => {
    const { board, block } = open();
    expect([...board.querySelectorAll('.board-card')].map(b => b.querySelector('.board-name')!.textContent)).toEqual(['Weather', 'Rooms', 'Robot vacuum', 'Listening', 'Car']);
    expect([block('weather').style.gridColumn, block('weather').style.gridRow]).toEqual(['1 / span 6', '1 / span 1']);
    expect([block('tesla').style.gridColumn, block('tesla').style.gridRow]).toEqual(['4 / span 3', '2 / span 1']);
    expect(block('rooms').querySelector('.board-size')!.textContent).toBe('3 × 1');
    expect(block('rooms').getAttribute('aria-label')).toBe('Rooms: column 7, row 1, 3 columns wide, 1 row tall');
    // 12 columns of cells, for the rows used and an empty one to drop a card into.
    expect(board.querySelectorAll('.board-cell').length).toBe(12 * 3);
  });

  test('says when the page is too narrow to place cards, and offers the automatic layout only once there is a free one', () => {
    expect(open({ narrow: true }).board.querySelector<HTMLElement>('.board-note')!.hidden).toBe(false);
    expect(open().board.querySelector<HTMLElement>('.board-note')!.hidden).toBe(true);
    expect(open().board.querySelector<HTMLElement>('.customise-action:not(.primary)')!.hidden).toBe(false);
    document.body.replaceChildren();
    expect(open({ free: false }).board.querySelector<HTMLElement>('.customise-action:not(.primary)')!.hidden).toBe(true);
  });

  test('picking a card shows what can be done to it, and it is remembered', () => {
    const { block, tool, board, picked } = open();
    expect(board.querySelector('.board-hint')).not.toBeNull();
    // A click without a press, which is how a keyboard activates a block, picks it too.
    block('media').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(picked).toEqual(['media']);
    press(block('rooms'));
    expect(picked).toEqual(['media', 'rooms']);
    expect(block('rooms').classList.contains('selected')).toBe(true);
    expect(block('rooms').getAttribute('aria-pressed')).toBe('true');
    expect(board.querySelector('.board-picked')!.textContent).toBe('Rooms');
    expect(tool('width-less').getAttribute('aria-label')).toBe('Make Rooms narrower');
    // Rooms is in the top row, so it can't move up, and it is not at the left edge.
    expect(tool('move-up').disabled).toBe(true);
    expect(tool('move-left').disabled).toBe(false);
    expect(tool('rows-less').disabled).toBe(true);
    // A card that was picked when the page was rebuilt is still picked.
    document.body.replaceChildren();
    expect(open({ selected: 'tesla' }).board.querySelector('.board-picked')!.textContent).toBe('Car');
  });

  test('making a card taller beside its neighbours saves the layout and moves nothing else', () => {
    const { block, tool, commits } = open();
    press(block('rooms'));
    tool('rows-more').click();
    expect(commits.length).toBe(1);
    expect(commits[0][0]).toEqual({ ...example(), rooms: { x: 7, y: 1, w: 3, h: 2 } });
    expect(commits[0][1]).toBe('.board-tools .rows-more');
  });

  test('a card moved onto another pushes it down, and the first change from the automatic layout saves all of it', () => {
    const { block, tool, commits } = open({ free: false });
    press(block('rooms'));
    expect(commits).toEqual([]);
    // A step wider (4 columns) lies over the vacuum, which goes down; every other card is saved where it was.
    tool('width-more').click();
    expect(commits[0][0]).toEqual({ ...example(), rooms: { x: 7, y: 1, w: 4, h: 1 }, vacuum: { x: 10, y: 2, w: 3, h: 1 } });
  });

  test('the arrow keys move the focused card and Shift resizes it', () => {
    const { block, commits } = open();
    block('vacuum').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(commits[0][0]!.vacuum).toEqual({ x: 10, y: 2, w: 3, h: 1 });
    expect(commits[0][1]).toBe('.board-card[data-id="vacuum"]');
    block('weather').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
    // Seven wide would lie over the Rooms card, which goes down.
    expect(commits[1][0]!.weather).toEqual({ x: 1, y: 1, w: 7, h: 1 });
    expect(commits[1][0]!.rooms.y).toBe(2);
    // A key that moves nothing, or no arrow, saves nothing.
    const before = commits.length;
    block('weather').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    block('weather').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(commits.length).toBe(before);
  });

  /** One cell is 50px across and 40px down, so a pointer that travels that far has moved a cell. */
  const sized = (scrim: HTMLElement) => {
    const grid = scrim.querySelector('.board')!;
    Object.defineProperty(grid.children[1], 'offsetLeft', { value: 50 });
    Object.defineProperty(grid.children[12], 'offsetTop', { value: 40 });
  };
  const pointer = (type: string, target: EventTarget, x: number, y: number) => {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
    for (const [name, value] of Object.entries({ pointerId: 1, isPrimary: true })) Object.defineProperty(e, name, { value });
    target.dispatchEvent(e);
  };

  test('dragging a card moves it by the cells the pointer travelled, showing where it will land', () => {
    const { board, block, commits, picked } = open();
    sized(board);
    pointer('pointerdown', block('media'), 100, 100);
    expect(picked).toEqual(['media']);
    // Less than a few pixels is still a tap.
    pointer('pointermove', window, 102, 101);
    expect(board.querySelector<HTMLElement>('.board-ghost')!.hidden).toBe(true);
    // 110px right is two cells (to column 3), 40px down is a row.
    pointer('pointermove', window, 210, 140);
    const ghost = board.querySelector<HTMLElement>('.board-ghost')!;
    expect([ghost.hidden, ghost.style.gridColumn, ghost.style.gridRow]).toEqual([false, '3 / span 3', '3 / span 1']);
    expect(block('media').classList.contains('dragging')).toBe(true);
    pointer('pointerup', window, 210, 140);
    expect(commits.length).toBe(1);
    expect(commits[0][0]!.media).toEqual({ x: 3, y: 3, w: 3, h: 1 });
    expect(commits[0][1]).toBe('.board-card[data-id="media"]');
  });

  test('a tap, or a drag that is cancelled, saves nothing', () => {
    const { board, block, commits } = open();
    sized(board);
    pointer('pointerdown', block('media'), 100, 100);
    pointer('pointerup', window, 100, 100);
    pointer('pointerdown', block('media'), 100, 100);
    pointer('pointermove', window, 300, 300);
    pointer('pointercancel', window, 300, 300);
    expect(commits).toEqual([]);
    expect(block('media').style.transform).toBe('');
  });

  test("dragging a picked card's corner resizes it", () => {
    const { board, block, commits } = open();
    sized(board);
    press(block('weather'));
    const corner = block('weather').querySelector('.board-handle')!;
    pointer('pointerdown', corner, 100, 100);
    // Two columns less and nothing in rows.
    pointer('pointermove', window, 0, 100);
    pointer('pointerup', window, 0, 100);
    expect(commits[0][0]!.weather).toEqual({ x: 1, y: 1, w: 4, h: 1 });
  });

  test('Automatic layout gives the layout back to the page, and Done, Escape or a tap outside close the board', () => {
    const { board, commits, closed } = open();
    board.querySelector<HTMLButtonElement>('.customise-action:not(.primary)')!.click();
    expect(commits).toEqual([[null, '.customise-action.layout']]);
    board.querySelector<HTMLButtonElement>('.primary')!.click();
    board.querySelector('.board-sheet')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    board.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(closed()).toBe(3);
  });
});

/** A press that doesn't travel: how a card is picked. */
function press(target: HTMLElement) {
  const e = new MouseEvent('pointerdown', { bubbles: true, button: 0 });
  for (const [name, value] of Object.entries({ pointerId: 1, isPrimary: true })) Object.defineProperty(e, name, { value });
  target.dispatchEvent(e);
  const up = new MouseEvent('pointerup', { bubbles: true, button: 0 });
  Object.defineProperty(up, 'pointerId', { value: 1 });
  window.dispatchEvent(up);
}
