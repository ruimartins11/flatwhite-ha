import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
afterEach(() => document.body.replaceChildren());

const { FlatwhiteVacuumCard } = await import('../src/vacuum');
const { FlatwhiteHomeCard } = await import('../src/home');
const { FlatwhiteTeslaCard } = await import('../src/tesla');
const { bindVacuum, cleanCall, currentRooms, fill, mapRooms, parseFloorPlans, parseRooms, readVacuum } = await import('../src/vacuum-entities');
// Only what these tests build: the home card creates the cards it shows with `new`.
customElements.define('flatwhite-vacuum-card', FlatwhiteVacuumCard);
customElements.define('flatwhite-tesla-card', FlatwhiteTeslaCard);
customElements.define('flatwhite-home-card', FlatwhiteHomeCard);

const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes });
const settle = () => new Promise(r => setTimeout(r, 0));

/** A Roborock set up through Home Assistant's own integration: the map is an image entity, rooms come from a service. */
function roborock(over: { services?: any; platform?: string } = {}) {
  const rows: [string, string, Record<string, unknown>, string?][] = [
    ['vacuum.roborock_s7', 'docked', { fan_speed: 'balanced', fan_speed_list: ['off', 'quiet', 'balanced', 'turbo', 'max'], friendly_name: 'Roborock S7' }],
    ['sensor.roborock_s7_battery', '84', { device_class: 'battery', unit_of_measurement: '%' }],
    ['sensor.roborock_s7_current_room', 'Kitchen', {}, 'current_room'],
    ['sensor.roborock_s7_cleaning_area', '12.5', { unit_of_measurement: 'm²' }, 'cleaning_area'],
    ['sensor.roborock_s7_cleaning_time', '600', { unit_of_measurement: 's' }, 'cleaning_time'],
    ['sensor.roborock_s7_vacuum_error', 'none', {}, 'vacuum_error'],
    ['select.roborock_s7_mop_intensity', 'medium', { options: ['off', 'low', 'medium', 'high'] }, 'mop_intensity'],
    ['select.roborock_s7_mop_mode', 'standard', { options: ['standard', 'deep', 'deep_plus'] }, 'mop_mode'],
    ['select.roborock_s7_selected_map', 'Upstairs', { options: ['Downstairs', 'Upstairs'] }, 'selected_map'],
    ['image.roborock_s7_downstairs', '2026-12-09T10:00:00+00:00', { friendly_name: 'Roborock S7 Downstairs', entity_picture: '/api/image_proxy/image.roborock_s7_downstairs?token=a' }],
    ['image.roborock_s7_upstairs', '2026-12-10T10:00:00+00:00', { friendly_name: 'Roborock S7 Upstairs', entity_picture: '/api/image_proxy/image.roborock_s7_upstairs?token=b' }],
  ];
  const calls: unknown[][] = [];
  const asked: any[] = [];
  const maps = [{ flag: 0, name: 'Downstairs', rooms: { 16: 'Kitchen', 17: 'Living room' } }, { flag: 1, name: 'Upstairs', rooms: { 20: 'Bedroom', 21: 'Office' } }];
  const hass: any = {
    states: Object.fromEntries(rows.map(([id, state, attrs]) => [id, ent(id, state, attrs)])),
    entities: Object.fromEntries(rows.map(([id, , , translation_key]) => [id, { entity_id: id, platform: over.platform ?? 'roborock', device_id: 'rr', translation_key }])),
    devices: { rr: { id: 'rr', name: 'Roborock S7' } }, areas: {}, floors: {},
    services: over.services ?? { roborock: { get_maps: {} } },
    connection: { connected: true }, locale: { language: 'en-IE' },
    callService: async (...args: unknown[]) => { calls.push(args); },
    callWS: async (msg: any) => { asked.push(msg); return { context: {}, response: { 'vacuum.roborock_s7': { maps } } }; },
  };
  return { hass, calls, asked };
}
const mount = (config: any, hass: any) => {
  const card = document.createElement('flatwhite-vacuum-card') as any;
  card.setConfig(config);
  document.body.append(card);
  card.hass = hass;
  return { card, root: card.shadowRoot as ShadowRoot };
};
const text = (root: ShadowRoot, sel: string) => root.querySelector(sel)?.textContent;
const settings = (root: ShadowRoot) => [...root.querySelectorAll<HTMLButtonElement>('.setting:not([hidden])')].map(b => `${b.querySelector('.setting-label')!.textContent}: ${b.querySelector('.setting-value')!.textContent}`);

