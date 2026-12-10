// Applies the user's `customise` settings (from the in-card Customise mode) to the resolved config. Pure.
import { COLUMNS, MAX_ROW, MAX_ROWS, MIN_WIDTH, type Layout } from './layout';
export type CardKey = 'weather' | 'rooms' | 'media' | 'coffee' | 'tv' | 'lights' | 'climate' | 'covers' | 'dishwasher' | 'tesla' | 'vacuum' | 'printer' | 'network' | 'energy' | 'camera';
/**
 * The overview's default order: exactly what home.css's `.bento > … { order }` rules give (network shares 6 with
 * the lights, climate and covers 7 with the dishwasher, the printer 9 with the vacuum and the camera 10 with electricity; ties go by the order home.ts appends them). With no saved order the
 * CSS lays the overview out; this list only numbers the cards once an order is saved or while customising.
 */
export const CARD_KEYS: CardKey[] = ['weather', 'rooms', 'media', 'coffee', 'tv', 'lights', 'network', 'climate', 'covers', 'dishwasher', 'tesla', 'vacuum', 'printer', 'camera', 'energy'];
/** The cards `placement:` can put on a room page. */
export type ApplianceKey = Exclude<CardKey, 'weather' | 'rooms' | 'media' | 'lights' | 'climate' | 'covers'>;
export const APPLIANCE_KEYS: ApplianceKey[] = ['coffee', 'tv', 'dishwasher', 'tesla', 'vacuum', 'printer', 'network', 'energy', 'camera'];

export type CustomiseConfig = {
  rooms?: { order?: string[]; hidden?: string[]; names?: Record<string, string>; icons?: Record<string, string> };
  overview?: { order?: CardKey[]; hidden?: CardKey[]; sizes?: Partial<Record<CardKey, CardSize>>; layout?: Partial<Record<CardKey, LayoutEntry>> };
  hidden_entities?: string[];
};
export type Room = { id: string; name: string; icon: string };

/** A card's cells in a free layout: its first `column` and `row`, how many columns wide (4 unless said) and rows tall (1 unless said). */
export type LayoutEntry = { column: number; row: number; width?: number; rows?: number };

/** A card's own size on the overview: its width in columns of the page's 12, and the least height it has, in px. */
export type CardSize = { width?: number; height?: number };
/** The widths the buttons step through: a quarter, a third, a half, two thirds, three quarters and the whole row. */
export const WIDTHS = [3, 4, 6, 8, 9, 12];
export const WIDTH_MIN = 3, WIDTH_MAX = 12;
export const HEIGHT_MIN = 160, HEIGHT_MAX = 1600, HEIGHT_STEP = 40;

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A number written as a number or as text (`"6"`); anything else is not one. */
const numberOf = (v: unknown) => typeof v === 'string' && v.trim() !== '' ? Number(v) : v;

/**
 * `customise.overview.sizes` as written: a card key to `{ width, height }`. Anything that isn't one is reported with
 * its path. Heights are rounded to whole pixels.
 */
export function readSizes(value: unknown, path = 'customise.overview.sizes'): Partial<Record<CardKey, CardSize>> {
  if (value == null) return {};
  if (!isObj(value)) throw new Error(`${path} must list cards, each with a width and a height`);
  const out: Partial<Record<CardKey, CardSize>> = {};
  for (const [key, size] of Object.entries(value)) {
    if (!CARD_KEYS.includes(key as CardKey)) throw new Error(`${path}.${key} is not an overview card (${CARD_KEYS.join(', ')})`);
    if (!isObj(size)) throw new Error(`${path}.${key} must have a width, a height or both`);
    for (const k of Object.keys(size)) if (k !== 'width' && k !== 'height') throw new Error(`${path}.${key}.${k} is not a size (width or height)`);
    const entry: CardSize = {};
    if (size.width != null) {
      const w = numberOf(size.width);
      if (typeof w !== 'number' || !Number.isInteger(w) || w < WIDTH_MIN || w > WIDTH_MAX) throw new Error(`${path}.${key}.width must be a whole number of columns, from ${WIDTH_MIN} to ${WIDTH_MAX} (the page has ${WIDTH_MAX})`);
      entry.width = w;
    }
    if (size.height != null) {
      const h = numberOf(size.height);
      if (typeof h !== 'number' || !Number.isFinite(h) || h < HEIGHT_MIN || h > HEIGHT_MAX) throw new Error(`${path}.${key}.height must be a number of pixels, from ${HEIGHT_MIN} to ${HEIGHT_MAX}`);
      entry.height = Math.round(h);
    }
    if (entry.width !== undefined || entry.height !== undefined) out[key as CardKey] = entry;
  }
  return out;
}

