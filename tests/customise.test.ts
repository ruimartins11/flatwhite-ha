import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CARD_KEYS, applyEdits, customiseRooms, customiseYaml, findCards, isDefaultOverviewOrder, layoutEntries, overviewHidden, overviewOrder, readLayout, readSizes, replaceAt, stepHeight, stepWidth, widthLabel, withoutHidden, type CardKey, type Room } from '../src/customise';

const room = (id: string): Room => ({ id, name: id.toUpperCase(), icon: 'mdi:home' });
const abc = [room('a'), room('b'), room('c')];
const ids = (rs: Room[]) => rs.map(r => r.id);

describe('customiseRooms', () => {
  test('orders, renames and re-icons', () => {
    const { all } = customiseRooms(abc, { rooms: { order: ['c', 'a'], names: { a: 'A2' }, icons: { b: 'mdi:x' } } });
    expect(ids(all)).toEqual(['c', 'a', 'b']);
    expect(all.find(r => r.id === 'a')!.name).toBe('A2');
    expect(all.find(r => r.id === 'b')!.icon).toBe('mdi:x');
  });
  test('new rooms follow at the end', () => {
    const { all } = customiseRooms([...abc, room('d')], { rooms: { order: ['b', 'a'] } });
    expect(ids(all)).toEqual(['b', 'a', 'c', 'd']);
  });
  test('unknown ids are ignored', () => {
    const { all } = customiseRooms(abc, { rooms: { order: ['zzz', 'b'], hidden: ['zzz'], names: { zzz: 'Z' } } });
    expect(ids(all)).toEqual(['b', 'a', 'c']);
    expect(all.some(r => r.name === 'Z')).toBe(false);
  });
  test('hidden rooms leave visible but stay in all', () => {
    const { all, visible } = customiseRooms(abc, { rooms: { hidden: ['b'] } });
    expect(ids(visible)).toEqual(['a', 'c']);
    expect(ids(all)).toEqual(['a', 'b', 'c']);
  });
  test('no customise = unchanged', () => {
    const { all, visible } = customiseRooms(abc);
    expect(all).toEqual(abc);
    expect(visible).toEqual(abc);
  });
});

describe('overviewOrder', () => {
  test('listed keys first, the rest in default order', () => {
    const o = overviewOrder({ overview: { order: ['energy', 'weather'] } });
    expect(o.energy).toBe(0);
    expect(o.weather).toBe(1);
    const rest = CARD_KEYS.filter(k => k !== 'energy' && k !== 'weather');
    rest.forEach((k, i) => expect(o[k]).toBe(i + 2));
  });
  test('no customise = CARD_KEYS order', () => {
    const o = overviewOrder();
    CARD_KEYS.forEach((k, i) => expect(o[k]).toBe(i));
  });
});

describe('default overview order', () => {
  test('is the order the overview always had: lights then network, vacuum then printer', () => {
    expect(CARD_KEYS).toEqual(['weather', 'rooms', 'media', 'coffee', 'tv', 'lights', 'network', 'climate', 'covers', 'dishwasher', 'tesla', 'vacuum', 'printer', 'camera', 'energy']);
  });
  test("matches home.css's `.bento > … { order }` rules, ties broken by the order home.ts appends the cards", () => {
    const css = readFileSync(new URL('../src/home.css', import.meta.url), 'utf8');
    const selector: Record<CardKey, string> = {
      weather: 'flatwhite-weather-card', rooms: '.rooms-card', coffee: 'flatwhite-coffee-card', media: '.media-card', lights: '.lights-section', climate: '.climate-section', covers: '.covers-section', tv: 'flatwhite-tv-card',
      dishwasher: 'flatwhite-dishwasher-card', tesla: 'flatwhite-tesla-card', vacuum: 'flatwhite-vacuum-card', printer: 'flatwhite-printer-card', network: 'flatwhite-network-card', energy: 'flatwhite-energy-card', camera: 'flatwhite-camera-card',
    };
    const appended: CardKey[] = ['weather', 'rooms', 'coffee', 'media', 'lights', 'climate', 'covers', 'tv', 'dishwasher', 'tesla', 'vacuum', 'printer', 'network', 'camera', 'energy'];
    const rank = (k: CardKey) => {
      const m = css.match(new RegExp(`(?:^|[\\s}])\\.bento > ${selector[k].replace('.', '\\.')} \\{ order: (\\d+)`, 'm'));
      expect(m).not.toBeNull();
      return Number(m![1]);
    };
    const css_order = [...appended].sort((a, b) => rank(a) - rank(b) || appended.indexOf(a) - appended.indexOf(b));
    expect(CARD_KEYS).toEqual(css_order);
  });
});