describe('Finding a vacuum\'s entities', () => {
  test('a Roborock: the map is an image on its device, and the floor it is on wins', () => {
    const { hass } = roborock();
    const { ids, profile } = bindVacuum(hass, { entity: 'vacuum.roborock_s7' });
    expect(profile).toBe('roborock');
    expect(ids.map).toBe('image.roborock_s7_upstairs');
    expect(ids.battery).toBe('sensor.roborock_s7_battery');
    expect(ids.room).toBe('sensor.roborock_s7_current_room');
    expect(ids.area).toBe('sensor.roborock_s7_cleaning_area');
    expect(ids.error).toBe('sensor.roborock_s7_vacuum_error');
    expect(ids.water).toBe('select.roborock_s7_mop_intensity');
    expect(ids.route).toBe('select.roborock_s7_mop_mode');
    expect(ids.mode).toBeUndefined();
    expect(ids.suction).toBeUndefined();
  });
  test('the selected floor decides between maps, whichever drew last', () => {
    const { hass } = roborock();
    hass.states['select.roborock_s7_selected_map'] = ent('select.roborock_s7_selected_map', 'Downstairs');
    expect(bindVacuum(hass, { entity: 'vacuum.roborock_s7' }).ids.map).toBe('image.roborock_s7_downstairs');
  });
  test('entities found by translation key survive renaming and other languages', () => {
    const { hass } = roborock();
    const moved = (id: string, to: string) => { hass.states[to] = { ...hass.states[id], entity_id: to }; delete hass.states[id]; hass.entities[to] = { ...hass.entities[id], entity_id: to }; delete hass.entities[id]; };
    moved('sensor.roborock_s7_current_room', 'sensor.roborock_s7_aktueller_raum');
    expect(bindVacuum(hass, { entity: 'vacuum.roborock_s7' }).ids.room).toBe('sensor.roborock_s7_aktueller_raum');
  });
  test('what the YAML says wins, and none turns a part off', () => {
    const { hass } = roborock();
    const { ids } = bindVacuum(hass, { entity: 'vacuum.roborock_s7', map: 'image.roborock_s7_downstairs', entities: { battery: 'sensor.other_battery', error: '' } });
    expect(ids.map).toBe('image.roborock_s7_downstairs');
    expect(ids.battery).toBe('sensor.other_battery');
    expect(ids.error).toBe('');
  });
  test('the selected floor beats a map that merely has "map" in its name (an unnamed floor is "Map 0")', () => {
    const { hass } = roborock();
    const add = (id: string, state: string, friendly_name: string) => { hass.states[id] = ent(id, state, { friendly_name, entity_picture: `/api/image_proxy/${id}?token=z` }); hass.entities[id] = { entity_id: id, platform: 'roborock', device_id: 'rr' }; };
    add('image.roborock_s7_map_0', '2026-12-11T10:00:00+00:00', 'Roborock S7 Map 0');
    expect(bindVacuum(hass, { entity: 'vacuum.roborock_s7' }).ids.map).toBe('image.roborock_s7_upstairs');
    hass.states['select.roborock_s7_selected_map'] = ent('select.roborock_s7_selected_map', 'Map 0');
    expect(bindVacuum(hass, { entity: 'vacuum.roborock_s7' }).ids.map).toBe('image.roborock_s7_map_0');
  });
  test('without a registry the name convention still finds a Dreame, as it always did', () => {
    const states = { 'vacuum.robo': ent('vacuum.robo', 'docked'), 'camera.robo_map': ent('camera.robo_map', 'idle'), 'sensor.robo_battery_level': ent('sensor.robo_battery_level', '50') };
    const { ids, profile } = bindVacuum({ states } as any, { entity: 'vacuum.robo' });
    expect(profile).toBe('dreame');
    expect(ids.map).toBe('camera.robo_map');
    expect(ids.battery).toBe('sensor.robo_battery_level');
  });
});

describe('Cleaning chosen rooms', () => {
  test('each known integration has its own way, the YAML can replace it', () => {
    const { hass } = roborock();
    const config = { entity: 'vacuum.roborock_s7' };
    const bound = bindVacuum(hass, config);
    expect(cleanCall(config, bound, hass)).toEqual({ service: 'vacuum.send_command', data: { entity_id: '{entity_id}', command: 'app_segment_clean', params: [{ segments: '{rooms}' }] } });
    hass.services.roborock.vacuum_clean_segment = {};
    expect(cleanCall(config, bound, hass)?.service).toBe('roborock.vacuum_clean_segment');
    expect(cleanCall({ ...config, clean_rooms: { service: 'script.clean' } }, bound, hass)).toEqual({ service: 'script.clean' });
    const other = roborock({ platform: 'valetudo' });
    expect(cleanCall(config, bindVacuum(other.hass, config), other.hass)).toBeUndefined();
    const miio = roborock({ platform: 'xiaomi_miio' });
    expect(cleanCall(config, bindVacuum(miio.hass, config), miio.hass)).toEqual({ service: 'xiaomi_miio.vacuum_clean_segment', data: { entity_id: '{entity_id}', segments: '{rooms}' } });
  });
  test('{rooms} and {entity_id} are replaced wherever they stand alone', () => {
    expect(fill({ a: '{rooms}', b: [{ c: '{rooms}', d: 1 }], e: 'x {rooms}', f: '{entity_id}' }, { rooms: [1, 2], entity_id: 'vacuum.v' }))
      .toEqual({ a: [1, 2], b: [{ c: [1, 2], d: 1 }], e: 'x {rooms}', f: 'vacuum.v' });
  });
});

