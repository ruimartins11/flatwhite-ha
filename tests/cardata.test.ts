import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
afterEach(() => document.body.replaceChildren());

const { FlatwhiteHomeCard } = await import('../src/home');
const { FlatwhiteTeslaCard, chargeState } = await import('../src/tesla');
const { lockedBy } = await import('../src/car-state');
const { cardataCar } = await import('../src/cardata');
// Only what these tests build: the home card creates the car card with `new`, so both must be defined.
customElements.define('flatwhite-tesla-card', FlatwhiteTeslaCard);
customElements.define('flatwhite-home-card', FlatwhiteHomeCard);

const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes });
const settle = () => new Promise(r => setTimeout(r, 0));

/** BMW CarData as the integration reports it: BMW's own words in capitals, and its own list of which entity is which. */
function bmw(over: Record<string, string> = {}, device: Record<string, unknown> = { name: 'iX1' }) {
  const rows: [string, string, Record<string, unknown>?][] = [
    ['sensor.ix1_battery_hv_state_of_charge', '64', { unit_of_measurement: '%' }],
    ['sensor.ix1_range_total_range_last_sent', '280', { unit_of_measurement: 'km' }],
    ['sensor.ix1_charging_ev_charging_state', 'NOCHARGING'],
    ['sensor.ix1_charging_ev_connector_state', 'CONNECTED'],
    ['sensor.ix1_doors_lock', 'LOCKED'],
    ['binary_sensor.ix1_vehicle_motion_state', 'off'],
    ['device_tracker.ix1_location', 'home'],
    ['sensor.ix1_battery_ev_target_state_of_charge', '80', { unit_of_measurement: '%' }],
    ['sensor.ix1_battery_ev_charging_power', '0', { unit_of_measurement: 'W' }],
  ];
  const asked: unknown[] = [];
  const hass: any = {
    states: Object.fromEntries(rows.map(([id, state, attrs]) => [id, ent(id, over[id] ?? state, attrs)])),
    entities: Object.fromEntries(rows.map(([id]) => [id, { entity_id: id, platform: 'cardata', device_id: 'bmw1' }])),
    devices: { bmw1: { id: 'bmw1', ...device } }, areas: {}, floors: {},
    connection: { connected: true }, locale: { language: 'en-IE' },
    callService: async () => {},
    callWS: async (msg: unknown) => {
      asked.push(msg);
      return {
        vehicles: [{
          vin: 'WBY1Z81060V123456', device_id: 'bmw1', name: 'iX1', entities: {
            soc: 'sensor.ix1_battery_hv_state_of_charge', range_total: 'sensor.ix1_range_total_range_last_sent', charging_state: 'sensor.ix1_charging_ev_charging_state',
            connector_state: 'sensor.ix1_charging_ev_connector_state', doors_lock: 'sensor.ix1_doors_lock', motion_state: 'binary_sensor.ix1_vehicle_motion_state',
            device_tracker: 'device_tracker.ix1_location', mileage: 'sensor.ix1_vehicle_mileage',
          },
        }],
      };
    },
  };
  return { hass, asked };
}
const home = (config: any, hass: any) => {
  const card = document.createElement('flatwhite-home-card') as any;
  card.setConfig(config);
  document.body.append(card);
  card.hass = hass;
  return card;
};
const car = (card: any) => card.shadowRoot.querySelector('flatwhite-tesla-card') as any;
const text = (root: ShadowRoot, sel: string) => root.querySelector(sel)?.textContent;
/** The home card also asks for the energy settings; only the questions to BMW CarData matter here. */
const toBmw = (asked: unknown[]) => asked.filter((msg: any) => msg.type?.startsWith('cardata/'));