describe('isDefaultOverviewOrder', () => {
  test('no customise, no order or an empty one is the default', () => {
    expect(isDefaultOverviewOrder()).toBe(true);
    expect(isDefaultOverviewOrder({ overview: { hidden: ['tv'] } })).toBe(true);
    expect(isDefaultOverviewOrder({ overview: { order: [] } })).toBe(true);
  });
  test('an order that comes out the same as the default is the default', () => {
    expect(isDefaultOverviewOrder({ overview: { order: [...CARD_KEYS] } })).toBe(true);
    expect(isDefaultOverviewOrder({ overview: { order: ['weather', 'rooms'] } })).toBe(true);
  });
  test('any other order is not', () => {
    expect(isDefaultOverviewOrder({ overview: { order: ['energy'] } })).toBe(false);
    expect(isDefaultOverviewOrder({ overview: { order: ['weather', 'rooms', 'media', 'coffee', 'tv', 'lights', 'dishwasher', 'network'] } })).toBe(false);
  });
});

test('overviewHidden', () => {
  expect([...overviewHidden({ overview: { hidden: ['tesla'] } })]).toEqual(['tesla']);
  expect(overviewHidden().size).toBe(0);
});

test('withoutHidden', () => {
  const lights = [{ entity: 'x' }, { entity: 'y' }];
  expect(withoutHidden(lights, { hidden_entities: ['y'] })).toEqual([{ entity: 'x' }]);
  expect(withoutHidden(lights)).toEqual(lights);
});

const T = 'custom:flatwhite-home-card';

