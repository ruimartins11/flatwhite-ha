import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
afterEach(() => document.body.replaceChildren());

const { FlatwhiteHomeCard } = await import('../src/home');
const { FlatwhiteTeslaCard, carGlance, carIds, chargeState, drivetrainOf } = await import('../src/tesla');
const { readCars, resolveCars } = await import('../src/car-config');
const { discover } = await import('../src/discover');
// Only what these tests build: the home card creates the car card with `new`, so both must be defined.
customElements.define('flatwhite-tesla-card', FlatwhiteTeslaCard);
customElements.define('flatwhite-home-card', FlatwhiteHomeCard);

const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes });
const settle = () => new Promise(r => setTimeout(r, 0));

/** A car from a make Flatwhite has never heard of: every entity is mapped by hand. */
const MAP = {
  level: 'sensor.ix1_battery', range: 'sensor.ix1_range', limit: 'number.ix1_target_soc', charging: 'sensor.ix1_charging_status',
  plugged: 'binary_sensor.ix1_plugged', power: 'sensor.ix1_charging_power', lock: 'lock.ix1_doors', climate: 'switch.ix1_climate',
  charge: 'switch.ix1_charging', flash: 'button.ix1_flash', horn: 'button.ix1_horn', trunk: 'button.ix1_trunk',
  location: 'device_tracker.ix1', outside: 'sensor.ix1_outside',
};
function otherCar(over: Record<string, string> = {}) {
  const rows: [string, string, Record<string, unknown>?][] = [
    ['sensor.ix1_battery', '71', { unit_of_measurement: '%' }], ['sensor.ix1_range', '310', { unit_of_measurement: 'mi' }],
    ['number.ix1_target_soc', '80'], ['sensor.ix1_charging_status', 'not_charging'], ['binary_sensor.ix1_plugged', 'on'],
    ['sensor.ix1_charging_power', '7.4', { unit_of_measurement: 'kW' }], ['lock.ix1_doors', 'locked'], ['switch.ix1_climate', 'off'],
    ['switch.ix1_charging', 'off'], ['button.ix1_flash', 'unknown'], ['button.ix1_horn', 'unknown'], ['button.ix1_trunk', 'unknown'],
    ['device_tracker.ix1', 'home'], ['sensor.ix1_outside', '7', { unit_of_measurement: '°C' }],
  ];
  const calls: unknown[][] = [];
  const hass: any = {
    states: Object.fromEntries(rows.map(([id, state, attrs]) => [id, ent(id, over[id] ?? state, attrs)])),
    entities: {}, devices: {}, areas: {}, floors: {}, connection: { connected: true }, locale: { language: 'en-IE' },
    callService: async (...args: unknown[]) => { calls.push(args); },
  };
  return { hass, calls };
}
const mount = (config: any, hass: any) => {
  const card = document.createElement('flatwhite-tesla-card') as any;
  card.setConfig(config);
  document.body.append(card);
  card.hass = hass;
  return { card, root: card.shadowRoot as ShadowRoot };
};
const text = (root: ShadowRoot, sel: string) => root.querySelector(sel)?.textContent;
const labels = (root: ShadowRoot) => [...root.querySelectorAll('.action .label')].map(n => n.textContent);
const buttons = (root: ShadowRoot) => [...root.querySelectorAll<HTMLButtonElement>('.action')];

