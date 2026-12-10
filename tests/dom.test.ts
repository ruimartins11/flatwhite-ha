import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

// A minimal DOM for this file only; src modules are imported after it exists.
GlobalRegistrator.register({ url: 'http://localhost/' });
afterAll(() => GlobalRegistrator.unregister());
// Cards clear their timers when they leave the page.
afterEach(() => document.body.replaceChildren());
const { setAttr, setChildren, setStyleProp, setText } = await import('../src/types');

/** The node additions, removals and text changes `act` causes under `root`. */
function domChanges(root: Node, act: () => void) {
  const mo = new MutationObserver(() => {});
  mo.observe(root, { childList: true, subtree: true, characterData: true });
  act();
  const records = mo.takeRecords();
  mo.disconnect();
  return records.length;
}

describe('setText', () => {
  test('writes when the text differs', () => {
    const p = document.createElement('p');
    setText(p, 'a');
    expect(p.textContent).toBe('a');
    setText(p, 'b');
    expect(p.textContent).toBe('b');
  });
  test('leaves the DOM untouched when the text is the same', () => {
    const p = document.createElement('p');
    p.textContent = 'same';
    const node = p.firstChild;
    expect(domChanges(p, () => setText(p, 'same'))).toBe(0);
    expect(p.firstChild).toBe(node);
  });
});

describe('setChildren', () => {
  test('builds on first use and again only when the key changes', () => {
    const ul = document.createElement('ul');
    let builds = 0;
    const build = (n: number) => () => { builds++; return Array.from({ length: n }, () => document.createElement('li')); };
    setChildren(ul, '2', build(2));
    expect(ul.children.length).toBe(2);
    const first = ul.firstChild;
    expect(domChanges(ul, () => setChildren(ul, '2', build(2)))).toBe(0);
    expect(ul.firstChild).toBe(first);
    expect(builds).toBe(1);
    setChildren(ul, '3', build(3));
    expect(ul.children.length).toBe(3);
    expect(builds).toBe(2);
  });
  test('keys are per parent', () => {
    const a = document.createElement('div'), b = document.createElement('div');
    setChildren(a, 'k', () => [document.createElement('i')]);
    setChildren(b, 'k', () => [document.createElement('b')]);
    expect(b.firstElementChild?.tagName).toBe('B');
  });
  test('accepts strings', () => {
    const d = document.createElement('div');
    setChildren(d, 'x', () => ['hello ', document.createElement('b')]);
    expect(d.textContent).toBe('hello ');
    expect(d.childNodes.length).toBe(2);
  });
  test('setText on the same parent forgets the key, so the next setChildren rebuilds', () => {
    const d = document.createElement('div');
    setChildren(d, 'k', () => [document.createElement('b')]);
    setText(d, 'plain');
    setChildren(d, 'k', () => [document.createElement('b')]);
    expect(d.firstElementChild?.tagName).toBe('B');
  });
});

describe('setAttr / setStyleProp', () => {
  test('write only when different', () => {
    const d = document.createElement('div');
    const mo = new MutationObserver(() => {});
    mo.observe(d, { attributes: true });
    setAttr(d, 'aria-label', 'x');
    setAttr(d, 'aria-label', 'x');
    setStyleProp(d, '--h', '10%');
    setStyleProp(d, '--h', '10%');
    expect(mo.takeRecords().length).toBe(2);
    mo.disconnect();
    expect(d.getAttribute('aria-label')).toBe('x');
    expect(d.style.getPropertyValue('--h')).toBe('10%');
  });
});

/** Lets pending fetches (resolved promises) and the renders after them run. */
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
/** A copy of `hass` as Home Assistant sends one: a new object with the same states. */
const again = <T extends object>(hass: T): T => ({ ...hass, states: { ...(hass as any).states } });
/** The very same nodes, in order (toEqual would walk the whole DOM). */
const same = (now: ArrayLike<Node>, before: Node[]) => now.length === before.length && before.every((b, i) => now[i] === b);
const tags = new Map<CustomElementConstructor, string>();
/** Defines a card class once, under `tag` or a test tag. */
function define(cls: CustomElementConstructor, tag = `fw-test-${tags.size + 1}`) {
  if (!tags.has(cls)) { tags.set(cls, tag); customElements.define(tag, cls); }
  return tags.get(cls)!;
}
/** A new card of `cls`. */
function mount<T extends HTMLElement>(cls: CustomElementConstructor): T { return document.createElement(define(cls)) as T; }

describe('Electricity card: an identical update changes no DOM node', async () => {
  const { FlatwhiteEnergyCard } = await import('../src/energy');
  const HOUR = 3600000;
  /** Long-term statistics: every hour has a reading, so every day and week has data. */
  const stats = (msg: any) => {
    const from = Date.parse(msg.start_time), to = Math.min(Date.parse(msg.end_time), Date.now());
    const step = msg.period === 'hour' ? HOUR : 24 * HOUR;
    const pts = [];
    for (let t = from; t < to; t += step) { const h = new Date(t).getHours(); pts.push({ start: t, change: msg.period === 'hour' ? 0.2 + (h % 5) * 0.1 + ((t / HOUR) % 7) * 0.01 : 12 + ((t / step) % 4) }); }
    return { [msg.statistic_ids[0]]: pts };
  };
  const makeHass = (watts = '850') => ({
    states: { 'sensor.power': { entity_id: 'sensor.power', state: watts, attributes: { unit_of_measurement: 'W' } } },
    locale: { language: 'en-IE' }, config: { currency: 'EUR' },
    callService: async () => undefined,
    callWS: async (msg: any) => stats(msg),
  });
  const setup = async () => {
    const card = mount<any>(FlatwhiteEnergyCard);
    card.setConfig({ statistic: 'sensor.energy', cost: 'sensor.cost', power: 'sensor.power' });
    document.body.append(card);
    const hass = makeHass();
    card.hass = hass;
    await settle();
    return { card, hass, root: card.shadowRoot as ShadowRoot };
  };
  const click = (root: ShadowRoot, sel: string) => (root.querySelector(sel) as HTMLElement).click();

  test('day view', async () => {
    const { card, hass, root } = await setup();
    expect(root.querySelectorAll('.hour').length).toBe(24);
    expect(domChanges(root, () => { card.hass = again(hass); })).toBe(0);
  });
  test('week and month views, and an earlier day', async () => {
    const { card, hass, root } = await setup();
    for (const sel of ['[data-view=week]', '[data-view=month]', '[data-view=day]']) {
      click(root, sel);
      await settle();
      expect(domChanges(root, () => { card.hass = again(hass); })).toBe(0);
    }
    click(root, '.prev');
    await settle();
    expect(domChanges(root, () => { card.hass = again(hass); })).toBe(0);
  });
  test('with a bar selected', async () => {
    const { card, hass, root } = await setup();
    click(root, '.hour:nth-child(10)');
    expect(root.querySelector('.readout')?.textContent).toContain('09:00');
    expect(domChanges(root, () => { card.hass = again(hass); })).toBe(0);
  });
  test('the graph updates in place: paging keeps the same bar elements', async () => {
    const { card, root } = await setup();
    const bars = Array.from(root.querySelectorAll('.hour'));
    click(root, '.prev');
    await settle();
    expect(same(root.querySelectorAll('.hour'), bars)).toBe(true);
    click(root, '[data-view=week]');
    await settle();
    const days = Array.from(root.querySelectorAll('.range-day'));
    expect(days.length).toBe(7);
    click(root, '.prev');
    await settle();
    expect(same(root.querySelectorAll('.range-day'), days)).toBe(true);
  });
  test('a new power reading changes only the live reading', async () => {
    const { card, root } = await setup();
    const live = root.querySelector('.live-value')!;
    const mo = new MutationObserver(() => {});
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    card.hass = makeHass('1200');
    const targets = new Set(mo.takeRecords().map(r => r.target));
    mo.disconnect();
    expect(live.textContent).toBe('1.2 kW now');
    expect(targets.size === 1 && targets.has(live)).toBe(true);
  });
});