describe('applyEdits', () => {
  test('groups lights and restores the default without retaining an override', () => {
    const base = { type: T, lights: [{ entity: 'light.desk' }], placement: { printer: 'office' } };
    const grouped = applyEdits(base, [{ kind: 'lightsGrouping', grouping: 'room' }]);
    expect(grouped.lights_grouping).toBe('room');
    expect(base).not.toHaveProperty('lights_grouping');
    expect(applyEdits(grouped, [{ kind: 'lightsGrouping' }])).toEqual(base);
    expect(applyEdits(grouped, [{ kind: 'roomName', id: 'office', name: 'Study' }]).lights_grouping).toBe('room');
  });
  test('sets orders and names', () => {
    const out = applyEdits({ type: T, name: 'X' }, [{ kind: 'roomOrder', order: ['b', 'a'] }, { kind: 'roomName', id: 'a', name: 'A2' }]);
    expect(out.customise.rooms.order).toEqual(['b', 'a']);
    expect(out.customise.rooms.names.a).toBe('A2');
    expect(out.name).toBe('X');
  });
  test('does not mutate its input', () => {
    const card = { type: T, customise: { rooms: { hidden: ['g'] } } };
    const copy = structuredClone(card);
    applyEdits(card, [{ kind: 'hide', list: 'rooms', id: 's', hidden: true }]);
    expect(card).toEqual(copy);
  });
  test('hide and unhide', () => {
    const hidden = applyEdits({ type: T }, [{ kind: 'hide', list: 'rooms', id: 'storage', hidden: true }]);
    expect(hidden.customise.rooms.hidden).toEqual(['storage']);
    const back = applyEdits(hidden, [{ kind: 'hide', list: 'rooms', id: 'storage', hidden: false }]);
    expect(back.customise).toBeUndefined();
  });
  test('hide maps overview and entities lists, and is idempotent', () => {
    const out = applyEdits({ type: T }, [
      { kind: 'hide', list: 'overview', id: 'tesla', hidden: true },
      { kind: 'hide', list: 'entities', id: 'light.x', hidden: true },
      { kind: 'hide', list: 'entities', id: 'light.x', hidden: true },
      { kind: 'hide', list: 'entities', id: 'light.nope', hidden: false },
    ]);
    expect(out.customise).toEqual({ overview: { hidden: ['tesla'] }, hidden_entities: ['light.x'] });
  });
  test('empty name or icon clears it', () => {
    const out = applyEdits({ type: T, customise: { rooms: { names: { a: 'A' }, icons: { a: 'mdi:x' } } } }, [{ kind: 'roomName', id: 'a', name: '' }, { kind: 'roomIcon', id: 'a' }]);
    expect(out.customise).toBeUndefined();
  });
  test('place and clear', () => {
    const out = applyEdits({ type: T, placement: { dishwasher: 'kitchen' } }, [
      { kind: 'place', card: 'tesla', room: 'garage' },
      { kind: 'place', card: 'printer', room: 'none' },
      { kind: 'place', card: 'tesla' },
    ]);
    expect(out.placement).toEqual({ dishwasher: 'kitchen', printer: 'none' });
  });
  test('removes empty placement', () => {
    const out = applyEdits({ type: T, placement: { tesla: 'garage' } }, [{ kind: 'place', card: 'tesla' }]);
    expect(out.placement).toBeUndefined();
  });
  test('does not touch exclude, rooms, lights', () => {
    const card = { type: T, exclude: ['light.x'], rooms: [{ id: 'a', name: 'A' }], lights: [{ entity: 'light.y' }] };
    const out = applyEdits(card, [{ kind: 'roomOrder', order: ['a'] }, { kind: 'hide', list: 'entities', id: 'light.y', hidden: true }, { kind: 'place', card: 'tesla', room: 'a' }]);
    expect(out.exclude).toEqual(card.exclude);
    expect(out.rooms).toEqual(card.rooms);
    expect(out.lights).toEqual(card.lights);
  });
  test('applies onto a fresh config', () => {
    const out = applyEdits({ type: T, customise: { rooms: { hidden: ['garage'] } } }, [{ kind: 'hide', list: 'rooms', id: 'storage', hidden: true }]);
    expect(out.customise.rooms.hidden).toEqual(['garage', 'storage']);
  });
  test('overviewOrder edit', () => {
    expect(applyEdits({ type: T }, [{ kind: 'overviewOrder', order: ['energy', 'tv'] }]).customise.overview.order).toEqual(['energy', 'tv']);
  });
});

describe('findCards and replaceAt', () => {
  const dash = () => ({
    title: 'D',
    views: [
      { title: 'one', panel: true, cards: [{ type: T, name: 'top' }] },
      { title: 'two', sections: [{ cards: [{ type: 'vertical-stack', cards: [{ type: 'markdown' }, { type: T, name: 'nested' }] }] }] },
      { title: 'three', cards: [{ type: 'conditional', card: { type: T, name: 'cond' } }] },
    ],
  });
  test('finds the card inside sections, stacks and conditionals', () => {
    expect(findCards(dash())).toEqual([['views', 0, 'cards', 0], ['views', 1, 'sections', 0, 'cards', 0, 'cards', 1], ['views', 2, 'cards', 0, 'card']]);
  });
  test('finds a card under any key, so a second Flatwhite card anywhere counts', () => {
    const d = {
      views: [
        { cards: [{ type: T }] },
        { cards: [{ type: 'custom:state-switch', states: { day: { type: T } } }] },
        { cards: [{ type: 'custom:tabbed-card', tabs: [{ card: { type: T } }] }] },
        { cards: [{ type: 'custom:popup', content: { type: 'vertical-stack', cards: [{ type: T }] } }] },
      ],
    };
    expect(findCards(d)).toEqual([
      ['views', 0, 'cards', 0],
      ['views', 1, 'cards', 0, 'states', 'day'],
      ['views', 2, 'cards', 0, 'tabs', 0, 'card'],
      ['views', 3, 'cards', 0, 'content', 'cards', 0],
    ]);
    for (const path of findCards(d)) expect(replaceAt(d, path, { type: T, name: 'x' })).not.toEqual(d);
  });
  test('replaceAt changes only the target', () => {
    const d = dash();
    const out = replaceAt(d, ['views', 1, 'sections', 0, 'cards', 0, 'cards', 1], { type: T, name: 'new' });
    expect(out.views[1].sections[0].cards[0].cards[1].name).toBe('new');
    expect(out.views[0]).toEqual(dash().views[0]);
    expect(out.views[2]).toEqual(dash().views[2]);
    expect(d).toEqual(dash());
  });
});

