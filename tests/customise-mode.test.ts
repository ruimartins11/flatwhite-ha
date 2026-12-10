import { describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { applyEdits, CARD_KEYS, customiseYaml, findCards, replaceAt, type Edit } from '../src/customise';
import { clearStoredEdits, CustomiseSession, customiseChrome, dashboardPath, editsKey, orderEdit, overviewMoveOrder, placementEdit, placementState, roomSheetEdits, saveCustomise, storedEdits, storeEdits } from '../src/customise-mode';
import { dropIndex, dropTarget, moveItem, pressIntent, type Rect } from '../src/drag';
import type { CustomiseView } from '../src/customise-mode';
import type { Hass } from '../src/types';

const HOME = 'custom:flatwhite-home-card';
const card = { type: HOME, discover: true, customise: { rooms: { hidden: ['garage'] } } };
const dashboard = (...cards: any[]) => ({ title: 'Home', views: [{ title: 'Main', cards: [{ type: 'markdown', content: 'hi' }, ...cards] }, { title: 'Other', cards: [] }] });
const edits: Edit[] = [{ kind: 'roomOrder', order: ['kitchen', 'living'] }, { kind: 'hide', list: 'overview', id: 'tv', hidden: true }];

type Call = Record<string, unknown>;
function fakeHass(opts: { config: any; dashboards?: any[]; save?: (msg: Call) => Promise<any> }) {
  const calls: Call[] = [];
  const hass = {
    states: {}, callService: async () => undefined,
    callWS: async (msg: Call) => {
      calls.push(msg);
      if (msg.type === 'lovelace/dashboards/list') return opts.dashboards ?? [];
      if (msg.type === 'lovelace/config') return structuredClone(opts.config);
      if (msg.type === 'lovelace/config/save') return opts.save ? opts.save(msg) : null;
      throw new Error('unexpected ' + msg.type);
    },
  } as unknown as Hass;
  return { hass, calls };
}

describe('dashboardPath', () => {
  test('first path segment; lovelace is the default dashboard', () => {
    expect(dashboardPath('/lovelace/0')).toBeNull();
    expect(dashboardPath('/lovelace')).toBeNull();
    expect(dashboardPath('/dashboard-home/overview')).toBe('dashboard-home');
  });
});

describe('CustomiseSession', () => {
  test('collects edits and previews them on a base config without mutating it', () => {
    const s = new CustomiseSession();
    for (const e of edits) s.add(e);
    expect(s.edits).toEqual(edits);
    const base = structuredClone(card);
    expect(s.preview(base)).toEqual(applyEdits(card, edits));
    expect(base).toEqual(card);
  });
});

describe('CustomiseSession discard confirmation', () => {
  test('a new edit takes back a pending "Discard changes?"', () => {
    const s = new CustomiseSession();
    s.add(edits[0]);
    s.confirmingDiscard = true;
    s.add(edits[1]);
    expect(s.confirmingDiscard).toBe(false);
  });
});

/** A sessionStorage stand-in; `broken` throws on every call, as storage does when it's blocked or full. */
function fakeStorage(broken = false) {
  const items = new Map<string, string>();
  const guard = () => { if (broken) throw new DOMException('blocked', 'SecurityError'); };
  return {
    items,
    getItem: (k: string) => { guard(); return items.get(k) ?? null; },
    setItem: (k: string, v: string) => { guard(); items.set(k, String(v)); },
    removeItem: (k: string) => { guard(); items.delete(k); },
  } as unknown as Storage & { items: Map<string, string> };
}

describe('stored edits (an open session survives the dashboard reloading)', () => {
  test('keyed by dashboard: every view of a dashboard shares a key; dashboards differ', () => {
    expect(editsKey('/home-dash/main')).toBe(editsKey('/home-dash/other'));
    expect(editsKey('/lovelace/0')).toBe(editsKey('/lovelace/home'));
    expect(editsKey('/home-dash/main')).not.toBe(editsKey('/lovelace/0'));
    expect(editsKey('/home-dash/main')).not.toBe(editsKey('/other-dash/main'));
  });
  test('stores and restores the edits', () => {
    const storage = fakeStorage();
    storeEdits(storage, editsKey('/home-dash/main'), edits);
    expect(storedEdits(storage, editsKey('/home-dash/main'))).toEqual(edits);
    expect(storedEdits(storage, editsKey('/other-dash/main'))).toEqual([]);
  });
  test('a card size, with its null for "back to the page\'s", comes back as it went', () => {
    const storage = fakeStorage();
    const sizes: Edit[] = [{ kind: 'size', card: 'vacuum', width: 6, height: null }, { kind: 'size', card: 'tesla', width: null, height: null }];
    storeEdits(storage, 'k', sizes);
    expect(storedEdits(storage, 'k')).toEqual(sizes);
  });
  test('a free layout, and the automatic one it can be put back to, come back as they went', () => {
    const storage = fakeStorage();
    const layouts: Edit[] = [{ kind: 'layout', boxes: { rooms: { x: 7, y: 1, w: 3, h: 2 } } }, { kind: 'layout', boxes: null }];
    storeEdits(storage, 'k', layouts);
    expect(storedEdits(storage, 'k')).toEqual(layouts);
  });
  test('no edits stores nothing and drops what was stored', () => {
    const storage = fakeStorage();
    const key = editsKey('/home-dash');
    storeEdits(storage, key, edits);
    storeEdits(storage, key, []);
    expect(storage.items.size).toBe(0);
  });
  test('clearing removes them', () => {
    const storage = fakeStorage();
    const key = editsKey('/home-dash');
    storeEdits(storage, key, edits);
    clearStoredEdits(storage, key);
    expect(storedEdits(storage, key)).toEqual([]);
    expect(storage.items.size).toBe(0);
  });
  test('anything that is not a list of edits restores as none', () => {
    const storage = fakeStorage();
    const key = editsKey('/home-dash');
    for (const junk of ['{', '42', '{"edits":5}', '[{"kind":"explode"}]', '[null]', JSON.stringify({ v: 1, edits: [{ kind: 'nope' }] })]) {
      storage.items.set(key, junk);
      expect(storedEdits(storage, key)).toEqual([]);
    }
  });
  test('storage that throws, or none at all, is ignored', () => {
    const broken = fakeStorage(true);
    expect(() => storeEdits(broken, 'k', edits)).not.toThrow();
    expect(() => clearStoredEdits(broken, 'k')).not.toThrow();
    expect(storedEdits(broken, 'k')).toEqual([]);
    expect(() => storeEdits(undefined, 'k', edits)).not.toThrow();
    expect(storedEdits(undefined, 'k')).toEqual([]);
  });
});

describe('saveCustomise', () => {
  test('ok: saves the fresh dashboard with only this card replaced by the edited card', async () => {
    const fresh = dashboard(card);
    const { hass, calls } = fakeHass({ config: fresh, dashboards: [{ url_path: 'home-dash', mode: 'storage' }] });
    const result = await saveCustomise(hass, edits, { pathname: '/home-dash/main' });
    expect(result).toEqual({ ok: true });
    const save = calls.find(c => c.type === 'lovelace/config/save')!;
    const [path] = findCards(fresh);
    expect(save.url_path).toBe('home-dash');
    expect(save.config).toEqual(replaceAt(fresh, path, applyEdits(card, edits)));
    expect(calls.map(c => c.type).slice(-2)).toEqual(['lovelace/config', 'lovelace/config/save']);
    expect(calls.find(c => c.type === 'lovelace/config')!.url_path).toBe('home-dash');
  });

  test('ok on the default dashboard uses url_path null', async () => {
    const { hass, calls } = fakeHass({ config: dashboard(card) });
    expect(await saveCustomise(hass, edits, { pathname: '/lovelace/0' })).toEqual({ ok: true });
    expect(calls.find(c => c.type === 'lovelace/config/save')!.url_path).toBeNull();
  });

  test('yaml-mode dashboard: does not save, returns the YAML for the found card', async () => {
    const { hass, calls } = fakeHass({ config: dashboard(card), dashboards: [{ url_path: 'home-dash', mode: 'yaml' }] });
    const result = await saveCustomise(hass, edits, { pathname: '/home-dash/main' });
    expect(result).toEqual({ ok: false, reason: 'yaml-mode', yaml: customiseYaml(applyEdits(card, edits)) });
    expect(calls.some(c => c.type === 'lovelace/config/save')).toBe(false);
  });

  test('default dashboard in YAML mode: a save error saying so becomes yaml-mode', async () => {
    const { hass } = fakeHass({ config: dashboard(card), save: async () => { throw { code: 'error', message: 'Dashboard is in YAML mode' }; } });
    const result = await saveCustomise(hass, edits, { pathname: '/lovelace/0' });
    expect(result).toEqual({ ok: false, reason: 'yaml-mode', yaml: customiseYaml(applyEdits(card, edits)) });
  });

  test('not-found: no Flatwhite card in the dashboard; YAML comes from the given card', async () => {
    const { hass, calls } = fakeHass({ config: dashboard(), dashboards: [{ url_path: 'home-dash', mode: 'storage' }] });
    const result = await saveCustomise(hass, edits, { pathname: '/home-dash', card });
    expect(result).toEqual({ ok: false, reason: 'not-found', yaml: customiseYaml(applyEdits(card, edits)) });
    expect(calls.some(c => c.type === 'lovelace/config/save')).toBe(false);
  });

  test('several: two Flatwhite cards', async () => {
    const { hass, calls } = fakeHass({ config: dashboard(card, { type: 'vertical-stack', cards: [card] }), dashboards: [{ url_path: 'home-dash', mode: 'storage' }] });
    const result = await saveCustomise(hass, edits, { pathname: '/home-dash', card });
    expect(result).toEqual({ ok: false, reason: 'several', yaml: customiseYaml(applyEdits(card, edits)) });
    expect(calls.some(c => c.type === 'lovelace/config/save')).toBe(false);
  });

  test('several: a second Flatwhite card under a key Flatwhite does not know (state-switch states)', async () => {
    const { hass, calls } = fakeHass({ config: dashboard(card, { type: 'custom:state-switch', states: { night: card } }), dashboards: [{ url_path: 'home-dash', mode: 'storage' }] });
    const result = await saveCustomise(hass, edits, { pathname: '/home-dash', card });
    expect(result).toEqual({ ok: false, reason: 'several', yaml: customiseYaml(applyEdits(card, edits)) });
    expect(calls.some(c => c.type === 'lovelace/config/save')).toBe(false);
  });

  test('error: callWS rejects', async () => {
    const { hass } = fakeHass({ config: dashboard(card), save: async () => { throw { code: 'unauthorized', message: 'Unauthorized' }; } });
    expect(await saveCustomise(hass, edits, { pathname: '/lovelace' })).toEqual({ ok: false, reason: 'error', message: 'Unauthorized' });
    const broken = { states: {}, callService: async () => undefined, callWS: async () => { throw new Error('Connection lost'); } } as unknown as Hass;
    expect(await saveCustomise(broken, edits, { pathname: '/home-dash' })).toEqual({ ok: false, reason: 'error', message: 'Connection lost' });
  });
});

const box = (left: number, top: number, width: number, height: number): Rect => ({ left, top, right: left + width, bottom: top + height });

describe('moveItem', () => {
  test('moves one item to a new index without mutating the list', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(list, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(list, 1, 1)).toEqual(list);
    expect(list).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('dropTarget and dropIndex', () => {
  // A row of pills of different widths: a [0,80], b [84,284], c [288,348].
  const row = [box(0, 0, 80, 44), box(84, 0, 200, 44), box(288, 0, 60, 44)];

  test('row: the nearest other item, and which half of it the pointer is over', () => {
    expect(dropTarget(row, 0, 120, 20)).toEqual({ target: 1, after: false });
    expect(dropTarget(row, 0, 250, 20)).toEqual({ target: 1, after: true });
    expect(dropTarget(row, 0, 500, 20)).toEqual({ target: 2, after: true });
    expect(dropTarget(row, 2, -40, 20)).toEqual({ target: 0, after: false });
    // Over its own slot the dragged item is skipped: the nearest other item wins.
    expect(dropTarget(row, 1, 150, 20)).toEqual({ target: 0, after: true });
  });

  test('row: only x decides when the pointer drifts above or below the bar', () => {
    const ids = ['a', 'b', 'c'];
    const land = (from: number, x: number, y: number) => {
      const hit = dropTarget(row, from, x, y, true)!;
      return moveItem(ids, from, dropIndex(from, hit.target, hit.after));
    };
    expect(dropTarget(row, 0, 500, -5, true)).toEqual({ target: 2, after: true });
    expect(land(0, 500, -5)).toEqual(['b', 'c', 'a']); // last slot from above
    expect(land(0, 500, 60)).toEqual(['b', 'c', 'a']); // last slot from below
    expect(land(2, -20, -5)).toEqual(['c', 'a', 'b']); // first slot from above
    expect(land(2, -20, 60)).toEqual(['c', 'a', 'b']); // first slot from below
    expect(land(0, 120, 60)).toEqual(ids); // left half of b, below: stays put
  });

  test('row: the new index of the dragged item', () => {
    expect(dropIndex(0, 1, false)).toBe(0); // before b: already there
    expect(dropIndex(0, 1, true)).toBe(1);
    expect(dropIndex(0, 2, true)).toBe(2);
    expect(dropIndex(0, 2, false)).toBe(1);
    expect(dropIndex(2, 0, false)).toBe(0);
    expect(dropIndex(2, 1, true)).toBe(2); // after b: already there
  });

  test('grid: rows wrap; above or below an item decides before or after', () => {
    // Two rows of two cards: 0 [0,0], 1 [210,0], 2 [0,160], 3 [210,160]; each 200 x 150.
    const grid = [box(0, 0, 200, 150), box(210, 0, 200, 150), box(0, 160, 200, 150), box(210, 160, 200, 150)];
    expect(dropTarget(grid, 0, 380, 250)).toEqual({ target: 3, after: true });
    expect(dropTarget(grid, 0, 20, 250)).toEqual({ target: 2, after: false });
    expect(dropTarget(grid, 3, 300, 20)).toEqual({ target: 1, after: false });
    expect(dropTarget(grid, 0, 300, 400)).toEqual({ target: 3, after: true }); // below the last row
    expect(dropTarget(grid, 3, 100, -30)).toEqual({ target: 0, after: false }); // above the first row
    const { target, after } = dropTarget(grid, 0, 380, 250)!;
    expect(moveItem(['a', 'b', 'c', 'd'], 0, dropIndex(0, target, after))).toEqual(['b', 'c', 'd', 'a']);
  });

  test('nothing else to drop on', () => {
    expect(dropTarget([box(0, 0, 10, 10)], 0, 5, 5)).toBeNull();
  });
});

describe('roomSheetEdits', () => {
  const area = { id: 'hallway', name: 'Hallway', icon: 'mdi:door' };
  const current = { id: 'hallway', name: 'Hallway', icon: 'mdi:door', hidden: false };

  test('no changes, no edits', () => {
    expect(roomSheetEdits(current, area, { ...current })).toEqual([]);
    expect(roomSheetEdits(current, area, { ...current, name: '  Hallway ' })).toEqual([]);
  });

  test('rename, re-icon and hide', () => {
    expect(roomSheetEdits(current, area, { ...current, name: ' Entrance ', icon: 'mdi:coat-rack', hidden: true })).toEqual([
      { kind: 'roomName', id: 'hallway', name: 'Entrance' },
      { kind: 'roomIcon', id: 'hallway', icon: 'mdi:coat-rack' },
      { kind: 'hide', list: 'rooms', id: 'hallway', hidden: true },
    ]);
  });

  test("clearing the name or icon, or setting the area's own, restores the area's", () => {
    const renamed = { ...current, name: 'Entrance', icon: 'mdi:coat-rack', hidden: true };
    expect(roomSheetEdits(renamed, area, { ...renamed, name: '', icon: '' })).toEqual([
      { kind: 'roomName', id: 'hallway' },
      { kind: 'roomIcon', id: 'hallway' },
    ]);
    expect(roomSheetEdits(renamed, area, { ...renamed, name: 'Hallway', hidden: false })).toEqual([
      { kind: 'roomName', id: 'hallway' },
      { kind: 'hide', list: 'rooms', id: 'hallway', hidden: false },
    ]);
  });
});

describe('pressIntent', () => {
  test('mouse and pen: a drag once the pointer travels 6 px', () => {
    expect(pressIntent('mouse', 5, false)).toBe('wait');
    expect(pressIntent('mouse', 6, false)).toBe('drag');
    expect(pressIntent('pen', 12, false)).toBe('drag');
  });

  test('touch: a hold arms the drag; moving first is a scroll', () => {
    expect(pressIntent('touch', 0, false)).toBe('wait');
    expect(pressIntent('touch', 7, false)).toBe('wait');
    expect(pressIntent('touch', 8, false)).toBe('scroll');
    expect(pressIntent('touch', 30, false)).toBe('scroll');
    expect(pressIntent('touch', 3, true)).toBe('drag');
  });
});

describe('overviewMoveOrder', () => {
  const full = ['weather', 'rooms', 'media', 'coffee', 'tv', 'lights', 'dishwasher', 'tesla', 'vacuum', 'printer', 'network', 'energy'] as const;
  test('puts the shown cards in their new order, in the slots they held, and keeps absent cards where they were', () => {
    expect(overviewMoveOrder([...full], ['lights', 'weather', 'media'])).toEqual(
      ['lights', 'rooms', 'weather', 'coffee', 'tv', 'media', 'dishwasher', 'tesla', 'vacuum', 'printer', 'network', 'energy']);
  });
  test('an unchanged order gives back the same sequence', () => {
    expect(overviewMoveOrder([...full], ['weather', 'tv', 'energy'])).toEqual([...full]);
  });
});

describe('placementState', () => {
  const rooms = ['kitchen', 'studio', 'garage'];
  test('shows the placement when set, else where Flatwhite found it', () => {
    expect(placementState('garage', 'studio', rooms)).toEqual({ value: 'garage', found: 'studio' });
    expect(placementState(undefined, 'studio', rooms)).toEqual({ value: 'studio', found: 'studio' });
    expect(placementState('none', 'studio', rooms)).toEqual({ value: 'none', found: 'studio' });
  });
  test('a room with no page (unknown id or empty) counts as Overview only', () => {
    expect(placementState(undefined, 'living_room', rooms)).toEqual({ value: 'none', found: 'none' });
    expect(placementState(undefined, '', rooms)).toEqual({ value: 'none', found: 'none' });
    expect(placementState('attic', 'studio', rooms)).toEqual({ value: 'none', found: 'studio' });
  });
});

describe('placementEdit', () => {
  test('a different room or Overview only is written', () => {
    expect(placementEdit('printer', 'garage', 'studio')).toEqual({ kind: 'place', card: 'printer', room: 'garage' });
    expect(placementEdit('printer', 'none', 'studio')).toEqual({ kind: 'place', card: 'printer', room: 'none' });
  });
  test('choosing where Flatwhite found it clears the entry', () => {
    expect(placementEdit('printer', 'studio', 'studio')).toEqual({ kind: 'place', card: 'printer' });
    expect(placementEdit('energy', 'none', 'none')).toEqual({ kind: 'place', card: 'energy' });
  });
});

describe('orderEdit', () => {
  const natural = ['living_room', 'kitchen', 'bedroom'];
  test('a changed order is written', () => {
    expect(orderEdit('roomOrder', ['kitchen', 'living_room', 'bedroom'], natural)).toEqual({ kind: 'roomOrder', order: ['kitchen', 'living_room', 'bedroom'] });
  });
  test('rooms put back in their natural order leave no customise behind', () => {
    const base = { type: HOME, discover: true };
    const e = [orderEdit('roomOrder', ['kitchen', 'living_room', 'bedroom'], natural), orderEdit('roomOrder', [...natural], natural)];
    expect(e[1]).toEqual({ kind: 'roomOrder', order: [] });
    expect(applyEdits(base, e)).toEqual(base);
  });
  test('the overview put back in the order it always had leaves no customise behind', () => {
    const base = { type: HOME };
    const natural = ['weather', 'rooms', 'media', 'coffee', 'tv', 'lights', 'network', 'climate', 'covers', 'dishwasher', 'tesla', 'vacuum', 'printer', 'camera', 'energy'] as const;
    expect(orderEdit('overviewOrder', [...natural], CARD_KEYS)).toEqual({ kind: 'overviewOrder', order: [] });
    expect(applyEdits({ ...base, customise: { overview: { order: ['energy'] } } }, [orderEdit('overviewOrder', [...natural], CARD_KEYS)])).toEqual(base);
  });
  test('the overview put back in its default order leaves no customise behind', () => {
    const base = { type: HOME };
    const moved = overviewMoveOrder([...CARD_KEYS], ['rooms', 'weather']);
    const e = [orderEdit('overviewOrder', moved, CARD_KEYS), orderEdit('overviewOrder', overviewMoveOrder(moved, ['weather', 'rooms']), CARD_KEYS)];
    expect(e[1]).toEqual({ kind: 'overviewOrder', order: [] });
    expect(applyEdits(base, e)).toEqual(base);
  });
  test('the default order clears an order saved earlier, keeping the rest of customise', () => {
    const base = { type: HOME, customise: { rooms: { order: ['kitchen', 'living_room'], hidden: ['garage'] } } };
    expect(applyEdits(base, [orderEdit('roomOrder', [...natural], natural)])).toEqual({ type: HOME, customise: { rooms: { hidden: ['garage'] } } });
  });
});


describe('lights grouping in Customise', () => {
  test('persists grouping edits across a dashboard reload and previews both choices', () => {
    const session = new CustomiseSession();
    const storage = fakeStorage();
    session.add({ kind: 'lightsGrouping', grouping: 'room' });
    storeEdits(storage, 'grouping', session.edits);
    const restored = new CustomiseSession();
    restored.edits = storedEdits(storage, 'grouping');
    expect(restored.preview(card).lights_grouping).toBe('room');
    restored.add({ kind: 'lightsGrouping' });
    expect(restored.preview(card)).not.toHaveProperty('lights_grouping');
  });

  test('saves grouping into the fresh card without changing other settings', async () => {
    const fresh = { ...card, lights: [{ entity: 'light.desk' }] };
    const { hass, calls } = fakeHass({ config: dashboard(fresh) });
    await saveCustomise(hass, [{ kind: 'lightsGrouping', grouping: 'room' }], { pathname: '/lovelace/0' });
    const saved = calls.find(c => c.type === 'lovelace/config/save')!.config as any;
    expect(saved.views[0].cards[1]).toEqual({ ...fresh, lights_grouping: 'room' });
  });

  test('turning grouping off in a YAML dashboard provides an explicit replacement', async () => {
    const { hass } = fakeHass({ config: dashboard({ ...card, lights_grouping: 'room' }), dashboards: [{ url_path: 'home-dash', mode: 'yaml' }] });
    const result = await saveCustomise(hass, [{ kind: 'lightsGrouping' }], { pathname: '/home-dash/main' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.yaml).toContain('lights_grouping: null');
  });

  test('the labeled checkbox emits only the grouping edit and restores its checked state', () => {
    GlobalRegistrator.register({ url: 'http://localhost/' });
    try {
      const page = document.createElement('div');
      const main = document.createElement('main');
      main.innerHTML = '<div class="bento"><section data-card="lights"></section></div>';
      page.append(main);
      document.body.append(page);
      const received: Edit[][] = [];
      const view: CustomiseView = {
        session: new CustomiseSession(), cancel() {}, done() {}, dismissFallback() {},
        rooms: [], areaRooms: [], hiddenRooms: [], overviewOrder: [...CARD_KEYS], overviewHidden: [], hiddenEntities: [],
        lightsGrouping: 'room', placement: () => ({ value: 'none', found: 'none' }),
        edit: edits => { received.push(edits); },
      };
      customiseChrome(page, main, view);
      const input = page.querySelector<HTMLInputElement>('.lights-grouping')!;
      expect(input.checked).toBe(true);
      expect(input.closest('label')!.textContent).toBe('Group lights by room');
      expect(input.closest('[data-no-drag]')).not.toBeNull();
      input.click();
      expect(received).toEqual([[{ kind: 'lightsGrouping' }]]);
      input.click();
      expect(received[1]).toEqual([{ kind: 'lightsGrouping', grouping: 'room' }]);
      page.remove();
    } finally { GlobalRegistrator.unregister(); }
  });
});

describe('Width and Height in Customise', () => {
  type Opts = { width?: number; natural?: number; sizes?: CustomiseView['sizes']; layout?: CustomiseView['layout'] };
  /** One card on a page, as Customise sees it: 405 wide on a 1256 grid, as tall as its row (431) unless let shrink to `natural`. */
  function withCard({ width = 405, natural = 200, sizes, layout }: Opts, run: (t: { card: HTMLElement; edits: [Edit[], string | undefined][]; root: HTMLElement; pill: () => HTMLElement; view: CustomiseView }) => void) {
    GlobalRegistrator.register({ url: 'http://localhost/' });
    try {
      const page = document.createElement('div');
      const main = document.createElement('main');
      main.innerHTML = '<div class="bento"><section data-card="rooms"></section></div>';
      page.append(main);
      document.body.append(page);
      const card = main.querySelector<HTMLElement>('[data-card="rooms"]')!;
      Object.defineProperty(main.querySelector('.bento'), 'clientWidth', { value: 1256 });
      Object.defineProperty(card, 'offsetWidth', { value: width });
      Object.defineProperty(card, 'offsetHeight', { get: () => (card.style.alignSelf === 'start' && card.style.height === 'auto' ? natural : 431) });
      const edits: [Edit[], string | undefined][] = [];
      const view: CustomiseView = {
        session: new CustomiseSession(), cancel() {}, done() {}, dismissFallback() {},
        rooms: [], areaRooms: [], hiddenRooms: [], overviewOrder: [...CARD_KEYS], overviewHidden: [], hiddenEntities: [], sizes, layout,
        placement: () => ({ value: 'none', found: 'none' }), edit: (e, focus) => { edits.push([e, focus]); },
      };
      customiseChrome(page, main, view);
      run({ card, edits, root: page, pill: () => page.querySelector<HTMLElement>('.card-size')!, view });
      page.remove();
    } finally { GlobalRegistrator.unregister(); }
  }
  const button = (root: HTMLElement, name: string) => root.querySelector<HTMLButtonElement>(`.${name}`)!;
  const focus = (cls: string) => `.card-edit[data-id="rooms"] .${cls}`;

  test('a card with no size of its own shows what the page gives it, and steps from that', () => {
    withCard({}, ({ root, edits, pill }) => {
      expect([...pill().querySelectorAll('.size-value')].map(v => v.textContent)).toEqual(['⅓', 'Auto']);
      expect(pill().closest('[data-no-drag]')).toBe(pill());
      expect(root.querySelector('.size-reset')).toBeNull();
      button(root, 'size-wider').click();
      button(root, 'size-narrower').click();
      expect(edits).toEqual([
        [[{ kind: 'size', card: 'rooms', width: 6 }], focus('size-wider')],
        [[{ kind: 'size', card: 'rooms', width: 3 }], focus('size-narrower')],
      ]);
    });
  });

  test('a card with a size shows it, and Reset gives the card back to the page', () => {
    withCard({ sizes: { rooms: { width: 8, height: 520 } } }, ({ root, edits, pill }) => {
      expect([...pill().querySelectorAll('.size-value')].map(v => v.textContent)).toEqual(['⅔', '520 px']);
      expect([...pill().querySelectorAll('.size-value.custom')].length).toBe(2);
      button(root, 'size-wider').click();
      button(root, 'size-reset').click();
      expect(edits[0][0]).toEqual([{ kind: 'size', card: 'rooms', width: 9 }]);
      expect(edits[1]).toEqual([[{ kind: 'size', card: 'rooms', width: null, height: null }], focus('size-narrower')]);
    });
  });

  test('a quarter is the narrowest and the whole row the widest', () => {
    withCard({ sizes: { rooms: { width: 3 } } }, ({ root }) => {
      expect(button(root, 'size-narrower').disabled).toBe(true);
      expect(button(root, 'size-wider').disabled).toBe(false);
    });
    withCard({ sizes: { rooms: { width: 12 } } }, ({ root }) => {
      expect(button(root, 'size-wider').disabled).toBe(true);
      expect(button(root, 'size-narrower').disabled).toBe(false);
    });
  });

  test('height steps from how tall the card is now, and it can shrink to its content, no further', () => {
    withCard({ natural: 200 }, ({ root, card, edits }) => {
      button(root, 'size-taller').click();
      button(root, 'size-shorter').click();
      expect(edits).toEqual([
        [[{ kind: 'size', card: 'rooms', height: 470 }], focus('size-taller')],
        [[{ kind: 'size', card: 'rooms', height: 390 }], focus('size-shorter')],
      ]);
      // Measuring what the content needs leaves the card as it was.
      expect([card.style.minHeight, card.style.height, card.style.alignSelf]).toEqual(['', '', '']);
    });
    withCard({ natural: 431 }, ({ root, edits }) => {
      button(root, 'size-shorter').click();
      expect(edits).toEqual([]);
      expect(button(root, 'size-shorter').disabled).toBe(true);
    });
    withCard({ natural: 425 }, ({ root, edits }) => {
      button(root, 'size-shorter').click();
      expect(edits[0][0]).toEqual([{ kind: 'size', card: 'rooms', height: 430 }]);
    });
  });

  test('a card at the tallest cannot be made taller', () => {
    withCard({ sizes: { rooms: { height: 1600 } } }, ({ root }) => {
      expect(button(root, 'size-taller').disabled).toBe(true);
    });
  });

  describe('with a free layout', () => {
    const layout = { rooms: { x: 7, y: 1, w: 3, h: 1 } };
    test("the cards can't be dragged into another order there, and have no order buttons: the board places them", () => {
      withCard({ layout }, ({ root }) => {
        const cover = root.querySelector('.card-edit')!;
        expect(cover.classList.contains('placed')).toBe(true);
        expect(cover.getAttribute('title')).toBeNull();
        expect(root.querySelector('.card-grip')).toBeNull();
        expect(root.querySelector('.card-move')).toBeNull();
        expect(root.querySelector('.card-eye')).not.toBeNull();
      });
      withCard({}, ({ root }) => {
        expect(root.querySelector('.card-edit')!.classList.contains('placed')).toBe(false);
        expect(root.querySelector('.card-grip')).not.toBeNull();
        expect(root.querySelectorAll('.card-move').length).toBe(2);
        expect(root.querySelector('.size-more-rows')).toBeNull();
      });
    });

    test("Width and Rows are the card's cells, and what they lie over moves down", () => {
      withCard({ layout: { ...layout, media: { x: 10, y: 1, w: 3, h: 1 } } }, ({ root, edits, pill }) => {
        expect([...pill().querySelectorAll('.size-value')].map(v => v.textContent)).toEqual(['¼', '1 row', 'Auto']);
        button(root, 'size-more-rows').click();
        button(root, 'size-wider').click();
        expect(edits[0]).toEqual([[{ kind: 'layout', boxes: { rooms: { x: 7, y: 1, w: 3, h: 2 }, media: { x: 10, y: 1, w: 3, h: 1 } } }], focus('size-more-rows')]);
        // A step wider (4 columns) is over the card beside it, which is pushed down.
        expect(edits[1]).toEqual([[{ kind: 'layout', boxes: { rooms: { x: 7, y: 1, w: 4, h: 1 }, media: { x: 10, y: 2, w: 3, h: 1 } } }], focus('size-wider')]);
        expect(button(root, 'size-fewer-rows').disabled).toBe(true);
      });
      withCard({ layout: { rooms: { x: 7, y: 1, w: 3, h: 12 } } }, ({ root }) => {
        expect(button(root, 'size-more-rows').disabled).toBe(true);
        expect(button(root, 'size-fewer-rows').disabled).toBe(false);
      });
    });

    test('Height is still a least height in pixels, and Reset there is of the height only', () => {
      withCard({ layout, sizes: { rooms: { width: 8, height: 520 } } }, ({ root, edits, pill }) => {
        expect([...pill().querySelectorAll('.size-value')].map(v => v.textContent)).toEqual(['¼', '1 row', '520 px']);
        button(root, 'size-taller').click();
        button(root, 'size-reset').click();
        // A step is from how tall the card is drawn now (431 here), as without a layout.
        expect(edits[0][0]).toEqual([{ kind: 'size', card: 'rooms', height: 470 }]);
        expect(edits[1][0]).toEqual([{ kind: 'size', card: 'rooms', height: null }]);
        expect(button(root, 'size-reset').getAttribute('aria-label')).toBe('Reset Rooms height');
      });
      // A width that only the automatic layout uses is not something there is to reset.
      withCard({ layout, sizes: { rooms: { width: 8 } } }, ({ root }) => {
        expect(root.querySelector('.size-reset')).toBeNull();
      });
    });
  });

  describe('the layout board', () => {
    test('opens from the bar, shows the cards as the page lays them out, and is kept while the page is rebuilt', () => {
      withCard({}, ({ root, view }) => {
        expect(root.querySelector('.board-scrim')).toBeNull();
        root.querySelector<HTMLButtonElement>('.customise-bar .layout')!.click();
        const scrim = root.querySelector('.board-scrim')!;
        expect(scrim.hasAttribute('data-edit-chrome')).toBe(true);
        expect([...scrim.querySelectorAll('.board-name')].map(n => n.textContent)).toEqual(['Rooms']);
        expect(view.session.board).toEqual({});
        // A second tap on Layout doesn't stack another board.
        root.querySelector<HTMLButtonElement>('.customise-bar .layout')!.click();
        expect(root.querySelectorAll('.board-scrim').length).toBe(1);
        // The page is rebuilt (a change was made): the board is made again, with the card that was picked.
        scrim.querySelector<HTMLElement>('.board-card')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(view.session.board).toEqual({ selected: 'rooms' });
        scrim.querySelector<HTMLButtonElement>('.primary')!.click();
        expect(root.querySelector('.board-scrim')).toBeNull();
        expect(view.session.board).toBeUndefined();
      });
    });

    test('saves a change as the whole layout, and one that is already free as it is, with the new card under the others', () => {
      withCard({ layout: { rooms: { x: 7, y: 1, w: 3, h: 1 } } }, ({ root, edits }) => {
        root.querySelector<HTMLButtonElement>('.customise-bar .layout')!.click();
        const scrim = root.querySelector('.board-scrim')!;
        expect(scrim.querySelector<HTMLElement>('.board-card')!.style.gridColumn).toBe('7 / span 3');
        scrim.querySelector<HTMLElement>('.board-card')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        scrim.querySelector<HTMLButtonElement>('.board-tools .rows-more')!.click();
        expect(edits).toEqual([[[{ kind: 'layout', boxes: { rooms: { x: 7, y: 1, w: 3, h: 2 } } }], '.board-tools .rows-more']]);
      });
    });
  });
});