/** One step narrower (`-1`) or wider (`1`) than `columns`; `columns` itself when it is already the narrowest or widest. */
export function stepWidth(columns: number, direction: 1 | -1): number {
  const steps = direction > 0 ? WIDTHS : [...WIDTHS].reverse();
  return steps.find(w => direction > 0 ? w > columns : w < columns) ?? columns;
}

/** One step taller (`1`) or shorter (`-1`) than `height`, in tens of pixels, within the limits and never below `floor`. */
export function stepHeight(height: number, direction: 1 | -1, floor = 0): number {
  const next = Math.round((height + direction * HEIGHT_STEP) / 10) * 10;
  return Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, Math.ceil(floor / 10) * 10, next));
}

/** A width in words the pill can show: `⅓` for 4 of 12 columns. */
export const widthLabel = (columns: number) => ({ 3: '¼', 4: '⅓', 6: '½', 8: '⅔', 9: '¾', 12: 'Full' } as Record<number, string>)[columns] ?? `${columns}/12`;

/**
 * `customise.overview.layout` as written: a card key to the cells it takes, `{ column, row, width, rows }`. Anything that
 * isn't one is reported with its path. A card runs from its column for `width` columns (4 unless said) and from its row for
 * `rows` rows (1 unless said), and can't run off the right edge of the page.
 */
export function readLayout(value: unknown, path = 'customise.overview.layout'): Layout<CardKey> {
  if (value == null) return {};
  if (!isObj(value)) throw new Error(`${path} must list cards, each with a column and a row`);
  const out: Layout<CardKey> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!CARD_KEYS.includes(key as CardKey)) throw new Error(`${path}.${key} is not an overview card (${CARD_KEYS.join(', ')})`);
    if (!isObj(entry)) throw new Error(`${path}.${key} must have a column and a row`);
    for (const k of Object.keys(entry)) if (!['column', 'row', 'width', 'rows'].includes(k)) throw new Error(`${path}.${key}.${k} is not part of a layout (column, row, width or rows)`);
    const whole = (field: string, min: number, max: number, fallback?: number) => {
      const n = entry[field] == null ? fallback : numberOf(entry[field]);
      if (n === undefined) throw new Error(`${path}.${key} needs a ${field}`);
      if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) throw new Error(`${path}.${key}.${field} must be a whole number from ${min} to ${max}`);
      return n;
    };
    const w = whole('width', MIN_WIDTH, COLUMNS, 4), x = whole('column', 1, COLUMNS);
    if (x + w - 1 > COLUMNS) throw new Error(`${path}.${key} runs off the page: a width of ${w} from column ${x} needs ${x + w - 1} columns and the page has ${COLUMNS}`);
    out[key as CardKey] = { x, y: whole('row', 1, MAX_ROW), w, h: whole('rows', 1, MAX_ROWS, 1) };
  }
  return out;
}

/** A layout as it is saved: each card's cells in the card order, with the width and rows only when they aren't the usual. */
export function layoutEntries(layout: Layout<CardKey>): Partial<Record<CardKey, LayoutEntry>> {
  const out: Partial<Record<CardKey, LayoutEntry>> = {};
  for (const key of CARD_KEYS) {
    const b = layout[key];
    if (b) out[key] = { column: b.x, row: b.y, width: b.w, ...(b.h > 1 ? { rows: b.h } : {}) };
  }
  return out;
}