describe('Robot vacuum card with a Roborock', () => {
  test('shows its map, battery, status, settings and what it reports', () => {
    const { hass } = roborock();
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    expect(root.querySelector<HTMLImageElement>('.map img')!.src).toContain('/api/image_proxy/image.roborock_s7_upstairs?token=b&t=');
    expect((root.querySelector('.map-empty') as HTMLElement).hidden).toBe(true);
    expect(text(root, '.status')).toBe('Docked');
    expect(text(root, '.chip')).toBe('84%');
    // Suction is the vacuum's own fan speed; water and route are the selects it has.
    expect(settings(root)).toEqual(['Suction: Balanced', 'Water: Medium', 'Route: Standard']);
    // This vacuum has no cleaning-mode select, so there are no mode buttons to press.
    expect((root.querySelector('.modes') as HTMLElement).hidden).toBe(true);
    expect((root.querySelector('.issue') as HTMLElement).hidden).toBe(true);
  });
  test('while cleaning: the room, the area in its own unit, and the time converted to minutes', () => {
    const { hass } = roborock();
    hass.states['vacuum.roborock_s7'] = { ...hass.states['vacuum.roborock_s7'], state: 'cleaning' };
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    expect(text(root, '.status')).toBe('Cleaning · Kitchen');
    expect(text(root, '.progress')).toBe('12.5 m² · 10 min');
  });
  test('show_map: false takes the map away and loads nothing; what a clean has covered goes under the status', () => {
    const { hass } = roborock();
    hass.states['vacuum.roborock_s7'] = { ...hass.states['vacuum.roborock_s7'], state: 'cleaning' };
    const { card, root } = mount({ entity: 'vacuum.roborock_s7', show_map: false }, hass);
    expect((root.querySelector('.map') as HTMLElement).hidden).toBe(true);
    expect(root.querySelector('.vacuum')!.classList.contains('no-map')).toBe(true);
    expect(root.querySelector('.map img')!.getAttribute('src') || '').toBe('');
    expect(text(root, '.status')).toBe('Cleaning · Kitchen');
    expect(text(root, '.covered')).toBe('12.5 m² · 10 min');
    expect((root.querySelector('.covered') as HTMLElement).hidden).toBe(false);
    expect((root.querySelector('.progress') as HTMLElement).hidden).toBe(true);
    expect(card.getGridOptions().rows).toBe(3);
    // Left alone, the map is there with the chip on it, as before, and nothing is said twice.
    const shown = mount({ entity: 'vacuum.roborock_s7' }, hass);
    expect((shown.root.querySelector('.map') as HTMLElement).hidden).toBe(false);
    expect(shown.root.querySelector('.vacuum')!.classList.contains('no-map')).toBe(false);
    expect(text(shown.root, '.status')).toBe('Cleaning · Kitchen');
    expect((shown.root.querySelector('.covered') as HTMLElement).hidden).toBe(true);
    expect(text(shown.root, '.progress')).toBe('12.5 m² · 10 min');
    expect(shown.card.getGridOptions().rows).toBe(5);
  });
  test('a map switched off with none is gone, not an empty box, and show_map must be true or false', () => {
    const { hass } = roborock();
    const { root } = mount({ entity: 'vacuum.roborock_s7', entities: { map: 'none' } }, hass);
    expect((root.querySelector('.map') as HTMLElement).hidden).toBe(true);
    expect(() => readVacuum({ entity: 'vacuum.x', show_map: 'no' })).toThrow('vacuum.show_map must be true or false');
    expect(readVacuum({ entity: 'vacuum.x', show_map: false }).show_map).toBe(false);
    expect(readVacuum({ entity: 'vacuum.x', show_map: null }).show_map).toBeUndefined();
  });
  test('suction steps through the vacuum\'s fan speeds', async () => {
    const { hass, calls } = roborock();
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    root.querySelector<HTMLButtonElement>('.setting')!.click();
    await settle();
    expect(calls).toEqual([['vacuum', 'set_fan_speed', { entity_id: 'vacuum.roborock_s7', fan_speed: 'turbo' }]]);
  });
  test('water and route step their selects', async () => {
    const { hass, calls } = roborock();
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.setting')];
    buttons[1].click(); await settle();
    buttons[2].click(); await settle();
    expect(calls).toEqual([
      ['select', 'select_option', { entity_id: 'select.roborock_s7_mop_intensity', option: 'high' }],
      ['select', 'select_option', { entity_id: 'select.roborock_s7_mop_mode', option: 'deep' }],
    ]);
  });
  test('a Roborock\'s own cleaning-mode select (vacuum / mop / vac_and_mop) is the mode buttons', async () => {
    const { hass, calls } = roborock();
    const add = (id: string, state: string, attrs: Record<string, unknown>, translation_key: string) => { hass.states[id] = ent(id, state, attrs); hass.entities[id] = { entity_id: id, platform: 'roborock', device_id: 'rr', translation_key }; };
    add('select.roborock_s7_cleaning_mode', 'vac_and_mop', { options: ['vacuum', 'vac_and_mop', 'mop'] }, 'cleaning_mode');
    const { root, card } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    const shown = () => [...root.querySelectorAll<HTMLElement>('.mode')].filter(b => !b.hidden).map(b => `${b.textContent}${b.classList.contains('selected') ? '*' : ''}`);
    expect((root.querySelector('.modes') as HTMLElement).hidden).toBe(false);
    expect(shown()).toEqual(['Vacuum', 'Mop', 'Both*']);
    [...root.querySelectorAll<HTMLButtonElement>('.mode')].find(b => b.textContent === 'Mop')!.click();
    await settle();
    expect(calls).toEqual([['select', 'select_option', { entity_id: 'select.roborock_s7_cleaning_mode', option: 'mop' }]]);
    // Mopping only: no suction to set.
    hass.states['select.roborock_s7_cleaning_mode'] = ent('select.roborock_s7_cleaning_mode', 'mop', { options: ['vacuum', 'vac_and_mop', 'mop'] });
    card.hass = { ...hass };
    expect(shown()).toEqual(['Vacuum', 'Mop*', 'Both']);
    expect(settings(root)).toEqual(['Water: Medium', 'Route: Standard']);
  });
  test('a mode select with nothing this card knows leaves no empty bar', () => {
    const { hass } = roborock();
    hass.states['select.roborock_s7_cleaning_mode'] = ent('select.roborock_s7_cleaning_mode', 'smart_mode', { options: ['smart_mode', 'custom'] });
    hass.entities['select.roborock_s7_cleaning_mode'] = { entity_id: 'select.roborock_s7_cleaning_mode', platform: 'roborock', device_id: 'rr', translation_key: 'cleaning_mode' };
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    expect((root.querySelector('.modes') as HTMLElement).hidden).toBe(true);
  });
  test('rooms of the floor it is on arrive from the integration and are picked from a list', async () => {
    const { hass, calls, asked } = roborock();
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    await settle();
    expect(asked).toEqual([{ type: 'call_service', domain: 'roborock', service: 'get_maps', target: { entity_id: 'vacuum.roborock_s7' }, return_response: true }]);
    const chips = [...root.querySelectorAll<HTMLButtonElement>('.rooms .room')];
    expect(chips.map(c => c.textContent)).toEqual(['Bedroom', 'Office']);
    expect(text(root, '.hint')).toBe('Choose rooms to clean just those');
    chips[0].click(); chips[1].click();
    expect(text(root, '.primary')).toBe('Clean 2 rooms');
    expect(text(root, '.hint')).toBe('Bedroom, Office');
    (root.querySelector('.primary') as HTMLButtonElement).click();
    await settle();
    expect(calls).toEqual([['vacuum', 'send_command', { entity_id: 'vacuum.roborock_s7', command: 'app_segment_clean', params: [{ segments: [20, 21] }] }]]);
    // The choice is spent once the clean starts.
    expect(text(root, '.primary')).toBe('Clean all');
    expect(root.querySelectorAll('.room.selected').length).toBe(0);
    // Asking again within the same connection reuses what it knows.
    mount({ entity: 'vacuum.roborock_s7' }, hass);
    await settle();
    expect(asked.length).toBe(1);
  });
  test('the custom Roborock integration\'s own service is used when it has one', async () => {
    const { hass, calls } = roborock({ services: { roborock: { get_maps: {}, vacuum_clean_segment: {} } } });
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    await settle();
    root.querySelector<HTMLButtonElement>('.rooms .room')!.click();
    (root.querySelector('.primary') as HTMLButtonElement).click();
    await settle();
    expect(calls).toEqual([['roborock', 'vacuum_clean_segment', { entity_id: 'vacuum.roborock_s7', segments: [20] }]]);
  });
  test('rooms written in the YAML replace the integration\'s, and the service is theirs too', async () => {
    const { hass, calls, asked } = roborock();
    const { root } = mount({
      entity: 'vacuum.roborock_s7', name: 'Robo', map: 'image.roborock_s7_downstairs',
      rooms: [{ id: 16, name: 'Kitchen', icon: 'mdi:countertop-outline' }, { id: 'hall', name: 'Hall' }],
      clean_rooms: { service: 'script.clean_rooms', data: { rooms: '{rooms}', vacuum: '{entity_id}' } },
    }, hass);
    await settle();
    expect(asked).toEqual([]);
    expect(text(root, 'h2')).toBe('Robo');
    expect(root.querySelector<HTMLImageElement>('.map img')!.src).toContain('image.roborock_s7_downstairs');
    const chips = [...root.querySelectorAll<HTMLButtonElement>('.rooms .room')];
    expect(chips.map(c => c.textContent)).toEqual(['Kitchen', 'Hall']);
    expect(chips[0].querySelector('ha-icon')!.getAttribute('icon')).toBe('mdi:countertop-outline');
    chips[0].click(); chips[1].click();
    (root.querySelector('.primary') as HTMLButtonElement).click();
    await settle();
    expect(calls).toEqual([['script', 'clean_rooms', { rooms: [16, 'hall'], vacuum: 'vacuum.roborock_s7' }]]);
  });
  test('a failed lookup of rooms just means none are offered', async () => {
    const { hass } = roborock();
    hass.callWS = async () => { throw new Error('nope'); };
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    await settle();
    expect((root.querySelector('.rooms') as HTMLElement).hidden).toBe(true);
    expect(text(root, '.primary')).toBe('Clean all');
  });
  test('start, pause and dock are plain vacuum services', async () => {
    const { hass, calls } = roborock();
    const { root, card } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    (root.querySelector('.primary') as HTMLButtonElement).click(); await settle();
    hass.states['vacuum.roborock_s7'] = { ...hass.states['vacuum.roborock_s7'], state: 'cleaning' };
    card.hass = { ...hass };
    (root.querySelector('.primary') as HTMLButtonElement).click(); await settle();
    (root.querySelector('.secondary') as HTMLButtonElement).click(); await settle();
    expect(calls.map(c => `${c[0]}.${c[1]}`)).toEqual(['vacuum.start', 'vacuum.pause', 'vacuum.return_to_base']);
  });
});