describe('What drives the car: electric, plug-in hybrid or combustion', () => {
  /** The car of the other tests (battery 71 %, 310 mi), with a tank: 420 mi of fuel, 55 % full. */
  const withTank = (over: Record<string, string> = {}) => {
    const { hass, calls } = otherCar(over);
    hass.states['sensor.ix1_fuel_range'] = ent('sensor.ix1_fuel_range', over['sensor.ix1_fuel_range'] ?? '420', { unit_of_measurement: 'mi' });
    hass.states['sensor.ix1_fuel_level'] = ent('sensor.ix1_fuel_level', '55', { unit_of_measurement: '%' });
    return { hass, calls };
  };
  const TANK = { fuel_range: 'sensor.ix1_fuel_range', fuel_level: 'sensor.ix1_fuel_level' };
  const parts = (root: ShadowRoot) => [...root.querySelectorAll('.part-text')].map(p => p.textContent);

  test('it follows from what is mapped, and the YAML can say it', () => {
    expect(drivetrainOf({ make: 'generic', entities: MAP })).toBe('ev');
    expect(drivetrainOf({ make: 'generic', entities: { ...MAP, ...TANK } })).toBe('phev');
    expect(drivetrainOf({ make: 'generic', entities: { fuel_range: TANK.fuel_range } })).toBe('ice');
    expect(drivetrainOf({ prefix: 'my_model_3' })).toBe('ev');
    expect(drivetrainOf({ make: 'generic', drivetrain: 'ev', entities: { ...MAP, ...TANK } })).toBe('ev');
    expect(drivetrainOf({ make: 'generic', drivetrain: 'phev', entities: MAP })).toBe('phev');
  });
  test('a plug-in hybrid: the range is the battery\'s and the tank\'s together, with the parts under it', () => {
    const { hass } = withTank();
    const { root } = mount({ make: 'generic', entities: { ...MAP, ...TANK } }, hass);
    expect([text(root, '.level'), text(root, '.r-label'), text(root, '.range')]).toEqual(['71', 'Total range', '730 mi']);
    expect(parts(root)).toEqual(['310 mi electric', '420 mi fuel (55%)']);
    expect((root.querySelector('.split') as HTMLElement).hidden).toBe(false);
    // The battery is still what the arc and the charging line are about.
    expect(text(root, '.charge')).toBe('Plugged in, not charging · limit 80%');
    expect(root.querySelector('.gauge')!.getAttribute('aria-label')).toBe('Battery');
  });
  test('a hybrid whose tank does not report shows the range it has, and no split', () => {
    const { hass } = withTank({ 'sensor.ix1_fuel_range': 'unknown' });
    const { root } = mount({ make: 'generic', entities: { ...MAP, ...TANK } }, hass);
    expect([text(root, '.r-label'), text(root, '.range')]).toEqual(['Range', '310 mi']);
    expect((root.querySelector('.split') as HTMLElement).hidden).toBe(true);
  });
  test('ranges in different units are not added together', () => {
    const { hass } = withTank();
    hass.states['sensor.ix1_fuel_range'] = ent('sensor.ix1_fuel_range', '600', { unit_of_measurement: 'km' });
    const { root } = mount({ make: 'generic', entities: { ...MAP, ...TANK } }, hass);
    expect([text(root, '.r-label'), text(root, '.range')]).toEqual(['Range', '310 mi']);
    expect((root.querySelector('.split') as HTMLElement).hidden).toBe(true);
  });
  test('drivetrain: ev keeps a mapped tank out of the card', () => {
    const { hass } = withTank();
    const { root } = mount({ make: 'generic', drivetrain: 'ev', entities: { ...MAP, ...TANK } }, hass);
    expect([text(root, '.r-label'), text(root, '.range')]).toEqual(['Range', '310 mi']);
    expect((root.querySelector('.split') as HTMLElement).hidden).toBe(true);
  });
  test('a combustion car: the arc is the tank, and nothing is about charging', () => {
    const { hass } = withTank();
    const config = { make: 'generic', entities: { ...TANK, doors: MAP.lock } };
    const { root } = mount(config, hass);
    expect([text(root, '.level'), text(root, '.r-label'), text(root, '.range'), text(root, '.charge')]).toEqual(['55', 'Range', '420 mi', '']);
    expect(root.querySelector('.gauge')!.getAttribute('aria-label')).toBe('Fuel');
    expect(root.querySelector('.gauge .g-icon ha-icon')!.getAttribute('icon')).toBe('mdi:gas-station');
    expect(carGlance(hass, config as any)).toEqual({ charging: false, level: 55, name: 'Car' });
    // A car described the old way, by level and range, still reads as one.
    const old = mount({ make: 'generic', drivetrain: 'ice', entities: { level: 'sensor.ix1_fuel_level', range: 'sensor.ix1_fuel_range' } }, hass).root;
    expect([text(old, '.level'), text(old, '.range')]).toEqual(['55', '420 mi']);
  });
  test('the YAML names the drivetrain in any case and says where a mistake is', () => {
    expect(readCars({ car: { drivetrain: 'PHEV', entities: MAP } }).car!.drivetrain).toBe('phev');
    expect(readCars({ car: { drivetrain: null, entities: MAP } }).car!.drivetrain).toBeUndefined();
    expect(() => readCars({ car: { drivetrain: 'diesel', entities: MAP } })).toThrow('car.drivetrain must be ev, phev or ice');
    expect(() => readCars({ cars: [{ entities: MAP }, { drivetrain: 3, entities: MAP }] })).toThrow('cars[1].drivetrain must be ev, phev or ice');
    expect(() => readCars({ car: { entities: { lock: 'lock.x' } } })).toThrow('car.entities needs at least level or range (or fuel_level / fuel_range for a car with a tank)');
    expect(readCars({ car: { entities: TANK } }).car!.entities).toEqual(TANK);
    const home = document.createElement('flatwhite-home-card') as any;
    expect(() => home.setConfig({ tesla: { prefix: 'p', drivetrain: 'steam' } })).toThrow('tesla.drivetrain must be ev, phev or ice');
    const card = document.createElement('flatwhite-tesla-card') as any;
    expect(() => card.setConfig({ make: 'generic', drivetrain: 'steam', entities: MAP })).toThrow('drivetrain must be ev, phev or ice');
  });
});