describe('Weather card: an identical update changes no DOM node', async () => {
  const { FlatwhiteWeatherCard } = await import('../src/weather');
  const HOUR = 3600000, now = Date.now();
  const hourly = Array.from({ length: 12 }, (_, i) => ({ datetime: new Date(now + i * HOUR).toISOString(), condition: i % 3 ? 'rainy' : 'cloudy', temperature: 8 + i % 4, precipitation: i % 2 ? 0.4 : 0 }));
  const daily = Array.from({ length: 7 }, (_, i) => ({ datetime: new Date(now + i * 24 * HOUR).toISOString(), condition: 'partlycloudy', temperature: 10 + i, templow: 3 + i % 3, precipitation: i }));
  const makeHass = (temperature = 9.4) => ({
    states: { 'weather.home': { entity_id: 'weather.home', state: 'rainy', last_changed: '2026-12-03T10:00:00Z', attributes: { temperature, temperature_unit: '°C', humidity: 81, wind_speed: 14, wind_bearing: 200, uv_index: 1 } } },
    locale: { language: 'en-IE' }, callService: async () => undefined,
    callWS: async (msg: any) => ({ response: { 'weather.home': { forecast: msg.service_data.type === 'daily' ? daily : hourly } } }),
  });
  const setup = async () => {
    const card = mount<any>(FlatwhiteWeatherCard);
    card.setConfig({ entity: 'weather.home' });
    document.body.append(card);
    const hass = makeHass();
    card.hass = hass;
    await settle();
    return { card, hass, root: card.shadowRoot as ShadowRoot };
  };

  test('with forecasts', async () => {
    const { card, hass, root } = await setup();
    expect(root.querySelectorAll('.day').length).toBe(6);
    expect(root.querySelectorAll('.hour').length).toBe(10);
    expect(domChanges(root, () => { card.hass = again(hass); })).toBe(0);
  });
  test('a new temperature changes only the reading and the dot, not the rows', async () => {
    const { card, root } = await setup();
    const rows = Array.from(root.querySelectorAll('.day, .hour, .fact'));
    card.hass = makeHass(12.2);
    expect(root.querySelector('.temp')?.textContent).toBe('12°');
    expect(same(root.querySelectorAll('.day, .hour, .fact'), rows)).toBe(true);
  });
});

describe('Home card: an identical update changes no DOM node', async () => {
  const { FlatwhiteHomeCard } = await import('../src/home');
  const { FlatwhiteWeatherCard } = await import('../src/weather');
  // The home card creates its sub-cards with `new`, so they need a definition.
  define(FlatwhiteWeatherCard);
  const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes });
  const makeHass = (kitchen = 'on') => ({
    states: Object.fromEntries([
      ent('light.kitchen', kitchen, { brightness: 128, supported_color_modes: ['brightness'] }),
      ent('light.sofa', 'off', { supported_color_modes: ['onoff'] }),
      ent('media_player.living', 'playing', { media_title: 'Song', media_artist: 'Band', volume_level: 0.3, supported_features: 16 | 32 | 1 | 4 }),
      ent('weather.home', 'rainy', { temperature: 9, temperature_unit: '°C' }),
    ].map(e => [e.entity_id, e])),
    user: { name: 'Sam Tester', is_admin: false }, locale: { language: 'en-IE' }, themes: { darkMode: false }, connection: { connected: true },
    callService: async () => undefined, callWS: async () => ({}),
  });
  const config = {
    discover: false, weather: 'weather.home',
    rooms: [{ id: 'kitchen', name: 'Kitchen', icon: 'mdi:silverware' }, { id: 'living', name: 'Living room', icon: 'mdi:sofa' }],
    lights: [{ entity: 'light.kitchen', name: 'Kitchen', room: 'kitchen' }, { entity: 'light.sofa', name: 'Sofa', room: 'living' }],
    media: [{ entity: 'media_player.living', name: 'Living', room: 'living' }],
  };
  const setup = async () => {
    const card = mount<any>(FlatwhiteHomeCard);
    card.setConfig(config);
    document.body.append(card);
    const hass = makeHass();
    card.hass = hass;
    await settle();
    return { card, hass, root: card.shadowRoot as ShadowRoot };
  };

  test('overview', async () => {
    const { card, hass, root } = await setup();
    expect(root.querySelectorAll('.room-row').length).toBe(2);
    expect(root.querySelector('.media-card')).not.toBeNull();
    expect(root.querySelector('.weather-temperature')?.textContent).toBe('9°C');
    expect(domChanges(root, () => { card.hass = again(hass); })).toBe(0);
  });
  test('a room page', async () => {
    const { card, hass, root } = await setup();
    (root.querySelector('.room-open') as HTMLElement).click();
    await settle();
    expect(root.querySelector('.light-tile, [class*=light]')).not.toBeNull();
    expect(domChanges(root, () => { card.hass = again(hass); })).toBe(0);
  });
  test('the scroll net counts only updates that change a card (home or its sub-cards)', async () => {
    const { card, hass, root } = await setup();
    const guard = card.scrollGuard;
    guard.lastUpdate = -Infinity;
    // happy-dom reports a null old value for a same-value attribute write (browsers report the
    // value), so the guard learns each attribute's value on the first update; prime it once.
    card.hass = again(hass);
    await settle();
    guard.lastUpdate = -Infinity;
    card.hass = again(hass);
    await settle();
    expect(guard.lastUpdate).toBe(-Infinity);
    card.hass = makeHass('off');
    await settle();
    expect(guard.lastUpdate).toBeGreaterThan(-Infinity);
    // A change inside a sub-card's own shadow root counts too.
    guard.lastUpdate = -Infinity;
    const sub = (card as any).weatherCard?.shadowRoot as ShadowRoot | undefined;
    expect(sub).toBeTruthy();
    sub!.append(document.createElement('i'));
    await settle();
    expect(guard.lastUpdate).toBeGreaterThan(-Infinity);
  });
  test('a light turning off changes its texts, not the page', async () => {
    const { card, root } = await setup();
    const rows = Array.from(root.querySelectorAll('.room-row, article'));
    card.hass = makeHass('off');
    expect(same(root.querySelectorAll('.room-row, article'), rows)).toBe(true);
  });
});

