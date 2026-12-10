import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
afterEach(() => document.body.replaceChildren());

const { FlatwhiteDishwasherCard, dishwasherIds, readDishwasher } = await import('../src/dishwasher');
const { FlatwhitePrinterCard, printState, printerIds, readPrinter, hoursOf } = await import('../src/printer');
const { FlatwhiteNetworkCard, networkIds } = await import('../src/network');
const { FlatwhiteCoffeeCard } = await import('../src/coffee');
const { FlatwhiteCameraCard } = await import('../src/camera');
const { FlatwhiteHomeCard } = await import('../src/home');
const { readEntities, resolveEntities, mergeEntities } = await import('../src/entities');
// Only what these tests build.
customElements.define('flatwhite-dishwasher-card', FlatwhiteDishwasherCard);
customElements.define('flatwhite-printer-card', FlatwhitePrinterCard);
customElements.define('flatwhite-network-card', FlatwhiteNetworkCard);
customElements.define('flatwhite-coffee-card', FlatwhiteCoffeeCard);
customElements.define('flatwhite-camera-card', FlatwhiteCameraCard);
customElements.define('flatwhite-home-card', FlatwhiteHomeCard);

const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes });
const settle = () => new Promise(r => setTimeout(r, 0));
const world = (rows: [string, string, Record<string, unknown>?][]) => {
  const calls: unknown[][] = [];
  const hass: any = {
    states: Object.fromEntries(rows.map(([id, state, attrs]) => [id, ent(id, state, attrs)])),
    entities: {}, devices: {}, areas: {}, floors: {}, connection: { connected: true }, locale: { language: 'en-IE' },
    callService: async (...args: unknown[]) => { calls.push(args); },
  };
  return { hass, calls };
};
const mount = (tag: string, config: any, hass: any) => {
  const card = document.createElement(tag) as any;
  card.setConfig(config);
  document.body.append(card);
  card.hass = hass;
  return { card, root: card.shadowRoot as ShadowRoot };
};
const text = (root: ShadowRoot, sel: string) => root.querySelector(sel)?.textContent;

describe('Entity maps', () => {
  test('a prefix gives the usual names, and the YAML replaces them key by key', () => {
    const spec = { a: ['sensor', 'one'], b: ['switch', 'two'] } as const;
    expect(resolveEntities(spec, 'x', { b: 'switch.other' })).toEqual({ a: 'sensor.x_one', b: 'switch.other' });
    expect(resolveEntities(spec, undefined, { a: 'sensor.y' })).toEqual({ a: 'sensor.y' });
    expect(mergeEntities({ a: 'sensor.a' }, { b: 'sensor.b' })).toEqual({ a: 'sensor.a', b: 'sensor.b' });
    expect(mergeEntities(undefined, undefined)).toBeUndefined();
  });
  test('none, null and false switch a part off; mistakes name their path', () => {
    expect(readEntities({ a: 'none', b: null, c: false, d: '', e: 'sensor.ok' }, ['a', 'b', 'c', 'd', 'e'], 'x')).toEqual({ a: '', b: '', c: '', d: '', e: 'sensor.ok' });
    expect(() => readEntities({ z: 'sensor.x' }, ['a'], 'car.entities')).toThrow('car.entities.z is not something this card can use. Choose from: a');
    expect(() => readEntities({ a: 'Sensor.X' }, ['a'], 'p')).toThrow('p.a must be an entity id');
    expect(() => readEntities(['sensor.x'], ['a'], 'p')).toThrow('p must list entities by name');
  });
});