describe('Many rooms: a list that folds away instead of stretching the card', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 16 + i, name: `Room ${i + 1}` }));
  const entity = 'vacuum.roborock_s7';
  const shown = (root: ShadowRoot) => !(root.querySelector('.rooms') as HTMLElement).hidden;
  test('up to six rooms stay listed under the map, more are folded behind a toggle', () => {
    const { hass } = roborock();
    const six = mount({ entity, rooms: many(6) }, hass).root;
    expect((six.querySelector('.rooms-open') as HTMLElement).hidden).toBe(true);
    expect(shown(six)).toBe(true);
    expect((six.querySelector('.hint') as HTMLElement).hidden).toBe(false);
    const seven = mount({ entity, rooms: many(7) }, hass).root;
    expect((seven.querySelector('.rooms-open') as HTMLElement).hidden).toBe(false);
    expect(shown(seven)).toBe(false);
    expect((seven.querySelector('.hint') as HTMLElement).hidden).toBe(true);
  });
  test('the toggle shows the rooms and, tapped again, hides them; what is picked stays picked, and says so', () => {
    const { hass } = roborock();
    const { root } = mount({ entity, rooms: many(10) }, hass);
    const toggle = root.querySelector('.rooms-open') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe(root.querySelector('.rooms')!.id);
    expect(text(root, '.rooms-open-text')).toBe('Choose rooms to clean');
    expect(shown(root)).toBe(false);
    toggle.click();
    expect(shown(root)).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.classList.contains('open')).toBe(true);
    const chips = [...root.querySelectorAll<HTMLButtonElement>('.rooms .room')];
    expect(chips.length).toBe(10);
    chips[1].click(); chips[8].click();
    expect(text(root, '.rooms-open-text')).toBe('Room 2, Room 9');
    expect(toggle.title).toBe('Room 2, Room 9');
    expect(shown(root)).toBe(true);
    toggle.click();
    expect(shown(root)).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.classList.contains('open')).toBe(false);
    // Folded away, the rooms are still the ones picked.
    expect(text(root, '.rooms-open-text')).toBe('Room 2, Room 9');
    expect(text(root, '.primary')).toBe('Clean 2 rooms');
    expect((root.querySelector('.clear') as HTMLElement).hidden).toBe(false);
  });
  test('Clear empties the choice, and cleaning works as before and folds the list away', async () => {
    const { hass, calls } = roborock();
    const { root } = mount({ entity, rooms: many(10) }, hass);
    (root.querySelector('.rooms-open') as HTMLButtonElement).click();
    const chips = [...root.querySelectorAll<HTMLButtonElement>('.rooms .room')];
    chips[1].click(); chips[8].click();
    (root.querySelector('.clear') as HTMLButtonElement).click();
    expect(text(root, '.rooms-open-text')).toBe('Choose rooms to clean');
    expect(shown(root)).toBe(true);
    chips[1].click(); chips[8].click();
    (root.querySelector('.primary') as HTMLButtonElement).click();
    await settle();
    expect(calls).toEqual([['vacuum', 'send_command', { entity_id: entity, command: 'app_segment_clean', params: [{ segments: [17, 24] }] }]]);
    // The choice is spent once the clean starts, and the list is folded again.
    expect(text(root, '.rooms-open-text')).toBe('Choose rooms to clean');
    expect(root.querySelectorAll('.room.selected').length).toBe(0);
    expect(shown(root)).toBe(false);
  });
  test('rooms_view chooses the way: list keeps a long list, menu folds even a short one; popup is the old name of menu', () => {
    const { hass } = roborock();
    const list = mount({ entity, rooms: many(12), rooms_view: 'list' }, hass).root;
    expect((list.querySelector('.rooms-open') as HTMLElement).hidden).toBe(true);
    expect(shown(list)).toBe(true);
    const menu = mount({ entity, rooms: many(2), rooms_view: 'menu' }, hass).root;
    expect((menu.querySelector('.rooms-open') as HTMLElement).hidden).toBe(false);
    expect(shown(menu)).toBe(false);
    expect(readVacuum({ entity, rooms_view: 'popup' }).rooms_view).toBe('menu');
    expect(readVacuum({ entity, rooms_view: 'menu' }).rooms_view).toBe('menu');
    expect(() => readVacuum({ entity, rooms_view: 'sideways' })).toThrow('vacuum.rooms_view must be auto, menu or list');
  });
  test('rooms can still be chosen while the robot cleans only to look: they are locked, and a short list is simply listed', () => {
    const { hass } = roborock();
    const { card, root } = mount({ entity, rooms: many(10) }, hass);
    const toggle = root.querySelector('.rooms-open') as HTMLButtonElement;
    toggle.click();
    card.hass = { ...hass, states: { ...hass.states, [entity]: ent(entity, 'cleaning', hass.states[entity].attributes) } };
    expect(toggle.disabled).toBe(false);
    expect([...root.querySelectorAll<HTMLButtonElement>('.rooms .room')].every(chip => chip.disabled)).toBe(true);
    card.hass = hass;
    card.setConfig({ entity, rooms: many(3) });
    expect((toggle as HTMLElement).hidden).toBe(true);
    expect(shown(root)).toBe(true);
  });
});