describe('ScrollGuard on a page', async () => {
  const { ScrollGuard } = await import('../src/scroll-guard');
  const frame = () => new Promise(r => requestAnimationFrame(() => r(undefined)));
  const microtask = () => new Promise(r => setTimeout(r, 0));
  const page = () => document.scrollingElement as HTMLElement;
  /** A guard on a fake clock watching a card's shadow root, with the page at rest at 6768 px. */
  const setup = (dragging = false) => {
    let t = 10000;
    const guard = new ScrollGuard(() => dragging, () => t);
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = 'Ready';
    root.append(label);
    guard.watch([root]);
    page().scrollTop = 6768;
    guard.start();
    const scroll = (top: number, after = 0) => { t += after; page().scrollTop = top; document.dispatchEvent(new Event('scroll')); };
    const at = (after: number) => { t += after; };
    const tap = () => { document.dispatchEvent(new Event('touchstart')); document.dispatchEvent(new Event('touchend')); };
    /** A card changes what it shows; the observer notes it on its microtask. */
    const change = async (text: string) => { label.textContent = text; await microtask(); };
    return { guard, scroll, at, tap, change, label };
  };
  afterEach(() => { page().scrollTop = 0; });

  test('puts back an 860 px jump 0.6 s after a tap, right after a DOM change', async () => {
    const { guard, scroll, at, tap, change } = setup();
    tap();
    at(400); await change('Running');
    scroll(5908, 200);
    await frame();
    expect(page().scrollTop).toBe(6768);
    // The restore's own scroll event, and a second jump straight after, are left alone.
    scroll(6768, 16);
    scroll(5000, 300);
    await frame();
    expect(page().scrollTop).toBe(5000);
    guard.stop();
  });
  test('an update that changed nothing does not count', async () => {
    const { guard, scroll, at, tap, label } = setup();
    tap();
    at(400);
    // Same-value writes still queue mutation records; they must not count as a change.
    label.setAttribute('class', 'label');
    await microtask();
    at(50);
    label.setAttribute('class', 'label');
    label.hidden = false;
    await microtask();
    scroll(5908, 200);
    await frame();
    expect(page().scrollTop).toBe(5908);
    guard.stop();
  });
  test('a real attribute change (hidden) counts', async () => {
    const { guard, scroll, at, tap, label } = setup();
    tap();
    at(400); label.hidden = true; await microtask();
    scroll(5908, 200);
    await frame();
    expect(page().scrollTop).toBe(6768);
    guard.stop();
  });
  test('no tap, or a tap too long ago: left alone', async () => {
    for (const tapAgo of [Infinity, 2500]) {
      const { guard, scroll, at, tap, change } = setup();
      if (tapAgo !== Infinity) { tap(); at(tapAgo - 200); }
      await change(`x${tapAgo}`);
      scroll(5908, 200);
      await frame();
      expect(page().scrollTop).toBe(5908);
      guard.stop();
    }
  });
  test("leaves the user's scrolls, Flatwhite's own and drags alone", async () => {
    for (const kind of ['finger', 'own', 'drag', 'stopped']) {
      const { guard, scroll, at, tap, change } = setup(kind === 'drag');
      tap();
      if (kind === 'finger') document.dispatchEvent(new Event('touchstart'));
      at(400); await change(kind);
      if (kind === 'own') guard.ownScroll(() => {});
      if (kind === 'stopped') guard.stop();
      scroll(5908, 200);
      await frame();
      expect(page().scrollTop).toBe(5908);
      document.dispatchEvent(new Event('touchend'));
      guard.stop();
    }
  });
  test('stop() cancels a restore still waiting for its frame', async () => {
    const { guard, scroll, at, tap, change } = setup();
    tap();
    at(400); await change('Running');
    scroll(5908, 200);
    guard.stop();
    await frame();
    expect(page().scrollTop).toBe(5908);
  });
});

describe('Appliance cards: an identical update changes no DOM node', async () => {
  const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => [entity_id, { entity_id, state, attributes, last_changed: '2026-12-03T09:00:00Z' }] as const;
  /** Mounts a card, gives it `states`, and counts what a second identical update changes. */
  const identical = async (cls: CustomElementConstructor, config: object, states: ReturnType<typeof ent>[]) => {
    const card = mount<any>(cls);
    card.setConfig(config);
    document.body.append(card);
    const hass = { states: Object.fromEntries(states), locale: { language: 'en-IE' }, user: { is_admin: false }, connection: { connected: true }, callService: async () => undefined, callWS: async () => [] };
    card.hass = hass;
    await settle();
    card.hass = again(hass);
    await settle();
    const root = card.shadowRoot as ShadowRoot;
    expect(root.childNodes.length).toBeGreaterThan(0);
    return domChanges(root, () => { card.hass = again(hass); });
  };

  test('TV', async () => {
    const { FlatwhiteTvCard } = await import('../src/tv');
    expect(await identical(FlatwhiteTvCard, { entity: 'media_player.tv' }, [
      ent('media_player.tv', 'playing', { volume_level: 0.2, is_volume_muted: false, source: 'Netflix', source_list: ['Netflix', 'YouTube', 'HDMI 1'], media_title: 'Show' }),
    ])).toBe(0);
  });
  test('Dishwasher', async () => {
    const { FlatwhiteDishwasherCard } = await import('../src/dishwasher');
    expect(await identical(FlatwhiteDishwasherCard, { prefix: 'dw' }, [
      ent('sensor.dw_operation_state', 'run'), ent('sensor.dw_program_progress', '40'), ent('sensor.dw_program_finish_time', new Date(Date.now() + 3600000).toISOString()),
      ent('sensor.dw_door', 'closed'), ent('binary_sensor.dw_remote_start', 'on'), ent('select.dw_active_program', 'eco_50'),
      ent('select.dw_selected_program', 'eco_50', { options: ['eco_50', 'auto_2', 'quick_45'] }),
    ])).toBe(0);
  });
  test('Network', async () => {
    const { FlatwhiteNetworkCard } = await import('../src/network');
    expect(await identical(FlatwhiteNetworkCard, { ping: 'binary_sensor.one', speedtest: 'speedtest', dns: 'home_dns', devices: [{ prefix: 'laptop', name: 'Laptop' }] }, [
      ent('binary_sensor.one', 'on'), ent('sensor.one_round_trip_time_average', '12'), ent('sensor.one_packet_loss', '0'),
      ent('sensor.speedtest_download', '500'), ent('sensor.speedtest_upload', '50'), ent('sensor.speedtest_ping', '9'),
      ent('switch.home_dns_enable_ad_blocking', 'on'), ent('sensor.home_dns_total_queries', '1000'), ent('sensor.home_dns_blocked_queries', '120'),
      ent('sensor.laptop_last_seen', new Date(Date.now() - 3600000).toISOString()),
    ])).toBe(0);
  });
  test('Tesla', async () => {
    const { FlatwhiteTeslaCard } = await import('../src/tesla');
    expect(await identical(FlatwhiteTeslaCard, { prefix: 'car' }, [
      ent('sensor.car_battery_level', '64'), ent('sensor.car_battery_range', '310', { unit_of_measurement: 'km' }), ent('number.car_charge_limit', '80'),
      ent('sensor.car_charging', 'charging'), ent('sensor.car_charger_power', '7'), ent('binary_sensor.car_status', 'on'), ent('lock.car_lock', 'locked'),
      ent('switch.car_sentry_mode', 'off'), ent('device_tracker.car_location', 'home'), ent('sensor.car_inside_temperature', '18'), ent('sensor.car_outside_temperature', '6'),
    ])).toBe(0);
  });
  test('Vacuum', async () => {
    const { FlatwhiteVacuumCard } = await import('../src/vacuum');
    expect(await identical(FlatwhiteVacuumCard, { entity: 'vacuum.robo' }, [
      ent('vacuum.robo', 'cleaning', { battery_level: 80 }), ent('sensor.robo_current_room', 'Kitchen'), ent('sensor.robo_cleaned_area', '12'), ent('sensor.robo_cleaning_time', '15'),
      ent('select.robo_cleaning_mode', 'sweeping', { options: ['sweeping', 'mopping', 'sweeping_and_mopping'] }),
      ent('select.robo_suction_level', 'strong', { options: ['quiet', 'standard', 'strong', 'turbo'] }),
    ])).toBe(0);
  });
  test('Vacuum keeps its own report separate from command failures', async () => {
    const { FlatwhiteVacuumCard } = await import('../src/vacuum');
    const card = mount<any>(FlatwhiteVacuumCard);
    card.setConfig({entity:'vacuum.robo'});
    document.body.append(card);
    const states = {
      'vacuum.robo': {entity_id:'vacuum.robo', state:'paused', attributes:{}},
      'sensor.robo_error': {entity_id:'sensor.robo_error', state:'water_tank_dry', attributes:{}},
    };
    const hass = {states, callService:async () => {throw Error('offline');}};
    card.hass = hass;
    const root = card.shadowRoot as ShadowRoot;
    const chip = root.querySelector<HTMLElement>('.issue')!;
    const error = root.querySelector<HTMLElement>('.error')!;
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toBe('Water tank dry');
    expect(chip.querySelector('ha-icon')?.getAttribute('icon')).toBe('mdi:water-off-outline');
    expect(error.hidden).toBe(true);
    root.querySelector<HTMLButtonElement>('.primary')!.click();
    await settle();
    expect(error.textContent).toContain("The vacuum didn't respond");
    expect(chip.textContent).toBe('Water tank dry');
    states['sensor.robo_error'].state = 'None';
    card.hass = {...hass};
    expect(chip.hidden).toBe(true);
    expect(error.hidden).toBe(false);
  });
  test('3D printer', async () => {
    const { FlatwhitePrinterCard } = await import('../src/printer');
    expect(await identical(FlatwhitePrinterCard, { prefix: 'p1s' }, [
      ent('sensor.p1s_print_status', 'running'), ent('sensor.p1s_current_stage', 'printing'), ent('sensor.p1s_task_name', 'Benchy'), ent('sensor.p1s_print_progress', '42'),
      ent('sensor.p1s_current_layer', '20'), ent('sensor.p1s_total_layer_count', '120'), ent('sensor.p1s_remaining_time', '1.5'),
      ent('sensor.p1s_nozzle_temperature', '220'), ent('sensor.p1s_nozzle_target_temperature', '220'), ent('sensor.p1s_bed_temperature', '60'),
      ent('image.p1s_cover_image', 'ok', { entity_picture: '/api/image/cover' }), ent('light.p1s_chamber_light', 'on'),
      ent('sensor.p1s_ams_1_tray_1', 'PLA', { color: '#ff0000ff', active: true, remain: 80, name: 'Bambu PLA' }),
    ])).toBe(0);
  });
  test('La Marzocco', async () => {
    const { FlatwhiteCoffeeCard } = await import('../src/coffee');
    expect(await identical(FlatwhiteCoffeeCard, { entity: 'switch.micra' }, [ent('switch.micra', 'on')])).toBe(0);
  });
});