describe('Dishwasher', () => {
  const rows = (): [string, string, Record<string, unknown>?][] => [
    ['sensor.dw_operation_state', 'run'], ['sensor.dw_program_progress', '40'], ['sensor.dw_program_finish_time', new Date(Date.now() + 3600000).toISOString()],
    ['sensor.dw_door', 'closed'], ['binary_sensor.dw_remote_start', 'on'], ['select.dw_active_program', 'dishcare_dishwasher_program_eco_50'],
    ['select.dw_selected_program', 'dishcare_dishwasher_program_eco_50', { options: ['dishcare_dishwasher_program_eco_50', 'dishcare_dishwasher_program_auto_2'] }],
    ['button.dw_stop_program', 'unknown'], ['sensor.dw_salt_nearly_empty', 'present'],
  ];
  test('a prefix, as before', () => {
    const { hass } = world(rows());
    const { root } = mount('flatwhite-dishwasher-card', { prefix: 'dw' }, hass);
    expect(text(root, '.status')).toBe('Washing · Eco 50°');
    expect(text(root, '.supply-warning:not([hidden])')).toBe('Salt needs refilling');
    // Home Connect's option switches aren't in this house, so there's no empty bar for them.
    expect((root.querySelector('.options') as HTMLElement).hidden).toBe(true);
    hass.states['switch.dw_extra_dry'] = ent('switch.dw_extra_dry', 'on');
    mount('flatwhite-dishwasher-card', { prefix: 'dw' }, hass);
    expect((document.querySelectorAll('flatwhite-dishwasher-card')[1].shadowRoot!.querySelector('.options') as HTMLElement).hidden).toBe(false);
  });
  test('entities that were renamed, or live elsewhere, are mapped by hand', async () => {
    const { hass, calls } = world([
      ['sensor.kitchen_washer_state', 'finished'], ['select.kitchen_washer_programs', 'p1', { options: ['p1'] }],
      ['button.kitchen_washer_cancel', 'unknown'], ['sensor.kitchen_washer_salt', 'confirmed'],
    ]);
    const { root } = mount('flatwhite-dishwasher-card', { entities: { state: 'sensor.kitchen_washer_state', stop: 'button.kitchen_washer_cancel', selected_program: 'select.kitchen_washer_programs', salt: 'sensor.kitchen_washer_salt' } }, hass);
    expect(text(root, '.status')).toBe('Finished');
    expect(text(root, '.supply-warning:not([hidden])')).toBe('Salt needs refilling');
    root.querySelector<HTMLButtonElement>('.program')!.click();
    await settle();
    expect(calls).toEqual([['select', 'select_option', { entity_id: 'select.kitchen_washer_programs', option: 'p1' }]]);
  });
  test('a dishwasher mapped by its state alone offers no controls it cannot use, and no made-up percentage', () => {
    const { hass } = world([['sensor.washer_state', 'ready']]);
    const { card, root } = mount('flatwhite-dishwasher-card', { entities: { state: 'sensor.washer_state' } }, hass);
    const hidden = (sel: string) => (root.querySelector(sel) as HTMLElement).hidden;
    expect([hidden('.actions'), hidden('.primary'), hidden('.secondary'), hidden('.options')]).toEqual([true, true, true, true]);
    // Nothing says Remote Start is off, so nobody is told to turn it on.
    expect(hidden('.detail')).toBe(true);
    card.hass = { ...hass, states: { 'sensor.washer_state': ent('sensor.washer_state', 'run') } };
    expect(hidden('.ring')).toBe(false);
    expect(root.querySelector('.ring')!.classList.contains('show-percent')).toBe(false);
    expect(root.querySelector('.ring')!.getAttribute('aria-label')).toBe('Washing');
  });
  test('Start needs the programs to choose from and run, not a Remote Start that was never mapped', async () => {
    const { hass, calls } = world([
      ['sensor.washer_state', 'ready'], ['select.washer_running', 'unknown', { options: ['a', 'b'] }], ['select.washer_chosen', 'a', { options: ['a', 'b'] }],
    ]);
    const { root } = mount('flatwhite-dishwasher-card', { entities: { state: 'sensor.washer_state', program: 'select.washer_running', selected_program: 'select.washer_chosen' } }, hass);
    const start = root.querySelector<HTMLButtonElement>('.primary')!;
    expect(start.hidden).toBe(false);
    expect(start.disabled).toBe(false);
    expect((root.querySelector('.secondary') as HTMLElement).hidden).toBe(true);
    expect(root.querySelector('.actions')!.classList.contains('single')).toBe(true);
    expect((root.querySelector('.detail') as HTMLElement).hidden).toBe(true);
    start.click();
    await settle();
    expect(calls).toEqual([['select', 'select_option', { entity_id: 'select.washer_running', option: 'a' }]]);
  });
  test('a Home Connect dishwasher with Remote Start off still says so and holds Start back', () => {
    const { hass } = world(rows());
    hass.states['sensor.dw_operation_state'] = ent('sensor.dw_operation_state', 'ready');
    hass.states['binary_sensor.dw_remote_start'] = ent('binary_sensor.dw_remote_start', 'off');
    const { root } = mount('flatwhite-dishwasher-card', { prefix: 'dw' }, hass);
    expect(text(root, '.detail')).toBe('Turn on Remote Start on the dishwasher to start it from here');
    expect(root.querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(true);
    expect([...root.querySelectorAll<HTMLElement>('.primary, .secondary')].map(b => b.hidden)).toEqual([false, false]);
  });
  test('a mapped warning replaces what the prefix checks, and none switches it off', () => {
    const { hass } = world(rows());
    expect(text(mount('flatwhite-dishwasher-card', { prefix: 'dw', entities: { salt: '' } }, hass).root, '.supply-warning:not([hidden])')).toBeUndefined();
  });
  test('without a state there is no card', () => {
    expect(() => mount('flatwhite-dishwasher-card', { entities: { stop: 'button.x' } }, world([]).hass)).toThrow('Set the dishwasher entity prefix');
    expect(dishwasherIds({ prefix: 'dw', entities: { door: 'sensor.other' } }).door).toBe('sensor.other');
  });
  test('the dashboard setting: an operation state sensor, or an object', () => {
    expect(readDishwasher('sensor.dw_operation_state')).toEqual({ prefix: 'dw' });
    expect(readDishwasher('sensor.something')).toBeUndefined();
    expect(readDishwasher({ entity: 'sensor.dw_operation_state', name: 'Bosch' })).toEqual({ prefix: 'dw', name: 'Bosch', entities: undefined });
    expect(readDishwasher({ entity: 'sensor.washer_status' })?.entities).toEqual({ state: 'sensor.washer_status' });
    expect(() => readDishwasher({ name: 'x' })).toThrow('dishwasher needs a prefix, or dishwasher.entities.state');
    expect(() => readDishwasher({ prefix: 'dw', entities: { stat: 'sensor.x' } })).toThrow('dishwasher.entities.stat is not something this card can use');
  });
});

describe('3D printer', () => {
  /** A Klipper printer through Moonraker: its own words, remaining time in seconds, no AMS. */
  const klipper = () => world([
    ['sensor.voron_current_print_state', 'printing'], ['sensor.voron_progress', '63'], ['sensor.voron_print_time_left', '5400', { unit_of_measurement: 's' }],
    ['sensor.voron_filename', 'benchy.gcode'], ['sensor.voron_extruder_temperature', '212.4'], ['sensor.voron_bed_temperature', '60'],
    ['sensor.voron_extruder_target', '215'], ['sensor.voron_bed_target', '60'], ['button.voron_pause_print', 'unknown'], ['button.voron_cancel_print', 'unknown'],
    ['camera.voron_webcam', 'idle', { entity_picture: '/api/camera_proxy/camera.voron_webcam?token=t' }],
  ]);
  const entities = { status: 'sensor.voron_current_print_state', progress: 'sensor.voron_progress', remaining: 'sensor.voron_print_time_left', task: 'sensor.voron_filename', nozzle: 'sensor.voron_extruder_temperature', nozzle_target: 'sensor.voron_extruder_target', bed: 'sensor.voron_bed_temperature', bed_target: 'sensor.voron_bed_target', pause: 'button.voron_pause_print', stop: 'button.voron_cancel_print', camera: 'camera.voron_webcam' };

  test('another integration\'s words are understood', () => {
    expect(['Printing', 'standby', 'Paused', 'complete', 'cancelled', 'Operational', 'offline', 'running', 'pause', 'finish', 'whatever'].map(printState))
      .toEqual(['running', 'idle', 'pause', 'finish', 'failed', 'idle', 'offline', 'running', 'pause', 'finish', 'whatever']);
  });
  test('remaining time in seconds, minutes or hours', () => {
    expect(hoursOf(ent('x', '5400', { unit_of_measurement: 's' }))).toBe(1.5);
    expect(hoursOf(ent('x', '90', { unit_of_measurement: 'min' }))).toBe(1.5);
    expect(hoursOf(ent('x', '1.5', { unit_of_measurement: 'h' }))).toBe(1.5);
    expect(hoursOf(ent('x', '1.5'))).toBe(1.5);
  });
  test('shows a mapped printer: status, task, time left, temperatures, camera and controls', async () => {
    const { hass, calls } = klipper();
    const { root } = mount('flatwhite-printer-card', { name: 'Voron', entities }, hass);
    expect(text(root, 'h2')).toBe('Voron');
    expect(text(root, '.status')).toBe('Printing · benchy.gcode');
    expect(text(root, '.detail')).toStartWith('1h 30m left');
    expect(text(root, '.pct')).toBe('63%');
    expect(root.querySelector('.stage')!.classList.contains('camera')).toBe(true);
    expect([...root.querySelectorAll('.temp-reading')].map(t => t.textContent)).toEqual(['212°→ 215°', '60°→ 60°']);
    // No AMS and no chamber light on this printer, so neither is shown.
    expect((root.querySelector('.ams') as HTMLElement).hidden).toBe(true);
    const actions = [...root.querySelectorAll<HTMLElement>('.action')].filter(a => !a.hidden).map(a => a.querySelector('.action-label')!.textContent);
    expect(actions).toEqual(['Camera', 'Pause', 'Stop']);
    root.querySelector<HTMLButtonElement>('.pause-btn')!.click();
    await settle();
    expect(calls).toEqual([['button', 'press', { entity_id: 'button.voron_pause_print' }]]);
  });
  test('a printer with no sensor for the bed or the progress shows neither, rather than dashes and a 0%', () => {
    const { hass } = klipper();
    const nozzleOnly = mount('flatwhite-printer-card', { entities: { status: entities.status, nozzle: entities.nozzle } }, hass).root;
    expect([...nozzleOnly.querySelectorAll('.temp:not([hidden]) .temp-label')].map(l => l.textContent)).toEqual(['Nozzle']);
    expect(nozzleOnly.querySelector('.temps')!.classList.contains('single')).toBe(true);
    expect((nozzleOnly.querySelector('.progress') as HTMLElement).hidden).toBe(true);
    const bare = mount('flatwhite-printer-card', { entities: { status: entities.status } }, hass).root;
    expect((bare.querySelector('.temps') as HTMLElement).hidden).toBe(true);
    expect(text(bare, '.status')).toBe('Printing');
  });
  test('a Bambu found by its prefix keeps both temperatures and the progress, whatever its entities report', () => {
    const { hass } = world([['sensor.p1s_print_status', 'running']]);
    const { root } = mount('flatwhite-printer-card', { prefix: 'p1s' }, hass);
    expect(root.querySelectorAll('.temp:not([hidden])').length).toBe(2);
    expect((root.querySelector('.temps') as HTMLElement).hidden).toBe(false);
    expect((root.querySelector('.progress') as HTMLElement).hidden).toBe(false);
  });
  test('a prefix still finds a Bambu, and entities adjust it', () => {
    expect(printerIds({ prefix: 'p1s' }).print_error).toBe('binary_sensor.p1s_print_error');
    expect(printerIds({ prefix: 'p1s', entities: { light: 'light.my_lamp', camera: '' } })).toMatchObject({ light: 'light.my_lamp', camera: '', status: 'sensor.p1s_print_status' });
  });
  test('mistakes say where they are', () => {
    expect(() => readPrinter({ name: 'x' })).toThrow('printer needs a prefix, or printer.entities.status');
    expect(() => readPrinter({ prefix: 'p', entities: { statuss: 'sensor.x' } })).toThrow('printer.entities.statuss is not something this card can use');
    expect(() => mount('flatwhite-printer-card', { entities: { progress: 'sensor.x' } }, world([]).hass)).toThrow('Set the printer entity prefix');
  });
});

describe('Network', () => {
  test('the usual names follow from the ping, speedtest and DNS names; entities replace any of them', () => {
    const ids = networkIds({ ping: 'binary_sensor.1_1_1_1', speedtest: 'speedtest', dns: 'home_dns', entities: { loss: 'sensor.my_loss' } });
    expect(ids).toMatchObject({ rtt: 'sensor.1_1_1_1_round_trip_time_average', loss: 'sensor.my_loss', download: 'sensor.speedtest_download', dns_switch: 'switch.home_dns_enable_ad_blocking' });
  });
  test('works from entities alone, tailscale devices included', () => {
    const { hass } = world([
      ['binary_sensor.wan', 'on'], ['sensor.wan_latency', '12.4'], ['sensor.fast_down', '420'], ['sensor.fast_up', '40'], ['sensor.fast_ping', '9'],
      ['sensor.laptop_seen', new Date().toISOString()], ['sensor.laptop_expiry', new Date(Date.now() + 2 * 86400000).toISOString()],
    ]);
    const { root } = mount('flatwhite-network-card', {
      ping: 'binary_sensor.wan', entities: { rtt: 'sensor.wan_latency', download: 'sensor.fast_down', upload: 'sensor.fast_up', speed_ping: 'sensor.fast_ping' },
      devices: [{ name: 'Laptop', entities: { last_seen: 'sensor.laptop_seen', expires: 'sensor.laptop_expiry' } }],
    }, hass);
    expect(text(root, '.status span:last-child')).toBe('Online · 12 ms');
    expect([...root.querySelectorAll('.reading-value')].map(r => r.textContent)).toEqual(['420', '40.0', '9']);
    expect(text(root, '.device-name')).toBe('Laptop');
    expect(text(root, '.device-sub')).toContain('key expires in 2 days');
  });
  test('the ad-blocking switch and its pause button can be mapped', async () => {
    const { hass, calls } = world([['switch.dns_block', 'on'], ['button.dns_pause', 'unknown'], ['sensor.dns_queries', '1000'], ['sensor.dns_blocked', '250']]);
    const { root } = mount('flatwhite-network-card', { entities: { dns_switch: 'switch.dns_block', dns_pause: 'button.dns_pause', dns_total: 'sensor.dns_queries', dns_blocked: 'sensor.dns_blocked' } }, hass);
    expect(text(root, '.dns-sub')).toBe('250 blocked in 24h · 25%');
    root.querySelector<HTMLButtonElement>('.pill')!.click(); await settle();
    root.querySelector<HTMLButtonElement>('.toggle')!.click(); await settle();
    expect(calls).toEqual([['button', 'press', { entity_id: 'button.dns_pause' }], ['switch', 'turn_off', { entity_id: 'switch.dns_block' }]]);
  });
  test('typos are caught', () => {
    expect(() => mount('flatwhite-network-card', { entities: { dwnload: 'sensor.x' } }, world([]).hass)).toThrow('network.entities.dwnload is not something this card can use');
    expect(() => mount('flatwhite-network-card', { devices: [{ entities: { seen: 'sensor.x' } }] }, world([]).hass)).toThrow('network.devices[0].entities.seen');
  });
});

describe('La Marzocco', () => {
  test('entities the registry can\'t tell apart are mapped by hand', () => {
    const { hass } = world([['switch.machine', 'on'], ['number.my_target', '93'], ['sensor.my_ready', '2026-12-10T12:00:00+00:00']]);
    hass.callWS = async () => [];
    const { card } = mount('flatwhite-coffee-card', { entity: 'switch.machine', entities: { coffee_target: 'number.my_target', steam_ready: 'sensor.my_ready' } }, hass);
    const bindings = (card as any).bindings;
    expect(bindings.coffeeTarget).toBe('number.my_target');
    expect(bindings.steamReady).toBe('sensor.my_ready');
    expect(() => card.setConfig({ entity: 'switch.machine', entities: { target: 'number.x' } })).toThrow('entities.target is not something this card can use');
  });
});

describe('Camera controls', () => {
  test('a camera that isn\'t a Tapo gets the controls it has, mapped by hand', async () => {
    const { hass, calls } = world([
      ['camera.porch', 'idle', { access_token: 'x' }], ['switch.porch_privacy_mode', 'off'], ['button.porch_pan_left', 'unknown'],
      ['select.porch_presets', 'none', { options: ['Door', 'Path'] }],
    ]);
    const card = document.createElement('flatwhite-camera-card') as any;
    card.setConfig({ entity: 'camera.porch', entities: { privacy: 'switch.porch_privacy_mode', left: 'button.porch_pan_left', preset: 'select.porch_presets' } });
    document.body.append(card);
    card.visible = true;
    card.hass = hass;
    const root = card.shadowRoot as ShadowRoot;
    expect([...root.querySelectorAll<HTMLElement>('.move')].filter(b => !b.hidden).map(b => b.className)).toEqual(['move move-left']);
    expect([...root.querySelectorAll('select option')].map(o => o.textContent)).toEqual(['Saved position…', 'Door', 'Path']);
    root.querySelector<HTMLButtonElement>('.move-left')!.click(); await settle();
    root.querySelector<HTMLButtonElement>('.privacy')!.click(); await settle();
    expect(calls).toEqual([['button', 'press', { entity_id: 'button.porch_pan_left' }], ['switch', 'turn_on', { entity_id: 'switch.porch_privacy_mode' }]]);
    expect(() => card.setConfig({ entity: 'camera.porch', entities: { pan: 'button.x' } })).toThrow('entities.pan is not something this card can use');
  });
});

describe('Appliances in the dashboard card', () => {
  const home = (config: any, hass: any) => {
    const card = document.createElement('flatwhite-home-card') as any;
    card.setConfig(config);
    document.body.append(card);
    card.hass = hass;
    return card;
  };
  const sub = (card: any, tag: string) => card.shadowRoot.querySelector(tag)?.shadowRoot as ShadowRoot | undefined;

  test('a dishwasher given as an object, and what is happening names its progress', () => {
    const { hass } = world([['sensor.washer_state', 'run'], ['sensor.washer_progress', '55'], ['sensor.washer_finish', new Date(Date.now() + 30 * 60000).toISOString()]]);
    const card = home({ dishwasher: { name: 'Bosch', entities: { state: 'sensor.washer_state', progress: 'sensor.washer_progress', finish: 'sensor.washer_finish' } } }, hass);
    expect(text(sub(card, 'flatwhite-dishwasher-card')!, 'h2')).toBe('Bosch');
    const activity = card.shadowRoot.querySelector('[data-key=dish]');
    expect(activity.textContent).toContain('55%');
  });
  test('a printer given by its entities shows its card and what is happening', () => {
    const { hass } = world([
      ['sensor.voron_current_print_state', 'printing'], ['sensor.voron_progress', '63'], ['sensor.voron_print_time_left', '5400', { unit_of_measurement: 's' }],
    ]);
    const card = home({ printer: { name: 'Voron', entities: { status: 'sensor.voron_current_print_state', progress: 'sensor.voron_progress', remaining: 'sensor.voron_print_time_left' } } }, hass);
    expect(text(sub(card, 'flatwhite-printer-card')!, 'h2')).toBe('Voron');
    const activity = card.shadowRoot.querySelector('[data-key=print]');
    expect(activity.textContent).toContain('1h 30m left');
    expect(activity.textContent).toContain('63%');
  });
  test('a printer block can leave out which printer it is about, and adjusts the Bambu that was found', () => {
    const { hass } = world([['sensor.p1s_print_status', 'running'], ['sensor.p1s_print_progress', '30'], ['light.my_lamp', 'on'], ['light.p1s_chamber_light', 'off']]);
    hass.entities['sensor.p1s_print_status'] = { entity_id: 'sensor.p1s_print_status', platform: 'bambu_lab' };
    const card = home({ printer: { name: 'P1S', entities: { light: 'light.my_lamp' } } }, hass);
    const root = sub(card, 'flatwhite-printer-card')!;
    expect(text(root, 'h2')).toBe('P1S');
    expect(text(root, '.pct')).toBe('30%');
    expect(root.querySelector('.light-btn')!.classList.contains('lit')).toBe(true);
  });
  test('a dishwasher block can leave out which dishwasher it is about, too', () => {
    const { hass } = world([['sensor.dw_operation_state', 'run'], ['sensor.dw_door', 'closed'], ['sensor.my_door', 'open']]);
    hass.entities['sensor.dw_operation_state'] = { entity_id: 'sensor.dw_operation_state', platform: 'home_connect' };
    hass.devices.d = { id: 'd', name: 'Dishwasher' };
    hass.entities['sensor.dw_operation_state'].device_id = 'd';
    const card = home({ dishwasher: { entities: { door: 'sensor.my_door' } } }, hass);
    expect(text(sub(card, 'flatwhite-dishwasher-card')!, '.chip')).toBe('Door open');
  });
  test('a printer block that names its own printer does not borrow the found printer\'s name', () => {
    const { hass } = world([['sensor.first_print_status', 'idle'], ['sensor.second_print_status', 'idle'], ['sensor.second_printer_name', 'Garage X1C']]);
    hass.entities['sensor.first_print_status'] = { entity_id: 'sensor.first_print_status', platform: 'bambu_lab', device_id: 'a' };
    hass.entities['sensor.second_print_status'] = { entity_id: 'sensor.second_print_status', platform: 'bambu_lab', device_id: 'b' };
    hass.devices = { a: { id: 'a', name_by_user: 'Kitchen P1S' }, b: { id: 'b' } };
    expect(text(sub(home({}, hass), 'flatwhite-printer-card')!, 'h2')).toBe('Kitchen P1S');
    // The other printer, by its prefix: its own name, not the one found first.
    expect(text(sub(home({ printer: { prefix: 'second' } }, hass), 'flatwhite-printer-card')!, 'h2')).toBe('Garage X1C');
    // A block that only adjusts keeps the found printer's name.
    expect(text(sub(home({ printer: { entities: { light: 'light.x' } } }, hass), 'flatwhite-printer-card')!, 'h2')).toBe('Kitchen P1S');
  });
  test('a block with nothing to find its appliance by draws no card, and does not fail', () => {
    const { hass } = world([['sensor.something', '1']]);
    const card = home({ dishwasher: { name: 'Bosch' }, printer: { name: 'P1S' }, vacuum: { name: 'Hoover' } }, hass);
    expect(card.shadowRoot.querySelector('flatwhite-dishwasher-card')).toBeNull();
    expect(card.shadowRoot.querySelector('flatwhite-printer-card')).toBeNull();
    expect(card.shadowRoot.querySelector('h1')).not.toBeNull();
  });
  test('mapping mistakes in any card are reported when the YAML arrives, not when the card draws', () => {
    const card = document.createElement('flatwhite-home-card') as any;
    expect(() => card.setConfig({ printer: { prefix: 'p', entities: { stauts: 'sensor.x' } } })).toThrow('printer.entities.stauts');
    expect(() => card.setConfig({ dishwasher: { entities: { state: 'nope' } } })).toThrow('dishwasher.entities.state must be an entity id');
    expect(() => card.setConfig({ network: { entities: { dowload: 'sensor.x' } } })).toThrow('network.entities.dowload');
    expect(() => card.setConfig({ coffee: { entity: 'switch.m', entities: { boiler: 'sensor.x' } } })).toThrow('coffee.entities.boiler');
    expect(() => card.setConfig({ camera: [{ entity: 'camera.a', entities: { pan: 'button.x' } }] })).toThrow('camera.entities.pan');
    expect(() => card.setConfig({ car: { entities: { levle: 'sensor.x' } } })).toThrow('car.entities.levle');
  });
});