export function customiseRooms(rooms: Room[], c?: CustomiseConfig): { all: Room[]; visible: Room[] } {
  const r = c?.rooms;
  const byId = new Map(rooms.map(room => [room.id, room]));
  const listed = (r?.order ?? []).filter((id, i, a) => byId.has(id) && a.indexOf(id) === i);
  const seen = new Set(listed);
  const ordered = [...listed.map(id => byId.get(id)!), ...rooms.filter(room => !seen.has(room.id))];
  const all = ordered.map(room => ({ ...room, name: r?.names?.[room.id] ?? room.name, icon: r?.icons?.[room.id] ?? room.icon }));
  const hidden = new Set(r?.hidden ?? []);
  return { all, visible: all.filter(room => !hidden.has(room.id)) };
}

export function overviewOrder(c?: CustomiseConfig): Record<CardKey, number> {
  const listed = (c?.overview?.order ?? []).filter((k, i, a) => CARD_KEYS.includes(k) && a.indexOf(k) === i);
  const seq = [...listed, ...CARD_KEYS.filter(k => !listed.includes(k))];
  return Object.fromEntries(seq.map((k, i) => [k, i])) as Record<CardKey, number>;
}

/** True when `c`'s saved overview order (if any) comes out as the default, so the CSS's own layout applies. */
export function isDefaultOverviewOrder(c?: CustomiseConfig): boolean {
  const o = overviewOrder(c);
  return CARD_KEYS.every((k, i) => o[k] === i);
}

export function overviewHidden(c?: CustomiseConfig): Set<CardKey> {
  return new Set((c?.overview?.hidden ?? []).filter(k => CARD_KEYS.includes(k)));
}

export function withoutHidden<T extends { entity: string }>(items: T[], c?: CustomiseConfig): T[] {
  const hidden = new Set(c?.hidden_entities ?? []);
  return hidden.size ? items.filter(i => !hidden.has(i.entity)) : items;
}

export type Edit =
  | { kind: 'roomOrder'; order: string[] }
  | { kind: 'overviewOrder'; order: CardKey[] }
  | { kind: 'roomName'; id: string; name?: string }
  | { kind: 'roomIcon'; id: string; icon?: string }
  | { kind: 'hide'; list: 'rooms' | 'overview' | 'entities'; id: string; hidden: boolean }
  | { kind: 'place'; card: ApplianceKey; room?: string }
  | { kind: 'lightsGrouping'; grouping?: 'room' }
  /** A card's size: `width` / `height` set it, `null` clears it, and leaving one out leaves it as it is. */
  | { kind: 'size'; card: CardKey; width?: number | null; height?: number | null }
  /** The whole free layout (every card's cells), or `null` to go back to the automatic one. */
  | { kind: 'layout'; boxes: Layout<CardKey> | null };

function prune(v: any): any {
  if (Array.isArray(v)) return v;
  if (!isObj(v)) return v;
  const out: Record<string, any> = {};
  for (const [k, x] of Object.entries(v)) {
    const p = prune(x);
    if (!(Array.isArray(p) ? p.length === 0 : isObj(p) && Object.keys(p).length === 0)) out[k] = p;
  }
  return out;
}

function setOrClear(map: Record<string, string> | undefined, id: string, value?: string): Record<string, string> {
  const m = { ...(map ?? {}) };
  if (value) m[id] = value; else delete m[id];
  return m;
}

function toggle<T>(list: T[] | undefined, id: T, on: boolean): T[] {
  const l = list ?? [];
  return on ? (l.includes(id) ? l : [...l, id]) : l.filter(x => x !== id);
}