describe('bindPhoto', async () => {
  const { bindFirstPhoto, bindPhoto, pictureKey } = await import('../src/photos');
  const remember = (ratios: Record<string, number>) => localStorage.setItem('flatwhite-photo-ratios', JSON.stringify(ratios));
  test('an entity picture under a new access token is the same picture: nothing reloads, nothing flashes', () => {
    expect(pictureKey('/api/image_proxy/image.x?token=abc')).toBe('/api/image_proxy/image.x');
    expect(pictureKey('/api/image_proxy/image.x?token=abc&v=1')).toBe('/api/image_proxy/image.x?v=1');
    expect(pictureKey('/api/image_proxy/image.x?v=1&token=abc')).toBe('/api/image_proxy/image.x?v=1');
    expect(pictureKey('/local/flatwhite-home/photos/car.webp')).toBe('/local/flatwhite-home/photos/car.webp');
    remember({ '/api/image_proxy/image.x?v=1': 2 });
    const img = document.createElement('img'), fallback = document.createElement('span');
    bindPhoto(img, '/api/image_proxy/image.x?token=a&v=1', fallback);
    expect(img.hidden).toBe(false);
    expect(img.getAttribute('src')).toBe('/api/image_proxy/image.x?token=a&v=1');
    bindPhoto(img, '/api/image_proxy/image.x?token=b&v=1', fallback);
    expect(img.getAttribute('src')).toBe('/api/image_proxy/image.x?token=a&v=1');
    expect(img.hidden).toBe(false);
    expect(fallback.hidden).toBe(true);
    // A changed picture (here, the entity's state) is a different one.
    bindPhoto(img, '/api/image_proxy/image.x?token=c&v=2', fallback);
    expect(img.dataset.photo).toBe('/api/image_proxy/image.x?v=2');
  });
  test('tries model photos first and ignores results from an older binding', async () => {
    const original = globalThis.Image;
    const pending = new Map<string, Probe>();
    class Probe {
      onload?: () => void;
      onerror?: () => void;
      set src(url: string) { pending.set(url, this); }
    }
    globalThis.Image = Probe as unknown as typeof Image;
    try {
      remember({});
      const img = document.createElement('img'), fallback = document.createElement('span');
      bindFirstPhoto(img, ['/p/model.webp', '/p/generic.webp'], fallback);
      expect(pending.has('/p/generic.webp')).toBe(false);
      pending.get('/p/model.webp')!.onerror!();
      await settle();
      expect(fallback.hidden).toBe(false);
      expect(pending.has('/p/generic.webp')).toBe(true);
      bindFirstPhoto(img, ['/p/other.webp'], fallback);
      pending.get('/p/other.webp')!.onload!();
      await settle();
      pending.get('/p/generic.webp')!.onload!();
      await settle();
      expect(img.getAttribute('src')).toBe('/p/other.webp');
      expect(fallback.hidden).toBe(true);
    } finally { globalThis.Image = original; }
  });
  test("a photo seen before takes its box at once, so loading it can't change the card's height", () => {
    remember({ '/p/car.webp': 2.5 });
    const img = document.createElement('img'), fallback = document.createElement('span');
    bindPhoto(img, '/p/car.webp', fallback);
    expect(img.hidden).toBe(false);
    expect(img.getAttribute('src')).toBe('/p/car.webp');
    expect(img.style.aspectRatio).toMatch(/^2.5( \/ 1)?$/);
    expect(fallback.hidden).toBe(true);
    // Once it has loaded its own shape takes over: no inline leftovers anywhere.
    img.dispatchEvent(new Event('load'));
    expect(img.style.aspectRatio).toBe('');
    expect(fallback.getAttribute('style')).toBeNull();
  });
  test('a photo never seen: hidden behind the fallback until it loads, as before', () => {
    remember({});
    const img = document.createElement('img'), fallback = document.createElement('span');
    bindPhoto(img, '/p/new.webp', fallback);
    expect(img.hidden).toBe(true);
    expect(img.getAttribute('src')).toBeNull();
    expect(fallback.hidden).toBe(false);
    expect(img.style.aspectRatio).toBe('');
  });
});

describe('TV photo', async () => {
  const { FlatwhiteTvCard } = await import('../src/tv');
  test('seen before: the photo frame is laid out at once instead of the drawn panel', () => {
    localStorage.setItem('flatwhite-photo-ratios', JSON.stringify({ '/local/flatwhite-home/photos/tv.webp': 1.6 }));
    const card = mount<any>(FlatwhiteTvCard);
    card.setConfig({ entity: 'media_player.tv' });
    document.body.append(card);
    const root = card.shadowRoot as ShadowRoot;
    const photo = root.querySelector('.photo') as HTMLImageElement;
    expect(photo.hidden).toBe(false);
    expect(root.querySelector('.frame')!.classList.contains('drawn')).toBe(false);
    expect(photo.style.aspectRatio).toMatch(/^1.6( \/ 1)?$/);
  });
});