describe('BMW CarData', () => {
  test('is found without any YAML, from the list the integration keeps of its own entities', async () => {
    const { hass, asked } = bmw();
    const card = home({}, hass);
    expect(car(card)).toBeNull();
    await settle();
    const root = car(card).shadowRoot as ShadowRoot;
    expect(text(root, 'h2')).toBe('iX1');
    expect(text(root, '.level')).toBe('64');
    expect(text(root, '.range')).toBe('280 km');
    expect(text(root, '.charge')).toBe('Plugged in, not charging · limit 80%');
    expect(text(root, '.status')).toBe('Parked · Locked');
    expect(text(root, '.chip')).toBe('Home');
    // BMW's data is read-only: nothing to press, so no row of buttons.
    expect(root.querySelectorAll('.action').length).toBe(0);
    expect((root.querySelector('.divider') as HTMLElement).hidden).toBe(true);
    // Asked once, not on every update.
    card.hass = { ...hass, states: { ...hass.states } };
    card.hass = { ...hass, states: { ...hass.states } };
    await settle();
    expect(toBmw(asked)).toEqual([{ type: 'cardata/vehicle_cards' }]);
  });
  test('charging in BMW\'s words, with the power in its own unit', async () => {
    const { hass } = bmw({ 'sensor.ix1_charging_ev_charging_state': 'CHARGINGACTIVE', 'sensor.ix1_battery_ev_charging_power': '7400' });
    const card = home({}, hass);
    await settle();
    const root = car(card).shadowRoot as ShadowRoot;
    expect(text(root, '.charge')).toBe('Charging · 7,400 W');
    expect(root.querySelector('.tesla')!.classList.contains('charging')).toBe(false);
    expect(root.querySelector('.car')!.classList.contains('charging')).toBe(true);
  });
  test('a cable that is out says so, and the doors say what BMW says', async () => {
    const { hass } = bmw({ 'sensor.ix1_charging_ev_connector_state': 'DISCONNECTED', 'sensor.ix1_doors_lock': 'SELECTIVELOCKED' });
    const card = home({}, hass);
    await settle();
    const root = car(card).shadowRoot as ShadowRoot;
    expect(text(root, '.charge')).toBe('Not plugged in · limit 80%');
    expect(text(root, '.status')).toBe('Parked · Unlocked');
  });
  test('nothing is asked of a Home Assistant without the integration, or with discovery off', async () => {
    const without = bmw();
    for (const entry of Object.values(without.hass.entities) as any[]) entry.platform = 'something_else';
    const card = home({}, without.hass);
    await settle();
    expect(toBmw(without.asked)).toEqual([]);
    expect(car(card)).toBeNull();
    const off = bmw();
    home({ discover: false }, off.hass);
    await settle();
    expect(toBmw(off.asked)).toEqual([]);
  });
  test('the car\'s own picture is shown as a cut-out, and a new access token on its URL is the same picture', () => {
    const { hass } = bmw();
    const picture = (token: string, state: string) => ({ ...ent('image.ix1_vehicle_image', state, { entity_picture: `/api/image_proxy/image.ix1_vehicle_image?token=${token}` }) });
    const first = '2026-12-10T10:00:00+00:00', second = '2026-12-11T10:00:00+00:00';
    hass.states['image.ix1_vehicle_image'] = picture('a', first);
    // A picture that loaded here before is shown at once, so the card can't change height when it arrives.
    localStorage.setItem('flatwhite-photo-ratios', JSON.stringify({ [`/api/image_proxy/image.ix1_vehicle_image?v=${encodeURIComponent(first)}`]: 2 }));
    const card = home({ car: { entities: { level: 'sensor.ix1_battery_hv_state_of_charge', image: 'image.ix1_vehicle_image' } } }, hass);
    const root = car(card).shadowRoot as ShadowRoot;
    const img = root.querySelector('.car img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(`/api/image_proxy/image.ix1_vehicle_image?token=a&v=${encodeURIComponent(first)}`);
    expect(root.querySelector('.car')!.classList.contains('photo')).toBe(false);
    // The token rotates every few minutes: still the same picture, nothing reloads.
    card.hass = { ...hass, states: { ...hass.states, 'image.ix1_vehicle_image': picture('b', first) } };
    expect(img.getAttribute('src')).toContain('token=a');
    expect(img.dataset.photo).toBe(`/api/image_proxy/image.ix1_vehicle_image?v=${encodeURIComponent(first)}`);
    // A new picture (the entity's state changed) is loaded.
    card.hass = { ...hass, states: { ...hass.states, 'image.ix1_vehicle_image': picture('c', second) } };
    expect(img.dataset.photo).toBe(`/api/image_proxy/image.ix1_vehicle_image?v=${encodeURIComponent(second)}`);
    // The photo option still wins.
    const own = bmw();
    own.hass.states['image.ix1_vehicle_image'] = picture('a', first);
    document.body.replaceChildren();
    const mine = home({ car: { photo: '/local/ix1.webp', entities: { level: 'sensor.ix1_battery_hv_state_of_charge', image: 'image.ix1_vehicle_image' } } }, own.hass);
    expect(((car(mine).shadowRoot as ShadowRoot).querySelector('.car img') as HTMLImageElement).dataset.photo).toBe('/local/ix1.webp');
  });
  test('a plug-in hybrid (a 320e) is found as one: the battery is the arc, the range is both ranges together, with the parts under it', async () => {
    const { hass } = bmw();
    for (const [id, state, unit] of [['sensor.ix1_range_ev_remaining_range', '41', 'km'], ['sensor.ix1_range_fuel_tank', '571', 'km'], ['sensor.ix1_range_tank_level', '62', '%']]) {
      hass.states[id] = ent(id, state, { unit_of_measurement: unit });
      hass.entities[id] = { entity_id: id, platform: 'cardata', device_id: 'bmw1' };
    }
    hass.states['sensor.ix1_range_total_range_last_sent'] = ent('sensor.ix1_range_total_range_last_sent', '612', { unit_of_measurement: 'km' });
    const listed = {
      soc: 'sensor.ix1_battery_hv_state_of_charge', range_total: 'sensor.ix1_range_total_range_last_sent', range_electric: 'sensor.ix1_range_ev_remaining_range',
      range_fuel: 'sensor.ix1_range_fuel_tank', fuel_level: 'sensor.ix1_range_tank_level', charging_state: 'sensor.ix1_charging_ev_charging_state', connector_state: 'sensor.ix1_charging_ev_connector_state',
    };
    hass.callWS = async () => ({ vehicles: [{ vin: 'WBY1Z81060V123456', device_id: 'bmw1', name: '320e', entities: listed }] });
    const card = home({}, hass);
    await settle();
    const root = car(card).shadowRoot as ShadowRoot;
    expect([text(root, 'h2'), text(root, '.level'), text(root, '.r-label'), text(root, '.range')]).toEqual(['iX1', '64', 'Total range', '612 km']);
    expect([...root.querySelectorAll('.part-text')].map(p => p.textContent)).toEqual(['41 km electric', '571 km fuel (62%)']);
    expect((root.querySelector('.split') as HTMLElement).hidden).toBe(false);
    // Saying it is an electric car after all drops the tank from the card.
    const corrected = home({ car: { device: 'bmw1', drivetrain: 'ev' } }, hass);
    await settle();
    const ev = car(corrected).shadowRoot as ShadowRoot;
    expect([text(ev, '.r-label'), text(ev, '.range')]).toEqual(['Range', '41 km']);
    expect((ev.querySelector('.split') as HTMLElement).hidden).toBe(true);
  });
  test('a car with a tank and no battery is a combustion car: the arc is the fuel', async () => {
    const { hass } = bmw();
    for (const [id, state, unit] of [['sensor.ix1_range_fuel_tank', '380', 'km'], ['sensor.ix1_range_tank_level', '45', '%']]) {
      hass.states[id] = ent(id, state, { unit_of_measurement: unit });
      hass.entities[id] = { entity_id: id, platform: 'cardata', device_id: 'bmw1' };
    }
    hass.callWS = async () => ({ vehicles: [{ vin: 'WBY1Z81060V123456', device_id: 'bmw1', name: '120i', entities: {
      range_total: 'sensor.ix1_range_total_range_last_sent', range_fuel: 'sensor.ix1_range_fuel_tank', fuel_level: 'sensor.ix1_range_tank_level', doors_lock: 'sensor.ix1_doors_lock',
    } }] });
    const card = home({}, hass);
    await settle();
    const root = car(card).shadowRoot as ShadowRoot;
    expect([text(root, '.level'), text(root, '.range'), text(root, '.charge')]).toEqual(['45', '380 km', '']);
    expect(root.querySelector('.gauge')!.getAttribute('aria-label')).toBe('Fuel');
  });
  test('entity ids that start with the car\'s name are fine when that name starts with a digit', () => {
    const card = document.createElement('flatwhite-home-card') as any;
    expect(() => card.setConfig({ car: { entities: { level: 'sensor.320e_battery_hv_state_of_charge', range: 'sensor.320e_range_ev_remaining_range', doors: 'sensor.320e_doors_lock' } } })).not.toThrow();
  });
  test('a car can still be chosen by its device, and discovery off does not stop that', async () => {
    const { hass } = bmw();
    const card = home({ discover: false, car: { device: 'bmw1' } }, hass);
    await settle();
    expect(text(car(card).shadowRoot, '.level')).toBe('64');
  });
  test('an integration that cannot answer leaves no car and no error', async () => {
    const { hass } = bmw();
    hass.callWS = async () => { throw new Error('Unknown command.'); };
    const card = home({}, hass);
    await settle();
    expect(car(card)).toBeNull();
  });
  test('a car whose battery is excluded is left out', async () => {
    const { hass } = bmw();
    const card = home({ exclude: ['sensor.ix1_battery_hv_state_of_charge'] }, hass);
    await settle();
    expect(car(card)).toBeNull();
  });
  test('a car is named as you named it, never by its VIN', async () => {
    const vin = bmw({}, { name: 'WBY1Z81060V123456', model: 'iX1 xDrive30' });
    const unnamed = home({}, vin.hass);
    await settle();
    expect(text(car(unnamed).shadowRoot, 'h2')).toBe('iX1 xDrive30');
    const mine = bmw({}, { name: 'WBY1Z81060V123456', name_by_user: 'Family car' });
    document.body.replaceChildren();
    const named = home({}, mine.hass);
    await settle();
    expect(text(car(named).shadowRoot, 'h2')).toBe('Family car');
  });
});

describe('Reading the integration\'s list', () => {
  test('the mapping written by hand in the README is accepted, and shows the same car', async () => {
    const { hass } = bmw();
    hass.states['sensor.ix1_range_ev_remaining_range'] = ent('sensor.ix1_range_ev_remaining_range', '280', { unit_of_measurement: 'km' });
    const card = home({
      car: {
        entities: {
          level: 'sensor.ix1_battery_hv_state_of_charge', range: 'sensor.ix1_range_ev_remaining_range', limit: 'sensor.ix1_battery_ev_target_state_of_charge',
          charging: 'sensor.ix1_charging_ev_charging_state', plugged: 'sensor.ix1_charging_ev_connector_state', power: 'sensor.ix1_battery_ev_charging_power',
          doors: 'sensor.ix1_doors_lock', moving: 'binary_sensor.ix1_vehicle_motion_state', location: 'device_tracker.ix1_location',
        },
      },
    }, hass);
    const root = car(card).shadowRoot as ShadowRoot;
    expect([text(root, '.level'), text(root, '.range'), text(root, '.charge'), text(root, '.status')]).toEqual(['64', '280 km', 'Plugged in, not charging · limit 80%', 'Parked · Locked']);
  });
  const { hass } = bmw();
  const listed = { vin: 'V', device_id: 'bmw1', name: 'iX1', entities: { soc: 'sensor.ix1_battery_hv_state_of_charge', range_total: 'sensor.r', range_electric: 'sensor.e', charging_state: 'sensor.c', connector_state: 'sensor.p', doors_lock: 'sensor.d', motion_state: 'binary_sensor.m', device_tracker: 'device_tracker.t', image: 'image.i' } };
  test('each role is a key of the car card, and the target charge and charging power are found on the same device', () => {
    expect(cardataCar(listed, hass)).toEqual({
      make: 'generic', device: 'bmw1', name: 'iX1',
      entities: {
        level: 'sensor.ix1_battery_hv_state_of_charge', range: 'sensor.e', charging: 'sensor.c', plugged: 'sensor.p', doors: 'sensor.d', moving: 'binary_sensor.m', location: 'device_tracker.t', image: 'image.i',
        limit: 'sensor.ix1_battery_ev_target_state_of_charge', power: 'sensor.ix1_battery_ev_charging_power',
      },
    });
  });
  test('the electric range is preferred, a total stands in for it, and a car with neither battery nor range is no car', () => {
    expect(cardataCar(listed, hass)!.entities!.range).toBe('sensor.e');
    expect(cardataCar({ ...listed, entities: { ...listed.entities, range_electric: undefined } as any }, hass)!.entities!.range).toBe('sensor.r');
    expect(cardataCar({ device_id: 'bmw1', entities: { doors_lock: 'sensor.d' } }, hass)).toBeUndefined();
  });
});

describe('BMW\'s words', () => {
  const st = (m: Record<string, string>) => (k: string) => m[k];
  test('charging states from BMW\'s catalogue', () => {
    expect(chargeState('generic', st({ charging: 'CHARGINGACTIVE' }))).toBe('charging');
    expect(chargeState('generic', st({ charging: 'INITIALIZATION' }))).toBe('charging');
    expect(chargeState('generic', st({ charging: 'CHARGINGPAUSED' }))).toBe('stopped');
    expect(chargeState('generic', st({ charging: 'NOCHARGING', plugged: 'CONNECTED' }), 40, 80)).toBe('stopped');
    expect(chargeState('generic', st({ charging: 'CHARGINGENDED', plugged: 'CONNECTED' }), 80, 80)).toBe('complete');
    expect(chargeState('generic', st({ charging: 'CHARGINGENDED', plugged: 'DISCONNECTED' }), 80, 80)).toBe('disconnected');
    expect(chargeState('generic', st({ charging: 'NOCHARGING', plugged: 'ERROR' }), 40, 80)).toBe('');
  });
  test('door lock states', () => {
    const lock = (state: string) => lockedBy('sensor.ix1_doors_lock', state);
    expect(['LOCKED', 'SECURED', 'UNLOCKED', 'SELECTIVELOCKED', 'UNKNOWN', 'INVALID'].map(lock)).toEqual([true, true, false, false, undefined, undefined]);
  });
});
