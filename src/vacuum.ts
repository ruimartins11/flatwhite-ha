import { el, icon, button, connected, emitError, readable, setChildren, setText, type Hass, type Entity } from './types';
import css from './vacuum.css' with { type: 'text' };
import glass from './glass.css' with { type: 'text' };
import { photo as photoUrl, bindPhoto } from './photos';
import { bindVacuum, calibration, cleanCall, currentRooms, fill, floorPlansFor, mapRooms, parseRooms, readVacuum, type Calibration, type MapRoom, type ServiceCall, type VacuumBinding, type VacuumConfig, type VacuumKey, type VacuumRoom } from './vacuum-entities';

/**
 * Robot vacuum card: live map, status and battery, room picking for targeted cleans,
 * start / pause / dock and the cleaning mode.
 *
 * It works with any vacuum entity. Which entities supply the map, battery, current room and
 * settings is worked out by `bindVacuum` (Dreame and Roborock are known; anything on the vacuum's
 * device is tried) and can be set by hand with `entities:`, `map:`, `rooms:` and `clean_rooms:`.
 */
export { parseRooms };
export type { VacuumConfig };

type SettingKey = 'suction' | 'water' | 'route';
const SETTINGS: { key: SettingKey; label: string; glyph: string; names: Record<string, string> }[] = [
  { key: 'suction', label: 'Suction', glyph: 'mdi:fan', names: { off: 'Off', quiet: 'Quiet', standard: 'Standard', balanced: 'Balanced', strong: 'Strong', turbo: 'Turbo', max: 'Max', max_plus: 'Max+', smart_mode: 'Smart' } },
  { key: 'water', label: 'Water', glyph: 'mdi:water-outline', names: { off: 'Off', slightly_dry: 'Slightly dry', moist: 'Moist', wet: 'Wet', low: 'Low', mild: 'Mild', medium: 'Medium', moderate: 'Moderate', high: 'High', intense: 'Intense', smart_mode: 'Smart' } },
  { key: 'route', label: 'Route', glyph: 'mdi:vector-polyline', names: { quick: 'Quick', standard: 'Standard', intensive: 'Intensive', deep: 'Deep', deep_plus: 'Deep+', fast: 'Fast' } },
];
const optionLabel = (names: Record<string, string>, option: string) => names[option] ?? option.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
/**
 * The cleaning modes a vacuum can offer. Dreame calls them `sweeping`, `mopping` …; Roborock's select says
 * `vacuum`, `mop` and `vac_and_mop`. A button stands for whichever of its names the vacuum's select has.
 */
const MODES: { value: string; names: string[]; label: string; glyph: string }[] = [
  { value: 'sweeping', names: ['sweeping', 'vacuum', 'sweep'], label: 'Vacuum', glyph: 'mdi:broom' },
  { value: 'mopping', names: ['mopping', 'mop'], label: 'Mop', glyph: 'mdi:water' },
  { value: 'sweeping_and_mopping', names: ['sweeping_and_mopping', 'vac_and_mop', 'vacuum_and_mop', 'sweep_and_mop'], label: 'Both', glyph: 'mdi:broom' },
  { value: 'mopping_after_sweeping', names: ['mopping_after_sweeping', 'mop_after_vacuum'], label: 'Then mop', glyph: 'mdi:water-plus' },
];
/** The option of this vacuum's select that a mode stands for, if it has one. */
const optionOf = (mode: (typeof MODES)[number], options: string[]) => mode.names.find((name) => options.includes(name));

/** Rooms up to this many are listed under the map; more are chosen in a sheet (`rooms_view: auto`). */
const ROOMS_LISTED_MAX = 6;

const STATUS: Record<string, string> = {
  docked: 'Docked', cleaning: 'Cleaning', paused: 'Paused', returning: 'Heading home',
  idle: 'Idle', error: 'Needs attention', unavailable: 'Unavailable',
};

/** Whether a sensor has a value to show. */
const has = (state?: string) => !!state && state !== 'unknown' && state !== 'unavailable';
/** Minutes, from a duration sensor in whatever unit the integration chose. */
function minutes(state: string, unit?: string) {
  const value = Number(state);
  if (!Number.isFinite(value)) return state;
  return String(unit === 's' ? Math.round(value / 60) : unit === 'h' ? Math.round(value * 60) : state);
}