describe('customiseYaml', () => {
  test('emits customise and placement', () => {
    const y = customiseYaml({ type: T, customise: { rooms: { order: ['a'] } }, placement: { printer: 'none' } });
    expect(y).toContain('customise:');
    expect(y).toContain('order:');
    expect(y).toContain('- a');
    expect(y).toContain('printer: none');
    expect(y).not.toContain('type:');
  });
  test('includes grouping and explicitly clears it in a YAML fallback', () => {
    expect(customiseYaml({ lights_grouping: 'room' })).toBe('lights_grouping: room\n');
    expect(customiseYaml({}, [{ kind: 'lightsGrouping' }])).toBe('lights_grouping: null\n');
    expect(customiseYaml({})).toBe('');
  });
  test('quotes strings that need it', () => {
    const y = customiseYaml({ customise: { rooms: { names: { a: 'Mum: Dad', b: '#hash', c: 'yes' } } } });
    expect(y).toContain('a: "Mum: Dad"');
    expect(y).toContain('b: "#hash"');
    expect(y).toContain('c: "yes"');
  });
  test('sizes are numbers, not text', () => {
    const y = customiseYaml({ customise: { overview: { sizes: { vacuum: { width: 6, height: 480 } } } } });
    expect(y).toBe('customise:\n  overview:\n    sizes:\n      vacuum:\n        width: 6\n        height: 480\n');
  });
});