describe('Robot vacuum card with an integration it does not know', () => {
  const unknown = () => {
    const fixture = roborock({ platform: 'valetudo' });
    // Make it look like an integration with nothing Flatwhite recognises: no translation keys, no fan speeds.
    for (const e of Object.values(fixture.hass.entities) as any[]) delete e.translation_key;
    return fixture;
  };
  test('still shows what is on its device, and offers no rooms it cannot clean', async () => {
    const { hass } = unknown();
    const { root } = mount({ entity: 'vacuum.roborock_s7', rooms: [{ id: 1, name: 'Kitchen' }] }, hass);
    await settle();
    expect(root.querySelector<HTMLImageElement>('.map img')!.src).toContain('image.roborock_s7_upstairs');
    expect(text(root, '.chip')).toBe('84%');
    expect((root.querySelector('.rooms') as HTMLElement).hidden).toBe(true);
  });
  test('rooms listed as names and ids (Ecovacs) are no list of rooms, and no reason to fail', () => {
    expect(parseRooms({ kitchen: 1, bedroom: [3, 4] })).toEqual([]);
    expect(parseRooms({ 16: 'Kitchen' })).toEqual([]);
    expect(parseRooms("{'Map 1': [{'id': 1, 'name': 'Kitchen'}]}")).toEqual([{ id: 1, name: 'Kitchen', icon: undefined }]);
    const { hass } = unknown();
    hass.states['vacuum.roborock_s7'].attributes.rooms = { kitchen: 1, bedroom: [3, 4] };
    const { root } = mount({ entity: 'vacuum.roborock_s7' }, hass);
    expect(text(root, '.chip')).toBe('84%');
    expect((root.querySelector('.rooms') as HTMLElement).hidden).toBe(true);
  });
  test('with a service of its own, the YAML makes rooms usable, and gets exactly the data it wrote', async () => {
    const { hass, calls } = unknown();
    const { root } = mount({ entity: 'vacuum.roborock_s7', rooms: [{ id: 'a1', name: 'Kitchen' }], clean_rooms: { service: 'mqtt.publish', data: { topic: 'valetudo/robot/clean', payload: '{rooms}' } } }, hass);
    root.querySelector<HTMLButtonElement>('.rooms .room')!.click();
    (root.querySelector('.primary') as HTMLButtonElement).click();
    await settle();
    expect(calls).toEqual([['mqtt', 'publish', { topic: 'valetudo/robot/clean', payload: ['a1'] }]]);
  });
  test('a vacuum service in the YAML is about this vacuum, whether or not it says so', async () => {
    const { hass, calls } = unknown();
    const { root } = mount({ entity: 'vacuum.roborock_s7', rooms: [{ id: 3, name: 'Hall' }], clean_rooms: { service: 'vacuum.send_command', data: { command: 'clean', params: '{rooms}' } } }, hass);
    root.querySelector<HTMLButtonElement>('.rooms .room')!.click();
    (root.querySelector('.primary') as HTMLButtonElement).click();
    await settle();
    expect(calls).toEqual([['vacuum', 'send_command', { entity_id: 'vacuum.roborock_s7', command: 'clean', params: [3] }]]);
  });
  test('entities can be pointed anywhere, and a missing one just hides its part', () => {
    const { hass } = unknown();
    hass.states['sensor.somewhere_else'] = ent('sensor.somewhere_else', '33');
    const { root } = mount({ entity: 'vacuum.roborock_s7', entities: { battery: 'sensor.somewhere_else', water: '', route: 'select.not_there' } }, hass);
    expect(text(root, '.chip')).toBe('33%');
    expect(settings(root)).toEqual(['Suction: Balanced']);
  });
});