export class FlatwhiteVacuumCard extends HTMLElement {
  private root = this.attachShadow({ mode: 'open' });
  private config: VacuumConfig = { entity: '' };
  private data?: Hass;
  private nodes: Record<string, HTMLElement> = {};
  private roomPins = new Map<string, HTMLButtonElement>();
  private roomChips: { room: VacuumRoom; button: HTMLButtonElement }[] = [];
  private modeButtons = new Map<string, HTMLButtonElement>();
  private selected = new Set<number | string>();
  private busy = false;
  private mapSrc = '';
  /** Where this vacuum's entities are, worked out on every update. */
  private bound: VacuumBinding = { profile: 'dreame', ids: {} };
  private cleaning?: ServiceCall;

  static get observedAttributes() { return ['appearance']; }
  attributeChangedCallback() { this.applyAppearance(); }

  setConfig(config: VacuumConfig) {
    this.config = readVacuum(config, '');
    this.build();
    this.update();
  }
  set hass(value: Hass) { this.data = value; this.update(); }
  get hass() { return this.data as Hass; }
  connectedCallback() { this.build(); this.update(); }
  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, rows: 5, min_columns: 6, min_rows: 4 }; }
  static getStubConfig(hass: Hass) {
    return { entity: Object.keys(hass.states).find((id) => id.startsWith('vacuum.')) || 'vacuum.robot' };
  }

  private get vac(): Entity | undefined { return this.data?.states[this.config.entity]; }
  private e(key: VacuumKey): Entity | undefined {
    const id = this.bound.ids[key];
    return id ? this.data?.states[id] : undefined;
  }

  private applyAppearance() {
    const card = this.nodes.card;
    if (!card) return;
    const dark = this.getAttribute('appearance') === 'dark';
    card.classList.toggle('dark', dark);
    card.classList.toggle('light', !dark);
  }

  private build() {
    if (this.nodes.card || !this.config.entity) return;
    const style = el('style');
    style.textContent = css + glass;
    const card = el('article', 'vacuum light');
    this.nodes.card = card;

    const head = el('header');
    const titles = el('div', 'titles');
    this.nodes.name = el('h2');
    this.nodes.status = el('p', 'status');
    this.nodes.issue = el('span', 'issue'); this.nodes.issue.setAttribute('role', 'status'); this.nodes.issue.hidden = true;
    titles.append(this.nodes.name, this.nodes.status, this.nodes.issue);
    this.nodes.battery = el('span', 'chip');
    const product = el('img', 'product');
    product.alt = '';
    bindPhoto(product, photoUrl('vacuum.webp'));
    head.append(titles, this.nodes.battery, product);

    const map = el('div', 'map');
    const img = el('img');
    img.alt = 'Cleaning map';
    img.decoding = 'async';
    this.nodes.map = img;
    this.nodes.mapEmpty = el('div', 'map-empty');
    this.nodes.mapEmpty.append(icon('mdi:map-outline'), el('span', '', 'Map not available yet'));
    this.nodes.progress = el('div', 'progress');
    // Tap targets sit over the map, one per room, positioned from the integration's calibration.
    this.nodes.rooms = el('div', 'pins');
    this.nodes.rooms.setAttribute('role', 'group');
    this.nodes.rooms.setAttribute('aria-label', 'Rooms to clean');
    map.append(img, this.nodes.rooms, this.nodes.mapEmpty, this.nodes.progress);
    this.nodes.mapBox = map;
    img.addEventListener('load', () => this.layoutMap());
    map.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.pin')) return; this.pickAt(e); });
    this.resize = new ResizeObserver(() => this.layoutMap());
    this.resize.observe(map);

    const roomsHead = el('div', 'rooms-head');
    this.nodes.roomsHint = el('span', 'hint');
    // With many rooms a list would stretch the card, so they are chosen in a sheet that this field opens. It says what is picked.
    const opener = el('button', 'rooms-open');
    opener.type = 'button';
    opener.setAttribute('aria-haspopup', 'dialog');
    opener.hidden = true;
    this.nodes.openerText = el('span', 'rooms-open-text');
    opener.append(icon('mdi:floor-plan'), this.nodes.openerText, icon('mdi:chevron-down'));
    opener.addEventListener('click', () => this.openRooms());
    this.nodes.opener = opener;
    this.nodes.clear = el('button', 'clear', 'Clear');
    (this.nodes.clear as HTMLButtonElement).type = 'button';
    this.nodes.clear.addEventListener('click', () => { this.selected.clear(); this.update(); });
    roomsHead.append(this.nodes.roomsHint, opener, this.nodes.clear);
    // Rooms the map has no geometry for (most integrations) are picked from a list instead of on the map.
    this.nodes.chips = el('div', 'rooms');
    this.nodes.chips.setAttribute('role', 'group');
    this.nodes.chips.setAttribute('aria-label', 'Rooms to clean');
    this.nodes.chips.hidden = true;
    const roomsBox = el('div', 'rooms-box');
    roomsBox.append(roomsHead, this.nodes.chips);
    this.nodes.roomsBox = roomsBox;

    const modes = el('div', 'modes');
    modes.setAttribute('role', 'radiogroup');
    modes.setAttribute('aria-label', 'Cleaning mode');
    for (const m of MODES) {
      const b = el('button', 'mode');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.append(icon(m.glyph), el('span', '', m.label));
      b.addEventListener('click', () => void this.setMode(m));
      modes.append(b);
      this.modeButtons.set(m.value, b);
    }
    this.nodes.modes = modes;

    // Intensity: suction, mop wetness and route. Each shows its level as bars; a tap steps it up and wraps.
    const settings = el('div', 'settings');
    for (const st of SETTINGS) {
      const b = el('button', 'setting');
      b.type = 'button';
      const top = el('span', 'setting-top');
      top.append(icon(st.glyph), el('span', 'setting-label', st.label));
      const bars = el('span', 'bars');
      bars.setAttribute('aria-hidden', 'true');
      b.append(top, el('span', 'setting-value'), bars);
      b.addEventListener('click', () => void this.stepSetting(st.key));
      settings.append(b);
      this.settingButtons.set(st.key, b);
    }
    this.nodes.settings = settings;

    const actions = el('div', 'actions');
    this.nodes.primary = el('button', 'primary');
    (this.nodes.primary as HTMLButtonElement).type = 'button';
    this.nodes.primary.addEventListener('click', () => void this.primary());
    this.nodes.dock = el('button', 'secondary');
    (this.nodes.dock as HTMLButtonElement).type = 'button';
    this.nodes.dock.append(icon('mdi:home-import-outline'), el('span', '', 'Dock'));
    this.nodes.dock.addEventListener('click', () => void this.call('vacuum', 'return_to_base', { entity_id: this.config.entity }));
    actions.append(this.nodes.primary, this.nodes.dock);

    this.nodes.error = el('p', 'error');
    this.nodes.error.setAttribute('role', 'alert');
    this.nodes.error.hidden = true;

    card.append(head, map, roomsBox, modes, settings, actions, this.nodes.error, this.buildSheet());
    this.root.replaceChildren(style, card);
    this.applyAppearance();
  }

  /** The sheet that many rooms are chosen in. The list of rooms moves in here when it is needed (see `renderRooms`), so one set of buttons serves both places. */
  private buildSheet() {
    const sheet = el('dialog', 'sheet');
    sheet.setAttribute('aria-label', 'Rooms to clean');
    const head = el('div', 'sheet-head');
    head.append(el('h3', '', 'Rooms to clean'), button('Close', 'mdi:close', () => sheet.close()));
    this.nodes.sheetBody = el('div', 'sheet-body');
    const foot = el('div', 'sheet-foot');
    this.nodes.sheetCount = el('span', 'sheet-count');
    this.nodes.sheetClear = el('button', 'sheet-clear', 'Clear');
    (this.nodes.sheetClear as HTMLButtonElement).type = 'button';
    this.nodes.sheetClear.addEventListener('click', () => { this.selected.clear(); this.update(); });
    const done = el('button', 'sheet-done', 'Done');
    done.type = 'button';
    done.addEventListener('click', () => sheet.close());
    foot.append(this.nodes.sheetCount, this.nodes.sheetClear, done);
    // A tap outside closes it. The backdrop reports the dialog itself as the target, so the position tells it from a tap on the sheet's own padding.
    sheet.addEventListener('click', (e) => {
      if (e.target !== sheet) return;
      const r = sheet.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) sheet.close();
    });
    sheet.append(head, this.nodes.sheetBody, foot);
    this.nodes.sheet = sheet;
    return sheet;
  }

  private openRooms() {
    const sheet = this.nodes.sheet as HTMLDialogElement;
    if (sheet.open) return;
    // Without dialog support (an old browser) the sheet just opens in place.
    if (typeof sheet.showModal === 'function') sheet.showModal(); else sheet.setAttribute('open', '');
  }

  private async call(domain: string, service: string, data: Record<string, unknown>, done?: () => void) {
    if (this.busy || !this.data) return;
    this.busy = true;
    this.setError('');
    this.update();
    try {
      await this.data.callService(domain, service, data);
      done?.();
    } catch (err) {
      const message = `The vacuum didn't respond: ${(err as Error)?.message || 'try again'}`;
      this.setError(message);
      emitError(this, message);
    } finally {
      this.busy = false;
      this.update();
    }
  }

  private primary() {
    const state = this.vac?.state;
    if (state === 'cleaning') return this.call('vacuum', 'pause', { entity_id: this.config.entity });
    if (state === 'paused') return this.call('vacuum', 'start', { entity_id: this.config.entity });
    if (this.selected.size && this.cleaning) {
      // The picked rooms go wherever the integration wants them: `{rooms}` in the service's data stands for their ids.
      const [domain, service] = this.cleaning.service.split('.');
      const data = fill(this.cleaning.data ?? {}, { rooms: [...this.selected], entity_id: this.config.entity }) as Record<string, unknown>;
      // The vacuum's own services are about this vacuum; anything else (a script, MQTT) gets exactly the data that was written.
      const own = domain === 'vacuum' || domain === this.bound.platform;
      return this.call(domain, service, own ? { entity_id: this.config.entity, ...data } : data, () => this.selected.clear());
    }
    return this.call('vacuum', 'start', { entity_id: this.config.entity });
  }

  private settingButtons = new Map<string, HTMLButtonElement>();

  /** What a setting offers and its state: a select entity, or for suction the vacuum's own fan speed. */
  private choice(key: SettingKey): { options: string[]; value: string; entity?: string; busy: boolean } | undefined {
    const entity = this.bound.ids[key];
    const ent = this.e(key);
    if (ent) return { options: (ent.attributes.options ?? []).filter((o: string) => o !== 'unavailable'), value: ent.state, entity, busy: ent.state === 'unavailable' };
    const speeds = this.vac?.attributes.fan_speed_list;
    if (key === 'suction' && entity === undefined && Array.isArray(speeds) && speeds.length) {
      return { options: speeds.map(String), value: String(this.vac!.attributes.fan_speed ?? ''), busy: false };
    }
    return undefined;
  }

  private stepSetting(key: SettingKey) {
    const choice = this.choice(key);
    if (!choice?.options.length) return;
    const next = choice.options[(choice.options.indexOf(choice.value) + 1) % choice.options.length];
    return choice.entity
      ? this.call('select', 'select_option', { entity_id: choice.entity, option: next })
      : this.call('vacuum', 'set_fan_speed', { entity_id: this.config.entity, fan_speed: next });
  }

  private setMode(mode: (typeof MODES)[number]) {
    const entity = this.bound.ids.mode;
    const option = optionOf(mode, this.e('mode')?.attributes.options ?? []);
    return entity && option ? this.call('select', 'select_option', { entity_id: entity, option }) : undefined;
  }

  private setError(message: string) {
    if (!this.nodes.error) return;
    setText(this.nodes.error, message);
    this.nodes.error.hidden = !message;
  }

  private resize?: ResizeObserver;
  private mapRooms: MapRoom[] = [];
  private calib?: Calibration;

  /** Zoom the map image to the flat's footprint and place the room targets on it. */
  private layoutMap() {
    const box = this.nodes.mapBox;
    const img = this.nodes.map as HTMLImageElement;
    if (!box || !img.naturalWidth) return;
    const cw = box.clientWidth, ch = box.clientHeight;
    let bx = 0, by = 0, bw = img.naturalWidth, bh = img.naturalHeight;
    if (this.calib && this.mapRooms.length) {
      const pts = this.mapRooms.flatMap((r) => [this.calib!.toImage(r.x0, r.y0), this.calib!.toImage(r.x1, r.y1)]);
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const pad = 18;
      bx = Math.max(0, Math.min(...xs) - pad); by = Math.max(0, Math.min(...ys) - pad);
      bw = Math.min(img.naturalWidth, Math.max(...xs) + pad) - bx; bh = Math.min(img.naturalHeight, Math.max(...ys) + pad) - by;
    }
    const k = Math.min(cw / bw, ch / bh);
    const ox = (cw - bw * k) / 2 - bx * k, oy = (ch - bh * k) / 2 - by * k;
    Object.assign(img.style, { width: `${img.naturalWidth * k}px`, height: `${img.naturalHeight * k}px`, left: `${ox}px`, top: `${oy}px` });
    this.mapScale = { k, ox, oy };
    for (const r of this.mapRooms) {
      const pin = this.roomPins.get(String(r.id));
      if (!pin || !this.calib) continue;
      const p = this.calib.toImage(r.x, r.y);
      pin.style.left = `${ox + p.x * k}px`;
      pin.style.top = `${oy + p.y * k}px`;
    }
  }
  private mapScale?: { k: number; ox: number; oy: number };

  /** A tap on the map picks the smallest room whose bounds contain it. */
  private pickAt(e: MouseEvent) {
    if (!this.calib || !this.mapScale || this.nodes.card.classList.contains('locked')) return;
    const rect = this.nodes.mapBox.getBoundingClientRect();
    const ix = (e.clientX - rect.left - this.mapScale.ox) / this.mapScale.k;
    const iy = (e.clientY - rect.top - this.mapScale.oy) / this.mapScale.k;
    const v = this.calib.toVacuum(ix, iy);
    const hit = this.mapRooms.filter((r) => v.x >= r.x0 && v.x <= r.x1 && v.y >= r.y0 && v.y <= r.y1)
      .sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0];
    if (!hit) return;
    this.toggleRoom(hit.id);
  }

  private toggleRoom(id: number | string) {
    if (this.selected.has(id)) this.selected.delete(id); else this.selected.add(id);
    this.update();
  }

  /**
   * Rooms to pick from. Pins sit on the map where the map entity reports where each room is; every
   * other room is a chip in a list. Without a way to clean chosen rooms (the integration isn't known
   * and no `clean_rooms` was given) rooms are not offered, rather than offered and then failing.
   */
  private renderRooms(rooms: VacuumRoom[], geometry: MapRoom[], current: string, locked: boolean) {
    const known = new Map(rooms.map((r) => [String(r.id), r]));
    const pickable = !!this.cleaning;
    const pins = pickable && this.calib ? geometry.map((r) => ({ ...r, name: known.get(String(r.id))?.name ?? r.name, icon: known.get(String(r.id))?.icon ?? r.icon })) : [];
    this.mapRooms = pins;
    const chips = pickable && !pins.length ? rooms : [];
    for (const id of [...this.selected]) if (!known.has(String(id)) && !pins.some((r) => r.id === id)) this.selected.delete(id);

    const ids = new Set(pins.map((r) => String(r.id)));
    for (const [id, pin] of this.roomPins) if (!ids.has(id)) { pin.remove(); this.roomPins.delete(id); }
    for (const room of pins) {
      let pin = this.roomPins.get(String(room.id));
      if (!pin) {
        pin = el('button', 'pin');
        pin.type = 'button';
        const dot = el('span', 'pin-dot');
        // Inline SVG rather than ha-icon: the icon element's inline box sat off-centre in the 16px dot.
        dot.innerHTML = '<svg viewBox="3 3 18 18" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="currentColor"/></svg>';
        pin.append(dot, el('span', 'pin-label', room.name));
        pin.addEventListener('click', () => this.toggleRoom(room.id));
        this.nodes.rooms.append(pin);
        this.roomPins.set(String(room.id), pin);
      }
      this.mark(pin, room, current, locked);
    }

    const signature = chips.map((r) => `${r.id}:${r.name}:${r.icon ?? ''}`).join('|');
    if (this.nodes.chips.dataset.signature !== signature) {
      this.nodes.chips.dataset.signature = signature;
      this.roomChips = chips.map((room) => {
        const button = el('button', 'room');
        button.type = 'button';
        button.append(icon(room.icon || 'mdi:floor-plan'), el('span', '', room.name));
        button.addEventListener('click', () => this.toggleRoom(room.id));
        return { room, button };
      });
      this.nodes.chips.replaceChildren(...this.roomChips.map((c) => c.button));
    }
    this.nodes.chips.hidden = !chips.length;
    // A few rooms fit under the map; many would stretch the card, so they are chosen in a sheet instead.
    const view = this.config.rooms_view ?? 'auto';
    const popup = chips.length > 0 && (view === 'popup' || (view === 'auto' && chips.length > ROOMS_LISTED_MAX));
    const place = popup ? this.nodes.sheetBody : this.nodes.roomsBox;
    if (this.nodes.chips.parentElement !== place) place.append(this.nodes.chips);
    const sheet = this.nodes.sheet as HTMLDialogElement;
    if (!popup && sheet.open) sheet.close();
    this.nodes.opener.hidden = !popup;
    this.nodes.roomsHint.hidden = popup;
    (this.nodes.opener as HTMLButtonElement).disabled = locked;
    for (const { room, button } of this.roomChips) this.mark(button, room, current, locked);

    this.nodes.card.classList.toggle('locked', locked);
    this.layoutMap();
  }

  /** A room's picked state, whether the robot is in it now, and whether it can be touched. */
  private mark(button: HTMLButtonElement, room: VacuumRoom, current: string, locked: boolean) {
    const on = this.selected.has(room.id);
    button.classList.toggle('selected', on);
    button.classList.toggle('here', !!current && current === room.name);
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', `${room.name}${on ? ', selected' : ''}`);
    button.disabled = locked;
  }

  private update() {
    if (!this.nodes.card || !this.data) return;
    const n = this.nodes;
    this.bound = bindVacuum(this.data, this.config);
    this.cleaning = cleanCall(this.config, this.bound, this.data);
    const vac = this.vac;
    const state = vac?.state ?? 'unavailable';
    const battery = [this.e('battery')?.state, vac?.attributes.battery_level].map((v) => Number.parseFloat(v ?? '')).find(Number.isFinite) ?? NaN;
    const charging = this.e('charging')?.state === 'on';
    const current = this.e('room')?.state ?? '';
    const running = state === 'cleaning' || state === 'returning';
    const paused = state === 'paused';

    setText(n.name, this.config.name || 'Robot vacuum');
    const where = state === 'cleaning' && has(current) ? ` · ${current}` : '';
    setText(n.status, (STATUS[state] ?? readable(state)) + where);
    setText(n.battery, Number.isFinite(battery) ? `${Math.round(battery)}%${charging ? ' ⚡' : ''}` : '');
    n.battery.hidden = !Number.isFinite(battery);

    // Map: an image or camera entity. Its picture's signed URL changes with every new frame; only reload when it does.
    const cam = this.e('map');
    const pic: string = cam?.attributes.entity_picture ?? '';
    const src = !pic ? '' : pic.startsWith('data:') ? pic : `${pic}${pic.includes('?') ? '&' : '?'}t=${encodeURIComponent(cam!.state)}`;
    if (src !== this.mapSrc) { this.mapSrc = src; (n.map as HTMLImageElement).src = src || ''; }
    n.map.hidden = !src;
    n.mapEmpty.hidden = !!src;

    const area = this.e('area'), time = this.e('time');
    const bits = running || paused ? [
      has(area?.state) ? `${area!.state} ${area!.attributes.unit_of_measurement ?? 'm²'}` : '',
      has(time?.state) ? `${minutes(time!.state, time!.attributes.unit_of_measurement)} min` : '',
    ].filter(Boolean) : [];
    setText(n.progress, bits.join(' · '));
    n.progress.hidden = !bits.length;

    // Rooms, from the YAML, the vacuum, the integration's service (Roborock) or the map itself, in that order.
    const geometry = mapRooms(cam?.attributes.rooms);
    this.calib = calibration(cam?.attributes.calibration_points);
    let rooms: VacuumRoom[] = this.config.rooms ?? parseRooms(vac?.attributes.rooms);
    if (!rooms.length && this.bound.profile === 'roborock') rooms = currentRooms(floorPlansFor(this.data, this.config.entity, () => this.update()), this.e('selected_map')?.state);
    if (!rooms.length) rooms = geometry.map(({ id, name, icon }) => ({ id, name, icon }));
    this.renderRooms(rooms, geometry, current, running || this.busy);
    const everyRoom = [...rooms, ...this.mapRooms.filter((p) => !rooms.some((r) => String(r.id) === String(p.id)))];
    const picked = everyRoom.filter((r) => this.selected.has(r.id)).map((r) => r.name);
    setText(n.roomsHint, picked.length ? picked.join(', ') : this.mapRooms.length ? 'Tap rooms on the map to clean just those' : this.roomChips.length ? 'Choose rooms to clean just those' : '');
    n.clear.hidden = !picked.length;
    // The field that opens the sheet says what is picked, and the sheet counts them.
    setText(n.openerText, picked.length ? picked.join(', ') : 'Choose rooms to clean');
    if (n.opener.title !== picked.join(', ')) n.opener.title = picked.join(', ');
    setText(n.sheetCount, picked.length ? `${picked.length} selected` : 'None selected');
    n.sheetClear.hidden = !picked.length;

    // The cleaning mode is an extra only some integrations have: without a select that has modes this card knows, the buttons aren't shown.
    const modeEntity = this.e('mode');
    const options: string[] = modeEntity?.attributes.options ?? [];
    const activeMode = MODES.find((m) => optionOf(m, [modeEntity?.state ?? '']));
    let offered = 0;
    for (const m of MODES) {
      const b = this.modeButtons.get(m.value)!;
      b.hidden = !optionOf(m, options);
      if (!b.hidden) offered++;
      b.classList.toggle('selected', activeMode === m);
      b.setAttribute('aria-checked', String(activeMode === m));
      b.disabled = running || this.busy || !connected(this.data);
    }
    n.modes.hidden = !offered;

    const sweeps = activeMode?.value !== 'mopping';
    const mops = activeMode?.value !== 'sweeping';
    for (const st of SETTINGS) {
      const b = this.settingButtons.get(st.key)!;
      const choice = this.choice(st.key);
      const opts = choice?.options ?? [];
      const i = opts.indexOf(choice?.value ?? '');
      const relevant = st.key === 'suction' ? sweeps : st.key === 'water' ? mops : true;
      b.hidden = !choice || !opts.length || !relevant;
      const value = i >= 0 ? optionLabel(st.names, opts[i]) : '–';
      setText(b.querySelector('.setting-value')!, value);
      const bars = b.querySelector('.bars') as HTMLElement;
      if (bars.childElementCount !== opts.length) bars.replaceChildren(...opts.map(() => el('i')));
      [...bars.children].forEach((bar, k) => bar.classList.toggle('on', k <= i));
      const next = opts.length ? opts[(i + 1) % opts.length] : '';
      b.setAttribute('aria-label', `${st.label}: ${value}. Change to ${optionLabel(st.names, next)}`);
      b.disabled = this.busy || !connected(this.data) || !!choice?.busy;
    }
    n.settings.hidden = [...this.settingButtons.values()].every((b) => b.hidden);

    const primary = n.primary as HTMLButtonElement;
    const label = state === 'cleaning' ? 'Pause' : paused ? 'Resume' : this.selected.size
      ? `Clean ${this.selected.size} room${this.selected.size > 1 ? 's' : ''}` : 'Clean all';
    const glyph = state === 'cleaning' ? 'mdi:pause' : 'mdi:play';
    setChildren(primary, `${glyph} ${label}`, () => [icon(glyph), el('span', '', label)]);
    primary.disabled = this.busy || !connected(this.data) || state === 'unavailable' || state === 'returning';
    (n.dock as HTMLButtonElement).disabled = this.busy || !connected(this.data) || state === 'docked' || state === 'returning';

    // What the robot itself reports (water tank dry, bin full …): a chip with an icon under the status, not an error line.
    const report = this.e('error')?.state.trim();
    const issue = report && !/^(?:no[ _-]?errors?|none|ok|0|unknown|unavailable)$/i.test(report)
      ? readable(report)
      : '';
    setChildren(n.issue, issue, () => issue ? [icon(issueIcon(issue)), el('span', '', issue)] : []);
    n.issue.hidden = !issue;
  }
}

const ISSUE_ICONS: [RegExp, string][] = [
  [/\b(?:water|tank)\b/, 'mdi:water-off-outline'],
  [/\b(?:dust|dustbin|bin|bag)\b/, 'mdi:delete-empty-outline'],
  [/\b(?:mop|pad)\b/, 'mdi:spray-bottle'],
  [/\bbrush\b/, 'mdi:broom'],
  [/\bfilter\b/, 'mdi:air-filter'],
  [/\b(?:stuck|wheel|trapped|lifted)\b/, 'mdi:robot-vacuum-alert'],
  [/\b(?:charg(?:e|er|ing)|battery|dock|docking|station)\b/, 'mdi:battery-alert-variant-outline'],
];

/** Pick an icon from the robot report. */
export function issueIcon(text: string) {
  const words = text.toLowerCase().replace(/_/g, ' ');
  return ISSUE_ICONS.find(([pattern]) => pattern.test(words))?.[1] ?? 'mdi:alert-circle-outline';
}