describe('Charging words of any make', () => {
  const st = (m: Record<string, string>) => (k: string) => m[k];
  test('text from other integrations', () => {
    expect(chargeState('generic', st({ charging: 'Charging' }))).toBe('charging');
    expect(chargeState('generic', st({ charging: 'fully_charged' }))).toBe('complete');
    expect(chargeState('generic', st({ charging: 'target_reached' }))).toBe('complete');
    expect(chargeState('generic', st({ charging: 'plugged_in' }))).toBe('stopped');
    expect(chargeState('generic', st({ charging: 'Not connected' }))).toBe('disconnected');
  });
  test('a plug sensor settles what "not charging" leaves open', () => {
    expect(chargeState('generic', st({ charging: 'not_charging', plugged: 'on' }), 40, 80)).toBe('stopped');
    expect(chargeState('generic', st({ charging: 'unknown', plugged: 'connected' }), 79, 80)).toBe('complete');
    expect(chargeState('generic', st({ charging: 'unknown', plugged: 'disconnected' }))).toBe('disconnected');
    expect(chargeState('generic', st({ charging: 'unknown' }))).toBe('');
  });
  test('a cable that is out is out, whatever the charging words say', () => {
    expect(chargeState('generic', st({ charging: 'not_charging', plugged: 'off' }), 40, 80)).toBe('disconnected');
    expect(chargeState('generic', st({ charging: 'fully_charged', plugged: 'off' }), 100, 80)).toBe('disconnected');
    // Without a plug sensor "not charging" says nothing about the cable, so nothing is claimed about it.
    expect(chargeState('generic', st({ charging: 'not_charging' }), 40, 80)).toBe('');
    // And charging is charging.
    expect(chargeState('generic', st({ charging: 'charging', plugged: 'off' }))).toBe('charging');
  });
  test('a car that says it is charging is not asked about its plug: an unknown plug must not make the card look old', async () => {
    const asked: string[] = [];
    expect(chargeState('generic', (key) => { asked.push(key); return key === 'charging' ? 'on' : undefined; })).toBe('charging');
    expect(asked).toEqual(['charging']);
    // Level unknown makes the card look in the history, where the plug has an old value; that value is not what the card shows.
    const { hass } = otherCar({ 'sensor.ix1_charging_status': 'charging', 'binary_sensor.ix1_plugged': 'unknown', 'sensor.ix1_battery': 'unknown' });
    hass.callWS = async () => ({ 'binary_sensor.ix1_plugged': [{ s: 'on', lu: Date.now() / 1000 - 5 * 86400 }] });
    const { root } = mount({ make: 'generic', entities: MAP }, hass);
    await settle();
    expect(text(root, '.status')).toBe('Locked');
    expect(root.querySelector('.tesla')!.classList.contains('stale')).toBe(false);
  });
});

