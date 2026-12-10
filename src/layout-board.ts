// The layout board: the overview as a matrix of 12 columns and as many rows as it needs, cards as blocks to move and resize.
import { stepWidth, widthLabel, type CardKey } from './customise';
import { COLUMNS, MAX_ROWS, place, rowsUsed, type Box, type Layout } from './layout';
import { screenScale } from './scale';
import { button, el } from './types';

export interface BoardProps {
  /** The cards on the page, in the order they are listed (the order picks their colours). */
  cards: { key: CardKey; name: string }[];
  /** Every card's cells: the free layout, or the one the page has now while the cards still lay themselves out. */
  boxes: Layout<CardKey>;
  /** Whether `boxes` is a saved free layout (if not, the first change saves all of it). */
  free: boolean;
  selected?: CardKey;
  /** The page is too narrow to place cards, so it flows them in reading order. */
  narrow: boolean;
  /** The card now picked, to be remembered when the page is rebuilt. */
  select(key: CardKey | undefined): void;
  /** The layout after a change (`null` for the automatic one), and what to focus once the page is rebuilt. */
  commit(boxes: Layout<CardKey> | null, focus: string): void;
  close(): void;
}

const TINTS = ['#ff9f0a', '#30d158', '#bf5af2', '#0a84ff', '#64d2ff', '#ff6482', '#5e5ce6', '#8e8e93'];
/** How far a press has to travel, in pixels, to be a drag and not a tap. */
const DRAG = 4;

const same = (a: Layout<CardKey>, b: Layout<CardKey>) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The sheet: a board where each card is a block on the page's 12 columns. Drag a block to move it, its corner to
 * resize it, or use the buttons (or the arrow keys, with Shift to resize) for the picked one. What a change lies
 * over is pushed down, everything else stays. Each change is saved at once and the page behind redraws.
 */