describe('Dishwasher refill warnings', async () => {
  const {FlatwhiteDishwasherCard} = await import('../src/dishwasher');
  test('shows active Home Connect refill events, each warning on its own', () => {
    const card = mount<any>(FlatwhiteDishwasherCard);
    card.setConfig({prefix:'kitchen'});
    document.body.append(card);
    const states:any = {
      'sensor.kitchen_salt_nearly_empty':{state:'present',attributes:{}},
      'sensor.kitchen_rinse_aid_nearly_empty':{state:'unavailable',attributes:{}},
    };
    const hass={states,connection:{connected:true},callService:async()=>undefined};
    card.hass=hass;
    const root=card.shadowRoot as ShadowRoot;
    const warnings=()=>[...root.querySelectorAll<HTMLElement>('.supply-warning')];
    expect(warnings()[0].textContent).toBe('Salt needs refilling');
    // Unavailable (the dishwasher is off Wi-Fi) isn't a warning.
    expect(warnings()[1].hidden).toBe(true);
    states['sensor.kitchen_salt_nearly_empty']={state:'off',attributes:{}};
    states['sensor.kitchen_rinse_aid_nearly_empty']={state:'confirmed',attributes:{}};
    card.hass={...hass,states:{...states}};
    expect(warnings()[0].hidden).toBe(true);
    expect(warnings()[1].textContent).toBe('Rinse aid needs refilling');
    states['sensor.kitchen_salt_lack']={state:'present',attributes:{}};
    states['sensor.kitchen_rinse_aid_nearly_empty']={state:'off',attributes:{}};
    card.hass={...hass,states:{...states}};
    expect(warnings()[0].textContent).toBe('Salt needs refilling');
    expect(warnings()[1].hidden).toBe(true);
    card.hass={...hass,states:{}};
    expect(warnings().every(n=>n.hidden)).toBe(true);
  });
});

describe('Lights grouped by room', async () => {
  const { FlatwhiteHomeCard, lightGroups } = await import('../src/home');
  const rooms = [{ id: 'kitchen', name: 'Kitchen', icon: 'mdi:silverware' }, { id: 'living', name: 'Living room', icon: 'mdi:sofa' }];
  const lights = [
    { entity: 'light.sofa', name: 'Sofa', room: 'living' }, { entity: 'light.island', name: 'Island', room: 'kitchen' },
    { entity: 'light.lamp', name: 'Lamp', room: 'living' }, { entity: 'light.attic', name: 'Attic', room: 'attic' },
  ];
  test('rooms in the room bar\'s order; lights of rooms not shown come last', () => {
    expect(lightGroups(lights, rooms).map(g => [g.room?.id, g.lights.map(l => l.name)])).toEqual([
      ['kitchen', ['Island']], ['living', ['Sofa', 'Lamp']], [undefined, ['Attic']],
    ]);
  });
  test('a room hidden from the room bar keeps its name, after the visible ones', () => {
    const all = [...rooms, { id: 'attic', name: 'Attic', icon: 'mdi:archive-outline' }];
    expect(lightGroups(lights, rooms, all).map(g => [g.room?.name, g.lights.map(l => l.name)])).toEqual([
      ['Kitchen', ['Island']], ['Living room', ['Sofa', 'Lamp']], ['Attic', ['Attic']],
    ]);
  });
  const ent = (entity_id: string, state: string) => ({ entity_id, state, attributes: { brightness: 200, supported_color_modes: ['brightness'] } });
  const setup = async (grouping?: 'room') => {
    const calls: unknown[][] = [];
    const card = mount<any>(FlatwhiteHomeCard);
    card.setConfig({ discover: false, rooms, lights, lights_grouping: grouping });
    document.body.append(card);
    card.hass = {
      states: Object.fromEntries([ent('light.sofa', 'on'), ent('light.island', 'off'), ent('light.lamp', 'off'), ent('light.attic', 'off')].map(e => [e.entity_id, e])),
      user: { name: 'Sam' }, locale: { language: 'en-IE' }, themes: { darkMode: false }, connection: { connected: true },
      callService: async (...a: unknown[]) => { calls.push(a); }, callWS: async () => ({}),
    };
    await settle();
    return { calls, root: card.shadowRoot as ShadowRoot };
  };
  test('a heading and an all on / off button per room', async () => {
    const { root, calls } = await setup('room');
    const section = root.querySelector('.lights-section')!;
    expect([...section.querySelectorAll('.light-group h3')].map(h => h.textContent)).toEqual(['Kitchen', 'Living room', 'Other']);
    expect(section.querySelectorAll('.light-tile').length).toBe(4);
    const toggles = [...section.querySelectorAll<HTMLButtonElement>('.light-group .room-toggle')];
    expect(toggles.length).toBe(2);
    expect(toggles.map(t => t.classList.contains('on'))).toEqual([false, true]);
    expect(toggles[1].getAttribute('aria-label')).toBe('Turn off all lights in Living room');
    toggles[1].click();
    await settle();
    expect(JSON.stringify(calls)).toContain('light.sofa');
    expect(JSON.stringify(calls)).not.toContain('light.island');
  });
  test('without the option, one grid as before', async () => {
    const { root } = await setup();
    expect(root.querySelector('.light-group')).toBeNull();
    expect(root.querySelectorAll('.lights-section > .lights-grid .light-tile').length).toBe(4);
  });
});