describe('A car described only by its entities', () => {
  test('shows what is mapped, in its own units', () => {
    const { hass } = otherCar({ 'sensor.ix1_charging_status': 'charging' });
    const { root } = mount({ make: 'generic', name: 'iX1', entities: MAP }, hass);
    expect(text(root, 'h2')).toBe('iX1');
    expect(text(root, '.level')).toBe('71');
    expect(text(root, '.range')).toBe('310 mi');
    expect(text(root, '.charge')).toBe('Charging · 7.4 kW');
    expect(text(root, '.status')).toBe('Locked');
    expect(text(root, '.fact:not([hidden])')).toBe('Outside 7°');
    expect(text(root, '.chip')).toBe('Home');
    expect(root.querySelector('.car')!.classList.contains('charging')).toBe(true);
    expect(carGlance(hass, { make: 'generic', entities: MAP })).toEqual({ charging: true, level: 71, name: 'Car' });
  });
  test('not charging, plugged in, with the limit', () => {
    const { root } = mount({ make: 'generic', entities: MAP }, otherCar().hass);
    expect(text(root, '.charge')).toBe('Plugged in, not charging · limit 80%');
  });
  test('the entity kind decides the service: a switch toggles, a lock locks, a button is pressed', async () => {
    const { hass, calls } = otherCar();
    const { root } = mount({ make: 'generic', entities: MAP }, hass);
    expect(labels(root)).toEqual(['Locked', 'Climate', 'Charge', 'Trunk', 'Flash', 'Horn']);
    const [lock, climate, charge, trunk, flash, horn] = buttons(root);
    climate.click(); await settle();
    charge.click(); await settle();
    flash.click(); await settle();
    horn.click(); await settle();
    expect(calls).toEqual([
      ['switch', 'turn_on', { entity_id: 'switch.ix1_climate' }],
      ['switch', 'turn_on', { entity_id: 'switch.ix1_charging' }],
      ['button', 'press', { entity_id: 'button.ix1_flash' }],
      ['button', 'press', { entity_id: 'button.ix1_horn' }],
    ]);
    calls.length = 0;
    lock.click(); await settle();
    expect(calls.length).toBe(0);
    expect(labels(root)[0]).toBe('Confirm');
    lock.click(); await settle();
    trunk.click(); trunk.click(); await settle();
    expect(calls).toEqual([['lock', 'unlock', { entity_id: 'lock.ix1_doors' }], ['button', 'press', { entity_id: 'button.ix1_trunk' }]]);
  });
  test('a switch that is on is turned off, and says so', async () => {
    const { hass, calls } = otherCar({ 'switch.ix1_climate': 'on', 'switch.ix1_charging': 'on', 'lock.ix1_doors': 'unlocked' });
    const { root } = mount({ make: 'generic', entities: { ...MAP, charging: '' } }, hass);
    expect(labels(root).slice(0, 3)).toEqual(['Unlocked', 'Climate on', 'Charging']);
    const [lock, climate, charge] = buttons(root);
    lock.click(); await settle();
    climate.click(); await settle();
    charge.click(); await settle();
    expect(calls).toEqual([
      ['lock', 'lock', { entity_id: 'lock.ix1_doors' }],
      ['switch', 'turn_off', { entity_id: 'switch.ix1_climate' }],
    ]);
    // Stopping a charge asks first.
    expect(labels(root)[2]).toBe('Confirm');
    charge.click(); await settle();
    expect(calls[2]).toEqual(['switch', 'turn_off', { entity_id: 'switch.ix1_charging' }]);
  });
  test('only what is mapped is offered, and nothing at all hides the row', () => {
    const { hass } = otherCar();
    const { root } = mount({ make: 'generic', entities: { level: MAP.level, range: MAP.range } }, hass);
    expect(labels(root)).toEqual([]);
    expect((root.querySelector('.divider') as HTMLElement).hidden).toBe(true);
    expect(text(root, '.status')).toBe('');
    expect(root.querySelector('.actions')!.getAttribute('data-count')).toBe('0');
  });
  test('"none" leaves a part out even when a prefix would have found it', () => {
    expect(carIds({ prefix: 'm3', entities: { frunk: '' } }).frunk).toBe('');
    expect(carIds({ prefix: 'm3' }).frunk).toBe('cover.m3_frunk');
    const { root } = mount({ prefix: 'm3', entities: { frunk: '' } }, { states: {}, connection: { connected: true }, callService: async () => {} });
    expect(labels(root)).not.toContain('Frunk');
  });
  test('start and stop buttons follow the state the car reports', async () => {
    const { hass, calls } = otherCar();
    hass.states['binary_sensor.ix1_climate_on'] = ent('binary_sensor.ix1_climate_on', 'on');
    hass.states['button.ix1_climate_start'] = ent('button.ix1_climate_start', 'unknown');
    hass.states['button.ix1_climate_stop'] = ent('button.ix1_climate_stop', 'unknown');
    const entities = { level: MAP.level, climate: 'binary_sensor.ix1_climate_on', precond_start: 'button.ix1_climate_start', precond_stop: 'button.ix1_climate_stop' };
    const { root } = mount({ make: 'generic', entities }, hass);
    expect(labels(root)).toEqual(['Climate on']);
    buttons(root)[0].click(); await settle();
    expect(calls).toEqual([['button', 'press', { entity_id: 'button.ix1_climate_stop' }]]);
  });
  test('doors reported as a binary sensor read off as locked', () => {
    const { hass } = otherCar();
    hass.states['binary_sensor.ix1_doors'] = ent('binary_sensor.ix1_doors', 'off');
    const { root } = mount({ make: 'generic', entities: { level: MAP.level, doors: 'binary_sensor.ix1_doors' } }, hass);
    expect(text(root, '.status')).toBe('Locked');
  });
  test('the photo option picks a URL or a file from the photos folder', () => {
    const { hass } = otherCar();
    const at = (photo: string) => mount({ make: 'generic', photo, entities: { level: MAP.level } }, hass).root.querySelector('.car img')!.getAttribute('data-photo');
    expect(at('/local/ix1.webp')).toBe('/local/ix1.webp');
    expect(at('ix1.webp')).toBe('/local/flatwhite-home/photos/ix1.webp');
  });
  test('an unknown key or a bad entity id says where the mistake is', () => {
    expect(() => mount({ make: 'generic', entities: { levle: MAP.level } }, otherCar().hass)).toThrow('entities.levle is not something this card can use');
    expect(() => mount({ make: 'generic', entities: { level: 'battery' } }, otherCar().hass)).toThrow('entities.level must be an entity id');
    expect(() => mount({ make: 'generic', entities: { lock: MAP.lock } }, otherCar().hass)).toThrow('Tell the car card where the car is');
  });
});