export function layoutBoard(p: BoardProps): HTMLElement {
  let boxes = p.boxes, free = p.free;
  let selected = p.selected && boxes[p.selected] ? p.selected : undefined;
  const names = new Map(p.cards.map(c => [c.key, c.name]));

  const scrim = el('div', 'customise-scrim board-scrim');
  const sheet = el('div', 'customise-sheet board-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'board-title');
  const heading = el('h2', '', 'Layout');
  heading.id = 'board-title';
  const help = el('p', 'board-help', 'Drag a card to move it, or its corner to resize it. A row is as tall as the tallest card that is only in it, so give a tall card like Rooms two rows to let the cards beside it share them.');
  const note = el('p', 'board-note', 'This screen is too narrow to place cards, so they follow each other here. The layout shows on a wider one.');
  note.hidden = !p.narrow;
  const board = el('div', 'board');
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', 'Card layout');
  const tools = el('div', 'board-tools');
  tools.setAttribute('role', 'group');
  tools.setAttribute('aria-label', 'Picked card');
  const actions = el('div', 'customise-sheet-actions');

  const blocks = new Map<CardKey, HTMLElement>();
  let ghost: HTMLElement | undefined;
  const describe = (key: CardKey, b: Box) => `${names.get(key)}: column ${b.x}, row ${b.y}, ${b.w} columns wide, ${b.h} ${b.h === 1 ? 'row' : 'rows'} tall`;
  const at = (node: HTMLElement, b: Box) => { node.style.gridColumn = `${b.x} / span ${b.w}`; node.style.gridRow = `${b.y} / span ${b.h}`; };
  const automatic = el('button', 'customise-action', 'Automatic layout');
  automatic.type = 'button';
  automatic.title = 'Let the cards lay themselves out again';
  automatic.hidden = !free;

  /** `change` to the picked card, saved; what it lies over moves down. */
  const apply = (change: Partial<Box>, focus: string) => {
    if (!selected) return;
    const next = place(boxes, selected, change);
    if (same(next, boxes)) return;
    boxes = next;
    free = true;
    automatic.hidden = false;
    p.commit(next, focus);
    render();
  };
  const choose = (key: CardKey | undefined) => {
    selected = key;
    p.select(key);
    for (const [k, block] of blocks) { block.classList.toggle('selected', k === key); block.setAttribute('aria-pressed', String(k === key)); }
    renderTools();
  };

  function renderTools() {
    tools.replaceChildren();
    if (!selected) { tools.append(el('p', 'board-hint', 'Pick a card to move or resize it.')); return; }
    const key = selected, b = boxes[key]!, name = names.get(key)!;
    const step = (cls: string, label: string, glyph: string, change: Partial<Box>, off: boolean) => {
      const s = button(label, glyph, () => apply(change, `.board-tools .${cls}`), `card-tool board-step ${cls}`);
      s.disabled = off;
      return s;
    };
    const group = (label: string, ...parts: HTMLElement[]) => {
      const g = el('div', 'size-group');
      g.setAttribute('role', 'group');
      g.setAttribute('aria-label', `${name} ${label}`);
      g.append(el('span', 'board-label', label), ...parts);
      return g;
    };
    const narrower = stepWidth(b.w, -1), wider = stepWidth(b.w, 1);
    tools.append(
      el('strong', 'board-picked', name),
      group('Width', step('width-less', `Make ${name} narrower`, 'mdi:minus', { w: narrower }, narrower === b.w), el('span', 'size-value custom', widthLabel(b.w)), step('width-more', `Make ${name} wider`, 'mdi:plus', { w: wider }, wider === b.w)),
      group('Rows', step('rows-less', `Make ${name} one row shorter`, 'mdi:minus', { h: b.h - 1 }, b.h <= 1), el('span', 'size-value custom', String(b.h)), step('rows-more', `Make ${name} one row taller`, 'mdi:plus', { h: b.h + 1 }, b.h >= MAX_ROWS)),
      group('Move', step('move-left', `Move ${name} left`, 'mdi:arrow-left', { x: b.x - 1 }, b.x <= 1), step('move-right', `Move ${name} right`, 'mdi:arrow-right', { x: b.x + 1 }, b.x + b.w > COLUMNS),
        step('move-up', `Move ${name} up`, 'mdi:arrow-up', { y: b.y - 1 }, b.y <= 1), step('move-down', `Move ${name} down`, 'mdi:arrow-down', { y: b.y + 1 }, false)),
    );
  }

  function render() {
    const rows = Math.max(3, rowsUsed(boxes) + 1);
    board.style.setProperty('--rows', String(rows));
    const cells: HTMLElement[] = [];
    for (let r = 1; r <= rows; r++) for (let c = 1; c <= COLUMNS; c++) {
      const cell = el('span', 'board-cell');
      cell.style.gridColumn = String(c);
      cell.style.gridRow = String(r);
      cells.push(cell);
    }
    blocks.clear();
    p.cards.forEach((card, i) => {
      const b = boxes[card.key];
      if (!b) return;
      const block = el('button', 'board-card');
      block.type = 'button';
      block.dataset.id = card.key;
      at(block, b);
      block.style.setProperty('--tint', TINTS[i % TINTS.length]);
      block.classList.toggle('selected', card.key === selected);
      block.setAttribute('aria-pressed', String(card.key === selected));
      block.setAttribute('aria-label', describe(card.key, b));
      block.append(el('span', 'board-name', card.name), el('span', 'board-size', `${b.w} × ${b.h}`), el('span', 'board-handle'));
      blocks.set(card.key, block);
    });
    ghost = el('div', 'board-ghost');
    ghost.hidden = true;
    board.replaceChildren(...cells, ...blocks.values(), ghost);
    renderTools();
  }

  /** How far one column and one row are from the next, in the board's own pixels. */
  const unit = () => {
    const cell = (c: number, r: number) => board.children[(r - 1) * COLUMNS + c - 1] as HTMLElement;
    return { x: cell(2, 1).offsetLeft - cell(1, 1).offsetLeft, y: cell(1, 2).offsetTop - cell(1, 1).offsetTop };
  };

  board.addEventListener('pointerdown', e => {
    const target = e.target as Element;
    const block = target.closest<HTMLElement>('.board-card');
    if (!block || e.button !== 0 || !e.isPrimary) return;
    const key = block.dataset.id as CardKey;
    choose(key);
    const from = boxes[key]!, resize = !!target.closest('.board-handle'), size = unit(), k = screenScale(board);
    if (size.x <= 0 || size.y <= 0) return;
    let moved = false, to: Partial<Box> | undefined;
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      const dx = (m.clientX - e.clientX) / k, dy = (m.clientY - e.clientY) / k;
      if (!moved && Math.hypot(dx, dy) < DRAG) return;
      moved = true;
      const dc = Math.round(dx / size.x), dr = Math.round(dy / size.y);
      to = resize ? { w: from.w + dc, h: from.h + dr } : { x: from.x + dc, y: from.y + dr };
      if (!resize) block.style.transform = `translate(${dx}px, ${dy}px)`;
      block.classList.add('dragging');
      ghost!.hidden = false;
      at(ghost!, { ...from, ...to });
    };
    const end = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      block.style.transform = '';
      block.classList.remove('dragging');
      ghost!.hidden = true;
      if (moved && to && m.type === 'pointerup') apply(to, `.board-card[data-id="${key}"]`);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  });

  // A click without a press (the keyboard's Enter or Space) picks the card too.
  board.addEventListener('click', e => {
    const block = (e.target as Element).closest<HTMLElement>('.board-card');
    if (block && block.dataset.id !== selected) choose(block.dataset.id as CardKey);
  });

  // The arrow keys move the focused card a cell, and resize it with Shift.
  board.addEventListener('keydown', e => {
    const block = (e.target as Element).closest<HTMLElement>('.board-card');
    const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!block || !arrow) return;
    e.preventDefault();
    const key = block.dataset.id as CardKey;
    if (selected !== key) choose(key);
    const b = boxes[key]!;
    apply(e.shiftKey ? { w: b.w + arrow[0], h: b.h + arrow[1] } : { x: b.x + arrow[0], y: b.y + arrow[1] }, `.board-card[data-id="${key}"]`);
  });

  automatic.addEventListener('click', () => { free = false; automatic.hidden = true; p.commit(null, '.customise-action.layout'); });
  const done = el('button', 'customise-action primary', 'Done');
  done.type = 'button';
  done.addEventListener('click', p.close);
  actions.append(automatic, done);

  sheet.append(heading, help, note, board, tools, actions);
  scrim.append(sheet);
  scrim.addEventListener('click', e => { if (e.target === scrim) p.close(); });
  scrim.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); p.close(); } });
  render();
  return scrim;
}