describe('Robot vacuum card with a Dreame: the map still carries the rooms', () => {
  const dreame = () => {
    const hass: any = {
      states: {
        'vacuum.mova': ent('vacuum.mova', 'docked', { rooms: "{'Map 1': [{'id': 1, 'name': 'Kitchen'}, {'id': 2, 'name': 'Hall'}]}" }),
        'camera.mova_map': ent('camera.mova_map', 'idle', {
          entity_picture: '/api/camera_proxy/camera.mova_map?token=x',
          calibration_points: [{ vacuum: { x: 0, y: 0 }, map: { x: 0, y: 0 } }, { vacuum: { x: 1000, y: 0 }, map: { x: 100, y: 0 } }, { vacuum: { x: 0, y: 1000 }, map: { x: 0, y: 100 } }],
          rooms: { 1: { room_id: 1, name: 'Kitchen', x: 100, y: 100, x0: 0, y0: 0, x1: 200, y1: 200 }, 2: { room_id: 2, name: 'Hall', x: 500, y: 500, x0: 300, y0: 300, x1: 700, y1: 700 } },
        }),
        'select.mova_cleaning_mode': ent('select.mova_cleaning_mode', 'sweeping', { options: ['sweeping', 'mopping'] }),
      },
      entities: { 'vacuum.mova': { platform: 'dreame_vacuum', device_id: 'd' }, 'camera.mova_map': { platform: 'dreame_vacuum', device_id: 'd' }, 'select.mova_cleaning_mode': { platform: 'dreame_vacuum', device_id: 'd' } },
      connection: { connected: true }, callService: async (...args: unknown[]) => { calls.push(args); },
    };
    const calls: unknown[][] = [];
    return { hass, calls };
  };
  test('without the map there are no pins on it, and the rooms are picked from the list instead', async () => {
    const { hass, calls } = dreame();
    const { root } = mount({ entity: 'vacuum.mova', show_map: false }, hass);
    expect((root.querySelector('.map') as HTMLElement).hidden).toBe(true);
    expect(root.querySelectorAll('.pin').length).toBe(0);
    const chips = [...root.querySelectorAll<HTMLButtonElement>('.rooms .room')];
    expect(chips.map(c => c.textContent)).toEqual(['Kitchen', 'Hall']);
    expect(text(root, '.hint')).toBe('Choose rooms to clean just those');
    chips[1].click();
    (root.querySelector('.primary') as HTMLButtonElement).click();
    await settle();
    expect(calls).toEqual([['dreame_vacuum', 'vacuum_clean_segment', { entity_id: 'vacuum.mova', segments: [2] }]]);
  });
  test('rooms are pins on the map, and cleaning uses the Dreame service', async () => {
    const { hass, calls } = dreame();
    const { root } = mount({ entity: 'vacuum.mova' }, hass);
    expect(root.querySelectorAll('.pin').length).toBe(2);
    expect((root.querySelector('.rooms') as HTMLElement).hidden).toBe(true);
    expect(text(root, '.hint')).toBe('Tap rooms on the map to clean just those');
    (root.querySelectorAll('.pin')[1] as HTMLButtonElement).click();
    expect(text(root, '.hint')).toBe('Hall');
    (root.querySelector('.primary') as HTMLButtonElement).click();
    await settle();
    expect(calls).toEqual([['dreame_vacuum', 'vacuum_clean_segment', { entity_id: 'vacuum.mova', segments: [2] }]]);
    // The mode buttons belong to this vacuum: it has the select.
    expect((root.querySelector('.modes') as HTMLElement).hidden).toBe(false);
    expect([...root.querySelectorAll<HTMLElement>('.mode')].filter(b => !b.hidden).length).toBe(2);
  });
  test('a tap on the map picks the room under it, whatever size the page is drawn at', () => {
    const { hass } = dreame();
    const { root } = mount({ entity: 'vacuum.mova' }, hass);
    const box = root.querySelector('.map') as HTMLElement;
    const img = root.querySelector('.map img') as HTMLImageElement;
    // A 100x100 picture in a box that is 200x200 in its own pixels.
    for (const [node, props] of [[img, { naturalWidth: 100, naturalHeight: 100 }], [box, { clientWidth: 200, clientHeight: 200, offsetWidth: 200 }]] as const) {
      for (const [name, value] of Object.entries(props)) Object.defineProperty(node, name, { value });
    }
    img.dispatchEvent(new Event('load'));
    const hall = root.querySelectorAll<HTMLElement>('.pin')[1];
    for (const scale of [1, 0.5, 1.5]) {
      // The screen draws the box at `scale`, with its corner at 50,40; a tap is where the room's pin is drawn.
      box.getBoundingClientRect = () => ({ left: 50, top: 40, width: 200 * scale, height: 200 * scale } as DOMRect);
      const tap = { bubbles: true, clientX: 50 + parseFloat(hall.style.left) * scale, clientY: 40 + parseFloat(hall.style.top) * scale };
      box.dispatchEvent(new MouseEvent('click', tap));
      expect(text(root, '.hint')).toBe('Hall');
      box.dispatchEvent(new MouseEvent('click', tap));
      expect(text(root, '.hint')).toBe('Tap rooms on the map to clean just those');
    }
  });
  test('other map entities report rooms the same way (xiaomi-style: keyed by id, centre optional)', () => {
    expect(mapRooms({ 16: { x0: 100, y0: 200, x1: 300, y1: 400, name: 'Kitchen' }, 17: { x0: 0, y0: 0 } })).toEqual([
      { id: 16, name: 'Kitchen', icon: 'mdi:floor-plan', x: 200, y: 300, x0: 100, x1: 300, y0: 200, y1: 400 },
    ]);
  });
});