describe('Cars in the dashboard YAML', () => {
  const registry = (extra: Record<string, any> = {}) => {
    const { hass, calls } = otherCar();
    hass.entities = { 'sensor.ix1_battery': { entity_id: 'sensor.ix1_battery', platform: 'custom', device_id: 'ix', area_id: 'drive' }, ...extra };
    hass.devices = { ix: { id: 'ix', name: 'iX1' } };
    hass.areas = { drive: { area_id: 'drive', name: 'Driveway' }, hall: { area_id: 'hall', name: 'Hall' } };
    return { hass, calls };
  };
  const home = (config: any, hass: any) => {
    const card = document.createElement('flatwhite-home-card') as any;
    card.setConfig(config);
    document.body.append(card);
    card.hass = hass;
    return card;
  };
  const car = (card: any) => card.shadowRoot.querySelector('flatwhite-tesla-card') as any;

  test('car: { entities } is a car, found nowhere else, and lives where its battery does', () => {
    const { hass } = registry();
    const card = home({ car: { name: 'My iX1', entities: MAP } }, hass);
    expect(car(card).shadowRoot.querySelector('h2').textContent).toBe('My iX1');
    expect(car(card).shadowRoot.querySelector('.range').textContent).toBe('310 mi');
    expect(card.config.placement.tesla).toBe('drive');
  });
  test('an excluded area is no place for a car, and gets no room for it, however the car is named', () => {
    const { hass } = registry();
    stellantis(hass);
    hass.devices.st1.area_id = 'drive';
    const where = (config: any) => {
      const card = home(config, hass);
      expect(car(card)).not.toBeNull();
      return [card.config.placement?.tesla, (card.config.rooms || []).some((r: any) => r.id === 'drive')];
    };
    for (const config of [{ car: { entities: MAP } }, { cars: [{ entities: MAP }] }, { car: { device: 'st1' } }, { cars: [{ device: 'st1' }] }]) {
      expect(where(config)).toEqual(['drive', true]);
      expect(where({ ...config, exclude: ['drive'] })).toEqual([undefined, false]);
    }
  });
  test('works with discovery off', () => {
    const { hass } = registry();
    const card = home({ discover: false, car: { entities: MAP } }, hass);
    expect(car(card).shadowRoot.querySelector('.level').textContent).toBe('71');
  });
  test('a list of cars shows tabs, each with its own entities', () => {
    const { hass } = registry();
    hass.states['sensor.second_battery'] = ent('sensor.second_battery', '33');
    const card = home({ cars: [{ name: 'iX1', entities: MAP }, { name: 'Golf', entities: { level: 'sensor.second_battery' } }] }, hass);
    const outer = car(card);
    expect([...outer.shadowRoot.querySelectorAll('.car-tab')].map((t: any) => t.textContent)).toEqual(['iX1', 'Golf']);
    const levels = [...outer.shadowRoot.querySelectorAll('flatwhite-tesla-card')].map((c: any) => c.shadowRoot.querySelector('.level').textContent);
    expect(levels).toEqual(['71', '33']);
  });
  test('car: { device, entities } adjusts what was found for that car, key by key', async () => {
    const { hass, calls } = registry();
    const found = stellantis(hass);
    hass.states['button.my_own_lock'] = ent('button.my_own_lock', 'unknown');
    const card = home({ car: { device: 'st1', name: 'Family', entities: { range: 'sensor.ix1_range', unlock_btn: 'button.my_own_lock' } } }, hass);
    const root = car(card).shadowRoot;
    expect(root.querySelector('h2').textContent).toBe('Family');
    expect(root.querySelector('.level').textContent).toBe('64');
    expect(root.querySelector('.range').textContent).toBe('310 mi');
    const lock = root.querySelector('.action');
    lock.click(); lock.click(); await settle();
    expect(calls).toEqual([['button', 'press', { entity_id: 'button.my_own_lock' }]]);
    expect(found).toBeTruthy();
  });
  test('cars can name a discovered car by device and add one of their own', () => {
    const { hass } = registry();
    stellantis(hass);
    const card = home({ cars: [{ device: 'st1' }, { name: 'iX1', entities: MAP }] }, hass);
    expect([...car(card).shadowRoot.querySelectorAll('.car-tab')].map((t: any) => t.textContent)).toEqual(['Stellantis car', 'iX1']);
  });
  test('asking for a car that does not exist shows no car, never a different one', () => {
    const { hass } = registry();
    stellantis(hass);
    expect(car(home({ cars: [{ device: 'nope' }] }, hass))).toBeNull();
  });
  test('mistakes in the YAML are reported with their path', () => {
    const { hass } = registry();
    const bad = (config: any) => { const card = document.createElement('flatwhite-home-card') as any; return () => card.setConfig(config); };
    expect(bad({ car: {} })).toThrow('car.device must be a Home Assistant device ID, or describe the car with car.entities');
    expect(bad({ car: { device: ' ' } })).toThrow('car.device must be a Home Assistant device ID');
    expect(bad({ car: { entities: { lock: 'lock.x' } } })).toThrow('car.entities needs at least level or range');
    expect(bad({ cars: [{ entities: { level: 'sensor.a' } }, { entities: { level: 'oops' } }] })).toThrow('cars[1].entities.level must be an entity id');
    expect(bad({ cars: 'x' })).toThrow('cars must be a list of cars');
    expect(hass).toBeTruthy();
  });
  test('resolveCars leaves discovery alone when the YAML has no car', () => {
    expect(resolveCars(readCars({}), [])).toBeNull();
  });
  test('a key left empty is no setting, as before (car: with its lines commented out)', () => {
    expect(readCars({ car: null, cars: null })).toEqual({});
    expect(readCars({ car: { device: 'abc', chargers: null, name: null, photo: null } })).toEqual({ car: { device: 'abc', entities: undefined } });
    const card = document.createElement('flatwhite-home-card') as any;
    expect(() => card.setConfig({ car: null, cars: null, vacuum: null, printer: null, dishwasher: null, network: null, tesla: null })).not.toThrow();
    expect(() => card.setConfig({ vacuum: { entity: 'vacuum.x', name: null, map: null, rooms: null, clean_rooms: null, entities: null }, printer: { prefix: 'p', name: null }, dishwasher: { prefix: 'd', name: null, entity: null } })).not.toThrow();
  });
});

/** One Stellantis car for the "adjust what was found" cases. */
function stellantis(hass: any) {
  const rows: [string, string, string][] = [['sensor.st_batterie', 'battery', '64'], ['sensor.st_reichweite', 'autonomy', '212'], ['binary_sensor.st_turen', 'doors', 'off'], ['button.st_verriegeln', 'doors_lock', 'unknown'], ['button.st_entriegeln', 'doors_unlock', 'unknown']];
  for (const [id, translation_key, state] of rows) {
    hass.states[id] = ent(id, state, id.startsWith('sensor') ? { unit_of_measurement: id.endsWith('batterie') ? '%' : 'km' } : {});
    hass.entities[id] = { entity_id: id, platform: 'stellantis_vehicles', translation_key, device_id: 'st1' };
  }
  hass.devices.st1 = { id: 'st1', name: 'Stellantis car' };
  return discover(hass).tesla;
}