describe('Card sizes', () => {
  const sized = (edits: Parameters<typeof applyEdits>[1], base: Record<string, any> = { type: T }) => applyEdits(base, edits);
  test('a width and a height are set one at a time, and the other is left as it is', () => {
    const wide = sized([{ kind: 'size', card: 'vacuum', width: 6 }]);
    expect(wide.customise).toEqual({ overview: { sizes: { vacuum: { width: 6 } } } });
    const tall = sized([{ kind: 'size', card: 'vacuum', height: 480 }], wide);
    expect(tall.customise.overview.sizes.vacuum).toEqual({ width: 6, height: 480 });
    expect(sized([{ kind: 'size', card: 'vacuum', width: 8 }], tall).customise.overview.sizes.vacuum).toEqual({ width: 8, height: 480 });
  });
  test('null clears one, and a card left with nothing leaves no trace', () => {
    const both = sized([{ kind: 'size', card: 'tesla', width: 4, height: 400 }, { kind: 'size', card: 'vacuum', width: 6 }]);
    expect(sized([{ kind: 'size', card: 'tesla', height: null }], both).customise.overview.sizes).toEqual({ tesla: { width: 4 }, vacuum: { width: 6 } });
    expect(sized([{ kind: 'size', card: 'tesla', width: null, height: null }], both).customise.overview.sizes).toEqual({ vacuum: { width: 6 } });
    const reset = sized([{ kind: 'size', card: 'vacuum', width: null }], sized([{ kind: 'size', card: 'vacuum', width: 6 }]));
    expect(reset).toEqual({ type: T });
  });
  test('sits beside the order and the hidden cards, and does not touch the input', () => {
    const base = { type: T, customise: { overview: { order: ['energy'], hidden: ['tesla'] } } };
    const copy = structuredClone(base);
    const out = sized([{ kind: 'size', card: 'energy', width: 12 }], base);
    expect(out.customise.overview).toEqual({ order: ['energy'], hidden: ['tesla'], sizes: { energy: { width: 12 } } });
    expect(base).toEqual(copy);
  });

  test('the YAML is read into widths and heights', () => {
    expect(readSizes(undefined)).toEqual({});
    expect(readSizes({ vacuum: { width: 6, height: 480.4 }, tesla: { width: '4' }, energy: { height: '600' }, camera: {} })).toEqual({ vacuum: { width: 6, height: 480 }, tesla: { width: 4 }, energy: { height: 600 } });
  });
  test('anything else is reported with its path', () => {
    expect(() => readSizes('wide')).toThrow('customise.overview.sizes must list cards');
    expect(() => readSizes({ vaccum: { width: 6 } })).toThrow('customise.overview.sizes.vaccum is not an overview card (weather, rooms');
    expect(() => readSizes({ vacuum: 6 })).toThrow('customise.overview.sizes.vacuum must have a width, a height or both');
    expect(() => readSizes({ vacuum: { depth: 3 } })).toThrow('customise.overview.sizes.vacuum.depth is not a size (width or height)');
    for (const width of [2, 13, 4.5, 'wide', true]) expect(() => readSizes({ vacuum: { width } })).toThrow('customise.overview.sizes.vacuum.width must be a whole number of columns, from 3 to 12');
    for (const height of [159, 1601, NaN]) expect(() => readSizes({ vacuum: { height } })).toThrow('customise.overview.sizes.vacuum.height must be a number of pixels, from 160 to 1600');
    expect(() => readSizes({ vacuum: { height: 'tall' } }, 'x')).toThrow('x.vacuum.height must be a number of pixels');
  });

  test('width steps through a quarter, a third, a half, two thirds, three quarters and the row', () => {
    expect([3, 4, 6, 8, 9, 12].map(w => stepWidth(w, 1))).toEqual([4, 6, 8, 9, 12, 12]);
    expect([3, 4, 6, 8, 9, 12].map(w => stepWidth(w, -1))).toEqual([3, 3, 4, 6, 8, 9]);
    expect([stepWidth(5, 1), stepWidth(5, -1), stepWidth(10, 1), stepWidth(10, -1)]).toEqual([6, 4, 12, 9]);
    expect([3, 4, 6, 8, 9, 12, 5].map(widthLabel)).toEqual(['¼', '⅓', '½', '⅔', '¾', 'Full', '5/12']);
  });
  test('height steps by about forty pixels, in tens, within its limits and never under the floor', () => {
    expect(stepHeight(431, 1)).toBe(470);
    expect(stepHeight(431, -1)).toBe(390);
    expect(stepHeight(431, -1, 420)).toBe(420);
    expect(stepHeight(431, -1, 425)).toBe(430);
    expect(stepHeight(170, -1)).toBe(160);
    expect(stepHeight(1590, 1)).toBe(1600);
    expect(stepHeight(1600, 1)).toBe(1600);
  });
});