describe('Card sizes on the overview', async () => {
  const { FlatwhiteHomeCard } = await import('../src/home');
  const config = {
    discover: false,
    rooms: [{ id: 'kitchen', name: 'Kitchen', icon: 'mdi:silverware' }],
    lights: [{ entity: 'light.island', name: 'Island', room: 'kitchen' }],
    media: [{ entity: 'media_player.kitchen', name: 'Kitchen speaker', room: 'kitchen' }],
  };
  const hass = {
    states: {
      'light.island': { entity_id: 'light.island', state: 'on', attributes: { brightness: 200, supported_color_modes: ['brightness'] } },
      'media_player.kitchen': { entity_id: 'media_player.kitchen', state: 'idle', attributes: { supported_features: 0 } },
    },
    user: { name: 'Sam' }, locale: { language: 'en-IE' }, themes: { darkMode: false }, connection: { connected: true },
    callService: async () => undefined, callWS: async () => ({}),
  };
  const setup = async (customise?: unknown) => {
    const card = mount<any>(FlatwhiteHomeCard);
    card.setConfig({ ...config, customise });
    document.body.append(card);
    card.hass = hass;
    await settle();
    return { card, root: card.shadowRoot as ShadowRoot };
  };
  const sizeOf = (e: HTMLElement) => ({ w: e.dataset.w, wide: e.style.getPropertyValue('--w'), medium: e.style.getPropertyValue('--wm'), h: e.dataset.h, tall: e.style.getPropertyValue('--h') });

  test('a width and a height reach their card as what the CSS lays out by', async () => {
    const { root } = await setup({ overview: { sizes: { rooms: { width: 8, height: 400 }, media: { width: 4 }, lights: { height: 300 } } } });
    expect(sizeOf(root.querySelector('.rooms-card')!)).toEqual({ w: '', wide: '8', medium: '8', h: '', tall: '400px' });
    // On a medium page a card is never narrower than half a row.
    expect(sizeOf(root.querySelector('.media-card')!)).toEqual({ w: '', wide: '4', medium: '6', h: undefined, tall: '' });
    expect(sizeOf(root.querySelector('.lights-section')!)).toEqual({ w: undefined, wide: '', medium: '', h: '', tall: '300px' });
    // Gaps the widths leave are filled like a reordering's.
    expect((root.querySelector('.bento') as HTMLElement).dataset.sized).toBe('');
  });

  test('with no size, nothing is set and the CSS lays the page out as it always did', async () => {
    const { root } = await setup({ overview: { hidden: ['weather'] } });
    expect(root.querySelectorAll('[data-w], [data-h]').length).toBe(0);
    expect((root.querySelector('.bento') as HTMLElement).dataset.sized).toBeUndefined();
  });

  test('a room page keeps its own layout', async () => {
    const { root } = await setup({ overview: { sizes: { rooms: { width: 8 }, media: { width: 4, height: 400 } } } });
    (root.querySelector('.room-open') as HTMLElement).click();
    await settle();
    expect(root.querySelector('.media-card')).not.toBeNull();
    expect(root.querySelectorAll('[data-w], [data-h]').length).toBe(0);
    expect((root.querySelector('.bento') as HTMLElement).dataset.sized).toBeUndefined();
  });

  test('a size that makes no sense is reported when the dashboard loads', () => {
    const card = mount<any>(FlatwhiteHomeCard);
    expect(() => card.setConfig({ ...config, customise: { overview: { sizes: { vacuum: { width: 2 } } } } })).toThrow('customise.overview.sizes.vacuum.width must be a whole number of columns, from 3 to 12');
    expect(() => card.setConfig({ ...config, customise: { overview: { sizes: { sofa: { width: 6 } } } } })).toThrow('customise.overview.sizes.sofa is not an overview card');
  });

  describe('a free layout', () => {
    const layout = { media: { column: 1, row: 2, width: 6 }, rooms: { column: 7, row: 1, width: 3, rows: 2 }, lights: { column: 1, row: 1, width: 6 } };
    const cells = (e: HTMLElement) => ({ at: e.dataset.at, x: e.style.getPropertyValue('--x'), y: e.style.getPropertyValue('--y'), w: e.style.getPropertyValue('--w'), rows: e.style.getPropertyValue('--rows'), order: e.style.order });

    test('gives each card its cells, and its place in reading order for a page too narrow to place them', async () => {
      const { root } = await setup({ overview: { layout } });
      expect(cells(root.querySelector('.rooms-card')!)).toEqual({ at: '', x: '7', y: '1', w: '3', rows: '2', order: '1' });
      expect(cells(root.querySelector('.media-card')!)).toEqual({ at: '', x: '1', y: '2', w: '6', rows: '1', order: '2' });
      expect(cells(root.querySelector('.lights-section')!)).toEqual({ at: '', x: '1', y: '1', w: '6', rows: '1', order: '0' });
      expect((root.querySelector('.bento') as HTMLElement).dataset.layout).toBe('');
    });

    test('replaces a width the card was given, but not a height', async () => {
      const { root } = await setup({ overview: { layout, sizes: { rooms: { width: 8, height: 400 }, media: { width: 4 } } } });
      const rooms = root.querySelector('.rooms-card') as HTMLElement;
      expect([rooms.dataset.w, rooms.style.getPropertyValue('--wm'), rooms.style.getPropertyValue('--w'), rooms.dataset.h, rooms.style.getPropertyValue('--h')]).toEqual([undefined, '', '3', '', '400px']);
      expect((root.querySelector('.media-card') as HTMLElement).dataset.w).toBeUndefined();
    });

    test('is about the cards that are on the page: one that is not there takes no cells, and boxes over each other are settled', async () => {
      const { root } = await setup({ overview: { layout: { ...layout, vacuum: { column: 1, row: 1, width: 12 }, rooms: { column: 1, row: 1, width: 6 } } } });
      // Vacuum isn't on this page, so it doesn't push anything. Rooms and the lights both claim the top left: the one that comes first on the page keeps it.
      expect(cells(root.querySelector('.rooms-card')!)).toMatchObject({ x: '1', y: '1' });
      expect(cells(root.querySelector('.lights-section')!)).toMatchObject({ x: '1', y: '2' });
      expect(cells(root.querySelector('.media-card')!)).toMatchObject({ x: '1', y: '3' });
    });

    test('with no layout, or on a room page, nothing is placed', async () => {
      const none = await setup({ overview: { hidden: ['weather'] } });
      expect(none.root.querySelectorAll('[data-at]').length).toBe(0);
      expect((none.root.querySelector('.bento') as HTMLElement).dataset.layout).toBeUndefined();
      document.body.replaceChildren();
      const { root } = await setup({ overview: { layout } });
      (root.querySelector('.room-open') as HTMLElement).click();
      await settle();
      expect(root.querySelectorAll('[data-at]').length).toBe(0);
      expect((root.querySelector('.bento') as HTMLElement).dataset.layout).toBeUndefined();
    });

    test('a layout that makes no sense is reported when the dashboard loads', () => {
      const card = mount<any>(FlatwhiteHomeCard);
      expect(() => card.setConfig({ ...config, customise: { overview: { layout: { rooms: { column: 12, row: 1, width: 4 } } } } })).toThrow('customise.overview.layout.rooms runs off the page');
      expect(() => card.setConfig({ ...config, customise: { overview: { layout: { sofa: { column: 1, row: 1 } } } } })).toThrow('customise.overview.layout.sofa is not an overview card');
    });
  });
});