describe('Reading the vacuum from YAML', () => {
  test('roborock.get_maps, with or without a target', () => {
    const response = { maps: [{ flag: 0, name: 'Home', rooms: { 16: 'Kitchen' } }] };
    expect(parseFloorPlans({ context: {}, response: { 'vacuum.v': response } }, 'vacuum.v')).toEqual([{ flag: 0, name: 'Home', rooms: [{ id: 16, name: 'Kitchen' }] }]);
    expect(parseFloorPlans(response, 'vacuum.v')[0].rooms[0].name).toBe('Kitchen');
    expect(parseFloorPlans(undefined, 'vacuum.v')).toEqual([]);
  });
  test('a floor nobody named is "Map <flag>", as the selected-map select calls it', () => {
    const plans = parseFloorPlans({ maps: [{ flag: 0, name: '', rooms: { 16: 'Kitchen' } }, { flag: 1, name: '', rooms: { 16: 'Study' } }] }, 'vacuum.v');
    expect(plans.map(p => p.name)).toEqual(['Map 0', 'Map 1']);
    expect(currentRooms(plans, 'Map 1').map(r => r.name)).toEqual(['Study']);
  });
  test('rooms are those of the selected floor; with several floors and no way to tell, none (their ids repeat)', () => {
    const plans = parseFloorPlans({ maps: [{ flag: 0, name: 'Down', rooms: { 16: 'Kitchen' } }, { flag: 1, name: 'Up', rooms: { 16: 'Study' } }] }, 'vacuum.v');
    expect(currentRooms(plans, 'up').map(r => r.name)).toEqual(['Study']);
    expect(currentRooms(plans, undefined)).toEqual([]);
    expect(currentRooms(plans, 'Attic')).toEqual([]);
    expect(currentRooms(plans.slice(0, 1), undefined).map(r => r.name)).toEqual(['Kitchen']);
  });
  test('mistakes say where they are', () => {
    expect(() => readVacuum({ entity: 'sensor.x' })).toThrow('vacuum.entity must be a vacuum entity');
    expect(() => readVacuum({ entity: 'vacuum.x', map: 'sensor.map' })).toThrow('vacuum.map must be an image or camera entity');
    expect(() => readVacuum({ entity: 'vacuum.x', entities: { batery: 'sensor.b' } })).toThrow('vacuum.entities.batery is not something this card can use');
    expect(() => readVacuum({ entity: 'vacuum.x', rooms: [{ name: 'Kitchen' }] })).toThrow('vacuum.rooms[0] needs an id and a name');
    expect(() => readVacuum({ entity: 'vacuum.x', clean_rooms: { service: 'clean' } })).toThrow('vacuum.clean_rooms.service must be a service');
    expect(() => readVacuum({ entity: 'vacuum.x', entities: { map: 'sensor.map' } }, '')).toThrow('entities.map must be an image or camera entity');
    expect(() => mount({ entity: 'light.x' }, {})).toThrow('entity must be a vacuum entity');
  });
});