describe('Free layout in the config', () => {
  const yaml = {
    weather: { column: 1, row: 1, width: 6 }, rooms: { column: 7, row: 1, width: 3, rows: 2 }, vacuum: { column: 10, row: 1, width: 3 },
    media: { column: 1, row: 2, width: 3 }, tesla: { column: 4, row: 2, width: 3 },
  };
  const boxes = () => readLayout(yaml);

  test('the YAML is read into boxes of cells, a width of 4 and one row being the usual', () => {
    expect(boxes()).toEqual({
      weather: { x: 1, y: 1, w: 6, h: 1 }, rooms: { x: 7, y: 1, w: 3, h: 2 }, vacuum: { x: 10, y: 1, w: 3, h: 1 },
      media: { x: 1, y: 2, w: 3, h: 1 }, tesla: { x: 4, y: 2, w: 3, h: 1 },
    });
    expect(readLayout(undefined)).toEqual({});
    expect(readLayout({ lights: { column: '1', row: '3', width: '12' } })).toEqual({ lights: { x: 1, y: 3, w: 12, h: 1 } });
    expect(readLayout({ tv: { column: 9, row: 2 } })).toEqual({ tv: { x: 9, y: 2, w: 4, h: 1 } });
  });
  test('anything else is reported with its path', () => {
    expect(() => readLayout('free')).toThrow('customise.overview.layout must list cards, each with a column and a row');
    expect(() => readLayout({ vaccum: { column: 1, row: 1 } })).toThrow('customise.overview.layout.vaccum is not an overview card (weather, rooms');
    expect(() => readLayout({ vacuum: 3 })).toThrow('customise.overview.layout.vacuum must have a column and a row');
    expect(() => readLayout({ vacuum: { column: 1, row: 1, depth: 2 } })).toThrow('customise.overview.layout.vacuum.depth is not part of a layout (column, row, width or rows)');
    expect(() => readLayout({ vacuum: { row: 1 } })).toThrow('customise.overview.layout.vacuum needs a column');
    expect(() => readLayout({ vacuum: { column: 1 } })).toThrow('customise.overview.layout.vacuum needs a row');
    for (const column of [0, 13, 2.5, 'left']) expect(() => readLayout({ vacuum: { column, row: 1 } })).toThrow('customise.overview.layout.vacuum.column must be a whole number from 1 to 12');
    for (const width of [2, 13, 'wide']) expect(() => readLayout({ vacuum: { column: 1, row: 1, width } })).toThrow('customise.overview.layout.vacuum.width must be a whole number from 3 to 12');
    for (const rows of [0, 13]) expect(() => readLayout({ vacuum: { column: 1, row: 1, rows } })).toThrow('customise.overview.layout.vacuum.rows must be a whole number from 1 to 12');
    expect(() => readLayout({ vacuum: { column: 1, row: 51 } })).toThrow('customise.overview.layout.vacuum.row must be a whole number from 1 to 50');
    expect(() => readLayout({ vacuum: { column: 10, row: 1, width: 4 } }, 'x')).toThrow('x.vacuum runs off the page: a width of 4 from column 10 needs 13 columns and the page has 12');
  });

  test('is saved in the card order, with a width always and rows only when there is more than one', () => {
    expect(layoutEntries({ tesla: { x: 4, y: 2, w: 3, h: 1 }, weather: { x: 1, y: 1, w: 6, h: 1 }, rooms: { x: 7, y: 1, w: 3, h: 2 } })).toEqual({
      weather: { column: 1, row: 1, width: 6 }, rooms: { column: 7, row: 1, width: 3, rows: 2 }, tesla: { column: 4, row: 2, width: 3 },
    });
    expect(Object.keys(layoutEntries(boxes()))).toEqual(['weather', 'rooms', 'media', 'tesla', 'vacuum']);
    expect(layoutEntries(readLayout(layoutEntries(boxes())))).toEqual(layoutEntries(boxes()));
  });
  test('a layout edit sets the layout; null goes back to the automatic one, leaving the rest of customise', () => {
    const base = { type: T, customise: { overview: { order: ['energy'], sizes: { vacuum: { height: 400 } } }, rooms: { hidden: ['garage'] } } };
    const free = applyEdits(base, [{ kind: 'layout', boxes: boxes() }]);
    expect(free.customise.overview.layout).toEqual(layoutEntries(boxes()));
    expect(free.customise.overview.order).toEqual(['energy']);
    expect(free.customise.overview.sizes).toEqual({ vacuum: { height: 400 } });
    expect(free.customise.rooms).toEqual({ hidden: ['garage'] });
    expect(base.customise.overview).not.toHaveProperty('layout');
    expect(applyEdits(free, [{ kind: 'layout', boxes: null }])).toEqual(base);
    expect(applyEdits({ type: T }, [{ kind: 'layout', boxes: null }])).toEqual({ type: T });
    // A later layout replaces the earlier one as a whole.
    expect(applyEdits(free, [{ kind: 'layout', boxes: { media: { x: 1, y: 1, w: 4, h: 1 } } }]).customise.overview.layout).toEqual({ media: { column: 1, row: 1, width: 4 } });
  });
  test('the YAML a fallback shows has its numbers as numbers', () => {
    const y = customiseYaml(applyEdits({ type: T }, [{ kind: 'layout', boxes: { rooms: { x: 7, y: 1, w: 3, h: 2 } } }]));
    expect(y).toBe('customise:\n  overview:\n    layout:\n      rooms:\n        column: 7\n        row: 1\n        width: 3\n        rows: 2\n');
  });
});