// Returns a new card config with the edits applied. Never mutates `card` or unrelated settings.
export function applyEdits(card: Record<string, any>, edits: Edit[]): Record<string, any> {
  const c: CustomiseConfig = structuredClone(card.customise ?? {});
  const placement: Record<string, string> = { ...(card.placement ?? {}) };
  const out: Record<string, any> = { ...card };
  for (const e of edits) {
    if (e.kind === 'roomOrder') c.rooms = { ...c.rooms, order: [...e.order] };
    else if (e.kind === 'overviewOrder') c.overview = { ...c.overview, order: [...e.order] };
    else if (e.kind === 'roomName') c.rooms = { ...c.rooms, names: setOrClear(c.rooms?.names, e.id, e.name) };
    else if (e.kind === 'roomIcon') c.rooms = { ...c.rooms, icons: setOrClear(c.rooms?.icons, e.id, e.icon) };
    else if (e.kind === 'hide') {
      if (e.list === 'rooms') c.rooms = { ...c.rooms, hidden: toggle(c.rooms?.hidden, e.id, e.hidden) };
      else if (e.list === 'overview') c.overview = { ...c.overview, hidden: toggle(c.overview?.hidden, e.id as CardKey, e.hidden) };
      else c.hidden_entities = toggle(c.hidden_entities, e.id, e.hidden);
    } else if (e.kind === 'lightsGrouping') {
      if (e.grouping === 'room') out.lights_grouping = 'room';
      else delete out.lights_grouping;
    } else if (e.kind === 'size') {
      const sizes = { ...c.overview?.sizes };
      const size: CardSize = { ...sizes[e.card] };
      for (const key of ['width', 'height'] as const) {
        if (e[key] === null) delete size[key];
        else if (e[key] !== undefined) size[key] = e[key];
      }
      if (size.width !== undefined || size.height !== undefined) sizes[e.card] = size; else delete sizes[e.card];
      c.overview = { ...c.overview, sizes };
    } else if (e.kind === 'layout') {
      const overview = { ...c.overview };
      if (e.boxes) overview.layout = layoutEntries(e.boxes); else delete overview.layout;
      c.overview = overview;
    } else if (e.room) placement[e.card] = e.room;
    else delete placement[e.card];
  }
  out.customise = prune(c);
  out.placement = prune(placement);
  if (!Object.keys(out.customise).length) delete out.customise;
  if (!Object.keys(out.placement).length) delete out.placement;
  return out;
}

export type CardPath = (string | number)[];

export function findCards(dashboard: any, type = 'custom:flatwhite-home-card'): CardPath[] {
  const found: CardPath[] = [];
  const walk = (node: any, path: CardPath) => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, [...path, i]));
    if (!isObj(node)) return;
    if (node.type === type) return void found.push(path);
    // Every key, not just views / sections / cards / card: wrappers keep cards anywhere (state-switch `states`,
    // tabbed-card `tabs[].card`, popups' `content`), and a card missed here would let Done save into the wrong one.
    for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
  };
  walk(dashboard, []);
  return found;
}

export function replaceAt(dashboard: any, path: CardPath, card: any): any {
  if (!path.length) return card;
  const [head, ...rest] = path;
  const copy: any = Array.isArray(dashboard) ? [...dashboard] : { ...dashboard };
  copy[head] = replaceAt(dashboard[head], rest, card);
  return copy;
}

const YAML_RESERVED = /^(true|false|yes|no|on|off|null|~|y|n)$/i;
function yamlScalar(s: string): string {
  const plain = s !== '' && !YAML_RESERVED.test(s) && !/^[\s\-?:,\[\]{}#&*!|>'"%@`]/.test(s) && !/(: |:$| #)/.test(s) && !/\s$/.test(s) && !/^[-+]?(\d|\.\d)/.test(s);
  return plain ? s : JSON.stringify(s);
}

function yamlLines(v: any, indent: string): string[] {
  if (Array.isArray(v)) return v.map(x => `${indent}- ${yamlScalar(String(x))}`);
  return Object.entries(v).flatMap(([k, x]) =>
    isObj(x) || Array.isArray(x) ? [`${indent}${k}:`, ...yamlLines(x, indent + '  ')] : [`${indent}${k}: ${typeof x === 'number' ? String(x) : yamlScalar(String(x))}`]);
}

// The edited settings as YAML text, for pasting into the card's YAML.
export function customiseYaml(card: Record<string, any>, edits: Edit[] = []): string {
  const lines: string[] = [];
  if (card.lights_grouping !== undefined) lines.push(`lights_grouping: ${yamlScalar(String(card.lights_grouping))}`);
  else if (edits.some(e => e.kind === 'lightsGrouping')) lines.push('lights_grouping: null');
  for (const key of ['customise', 'placement']) if (card[key] !== undefined) lines.push(`${key}:`, ...yamlLines(card[key], '  '));
  return lines.join('\n') + (lines.length ? '\n' : '');
}