describe('The vacuum in the dashboard card', () => {
  const home = (config: any, hass: any) => {
    const card = document.createElement('flatwhite-home-card') as any;
    card.setConfig(config);
    document.body.append(card);
    card.hass = hass;
    return card;
  };
  const sub = (card: any) => card.shadowRoot.querySelector('flatwhite-vacuum-card')?.shadowRoot as ShadowRoot | undefined;

  test('the vacuum is found by itself, with its map, when it has a device', async () => {
    const { hass } = roborock();
    const card = home({}, hass);
    await settle();
    expect(sub(card)!.querySelector<HTMLImageElement>('.map img')!.src).toContain('image.roborock_s7_upstairs');
  });
  test('vacuum: { … } is the same card with the YAML on top, and a plain entity id still works', async () => {
    const { hass } = roborock();
    const card = home({ vacuum: { entity: 'vacuum.roborock_s7', name: 'Hoover', map: 'image.roborock_s7_downstairs' } }, hass);
    expect(sub(card)!.querySelector('h2')!.textContent).toBe('Hoover');
    expect(sub(card)!.querySelector<HTMLImageElement>('.map img')!.src).toContain('image.roborock_s7_downstairs');
    const plain = home({ vacuum: 'vacuum.roborock_s7' }, hass);
    expect(sub(plain)!.querySelector('h2')!.textContent).toBe('Robot vacuum');
  });
  test('what is happening names the room the vacuum reports, wherever that sensor is', () => {
    const { hass } = roborock();
    hass.states['vacuum.roborock_s7'] = { ...hass.states['vacuum.roborock_s7'], state: 'cleaning' };
    const card = home({}, hass);
    const activity = card.shadowRoot.querySelector('[data-key=vac]');
    expect(activity.textContent).toContain('Vacuum cleaning');
    expect(activity.textContent).toContain('Kitchen');
  });
  test('a block can leave out which vacuum it is about and adjusts the one that was found', () => {
    const { hass } = roborock();
    const card = home({ vacuum: { name: 'Hoover', map: 'image.roborock_s7_downstairs' } }, hass);
    expect(sub(card)!.querySelector('h2')!.textContent).toBe('Hoover');
    expect(sub(card)!.querySelector<HTMLImageElement>('.map img')!.src).toContain('image.roborock_s7_downstairs');
    // With no vacuum to adjust there is no card, rather than an error.
    const none = home({ vacuum: { map: 'image.somewhere' } }, { ...hass, states: {}, entities: {} });
    expect(sub(none)).toBeUndefined();
  });
  test('mistakes in the YAML throw with their path', () => {
    const card = document.createElement('flatwhite-home-card') as any;
    expect(() => card.setConfig({ vacuum: { entity: 'vacuum.x', map: 'nope' } })).toThrow('vacuum.map must be an image or camera entity');
    expect(() => card.setConfig({ vacuum: { entity: 'light.x' } })).toThrow('vacuum.entity must be a vacuum entity');
  });
});