describe('Covers', async () => {
  const { CoverControls, CoverSection } = await import('../src/cover');
  const { FlatwhiteHomeCard } = await import('../src/home');
  const [OPEN, CLOSE, SET_POSITION, STOP, SET_TILT_POSITION] = [1, 2, 4, 8, 128];
  const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes });
  const blinds = (state = 'open', attributes: Record<string, unknown> = {}) => ent('cover.living_blinds', state, {
    friendly_name: 'Living room blinds', device_class: 'blind', supported_features: OPEN | CLOSE | SET_POSITION | STOP, current_position: 60, ...attributes,
  });
  const garage = (state = 'closed', attributes: Record<string, unknown> = {}) => ent('cover.garage_door', state, { friendly_name: 'Garage door', device_class: 'garage', supported_features: OPEN | CLOSE, ...attributes });
  const world = (...entities: ReturnType<typeof ent>[]) => {
    const calls: [string, string, any][] = [];
    const hass = {
      states: Object.fromEntries(entities.map(e => [e.entity_id, e])),
      user: { name: 'Sam' }, locale: { language: 'en-IE' }, themes: { darkMode: false }, connection: { connected: true },
      callService: async (domain: string, service: string, data: unknown) => { calls.push([domain, service, data]); }, callWS: async () => ({}),
    };
    return { hass, calls };
  };
  const type = (input: HTMLInputElement, event: 'input' | 'change', value: string) => { input.value = value; input.dispatchEvent(new Event(event, { bubbles: true })); };

  describe('the tile', () => {
    const setup = (entities: ReturnType<typeof ent>[], list: { entity: string; name: string; room?: string; icon?: string }[]) => {
      const { hass, calls } = world(...entities);
      const errors: string[] = [];
      let section!: InstanceType<typeof CoverSection>;
      const controls = new CoverControls(() => hass as any, () => { section.data = hass as any; }, message => errors.push(message));
      section = new CoverSection(list, controls, { title: 'Covers', roomName: id => ({ living: 'Living room' } as Record<string, string>)[id], hidden: new Set() });
      document.body.append(section.element);
      section.data = hass as any;
      const tile = (id: string) => section.element.querySelector(`[data-entity="${id}"]`) as HTMLElement;
      const part = (id: string, selector: string) => tile(id).querySelector(selector) as HTMLElement;
      return { section, hass, calls, errors, tile, part };
    };
    const listed = [{ entity: 'cover.living_blinds', name: 'Blinds', room: 'living' }, { entity: 'cover.garage_door', name: 'Garage door' }];

    test('a blind says how open it is, and has Open, Stop and Close and a slider for how far', () => {
      const { section, tile, part } = setup([blinds(), garage()], listed);
      expect(part('cover.living_blinds', '.device-state').textContent).toBe('60% open');
      expect(part('cover.living_blinds', '.cover-room').textContent).toBe('Living room');
      expect(tile('cover.living_blinds').classList.contains('on')).toBe(true);
      expect(part('cover.living_blinds', '.cover-icon ha-icon').getAttribute('icon')).toBe('mdi:blinds-open');
      const buttons = [...tile('cover.living_blinds').querySelectorAll<HTMLButtonElement>('.cover-action')];
      expect(buttons.map(b => [b.getAttribute('aria-label'), b.disabled, b.hidden])).toEqual([['Open Blinds', false, false], ['Stop Blinds', false, false], ['Close Blinds', false, false]]);
      const slider = part('cover.living_blinds', '.cover-slider:not(.tilt)') as HTMLElement;
      expect(slider.hidden).toBe(false);
      expect((slider.querySelector('input') as HTMLInputElement).value).toBe('60');
      expect(slider.querySelector('input')!.getAttribute('aria-valuetext')).toBe('60% open');
      expect(part('cover.living_blinds', '.cover-slider.tilt').hidden).toBe(true);
      expect(section.element.querySelector('.section-heading span')?.textContent).toBe('1 open');
    });

    test('a garage door that only opens and closes has no Stop and no slider, and is shut', () => {
      const { tile, part } = setup([blinds(), garage()], listed);
      expect(tile('cover.garage_door').classList.contains('on')).toBe(false);
      expect(part('cover.garage_door', '.device-state').textContent).toBe('Closed');
      expect(part('cover.garage_door', '.cover-icon ha-icon').getAttribute('icon')).toBe('mdi:garage');
      expect(tile('cover.garage_door').querySelector<HTMLElement>('[aria-label="Stop Garage door"]')!.hidden).toBe(true);
      expect(tile('cover.garage_door').querySelector<HTMLButtonElement>('[aria-label="Close Garage door"]')!.disabled).toBe(true);
      expect(tile('cover.garage_door').querySelector<HTMLButtonElement>('[aria-label="Open Garage door"]')!.disabled).toBe(false);
      expect(part('cover.garage_door', '.cover-slider:not(.tilt)').hidden).toBe(true);
      expect(part('cover.garage_door', '.cover-room')).toBeNull();
    });

    test('the buttons call the cover services', async () => {
      const { tile, calls } = setup([blinds(), garage()], listed);
      for (const label of ['Open Blinds', 'Stop Blinds', 'Close Blinds']) tile('cover.living_blinds').querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
      await settle();
      expect(calls).toEqual([
        ['cover', 'open_cover', { entity_id: 'cover.living_blinds' }], ['cover', 'stop_cover', { entity_id: 'cover.living_blinds' }], ['cover', 'close_cover', { entity_id: 'cover.living_blinds' }],
      ]);
    });

    test('a garage door is opened on a second tap, as a car is unlocked', async () => {
      const { tile, part, calls } = setup([blinds(), garage()], listed);
      const open = () => tile('cover.garage_door').querySelector<HTMLButtonElement>('.cover-action:first-child')!;
      expect(open().getAttribute('aria-label')).toBe('Open Garage door');
      open().click();
      await settle();
      expect(calls).toEqual([]);
      expect(part('cover.garage_door', '.device-state').textContent).toBe('Tap again to open');
      expect(open().getAttribute('aria-label')).toBe('Tap again to open Garage door');
      expect(open().classList.contains('armed')).toBe(true);
      expect(open().querySelector('ha-icon')!.getAttribute('icon')).toBe('mdi:check');
      open().click();
      await settle();
      expect(calls).toEqual([['cover', 'open_cover', { entity_id: 'cover.garage_door' }]]);
      expect(open().classList.contains('armed')).toBe(false);
      expect(open().getAttribute('aria-label')).toBe('Open Garage door');
      expect(open().querySelector('ha-icon')!.getAttribute('icon')).toBe('mdi:arrow-up');
      expect(part('cover.garage_door', '.device-state').textContent).toBe('Closed');
    });

    test('the slider tells the cover on letting go, not on the way, and the tile goes with it at once', async () => {
      const { tile, part, calls, hass, section } = setup([blinds()], listed.slice(0, 1));
      const slider = part('cover.living_blinds', '.cover-slider:not(.tilt) input') as HTMLInputElement;
      type(slider, 'input', '20');
      expect(part('cover.living_blinds', '.device-state').textContent).toBe('20% open');
      expect(calls).toEqual([]);
      type(slider, 'change', '20');
      await settle();
      expect(calls).toEqual([['cover', 'set_cover_position', { entity_id: 'cover.living_blinds', position: 20 }]]);
      expect(part('cover.living_blinds', '.device-state').textContent).toBe('Closing to 20%');
      // The cover hasn't moved yet: the slider stays where it was put.
      section.data = again(hass) as any;
      expect(slider.value).toBe('20');
      expect(tile('cover.living_blinds').classList.contains('moving')).toBe(false);
      // Then it sets off, and says where it is.
      hass.states['cover.living_blinds'] = blinds('closing', { current_position: 55 });
      section.data = again(hass) as any;
      expect(part('cover.living_blinds', '.device-state').textContent).toBe('Closing to 20%');
      expect(slider.value).toBe('20');
      expect(tile('cover.living_blinds').classList.contains('moving')).toBe(true);
    });

    test('from the keyboard the cover is told when the key is let go, not for every step of a held key', async () => {
      const { part, calls } = setup([blinds()], listed.slice(0, 1));
      const slider = part('cover.living_blinds', '.cover-slider:not(.tilt) input') as HTMLInputElement;
      slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      for (const value of ['55', '50', '45']) { type(slider, 'input', value); type(slider, 'change', value); }
      await settle();
      expect(calls).toEqual([]);
      expect(part('cover.living_blinds', '.device-state').textContent).toBe('45% open');
      expect(slider.getAttribute('aria-valuetext')).toBe('45% open');
      slider.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
      await settle();
      expect(calls).toEqual([['cover', 'set_cover_position', { entity_id: 'cover.living_blinds', position: 45 }]]);
      // A key that isn't one of the slider's leaves the slider telling the cover as soon as it is let go.
      slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
      type(slider, 'change', '30');
      await settle();
      expect(calls.length).toBe(2);
    });

    test('a tilt slider ends up the same way', async () => {
      const { part, calls } = setup([blinds('open', { supported_features: OPEN | CLOSE | SET_POSITION | STOP | SET_TILT_POSITION, current_tilt_position: 45 })], listed.slice(0, 1));
      const slider = part('cover.living_blinds', '.cover-slider.tilt input') as HTMLInputElement;
      slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      type(slider, 'change', '46');
      await settle();
      expect(calls).toEqual([]);
      slider.dispatchEvent(new Event('blur'));
      await settle();
      expect(calls).toEqual([['cover', 'set_cover_tilt_position', { entity_id: 'cover.living_blinds', tilt_position: 46 }]]);
    });

    test('a cover with a tilt has a slider for it', async () => {
      const { part, calls } = setup([blinds('open', { supported_features: OPEN | CLOSE | SET_POSITION | STOP | SET_TILT_POSITION, current_tilt_position: 45 })], listed.slice(0, 1));
      const row = part('cover.living_blinds', '.cover-slider.tilt');
      expect(row.hidden).toBe(false);
      const slider = row.querySelector('input') as HTMLInputElement;
      expect([slider.getAttribute('aria-label'), slider.value]).toEqual(['Blinds tilt', '45']);
      type(slider, 'change', '80');
      await settle();
      expect(calls).toEqual([['cover', 'set_cover_tilt_position', { entity_id: 'cover.living_blinds', tilt_position: 80 }]]);
    });

    test('one that is unavailable says so and cannot be used', () => {
      const { part, tile } = setup([ent('cover.living_blinds', 'unavailable', { supported_features: OPEN | CLOSE | SET_POSITION | STOP })], listed.slice(0, 1));
      expect(part('cover.living_blinds', '.device-state').textContent).toBe('Unavailable');
      expect([...tile('cover.living_blinds').querySelectorAll<HTMLButtonElement>('.cover-action')].map(b => b.disabled)).toEqual([true, true, true]);
      expect((part('cover.living_blinds', '.cover-slider input') as HTMLInputElement).disabled).toBe(true);
      expect(tile('cover.living_blinds').classList.contains('on')).toBe(false);
    });

    test('a cover that does not answer is reported', async () => {
      const { tile, errors, hass } = setup([blinds()], listed.slice(0, 1));
      hass.callService = async () => { throw new Error('offline'); };
      tile('cover.living_blinds').querySelector<HTMLButtonElement>('[aria-label="Close Blinds"]')!.click();
      await settle();
      expect(errors).toEqual(['That cover did not respond. Please try again.']);
    });

    test('an identical update changes no DOM node', () => {
      const { section, hass } = setup([blinds(), garage('open', { device_class: 'garage' })], listed);
      expect(domChanges(section.element, () => { section.data = again(hass) as any; })).toBe(0);
    });
  });

  describe('on the home card', () => {
    const rooms = [{ id: 'living', name: 'Living room', icon: 'mdi:sofa' }, { id: 'garage', name: 'Garage', icon: 'mdi:garage' }];
    const covers = [{ entity: 'cover.living_blinds', name: 'Blinds', room: 'living' }, { entity: 'cover.garage_door', name: 'Garage door', room: 'garage' }, { entity: 'cover.attic_hatch' }];
    const hatch = () => ent('cover.attic_hatch', 'closed', { friendly_name: 'Attic hatch', supported_features: OPEN | CLOSE });
    const setup = async (entities: ReturnType<typeof ent>[], extra: Record<string, unknown> = {}) => {
      const card = mount<any>(FlatwhiteHomeCard);
      card.setConfig({ discover: false, rooms, covers, ...extra });
      document.body.append(card);
      const { hass, calls } = world(...entities);
      card.hass = hass;
      await settle();
      return { card, hass, calls, root: card.shadowRoot as ShadowRoot };
    };
    const names = (root: ParentNode) => [...root.querySelectorAll('.cover-tile')].map(t => (t as HTMLElement).dataset.name);

    test('the overview has them all, under Covers, each with its room; a cover the YAML does not name has the name Home Assistant gives it', async () => {
      const { root } = await setup([blinds(), garage(), hatch()]);
      const section = root.querySelector('.covers-section') as HTMLElement;
      expect(section.dataset.card).toBe('covers');
      expect(section.querySelector('h2')?.textContent).toBe('Covers');
      expect(names(root)).toEqual(['Blinds', 'Garage door', 'Attic hatch']);
      expect([...section.querySelectorAll('.cover-room')].map(r => r.textContent)).toEqual(['Living room', 'Garage']);
    });

    test('a room page has only its own', async () => {
      const { root } = await setup([blinds(), garage(), hatch()]);
      ([...root.querySelectorAll('.room-open')][1] as HTMLElement).click();
      await settle();
      expect(root.querySelector('.covers-section h2')?.textContent).toBe('Room covers');
      expect(names(root)).toEqual(['Garage door']);
      expect(root.querySelector('.covers-section')!.hasAttribute('data-card')).toBe(false);
      expect(root.querySelector('.cover-room')).toBeNull();
      expect(root.querySelector('.summary')?.textContent).toBe('1 cover');
    });

    test('one left out in Customise is gone, and the card can be hidden from the overview', async () => {
      const left = await setup([blinds(), garage(), hatch()], { customise: { hidden_entities: ['cover.garage_door'] } });
      expect(names(left.root)).toEqual(['Blinds', 'Attic hatch']);
      document.body.replaceChildren();
      const hidden = await setup([blinds(), garage(), hatch()], { customise: { overview: { hidden: ['covers'] } } });
      expect(hidden.root.querySelector('.covers-section')).toBeNull();
    });

    test('a card of its own to size and place like the others', async () => {
      const { root } = await setup([blinds(), garage(), hatch()], { customise: { overview: { sizes: { covers: { width: 6 } } } } });
      const section = root.querySelector('.covers-section') as HTMLElement;
      expect([section.dataset.w, section.style.getPropertyValue('--w')]).toEqual(['', '6']);
    });

    test('what is on the move, or a garage door left open, is told under Happening now; a blind that is just open is not', async () => {
      const { root, calls } = await setup([blinds('closing', { current_position: 50 }), garage('open'), hatch(), ent('cover.other', 'open', { device_class: 'blind' })]);
      const items = [...root.querySelectorAll('.activity')];
      expect(items.map(a => [a.querySelector('.activity-title')?.textContent, a.querySelector('.activity-detail')?.textContent])).toEqual([
        ['Blinds closing', 'Living room'], ['Garage door open', 'Garage'],
      ]);
      // The one on the move can be stopped from there; the open door has nothing to press.
      expect(items[0].querySelector('.activity-control')).not.toBeNull();
      expect(items[1].querySelector('.activity-control')).toBeNull();
      (items[0].querySelector('.activity-control') as HTMLButtonElement).click();
      await settle();
      expect(calls).toEqual([['cover', 'stop_cover', { entity_id: 'cover.living_blinds' }]]);
    });

    test('and in the room it happens in', async () => {
      const { root } = await setup([blinds('opening', { current_position: 10 }), garage('open'), hatch()]);
      expect([...root.querySelectorAll('.room-detail')].map(d => d.textContent)).toEqual(['Blinds opening', 'Garage door open']);
    });

    test('nothing changes in the DOM when an update says nothing new', async () => {
      const { card, hass, root } = await setup([blinds(), garage('open'), hatch()]);
      expect(domChanges(root, () => { card.hass = again(hass); })).toBe(0);
    });

    test('a cover that makes no sense is reported when the dashboard loads', () => {
      const card = mount<any>(FlatwhiteHomeCard);
      expect(() => card.setConfig({ discover: false, covers: [{ entity: 'light.hall' }] })).toThrow('covers[0].entity must be a cover entity');
    });
  });
});
